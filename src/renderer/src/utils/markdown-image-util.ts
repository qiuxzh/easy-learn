import { toAttachmentUrl } from '@shared/utils/app-url';

/** 图片未提供可用说明时使用的替代文本。 */
const DEFAULT_IMAGE_ALT = '图片';

/** 剪贴板图片可交给附件系统保存的 MIME 类型。 */
const SUPPORTED_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/bmp',
]);

/** 一张要写入 Markdown 的图片。 */
export interface MarkdownImage {
  attachmentId: string;
  alt?: string;
}

/** 图片替代文本中的换行和方括号会破坏 Markdown 图片语法，写入前将其移除。 */
export function normalizeImageAlt(value: string | undefined): string {
  const alt = (value ?? '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/[[\]\\]/g, '')
    .trim();
  return alt || DEFAULT_IMAGE_ALT;
}

/** 将附件引用转换为标准 Markdown 图片语法。 */
export function formatImageMarkdown(images: readonly MarkdownImage[]): string {
  return images
    .map(image => `![${normalizeImageAlt(image.alt)}](${toAttachmentUrl(image.attachmentId)})`)
    .join('\n\n');
}

/**
 * 将块级图片插入纯文本 Markdown，并保证它与相邻内容之间有空行。
 *
 * @returns 替换后的文本与图片末尾的光标位置
 */
export function insertMarkdownImages(
  value: string,
  start: number,
  end: number,
  images: readonly MarkdownImage[]
): { value: string; cursor: number } {
  const markdown = formatImageMarkdown(images);
  if (!markdown) return { value, cursor: end };

  const from = Math.max(0, Math.min(start, value.length));
  const to = Math.max(from, Math.min(end, value.length));
  const before = value.slice(0, from);
  const after = value.slice(to);
  const leading =
    before.length === 0 || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
  const trailing =
    after.length === 0 || after.startsWith('\n\n') ? '' : after.startsWith('\n') ? '\n' : '\n\n';
  const inserted = `${leading}${markdown}${trailing}`;
  return {
    value: `${before}${inserted}${after}`,
    cursor: before.length + inserted.length,
  };
}

/** 取剪贴板里可登记的图片文件，保持原有顺序。 */
export function getClipboardImageFiles(data: DataTransfer | null): File[] {
  if (!data) return [];
  return Array.from(data.items)
    .filter(item => item.kind === 'file' && SUPPORTED_IMAGE_MIMES.has(item.type))
    .map(item => item.getAsFile())
    .filter((file): file is File => file !== null);
}
