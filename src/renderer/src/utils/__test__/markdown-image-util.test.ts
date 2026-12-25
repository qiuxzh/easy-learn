import { describe, expect, it } from 'vitest';
import {
  formatImageMarkdown,
  insertMarkdownImages,
  normalizeImageAlt,
} from '../markdown-image-util';

describe('Markdown 图片插入', () => {
  it('生成标准图片语法并清理替代文本中的危险字符', () => {
    expect(normalizeImageAlt('  shot[1]\\n.png  ')).toBe('shot1n.png');
    expect(formatImageMarkdown([{ attachmentId: 'id-1', alt: '截图' }])).toBe(
      '![截图](app://attachment/id-1)'
    );
    expect(
      formatImageMarkdown([{ attachmentId: 'id-1' }, { attachmentId: 'id-2', alt: 'b' }])
    ).toBe('![图片](app://attachment/id-1)\n\n![b](app://attachment/id-2)');
  });

  it('替换选区并把块级图片与前后文本用空行分开', () => {
    const images = [{ attachmentId: 'id-1', alt: '图' }];
    const markdown = formatImageMarkdown(images);

    expect(insertMarkdownImages('前文', 2, 2, images)).toEqual({
      value: `前文\n\n${markdown}`,
      cursor: 2 + 2 + markdown.length,
    });
    expect(insertMarkdownImages('前文后文', 2, 2, images)).toEqual({
      value: `前文\n\n${markdown}\n\n后文`,
      cursor: 2 + 2 + markdown.length + 2,
    });
    expect(insertMarkdownImages('前文\n\n后文', 2, 4, images).value).toBe(
      `前文\n\n${markdown}\n\n后文`
    );
  });

  it('没有图片时不改变文本', () => {
    expect(insertMarkdownImages('abc', 3, 3, [])).toEqual({ value: 'abc', cursor: 3 });
  });
});
