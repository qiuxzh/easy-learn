import fsp from 'node:fs/promises';
import Jimp from 'jimp';
import type { ImageContent } from '@shared/types/chat';
import { sniffImageMimeType } from '@shared/utils/file-util';
import {
  MAX_BASE64_BYTES,
  MAX_IMAGE_DIMENSION,
  base64Length,
  scaleToFit,
  shrinkOnce,
} from '@main/utils/attachment-util';
import type { AttachmentService } from './attachment/attachment-service';

/** 单张图片原始体积上限。 */
const MAX_INPUT_BYTES = 20 * 1024 * 1024;

/** 单张图片逐级缩小的比例与最大次数。 */
const SHRINK_RATIO = 0.8;
const MAX_SHRINK_ATTEMPTS = 5;

/** 降质为 JPEG 时使用的质量。 */
const JPEG_QUALITY = 85;

/** 一张待落盘的图片：处理后的字节与最终类型。 */
interface PreparedImage {
  bytes: Buffer;
  mimeType: string;
}

/** 一次待登记的图片输入。 */
interface ImageInput {
  bytes: Uint8Array;
}

function validateImageInput(bytes: Buffer): string {
  const mimeType = sniffImageMimeType(bytes);
  if (!mimeType) {
    throw new Error('不支持的图片格式，仅支持 PNG / JPEG / WebP / GIF / BMP');
  }
  if (bytes.length > MAX_INPUT_BYTES) {
    throw new Error('图片文件过大，单张不能超过 20MB');
  }
  return mimeType;
}

async function encode(
  base: Jimp,
  width: number,
  height: number,
  mimeType: string
): Promise<PreparedImage> {
  const image = base.clone().resize(width, height);
  if (mimeType === 'image/jpeg') image.quality(JPEG_QUALITY);
  return {
    bytes: await image.getBufferAsync(mimeType),
    mimeType,
  };
}

async function compressImage(bytes: Buffer, mimeType: string): Promise<PreparedImage> {
  let base: Jimp;
  try {
    base = await Jimp.read(bytes);
  } catch {
    return { bytes, mimeType };
  }

  const { width, height } = base.bitmap;
  if (!width || !height) return { bytes, mimeType };

  const scaled = scaleToFit(width, height, MAX_IMAGE_DIMENSION);
  const targetType = mimeType === 'image/jpeg' ? 'image/jpeg' : 'image/png';
  let prepared = await encode(base, scaled.width, scaled.height, targetType);
  if (base64Length(prepared.bytes) <= MAX_BASE64_BYTES) return prepared;

  prepared = await encode(base, scaled.width, scaled.height, 'image/jpeg');
  if (base64Length(prepared.bytes) <= MAX_BASE64_BYTES) return prepared;

  let { width: targetWidth, height: targetHeight } = scaled;
  for (let attempt = 0; attempt < MAX_SHRINK_ATTEMPTS; attempt++) {
    ({ width: targetWidth, height: targetHeight } = shrinkOnce(
      targetWidth,
      targetHeight,
      SHRINK_RATIO
    ));
    prepared = await encode(base, targetWidth, targetHeight, 'image/jpeg');
    if (base64Length(prepared.bytes) <= MAX_BASE64_BYTES) return prepared;
  }

  throw new Error('图片压缩后仍然过大，请换一张更小的图片');
}

/**
 * 图片附件适配层：校验、缩放和编码后把最终字节交给通用附件服务保存。
 *
 * 对已有附件的再次读取不处理图片；图片原样登记只用于保留来源画质。
 */
export class ImageAttachmentAdapter {
  constructor(private readonly attachmentService: AttachmentService) {}

  /** 图片入库：逐张处理，单张失败跳过，全部失败抛出第一个原因。 */
  async storeImages(images: readonly ImageInput[]): Promise<ImageContent[]> {
    if (images.length === 0) return [];

    const stored: ImageContent[] = [];
    let firstError: unknown;
    for (const image of images) {
      try {
        const prepared = await this.prepareImage(image.bytes, true);
        const attachmentId = this.attachmentService.store(
          prepared.bytes,
          'image',
          prepared.mimeType
        );
        stored.push({ type: 'image', attachmentId });
      } catch (error) {
        firstError ??= error;
        console.error('[ImageAttachmentAdapter] 图片处理失败:', error);
      }
    }

    if (stored.length === 0 && firstError) {
      throw firstError instanceof Error ? firstError : new Error(String(firstError));
    }
    return stored;
  }

  /** 读取磁盘图片、压缩并登记为新附件。 */
  async storeFromFile(filePath: string): Promise<ImageContent> {
    const bytes = await fsp.readFile(filePath);
    return this.storeImage(bytes, true);
  }

  /**
   * 为已有图片附件登记工具结果使用的版本。
   *
   * 内容符合模型读取限制时共享原 blob；超过大小或尺寸上限时重新编码为模型可用版本。
   * 原附件不存在、不是图片或读取失败时抛出。
   */
  async copyAttachment(attachmentId: string): Promise<ImageContent> {
    const source = this.attachmentService.read(attachmentId);
    if (!source) throw new Error(`附件不存在: ${attachmentId}`);
    if (source.type !== 'image') throw new Error(`附件不是图片: ${attachmentId}`);

    if (await fitsModelImage(source.bytes)) {
      const newId = this.attachmentService.duplicateAttachment(attachmentId);
      if (newId) return { type: 'image', attachmentId: newId };
    }
    return this.storeImage(source.bytes, true);
  }

  /** 原样登记一张图片：不缩放、不转码，只按文件头校验格式与体积。 */
  async storeImageOriginal(bytes: Uint8Array): Promise<ImageContent> {
    return this.storeImage(bytes, false);
  }

  /** 按附件 ID 读取图片的 base64 与 MIME；附件不存在时返回 undefined。 */
  readImageBase64(attachmentId: string): { data: string; mimeType: string } | undefined {
    const attachment = this.attachmentService.read(attachmentId);
    if (!attachment) return undefined;
    if (attachment.type !== 'image') throw new Error(`附件不是图片: ${attachmentId}`);
    return { data: attachment.bytes.toString('base64'), mimeType: attachment.mimeType };
  }

  /** 删除若干附件登记，并回收失去全部引用的 blob。 */
  deleteAttachments(attachmentIds: readonly string[]): Promise<void> {
    return this.attachmentService.deleteAttachments(attachmentIds);
  }

  private async storeImage(bytes: Uint8Array, compress: boolean): Promise<ImageContent> {
    const prepared = await this.prepareImage(bytes, compress);
    const attachmentId = this.attachmentService.store(prepared.bytes, 'image', prepared.mimeType);
    return { type: 'image', attachmentId };
  }

  private async prepareImage(bytes: Uint8Array, compress: boolean): Promise<PreparedImage> {
    const buffer = Buffer.from(bytes);
    const mimeType = validateImageInput(buffer);
    return compress ? compressImage(buffer, mimeType) : { bytes: buffer, mimeType };
  }
}

async function fitsModelImage(bytes: Buffer): Promise<boolean> {
  if (base64Length(bytes) > MAX_BASE64_BYTES) return false;
  try {
    const image = await Jimp.read(bytes);
    return image.bitmap.width <= MAX_IMAGE_DIMENSION && image.bitmap.height <= MAX_IMAGE_DIMENSION;
  } catch {
    return false;
  }
}
