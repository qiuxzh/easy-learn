function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** 章节权重；0 字或非法值按 1 计，保证每一章都能被进度条定位。 */
function weightAt(weights: readonly number[], index: number): number {
  const weight = weights[index] ?? 0;
  return Number.isFinite(weight) && weight > 0 ? weight : 1;
}

/**
 * 滚动模式下当前章节读完的比例。
 *
 * 内容不足一屏时没有可滚动距离，按本章已读完处理，与翻页模式只有一页时满格一致。
 */
export function getEpubScrollProgress(
  scrollTop: number,
  scrollHeight: number,
  viewportHeight: number
): number {
  const scrollable = scrollHeight - viewportHeight;
  if (scrollable <= 1) return 1;
  return clamp(scrollTop / scrollable, 0, 1);
}

/**
 * 整本书的阅读进度比例。
 *
 * @param chapterIndex 当前章节下标，从 0 开始
 * @param chapterWeights 各章节权重（通常为章节字数）
 * @param chapterFraction 当前章节已完成的比例（0–1）
 * @returns 整书进度（0–1）
 */
export function getEpubBookProgress(
  chapterIndex: number,
  chapterWeights: readonly number[],
  chapterFraction: number
): number {
  if (chapterWeights.length === 0) return 0;
  const index = clamp(Math.trunc(chapterIndex), 0, chapterWeights.length - 1);
  let total = 0;
  let before = 0;
  let current = 0;
  for (let cursor = 0; cursor < chapterWeights.length; cursor += 1) {
    const weight = weightAt(chapterWeights, cursor);
    total += weight;
    if (cursor < index) before += weight;
    else if (cursor === index) current = weight;
  }
  const fraction = clamp(chapterFraction, 0, 1);
  return clamp((before + current * fraction) / total, 0, 1);
}

/** 整本书的阅读进度百分比；入参与 {@link getEpubBookProgress} 相同。 */
export function getEpubBookPercentage(
  chapterIndex: number,
  chapterWeights: readonly number[],
  chapterFraction: number
): number {
  return Math.round(getEpubBookProgress(chapterIndex, chapterWeights, chapterFraction) * 100);
}

/** 拖动进度条得到整书比例后，换算出要落到的章节与章节内位置。 */
export interface EpubSeekTarget {
  chapterIndex: number;
  chapterFraction: number;
}

/**
 * 整书比例 → 章节与章节内比例，章节按其权重（通常为字数）占位。
 *
 * @param progress 整书阅读比例（0–1）
 * @param chapterWeights 各章节权重（通常为章节字数）
 * @returns 目标章节与章内比例；没有章节时返回 null
 */
export function resolveEpubSeekTarget(
  progress: number,
  chapterWeights: readonly number[]
): EpubSeekTarget | null {
  if (chapterWeights.length === 0) return null;
  let total = 0;
  for (let cursor = 0; cursor < chapterWeights.length; cursor += 1) {
    total += weightAt(chapterWeights, cursor);
  }

  const bounded = clamp(progress, 0, 1);
  let remaining = bounded * total;
  for (let cursor = 0; cursor < chapterWeights.length; cursor += 1) {
    const weight = weightAt(chapterWeights, cursor);
    if (remaining < weight || cursor === chapterWeights.length - 1) {
      return {
        chapterIndex: cursor,
        chapterFraction: clamp(remaining / weight, 0, 1),
      };
    }
    remaining -= weight;
  }
  return null;
}

/**
 * 章内比例 → 翻页模式要落到的页下标。
 *
 * 翻页模式的进度按「已到第几页 / 总页数」计算，用四舍五入反推才能落回最近的页。
 */
export function getEpubPageIndex(chapterFraction: number, pageCount: number): number {
  if (pageCount <= 0) return 0;
  const nearest = Math.round(clamp(chapterFraction, 0, 1) * pageCount) - 1;
  return clamp(nearest, 0, pageCount - 1);
}
