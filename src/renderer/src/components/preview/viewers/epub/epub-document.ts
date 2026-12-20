import JSZip, { type JSZipObject } from 'jszip';
import type { EpubDocMeta } from '@shared/types/library';
import { sanitizeEpubCss } from '@/components/preview/viewers/epub/epub-sanitize';

const MAX_ARCHIVE_ENTRIES = 10_000;
const MAX_EXPANDED_BYTES = 128 * 1024 * 1024;
const MAX_COMPRESSION_RATIO = 250;
const MAX_CHAPTER_BYTES = 12 * 1024 * 1024;

interface ZipEntryWithSizes extends JSZipObject {
  _data?: { compressedSize?: number; uncompressedSize?: number };
}

export interface EpubChapterModel {
  id: string;
  path: string;
  title: string;
  /** 正文字数，用于按章节字数加权阅读进度。 */
  charCount: number;
}

/** 渲染器只负责章节内容与资源；目录和 spine 顺序全部来自后端 docMeta。 */
export interface EpubDocumentModel {
  chapters: EpubChapterModel[];
  zip: JSZip;
}

export interface EpubRenderOptions {
  backgroundColor: string;
  foregroundColor: string;
  linkColor: string;
  /** 项目全局 --muted-foreground；滚动条 thumb 和项目用同一个 token。 */
  mutedForeground: string;
  /** 项目全局 --scrollbar-size。 */
  scrollbarSize: string;
  fontSizePx: number;
  lineHeight: number;
  pageWidth: number;
  dark: boolean;
  /** 翻页模式把正文放进 CSS 多列轨道，由阅读器横向翻页。 */
  pageMode: boolean;
}

export interface RenderedEpubChapter {
  srcDoc: string;
  objectUrls: string[];
}

function normalizePath(path: string): string {
  const parts: string[] = [];
  for (const part of path.replace(/\\/g, '/').split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') parts.pop();
    else parts.push(part);
  }
  return parts.join('/');
}

function directoryOf(path: string): string {
  const normalized = normalizePath(path);
  const slash = normalized.lastIndexOf('/');
  return slash < 0 ? '' : normalized.slice(0, slash + 1);
}

function decodeUriPath(path: string): string {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

function resolveArchivePath(basePath: string, href: string): string {
  const path = href.split('#')[0]?.split('?')[0] ?? '';
  return normalizePath(`${directoryOf(basePath)}${decodeUriPath(path)}`);
}

function validateArchive(zip: JSZip, compressedBytes: number): void {
  const files = Object.values(zip.files).filter(entry => !entry.dir) as ZipEntryWithSizes[];
  if (files.length > MAX_ARCHIVE_ENTRIES) throw new Error('EPUB 文件数量过多');

  let expandedBytes = 0;
  for (const file of files) {
    const size = file._data?.uncompressedSize;
    if (typeof size === 'number') expandedBytes += size;
  }
  if (expandedBytes > MAX_EXPANDED_BYTES) throw new Error('EPUB 解压后体积过大');
  if (compressedBytes > 0 && expandedBytes / compressedBytes > MAX_COMPRESSION_RATIO) {
    throw new Error('EPUB 压缩比异常');
  }
}

function findZipFile(zip: JSZip, path: string): JSZipObject | null {
  const normalized = normalizePath(path);
  const exact = zip.file(normalized);
  if (exact) return exact;
  const lower = normalized.toLocaleLowerCase();
  return (
    Object.values(zip.files).find(
      entry => !entry.dir && entry.name.toLocaleLowerCase() === lower
    ) ?? null
  );
}

async function readZipText(zip: JSZip, path: string, required = true): Promise<string> {
  const file = findZipFile(zip, path);
  if (!file) {
    if (required) throw new Error(`EPUB 缺少文件：${path}`);
    return '';
  }
  const size = (file as ZipEntryWithSizes)._data?.uncompressedSize;
  if (typeof size === 'number' && size > MAX_CHAPTER_BYTES) {
    throw new Error(`EPUB 文件过大：${path}`);
  }
  return file.async('string');
}

/**
 * 只打开章节内容所需的 ZIP，不解析 OPF/NAV/NCX。
 *
 * 章节顺序、标题和目录已经由主进程解析并写进 docMeta；这里直接消费，
 * 避免前端和后端维护两套相互漂移的结构规则。
 */
export async function loadEpubDocument(
  buffer: ArrayBuffer,
  docMeta: EpubDocMeta
): Promise<EpubDocumentModel> {
  if (!docMeta.sections || docMeta.sections.length === 0) {
    throw new Error('EPUB 缺少章节结构');
  }

  const zip = await JSZip.loadAsync(buffer, { createFolders: false });
  validateArchive(zip, buffer.byteLength);

  return {
    chapters: docMeta.sections.map(section => ({
      id: String(section.index),
      path: section.href,
      title: section.title,
      charCount: section.charCount,
    })),
    zip,
  };
}

function mimeTypeForPath(path: string): string {
  const extension = path.split('.').pop()?.toLowerCase();
  const types: Record<string, string> = {
    css: 'text/css',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    gif: 'image/gif',
    svg: 'image/svg+xml',
    webp: 'image/webp',
    woff: 'font/woff',
    woff2: 'font/woff2',
    ttf: 'font/ttf',
    otf: 'font/otf',
  };
  return types[extension ?? ''] ?? 'application/octet-stream';
}

const XLINK_NAMESPACE = 'http://www.w3.org/1999/xlink';

function setResourceAttribute(element: Element, attribute: string, value: string): void {
  if (attribute === 'xlink:href') {
    element.setAttributeNS(XLINK_NAMESPACE, attribute, value);
  } else {
    element.setAttribute(attribute, value);
  }
}

async function resourceUrl(
  zip: JSZip,
  chapterPath: string,
  href: string,
  urls: string[]
): Promise<string | null> {
  if (/^(?:data:|blob:|#)/i.test(href)) return href;
  if (/^[a-z][a-z\d+.-]*:/i.test(href) || href.startsWith('//')) return null;
  const path = resolveArchivePath(chapterPath, href);
  const file = findZipFile(zip, path);
  if (!file) return null;
  const bytes = await file.async('uint8array');
  const buffer = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength
  ) as ArrayBuffer;
  const blob = new Blob([buffer], { type: mimeTypeForPath(path) });
  const url = URL.createObjectURL(blob);
  urls.push(url);
  return url;
}

async function rewriteCssUrls(
  css: string,
  zip: JSZip,
  cssPath: string,
  urls: string[]
): Promise<string> {
  const matches = Array.from(css.matchAll(/url\(\s*(['"]?)([^)'"\s]+)\1\s*\)/gi));
  let rewritten = css.replace(/@import[^;]+;?/gi, '');
  for (const match of matches) {
    const replacement = await resourceUrl(zip, cssPath, match[2], urls);
    rewritten = rewritten.replace(match[0], replacement ? `url("${replacement}")` : 'none');
  }
  return rewritten;
}

/** srcset 是逗号分隔的候选列表；逐项解析，保留 width/density 描述符。 */
async function rewriteSrcset(
  srcset: string,
  zip: JSZip,
  basePath: string,
  urls: string[]
): Promise<string> {
  // 整段 data URI 自带逗号，按逗号切分会破坏它，直接保留。
  if (/^\s*data:/i.test(srcset)) return srcset;

  const candidates: string[] = [];
  for (const candidate of srcset.split(',')) {
    const trimmed = candidate.trim();
    if (!trimmed) continue;
    const [href, ...descriptor] = trimmed.split(/\s+/);
    const replacement = await resourceUrl(zip, basePath, href, urls);
    if (replacement) {
      candidates.push([replacement, ...descriptor].join(' '));
    }
  }
  return candidates.join(', ');
}

function readerStyle(options: EpubRenderOptions): string {
  const pageGap = 48;
  const pageGeometry = options.pageMode
    ? `
html,
body {
  height: 100%;
  margin: 0;
  padding: 0;
  overflow: hidden;
  scrollbar-width: none;
}
html::-webkit-scrollbar,
body::-webkit-scrollbar { display: none; }
#epub-page-viewport {
  width: calc(${options.pageWidth}px + 3rem);
  max-width: 100%;
  height: 100%;
  margin: 0 auto;
  padding: 0 1.5rem;
  box-sizing: border-box;
  overflow: hidden;
}
#epub-page-track {
  width: 100000px;
  height: 100%;
  column-width: ${options.pageWidth}px;
  column-gap: ${pageGap}px;
  column-fill: auto;
  transform: translateX(0);
  will-change: transform;
}
#epub-page-sentinel {
  display: block;
  width: 1px;
  height: 1px;
}
`
    : `
body {
  width: auto !important;
  max-width: calc(${options.pageWidth}px + 3rem) !important;
  margin-left: auto !important;
  margin-right: auto !important;
  padding: 2rem 1.5rem 5rem !important;
  box-sizing: border-box;
}
`;

  return `
:root { color-scheme: ${options.dark ? 'dark' : 'light'}; }
html {
  background: ${options.backgroundColor};
  color: ${options.foregroundColor};
  font-size: ${options.fontSizePx}px;
  --scrollbar-size: ${options.scrollbarSize};
  --scrollbar-thumb: color-mix(in srgb, ${options.mutedForeground} 40%, transparent);
  --scrollbar-thumb-hover: color-mix(in srgb, ${options.mutedForeground} 60%, transparent);
}
*::-webkit-scrollbar {
  width: var(--scrollbar-size);
  height: var(--scrollbar-size);
}
*::-webkit-scrollbar-track { background: transparent; }
*::-webkit-scrollbar-thumb {
  background-color: var(--scrollbar-thumb);
  border-radius: 9999px;
}
*::-webkit-scrollbar-thumb:hover {
  background-color: var(--scrollbar-thumb-hover);
}
*::-webkit-scrollbar-corner { background: transparent; }
body {
  background: ${options.backgroundColor};
  color: ${options.foregroundColor};
  font-size: 1rem;
  line-height: ${options.lineHeight};
  overflow-wrap: anywhere;
  text-rendering: optimizeLegibility;
}
${pageGeometry}
body :where(p, li, blockquote, dd) { line-height: ${options.lineHeight}; }
body h1 { font-size: 1.9em; line-height: 1.35; margin: 1.2em 0 0.6em; }
body h2 { font-size: 1.45em; line-height: 1.35; margin: 1.2em 0 0.5em; }
body h3 { font-size: 1.2em; line-height: 1.35; margin: 1em 0 0.4em; }
body h4, body h5, body h6 { font-size: 1.05em; line-height: 1.35; margin: 0.8em 0 0.4em; }
body a { color: ${options.linkColor}; }
body img, body svg, body video { max-width: 100%; height: auto; }
body table { max-width: 100%; border-collapse: collapse; display: block; overflow-x: auto; }
body pre { max-width: 100%; overflow-x: auto; }
body .epub-chapter-end {
  margin: 2rem 0 0.5rem;
  padding-top: 0.8rem;
  border-top: 1px solid color-mix(in srgb, currentColor 20%, transparent);
  color: color-mix(in srgb, currentColor 55%, transparent);
  font-size: 0.75rem;
}
::selection { background: color-mix(in srgb, ${options.linkColor} 30%, transparent); }
`;
}

export async function renderEpubChapter(
  epub: EpubDocumentModel,
  chapterIndex: number,
  options: EpubRenderOptions
): Promise<RenderedEpubChapter> {
  const chapter = epub.chapters[chapterIndex];
  if (!chapter) throw new Error('EPUB 章节不存在');

  const chapterHtml = await readZipText(epub.zip, chapter.path);
  const document = new DOMParser().parseFromString(chapterHtml, 'text/html');
  const objectUrls: string[] = [];

  document
    .querySelectorAll('script, iframe, frame, object, embed, form, base, meta[http-equiv]')
    .forEach(node => node.remove());
  for (const element of Array.from(document.querySelectorAll('*'))) {
    for (const attribute of Array.from(element.attributes)) {
      if (
        attribute.name.toLowerCase().startsWith('on') ||
        attribute.name.toLowerCase() === 'srcdoc'
      ) {
        element.removeAttribute(attribute.name);
      }
    }
    const inlineStyle = element.getAttribute('style');
    if (inlineStyle) element.setAttribute('style', sanitizeEpubCss(inlineStyle));
  }

  for (const style of Array.from(document.querySelectorAll('style'))) {
    const css = sanitizeEpubCss(style.textContent ?? '');
    style.textContent = css ? await rewriteCssUrls(css, epub.zip, chapter.path, objectUrls) : '';
  }

  for (const link of Array.from(
    document.querySelectorAll<HTMLLinkElement>('link[rel~="stylesheet"][href]')
  )) {
    const cssPath = resolveArchivePath(chapter.path, link.getAttribute('href') ?? '');
    const css = await readZipText(epub.zip, cssPath, false);
    const style = document.createElement('style');
    style.textContent = css
      ? await rewriteCssUrls(sanitizeEpubCss(css), epub.zip, cssPath, objectUrls)
      : '';
    link.replaceWith(style);
  }

  const resourceAttributes: Array<[string, string]> = [
    ['img[src]', 'src'],
    ['source[src]', 'src'],
    ['audio[src]', 'src'],
    ['video[src]', 'src'],
    ['video[poster]', 'poster'],
  ];
  for (const [selector, attribute] of resourceAttributes) {
    for (const element of Array.from(document.querySelectorAll(selector))) {
      const href = element.getAttribute(attribute);
      if (!href) continue;
      const url = await resourceUrl(epub.zip, chapter.path, href, objectUrls);
      if (url) element.setAttribute(attribute, url);
      else element.removeAttribute(attribute);
    }
  }
  for (const element of Array.from(document.querySelectorAll('image'))) {
    for (const attribute of ['href', 'xlink:href']) {
      const href = element.getAttribute(attribute);
      if (!href) continue;
      const url = await resourceUrl(epub.zip, chapter.path, href, objectUrls);
      if (url) setResourceAttribute(element, attribute, url);
      else element.removeAttribute(attribute);
    }
  }

  for (const element of Array.from(document.querySelectorAll('img[srcset], source[srcset]'))) {
    const srcset = element.getAttribute('srcset');
    if (!srcset) continue;
    const rewritten = await rewriteSrcset(srcset, epub.zip, chapter.path, objectUrls);
    if (rewritten) element.setAttribute('srcset', rewritten);
    else element.removeAttribute('srcset');
  }

  for (const element of Array.from(document.querySelectorAll('use'))) {
    for (const attribute of ['href', 'xlink:href']) {
      const href = element.getAttribute(attribute);
      if (!href || href.startsWith('#')) continue;
      const url = await resourceUrl(epub.zip, chapter.path, href, objectUrls);
      if (url) setResourceAttribute(element, attribute, url);
      else element.removeAttribute(attribute);
    }
  }

  for (const anchor of Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href]'))) {
    const href = anchor.getAttribute('href') ?? '';
    if (/^(?:https?:|mailto:)/i.test(href)) {
      anchor.setAttribute('target', '_blank');
      anchor.setAttribute('rel', 'noopener noreferrer');
    }
  }

  const end = document.createElement('p');
  end.className = 'epub-chapter-end';
  end.textContent = '本章完。';
  document.body.appendChild(end);

  if (options.pageMode) {
    const viewport = document.createElement('div');
    viewport.id = 'epub-page-viewport';
    const track = document.createElement('div');
    track.id = 'epub-page-track';
    track.dataset.pageWidth = String(options.pageWidth);
    track.dataset.pageGap = '48';
    while (document.body.firstChild) track.appendChild(document.body.firstChild);
    const sentinel = document.createElement('span');
    sentinel.id = 'epub-page-sentinel';
    track.appendChild(sentinel);
    viewport.appendChild(track);
    document.body.appendChild(viewport);
  }

  const reader = document.createElement('style');
  reader.textContent = readerStyle(options);
  document.head.append(reader);

  const csp = document.createElement('meta');
  csp.httpEquiv = 'Content-Security-Policy';
  csp.content =
    "default-src 'none'; img-src blob: data:; media-src blob: data:; font-src blob: data:; style-src 'unsafe-inline'; script-src 'none'; connect-src 'none'; form-action 'none'; base-uri 'none'";
  document.head.prepend(csp);

  return { srcDoc: `<!doctype html>${document.documentElement.outerHTML}`, objectUrls };
}

export function resolveEpubChapterHref(
  epub: EpubDocumentModel,
  currentChapterIndex: number,
  href: string
): { chapterIndex: number; fragment?: string } | null {
  const currentChapter = epub.chapters[currentChapterIndex];
  if (
    !currentChapter ||
    /^(?:https?:|mailto:|tel:|data:|blob:)/i.test(href) ||
    href.startsWith('//')
  ) {
    return null;
  }
  const fragment = href.includes('#') ? href.slice(href.indexOf('#') + 1) : undefined;
  if (href.startsWith('#')) return { chapterIndex: currentChapterIndex, fragment };
  const path = resolveArchivePath(currentChapter.path, href);
  const chapterIndex = epub.chapters.findIndex(chapter => chapter.path === path);
  return chapterIndex >= 0 ? { chapterIndex, fragment } : null;
}
