import { createHash, randomUUID } from 'node:crypto';
import type { AttachmentContent, AttachmentView } from '@main/contracts/attachment';
import type { AttachmentRepo } from '@main/contracts/attachment-repo';
import type { BlobStore } from '@main/contracts/blob-store';

/** 创建 AttachmentService 所需的依赖。 */
export interface AttachmentServiceDeps {
  /** 附件与 blob 的持久化。 */
  attachmentRepo: AttachmentRepo;
  /** 按 SHA-256 读写原始字节。 */
  blobStore: BlobStore;
}

function requireText(value: string, name: string): void {
  if (!value.trim()) throw new Error(`${name}不能为空`);
}

/**
 * 附件核心服务：原样保存字节，按 SHA-256 复用 blob，并管理附件登记。
 *
 * 每次存入都创建新的 attachment；相同字节得到不同 ID，但共享一份文件。
 * 写入和删除的数据库与文件操作在调用栈内同步完成，同一内容不会被交错的异步步骤重复写入或误删。
 */
export class AttachmentService {
  private readonly attachmentRepo: AttachmentRepo;
  private readonly blobStore: BlobStore;

  constructor(deps: AttachmentServiceDeps) {
    this.attachmentRepo = deps.attachmentRepo;
    this.blobStore = deps.blobStore;
  }

  /**
   * 原样保存字节并创建一条附件登记。
   *
   * 文件先于数据库记录写入；数据库写入失败不会产生可读的附件。
   *
   * @throws 类型或 MIME 为空、文件写入失败或数据库写入失败时抛出
   */
  store(bytes: Uint8Array, type: string, mimeType: string): string {
    requireText(type, '附件类型');
    requireText(mimeType, 'MIME 类型');

    const content = Buffer.from(bytes);
    const sha256 = createHash('sha256').update(content).digest('hex');
    this.blobStore.write(sha256, content);

    const attachment = this.attachmentRepo.insertWithBlob({
      blob: { sha256, size: content.byteLength },
      attachment: {
        id: randomUUID(),
        blobSha256: sha256,
        type,
        mimeType,
      },
    });
    return attachment.id;
  }

  /**
   * 为已有附件新增一条登记，复用原 blob，不读取或写入文件。
   *
   * @returns 新附件 ID；原附件不存在时为 undefined
   */
  duplicateAttachment(attachmentId: string): string | undefined {
    const source = this.attachmentRepo.findById(attachmentId);
    if (!source) return undefined;

    const attachment = this.attachmentRepo.insertAttachment({
      id: randomUUID(),
      blobSha256: source.blobSha256,
      type: source.type,
      mimeType: source.mimeType,
    });
    return attachment.id;
  }

  /** 按附件 ID 查询对外元数据。 */
  getAttachment(attachmentId: string): AttachmentView | undefined {
    const record = this.attachmentRepo.findById(attachmentId);
    if (!record) return undefined;
    return {
      id: record.id,
      type: record.type,
      mimeType: record.mimeType,
      size: record.size,
      createdAt: record.createdAt,
    };
  }

  /**
   * 按附件 ID 读取原始字节、类型与大小。
   *
   * @returns 附件不存在时为 undefined；记录存在但文件读取失败时抛出
   */
  read(attachmentId: string): AttachmentContent | undefined {
    const record = this.attachmentRepo.findById(attachmentId);
    if (!record) return undefined;
    const bytes = this.blobStore.read(record.blobSha256);
    return {
      id: record.id,
      type: record.type,
      mimeType: record.mimeType,
      size: record.size,
      createdAt: record.createdAt,
      bytes,
    };
  }

  /**
   * 删除附件登记；失去全部引用的 blob 记录与文件一并删除。
   *
   * 记录先于文件删除。文件删除失败只留下无记录指向的文件，不留下指向缺失文件的附件。
   */
  async deleteAttachments(attachmentIds: readonly string[]): Promise<void> {
    if (attachmentIds.length === 0) return;
    const orphanBlobs = this.attachmentRepo.deleteByIds(attachmentIds);
    this.blobStore.remove(orphanBlobs);
  }
}
