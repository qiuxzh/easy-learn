import { describe, expect, it } from 'vitest';
import { decodeTextBytes } from '../text-encoding';

/** 拼出带 BOM 的字节流，避免测试里手写十六进制时漏字节。 */
function withBom(bom: readonly number[], payload: Uint8Array): Uint8Array {
  const bytes = new Uint8Array(bom.length + payload.length);
  bytes.set(bom);
  bytes.set(payload, bom.length);
  return bytes;
}

describe('decodeTextBytes', () => {
  it('无 BOM 的 UTF-8 中文原样返回', () => {
    const bytes = new TextEncoder().encode('第一段。\n第二段。');

    expect(decodeTextBytes(bytes)).toBe('第一段。\n第二段。');
  });

  it('UTF-8 BOM 不会出现在结果里', () => {
    const bytes = withBom([0xef, 0xbb, 0xbf], new TextEncoder().encode('你好'));

    expect(decodeTextBytes(bytes)).toBe('你好');
  });

  it('非法 UTF-8 时按 GB18030 解码中文', () => {
    // GBK「你好」：C4 E3 BA C3
    const bytes = new Uint8Array([0xc4, 0xe3, 0xba, 0xc3]);

    expect(decodeTextBytes(bytes)).toBe('你好');
  });

  it('UTF-16LE BOM 按小端解码', () => {
    const bytes = withBom([0xff, 0xfe], new Uint8Array(Buffer.from('你好', 'utf16le')));

    expect(decodeTextBytes(bytes)).toBe('你好');
  });

  it('空文件返回空串', () => {
    expect(decodeTextBytes(new Uint8Array())).toBe('');
  });

  it('纯 ASCII 文本按 UTF-8 返回', () => {
    expect(decodeTextBytes(new TextEncoder().encode('hello\nworld'))).toBe('hello\nworld');
  });
});
