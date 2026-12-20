import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import { DOMParser } from '@xmldom/xmldom';
import type { EpubSectionMeta, EpubTocItem } from '@shared/types/library';
import { collectPlainText } from './text';

/**
 * 资料库自用的 EPUB 结构解析器。
 *
 * 只依赖 ZIP 与 XML；负责：
 * - container.xml → OPF 路径
 * - OPF 的 metadata / manifest / spine
 * - EPUB3 NAV 或 EPUB2 NCX 目录
 * - 每个 spine 文档的标题与正文
 *
 * 目录 href 统一存成 ZIP 内路径（可带 `#fragment`），section 的 href 不带 fragment。
 */

/** XML 解析器；错误只吞掉，坏文档由调用方回退到正则。 */
const domParser = new DOMParser({
  onError: () => undefined,
});

/** xmldom 的 Document 与浏览器 DOM 的 Document 类型不同，这里用解析器返回值收窄。 */
type XmlDocument = ReturnType<DOMParser['parseFromString']>;
type XmlElement = NonNullable<XmlDocument['documentElement']>;

/** 标题最长保留的字符数。 */
const MAX_TITLE_LENGTH = 120;

interface ManifestItem {
  id: string;
  href: string;
  mediaType: string;
  properties: string[];
}

/** 解析后的 EPUB，按资源缓存时由调用方负责释放。 */
export class EpubArchive {
  private constructor(
    private readonly zip: JSZip,
    private readonly sections: EpubSectionMeta[],
    private readonly toc: EpubTocItem[]
  ) {}

  /** 打开一份 EPUB；ZIP 损坏或缺少 container/OPF 时抛错。 */
  static async open(filePath: string): Promise<EpubArchive> {
    const buffer = await fs.promises.readFile(filePath);
    const zip = await JSZip.loadAsync(buffer);
    const opfPath = await readOpfPath(zip);
    const opf = await readZipText(zip, opfPath);
    if (!opf) throw new Error('EPUB 缺少 OPF 文件');

    const opfDoc = parseXml(opf);
    if (!opfDoc) throw new Error('OPF 无法解析');

    const manifest = readManifest(opfDoc, opfPath);
    const spine = readSpine(opfDoc, manifest);
    if (spine.length === 0) throw new Error('EPUB 没有可阅读的 spine');

    const sections: EpubSectionMeta[] = [];
    const publicationTitle = readPublicationTitle(opfDoc);

    for (const [index, item] of spine.entries()) {
      const html = await readZipText(zip, item.href);
      sections.push({
        index,
        href: item.href,
        title: readSectionTitle(html, item.href, publicationTitle, index),
        sizeBytes: readZipSize(zip, item.href),
        charCount: countSectionChars(html),
        linear: item.linear,
      });
    }

    const toc = await readToc(zip, opfDoc, manifest, sections);
    return new EpubArchive(zip, sections, toc);
  }

  /** spine 阅读单元，按阅读顺序。 */
  getSections(): EpubSectionMeta[] {
    return this.sections;
  }

  /** 原书目录树；没有目录时为空数组。 */
  getToc(): EpubTocItem[] {
    return this.toc;
  }

  /** 按 section 下标读取整理后的纯文本。 */
  async readSectionText(index: number): Promise<string> {
    const section = this.sections[index];
    if (!section) throw new Error(`section 越界：${index}`);
    return readSectionText(this.zip, section.href);
  }

  /**
   * 按 section 下标读取解析后的文档根元素。
   *
   * 返回的 DOM 每次重新解析，节点位置只在本次调用内有效；
   * 需要节点锚点的调用方（例如切分）必须在同一份 DOM 上完成编码。
   *
   * @throws section 越界、缺少内容或 XHTML 无法解析
   */
  async readSectionDom(index: number): Promise<Node> {
    const section = this.sections[index];
    if (!section) throw new Error(`section 越界：${index}`);

    const html = await readZipText(this.zip, section.href);
    if (!html) throw new Error(`section 缺少内容：${section.href}`);

    const root = parseHtml(html)?.documentElement;
    if (!root) throw new Error(`section 无法解析：${section.href}`);

    // xmldom 的节点与 DOM 的 Node 结构一致，但类型来自两套声明，在边界上收窄一次
    return root as unknown as Node;
  }

  /** 释放 ZIP 数据；之后读取 section 会得到空内容。 */
  dispose(): void {
    // JSZip 没有显式 close；清空引用让 GC 回收。
    (this.zip as { files?: Record<string, unknown> }).files = {};
  }
}

/** 从 container.xml 取根 OPF 路径。 */
async function readOpfPath(zip: JSZip): Promise<string> {
  const container = await readZipText(zip, 'META-INF/container.xml');
  if (!container) throw new Error('EPUB 缺少 META-INF/container.xml');

  const doc = parseXml(container);
  if (!doc) throw new Error('container.xml 无法解析');

  const rootfile = firstElement(doc, 'rootfile');
  const fullPath = rootfile?.getAttribute('full-path')?.trim();
  if (!fullPath) throw new Error('container.xml 缺少 rootfile full-path');
  return normalizeZipPath(fullPath);
}

/** 读 OPF 的 manifest；href 统一解析成 ZIP 内路径。 */
function readManifest(doc: XmlDocument, opfPath: string): Map<string, ManifestItem> {
  const manifest = new Map<string, ManifestItem>();
  const manifestElement = firstElement(doc, 'manifest');
  if (!manifestElement) return manifest;

  for (const item of childElements(manifestElement, 'item')) {
    const id = item.getAttribute('id')?.trim();
    const href = item.getAttribute('href')?.trim();
    const mediaType = item.getAttribute('media-type')?.trim() ?? '';
    if (!id || !href || isExternalHref(href)) continue;

    manifest.set(id, {
      id,
      href: resolveHref(opfPath, href),
      mediaType,
      properties: (item.getAttribute('properties') ?? '').split(/\s+/).filter(Boolean),
    });
  }
  return manifest;
}

/** 读 OPF 的 spine；保持出版方给出的顺序。 */
function readSpine(
  doc: XmlDocument,
  manifest: Map<string, ManifestItem>
): Array<ManifestItem & { linear: boolean }> {
  const spineElement = firstElement(doc, 'spine');
  if (!spineElement) return [];

  const result: Array<ManifestItem & { linear: boolean }> = [];
  for (const itemref of childElements(spineElement, 'itemref')) {
    const idref = itemref.getAttribute('idref')?.trim();
    if (!idref) continue;
    const item = manifest.get(idref);
    if (!item) continue;
    result.push({
      ...item,
      linear: itemref.getAttribute('linear') !== 'no',
    });
  }
  return result;
}

/** 标题、作者等都在 metadata；这里只取出版标题，用于过滤与出版标题相同的章节标题。 */
function readPublicationTitle(doc: XmlDocument): string {
  const metadata = firstElement(doc, 'metadata');
  if (!metadata) return '';
  for (const element of allElements(metadata)) {
    if (localName(element) === 'title') {
      return normalizeText(element.textContent);
    }
  }
  return '';
}

/** 读 EPUB3 NAV；没有 nav 时退回 NCX。 */
async function readToc(
  zip: JSZip,
  opfDoc: XmlDocument,
  manifest: Map<string, ManifestItem>,
  sections: EpubSectionMeta[]
): Promise<EpubTocItem[]> {
  const navItem = Array.from(manifest.values()).find(item => item.properties.includes('nav'));
  if (navItem) {
    const navText = await readZipText(zip, navItem.href);
    if (navText) {
      const navDoc = parseXml(navText);
      const items = navDoc ? parseNavToc(navDoc, navItem.href) : [];
      if (items.length > 0) return attachSectionIndexes(items, sections);
    }
  }

  const ncxItem = findNcxItem(opfDoc, manifest);
  if (!ncxItem) return [];

  const ncxText = await readZipText(zip, ncxItem.href);
  if (!ncxText) return [];
  const ncxDoc = parseXml(ncxText);
  if (!ncxDoc) return [];
  return attachSectionIndexes(parseNcxToc(ncxDoc, ncxItem.href), sections);
}

/** NCX 可能由 spine 的 toc 属性指定，也可能直接出现在 manifest 里。 */
function findNcxItem(
  opfDoc: XmlDocument,
  manifest: Map<string, ManifestItem>
): ManifestItem | undefined {
  const spine = firstElement(opfDoc, 'spine');
  const tocId = spine?.getAttribute('toc')?.trim();
  if (tocId) {
    const item = manifest.get(tocId);
    if (item) return item;
  }
  return Array.from(manifest.values()).find(item => item.mediaType === 'application/x-dtbncx+xml');
}

/** EPUB3 NAV：`<nav epub:type="toc"><ol><li><a>…`。 */
function parseNavToc(doc: XmlDocument, navPath: string): EpubTocItem[] {
  const navElements = allElements(doc).filter(element => localName(element) === 'nav');
  const tocNav =
    navElements.find(element => {
      const type = element.getAttribute('epub:type') ?? '';
      return type.split(/\s+/).includes('toc') || element.getAttribute('role') === 'doc-toc';
    }) ?? navElements[0];
  if (!tocNav) return [];

  const list = firstChildElement(tocNav, 'ol') ?? firstChildElement(tocNav, 'ul');
  if (!list) return [];
  return parseNavList(list, navPath);
}

/** 递归解析 NAV 的 ol/li；li 内可能先有标题再有嵌套列表。 */
function parseNavList(
  list: XmlElement,
  navPath: string,
  level = 0,
  nextId = { value: 0 }
): EpubTocItem[] {
  const items: EpubTocItem[] = [];

  for (const li of childElements(list, 'li')) {
    const link = firstChildElement(li, 'a') ?? firstChildElement(li, 'span');
    const title = normalizeText(link?.textContent ?? '');
    const rawHref = link?.getAttribute('href')?.trim() ?? '';
    const href = rawHref && !isExternalHref(rawHref) ? resolveHref(navPath, rawHref) : '';
    const nestedList = firstChildElement(li, 'ol') ?? firstChildElement(li, 'ul');
    const subitems = nestedList ? parseNavList(nestedList, navPath, level + 1, nextId) : [];

    if (!title && subitems.length === 0) continue;
    const item: EpubTocItem = {
      id: String(nextId.value++),
      title: title || '未命名',
      level,
    };
    if (href) item.href = href;
    if (subitems.length > 0) item.subitems = subitems;
    items.push(item);
  }
  return items;
}

/** EPUB2 NCX：`<navMap><navPoint>…`。 */
function parseNcxToc(doc: XmlDocument, ncxPath: string): EpubTocItem[] {
  const navMap = firstElement(doc, 'navMap');
  if (!navMap) return [];
  let id = 0;

  const parsePoints = (parent: XmlElement, level: number): EpubTocItem[] => {
    const items: EpubTocItem[] = [];
    for (const point of childElements(parent, 'navPoint')) {
      const label = firstElement(point, 'navLabel');
      const title = normalizeText(firstElement(label ?? point, 'text')?.textContent ?? '');
      const content = firstElement(point, 'content');
      const rawSrc = content?.getAttribute('src')?.trim() ?? '';
      const href = rawSrc && !isExternalHref(rawSrc) ? resolveHref(ncxPath, rawSrc) : '';
      const children = parsePoints(point, level + 1);

      if (!title && children.length === 0) continue;
      const item: EpubTocItem = {
        id: String(id++),
        title: title || '未命名',
        level,
      };
      if (href) item.href = href;
      if (children.length > 0) item.subitems = children;
      items.push(item);
    }
    return items;
  };

  return parsePoints(navMap, 0);
}

/** 把目录项挂到 spine 下标；匹配不到就保留原样。 */
function attachSectionIndexes(items: EpubTocItem[], sections: EpubSectionMeta[]): EpubTocItem[] {
  const indexByHref = new Map(
    sections.map(section => [stripFragment(section.href), section.index])
  );

  const walk = (nodes: EpubTocItem[]): void => {
    for (const node of nodes) {
      if (node.href) {
        const index = indexByHref.get(stripFragment(node.href));
        if (index !== undefined) node.sectionIndex = index;
      }
      if (node.subitems) walk(node.subitems);
    }
  };
  walk(items);
  return items;
}

/** 读一节正文，生成统一的纯文本。 */
async function readSectionText(zip: JSZip, href: string): Promise<string> {
  const html = await readZipText(zip, href);
  if (!html) return '';

  const doc = parseHtml(html);
  if (!doc) return cleanText(stripTags(html));
  return cleanText(collectPlainText(doc.documentElement as unknown as Node));
}

/** 正文纯文本字数：去标签、去空白后按码点计数，标点计入字数。 */
function countSectionChars(html: string | null): number {
  if (!html) return 0;
  const doc = parseHtml(html);
  const text = doc ? collectPlainText(doc.documentElement as unknown as Node) : stripTags(html);
  return Array.from(cleanText(text).replace(/\s+/gu, '')).length;
}

/** 取一节标题：第一个标题、title、文件名、第 N 节依次回退。 */
function readSectionTitle(
  html: string | null,
  href: string,
  publicationTitle: string,
  index: number
): string {
  if (html) {
    const doc = parseHtml(html);
    if (doc) {
      for (const tag of ['h1', 'h2', 'h3', 'h4', 'h5', 'h6']) {
        const heading = firstElement(doc, tag);
        const text = normalizeText(heading?.textContent ?? '');
        if (text) return text;
      }

      const docTitle = normalizeText(firstElement(doc, 'title')?.textContent ?? '');
      if (docTitle && docTitle !== publicationTitle) return docTitle;
    } else {
      const match = /<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/i.exec(html);
      const text = normalizeText(stripTags(match?.[1] ?? ''));
      if (text) return text;
    }
  }

  const fileName = path.posix.basename(stripFragment(href));
  const stem = fileName.replace(/\.[^.]+$/, '');
  return normalizeText(stem) || `第 ${index + 1} 节`;
}

/** ZIP 路径解析：相对路径按 base 所在的目录展开。 */
function resolveHref(basePath: string, href: string): string {
  const [filePart, fragment] = splitFragment(href.trim());
  let decoded = filePart;
  try {
    decoded = decodeURIComponent(filePart);
  } catch {
    // 保留原字符串；有些 EPUB 的 href 本身不是合法 URI。
  }

  const baseDir = path.posix.dirname(basePath);
  const resolved = normalizeZipPath(decoded ? path.posix.join(baseDir, decoded) : basePath);
  return fragment ? `${resolved}#${fragment}` : resolved;
}

/** ZIP 路径归一化；去掉开头的 `/` 和 `./`。 */
function normalizeZipPath(value: string): string {
  return path.posix
    .normalize(value.replace(/^\/+/, ''))
    .replace(/^\.\/+/, '')
    .replace(/^\/+/, '');
}

function splitFragment(value: string): [string, string] {
  const index = value.indexOf('#');
  return index === -1 ? [value, ''] : [value.slice(0, index), value.slice(index + 1)];
}

function stripFragment(value: string): string {
  return value.split('#')[0];
}

function isExternalHref(value: string): boolean {
  return /^[a-z][a-z0-9+.-]*:/i.test(value) || value.startsWith('//');
}

/** 读 ZIP 文本；路径先做解码/归一化，找不到时返回 null。 */
async function readZipText(zip: JSZip, filePath: string): Promise<string | null> {
  const entry = findZipEntry(zip, filePath);
  if (!entry || entry.dir) return null;
  return entry.async('text');
}

/** 读 ZIP 条目未压缩大小；未知时返回 null。 */
function readZipSize(zip: JSZip, filePath: string): number | null {
  const entry = findZipEntry(zip, filePath);
  if (!entry) return null;
  const data = entry as { _data?: { uncompressedSize?: number } };
  return typeof data._data?.uncompressedSize === 'number' ? data._data.uncompressedSize : null;
}

function findZipEntry(zip: JSZip, filePath: string): JSZip.JSZipObject | null {
  const candidates = new Set<string>([filePath, normalizeZipPath(filePath)]);
  for (const candidate of candidates) {
    const entry = zip.file(candidate);
    if (entry) return entry;
  }
  return null;
}

/** 解析 XML；失败时返回 null。 */
function parseXml(value: string): XmlDocument | null {
  try {
    const doc = domParser.parseFromString(value, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length > 0) return null;
    return doc;
  } catch {
    return null;
  }
}

/** 解析 XHTML/HTML；坏文档返回 null，由调用方回退到正则。 */
function parseHtml(value: string): XmlDocument | null {
  try {
    return domParser.parseFromString(value, 'text/html');
  } catch {
    return null;
  }
}

/** 所有元素，按文档顺序。 */
function allElements(root: XmlDocument | XmlElement): XmlElement[] {
  return Array.from(root.getElementsByTagName('*'));
}

/** 第一个指定本地名的元素。 */
function firstElement(root: XmlDocument | XmlElement, name: string): XmlElement | null {
  for (const element of allElements(root)) {
    if (localName(element) === name) return element;
  }
  return null;
}

/** 直接子元素里指定本地名的元素。 */
function childElements(root: XmlElement, name: string): XmlElement[] {
  const result: XmlElement[] = [];
  for (const child of Array.from(root.childNodes)) {
    if (child.nodeType !== 1) continue;
    const element = child as XmlElement;
    if (localName(element) === name) result.push(element);
  }
  return result;
}

function firstChildElement(root: XmlElement, name: string): XmlElement | null {
  return childElements(root, name)[0] ?? null;
}

/** xmldom 对带前缀的节点保留 nodeName；统一按本地名比较。 */
function localName(element: XmlElement): string {
  return element.localName || element.nodeName.split(':').pop() || element.nodeName;
}

/** 空白归一化并限制长度。 */
function normalizeText(value: string | null | undefined): string {
  const text = (value ?? '').replace(/\s+/g, ' ').trim();
  return text.length > MAX_TITLE_LENGTH ? text.slice(0, MAX_TITLE_LENGTH) : text;
}

/** 正文清洗：保留段落换行，压掉多余空白。 */
function cleanText(value: string): string {
  return value
    .replace(/\r/g, '')
    .replace(/[ \t\f\v\u00a0]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** 兜底去标签，处理解析失败的 XHTML。 */
function stripTags(value: string): string {
  return value
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}
