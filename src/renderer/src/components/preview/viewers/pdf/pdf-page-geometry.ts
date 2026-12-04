/**
 * PDF 滚动布局的坐标系统。
 *
 * 页面位置、命中测试、跳页、缩放锚点必须是同一套换算。之前这些算式散在组件里六份，
 * 跳页那份自己重推了一遍、少算了顶部留白，于是「跳到 200 显示 199」。这里把正运算与
 * 逆运算成对放在一起，布局的 top 也直接取自 topOf()——DOM 与算术不可能再各说各话。
 *
 * 要改留白或页间距，只动下面两个常量。
 */

/** 内容与滚动区上下边缘的留白。 */
const PAGE_PAD = 16;
/** 页与页之间的间距。 */
const PAGE_GAP = 16;
/**
 * 页顶精确对齐视口顶部时，offset 恰好落在整数边界上，浮点误差会让 floor 掉到前一页；
 * 1px 容差把它吃掉。
 */
const BOUNDARY_EPSILON = 1;

/** 视口中心落在哪一页、页内什么位置（0–1）。 */
export interface PdfPageAnchor {
  page: number;
  ratio: number;
}

/**
 * 一份文档在某个倍率下的滚动坐标系统。
 *
 * 所有方法都接受并返回「滚动内容坐标系」的 y：0 是内容最顶端（含留白），
 * 与 scrollTop 同一原点，因此 topOf() 的结果既是 DOM 的定位值，也是跳页要设的 scrollTop。
 */
export interface PdfPageGeometry {
  /** 单页内容高度（不含页间距）。 */
  readonly pageHeight: number;
  /** 内容区上下留白。 */
  readonly pad: number;
  /** 页间距。 */
  readonly gap: number;
  /** 单页占位高度 = pageHeight + gap。 */
  readonly slot: number;
  /** 滚动内容总高度。 */
  readonly contentHeight: number;
  /** 第 page 页页顶的 y；也是「让这页页顶对齐视口顶部」时要设的 scrollTop。 */
  topOf(page: number): number;
  /** topOf 的逆：内容坐标 → 页码。 */
  pageAt(offset: number): number;
  /** 视口里占得最多的那一页。 */
  focusAt(scrollTop: number, viewportHeight: number): number;
  /** 视口中心对应的页与页内比例；内容不足一屏时返回 null。 */
  anchorAt(scrollTop: number, viewportHeight: number): PdfPageAnchor | null;
  /** anchorAt 的逆：缩放后用它把同一位置还原到视口中心。 */
  scrollTopForAnchor(anchor: PdfPageAnchor, viewportHeight: number): number;
}

/**
 * 建一份坐标系统。
 *
 * @param pageHeight 单页高度（不含页间距），即 baseSize.height * scale
 * @param pageCount 总页数，至少为 1
 */
export function createPdfPageGeometry(pageHeight: number, pageCount: number): PdfPageGeometry {
  const slot = pageHeight + PAGE_GAP;
  const contentHeight = pageCount * slot - PAGE_GAP + PAGE_PAD * 2;

  const clampPage = (page: number): number => Math.min(pageCount, Math.max(1, Math.trunc(page)));

  /** 第 page 页页顶的 y。 */
  const topOf = (page: number): number => PAGE_PAD + (clampPage(page) - 1) * slot;

  /** 内容坐标 → 页码；与 topOf 互逆。 */
  const pageAt = (offset: number): number => {
    const index = Math.floor((offset - PAGE_PAD + BOUNDARY_EPSILON) / slot) + 1;
    return Math.min(pageCount, Math.max(1, index));
  };

  const focusAt = (scrollTop: number, viewportHeight: number): number => {
    const first = pageAt(scrollTop);
    const last = pageAt(scrollTop + viewportHeight);
    let focused = first;
    let most = -1;
    for (let page = first; page <= last; page += 1) {
      const slotTop = PAGE_PAD + (page - 1) * slot;
      const visible =
        Math.min(slotTop + slot, scrollTop + viewportHeight) - Math.max(slotTop, scrollTop);
      if (visible > most) {
        most = visible;
        focused = page;
      }
    }
    return focused;
  };

  const anchorAt = (scrollTop: number, viewportHeight: number): PdfPageAnchor | null => {
    if (slot <= 0) return null;
    const content = Math.max(0, scrollTop + viewportHeight / 2 - PAGE_PAD);
    const index = Math.floor(content / slot);
    return {
      page: clampPage(index + 1),
      ratio: (content - index * slot) / slot,
    };
  };

  const scrollTopForAnchor = (anchor: PdfPageAnchor, viewportHeight: number): number =>
    Math.max(0, topOf(anchor.page) + anchor.ratio * slot - viewportHeight / 2);

  return {
    pageHeight,
    pad: PAGE_PAD,
    gap: PAGE_GAP,
    slot,
    contentHeight,
    topOf,
    pageAt,
    focusAt,
    anchorAt,
    scrollTopForAnchor,
  };
}
