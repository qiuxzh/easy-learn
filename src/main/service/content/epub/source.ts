import { LocatorScheme } from '@main/service/content/chunking';
import type { AnchorPoint, DocumentSource, SegmentInfo } from '@main/service/content/chunking';
import type { EpubArchive } from './archive';
import { collectTextUnits, type DomAnchor } from './text';

/**
 * EPUB 的文档源：一个 spine section 是一个单元，定位精确到文本节点内的单个字符。
 *
 * 节点位置写成从 Document 起算的 childNodes 下标路径，同一份 xhtml 每次解析都得到
 * 同一个定位串；解析器或文档结构变了，旧定位串就不再成立。
 */
export interface EpubSegment extends SegmentInfo {
  /** spine 下标，与 EpubSectionMeta.index 一致 */
  index: number;
  /** 书内路径，便于排查定位串 */
  href: string;
}

/** xmldom 未暴露全局 Node 构造器，这里用 DOM 标准节点类型常量。 */
const DOCUMENT_NODE_TYPE = 9;

/** 文档节点在 parent.childNodes 里的下标；不属于该父节点时返回 -1。 */
function indexOfChild(parent: Node, child: Node): number {
  let index = 0;
  for (let current = parent.firstChild; current; current = current.nextSibling) {
    if (current === child) return index;
    index += 1;
  }
  return -1;
}

/** 从节点回溯到 Document，写出 childNodes 下标路径；回溯不出 Document 时返回 null。 */
function encodeNodePath(node: Node): string | null {
  const indices: number[] = [];
  let current: Node = node;

  for (;;) {
    const parent: Node | null = current.parentNode;
    if (!parent) return null;

    const index = indexOfChild(parent, current);
    if (index < 0) return null;
    indices.push(index);

    if (parent.nodeType === DOCUMENT_NODE_TYPE) return indices.reverse().join('.');
    current = parent;
  }
}

/** 校验切分器回传的锚点确实是本模块产出的 DOM 锚点。 */
function asDomAnchor(anchor: AnchorPoint): DomAnchor | null {
  if (typeof anchor !== 'object' || anchor === null) return null;

  const candidate = anchor as { node?: unknown; offset?: unknown };
  const node = candidate.node;
  if (typeof candidate.offset !== 'number') return null;
  if (typeof node !== 'object' || node === null) return null;
  if (typeof (node as Node).nodeType !== 'number') return null;

  return { node: node as Node, offset: candidate.offset };
}

/**
 * 为一份已打开的 EPUB 创建文档源。
 *
 * @param archive 已解析的 EPUB，文档源的存活期不超过它
 * @returns 以 spine 顺序切分的文档源；定位串形如 `epubtxt:3:0.1.2@17`
 */
export function createEpubSource(archive: EpubArchive): DocumentSource<EpubSegment> {
  const segments: EpubSegment[] = archive.getSections().map(section => ({
    index: section.index,
    id: section.href,
    href: section.href,
    fallbackLocator: `${LocatorScheme.epubSection}${section.index}`,
  }));

  return {
    listSegments: async () => segments,

    loadTextUnits: async segment => {
      const root = await archive.readSectionDom(segment.index);
      return collectTextUnits(root);
    },

    encodeLocator: (segment, anchor) => {
      const position = asDomAnchor(anchor);
      if (!position) return null;

      const nodePath = encodeNodePath(position.node);
      if (!nodePath) return null;
      return `${LocatorScheme.epubText}${segment.index}:${nodePath}@${position.offset}`;
    },
  };
}
