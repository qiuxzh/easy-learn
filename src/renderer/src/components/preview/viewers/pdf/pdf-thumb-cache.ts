import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';

/**
 * 缩略图位图缓存：进度是「按文档隔离」的，pdf 对象销毁后随 WeakMap 一起回收。
 *
 * 除了给侧栏出图，正文跳页时也拿它当首帧占位——缩略图刚做出过，放大铺上去，
 * 比让读者盯着一块白纸等整页渲染要快得多。
 */

/** 缓存上限，超过就丢最早生成的那张。 */
const CACHE_LIMIT = 240;

const cacheByDocument = new WeakMap<PDFDocumentProxy, Map<number, string>>();

function cacheOf(pdf: PDFDocumentProxy): Map<number, string> {
  let cache = cacheByDocument.get(pdf);
  if (!cache) {
    cache = new Map<number, string>();
    cacheByDocument.set(pdf, cache);
  }
  return cache;
}

/** 取某一页已生成的缩略图；没有就返回 null。 */
export function readThumb(pdf: PDFDocumentProxy, page: number): string | null {
  return cacheByDocument.get(pdf)?.get(page) ?? null;
}

/** 记下一页的缩略图，超出上限时淘汰最早生成的一张。 */
export function rememberThumb(pdf: PDFDocumentProxy, page: number, src: string): void {
  const cache = cacheOf(pdf);
  cache.set(page, src);
  if (cache.size <= CACHE_LIMIT) return;
  const oldest = cache.keys().next();
  if (!oldest.done) cache.delete(oldest.value);
}
