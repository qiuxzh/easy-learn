/**
 * 纯文本字节流解码。
 *
 * 文件本身不声明编码，只能按 BOM 与 UTF-8 合法性推断：带 BOM 时以 BOM 为准，
 * 否则先严格按 UTF-8 解码，失败再按 GB18030 兜底——中文纯文本常见 GBK/GB18030，
 * 而这类字节序列几乎不可能同时是合法的 UTF-8。
 *
 * @returns 已剔除 BOM 的文本；GB18030 分支遇到无法解码的字节会产出 U+FFFD，不抛错
 */
export function decodeTextBytes(bytes: Uint8Array): string {
  const encoding = detectBomEncoding(bytes);
  if (encoding) return new TextDecoder(encoding).decode(bytes);

  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('gb18030').decode(bytes);
  }
}

/** 按文件头 BOM 判定编码；没有 BOM 返回 null。UTF-32 的 BOM 以 UTF-16 前缀开头，这里不处理。 */
function detectBomEncoding(bytes: Uint8Array): 'utf-8' | 'utf-16le' | 'utf-16be' | null {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return 'utf-8';
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return 'utf-16le';
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return 'utf-16be';
  return null;
}
