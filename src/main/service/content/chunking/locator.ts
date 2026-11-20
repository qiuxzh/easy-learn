import type { AnchorPoint, SegmentInfo } from './types';

/**
 * 定位串的 scheme 前缀。
 *
 * 定位串自带前缀，消费方按前缀分派跳转实现，因此不需要额外的类型字段，
 * resource_chunk 表也不必为「这是哪一种定位」新增列。
 */
export const LocatorScheme = {
  /** PDF 页级定位：冒号后是页号（从 1 开始），渲染层应跳到该页 */
  pdf: 'pdf:',
  /** EPUB 字符级定位：`<section 下标>:<节点下标路径>@<文本节点内偏移>` */
  epubText: 'epubtxt:',
  /** EPUB 章节级定位：冒号后是 section 下标，用于取不到字符位置时兜底 */
  epubSection: 'epubsec:',
} as const;

/**
 * 定位编解码器：锚点（内存活对象）与定位串（持久化字符串）互转的唯一真相源。
 *
 * 锚点依赖文档源本次加载出来的文档，切分循环一结束即失效，
 * 因此 encode 必须在切分循环内调用。
 */
export interface LocatorCodec<TSegment extends SegmentInfo, TAnchor extends AnchorPoint> {
  /** 锚点 → 持久化定位串；编码不出时返回 null */
  encode(segment: TSegment, anchor: TAnchor): string | null;
}
