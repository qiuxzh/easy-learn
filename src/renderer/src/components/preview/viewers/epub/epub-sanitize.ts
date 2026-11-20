/**
 * EPUB 内容清洗。
 *
 * 文档内的 CSS 常把颜色、背景、字号、行高写成 `!important`；这些声明会在章节 iframe 内
 * 压过阅读器主题。这里在生成章节文档时先去掉这些声明，只保留版式、间距、图片等
 * 结构样式，再由阅读器注入唯一一套主题 CSS。
 */

/** 主题接管的声明；去掉它们，其余布局声明保留。 */
const THEME_OVERRIDE_DECLARATION =
  /(^|[;{])\s*(?:color|background(?:-[a-z-]+)?|font|font-size|font-family|line-height)\s*:[^;}]*;?/gi;

/** 去掉会加载本地字体、触发 Chromium 报错的 @font-face。 */
const LOCAL_FONT_FACE = /@font-face\s*\{[^}]*\}/gi;

/** 把文档里写死的本机 file URL 替换掉；相对路径留给章节资源重写。 */
const LOCAL_FILE_URL = /file:\/\/\/[^\s"'()<>]+/gi;

/** 连续删除声明，直到没有新的 ${...; 前缀可匹配。 */
function stripThemeDeclarations(value: string): string {
  let current = value;
  for (;;) {
    const next = current.replace(THEME_OVERRIDE_DECLARATION, '$1');
    if (next === current) return next;
    current = next;
  }
}

/** CSS 文本清洗：去主题声明、去本地字体、去本地文件 URL。 */
export function sanitizeEpubCss(css: string): string {
  return stripThemeDeclarations(
    css
      .replace(LOCAL_FONT_FACE, '')
      .replace(/url\(\s*(['"]?)file:\/\/[^)]*\1\s*\)/gi, 'url("")')
      .replace(LOCAL_FILE_URL, '')
  );
}
