/**
 * Markdown 与纯文本共用的纸张外观：居中、限宽，带边框、底色与阴影。
 *
 * 只包含两种格式都成立的部分；字号、行距与正文排版由各自的 viewer 追加。
 * 像素级的宽度上限由 viewer 用 inline style 指定，这里只保证纸张不溢出容器。
 */
export const PAPER_SURFACE_CLASS =
  'mx-auto my-6 min-w-0 max-w-full rounded-xs border border-stroke-3 bg-card px-8 py-8 shadow-card';
