import { describe, expect, it } from 'vitest';
import {
  getEpubBookPercentage,
  getEpubBookProgress,
  getEpubPageIndex,
  getEpubScrollProgress,
  resolveEpubSeekTarget,
} from '../epub-progress';

const EQUAL_TEN = Array.from({ length: 10 }, () => 1);

describe('getEpubBookProgress', () => {
  it('整书开头是 0，最后一章读完是 1', () => {
    expect(getEpubBookProgress(0, EQUAL_TEN, 0)).toBe(0);
    expect(getEpubBookProgress(9, EQUAL_TEN, 1)).toBe(1);
  });

  it('章节权重按字数分配整书占比', () => {
    expect(getEpubBookProgress(1, [100, 300], 0)).toBeCloseTo(0.25);
    expect(getEpubBookProgress(1, [100, 300], 0.5)).toBeCloseTo(0.625);
  });

  it('跨章边界连续：上一章末尾与下一章开头相同', () => {
    const weights = [100, 50, 250, 100];
    for (let chapter = 0; chapter < weights.length - 1; chapter += 1) {
      expect(getEpubBookProgress(chapter, weights, 1)).toBeCloseTo(
        getEpubBookProgress(chapter + 1, weights, 0)
      );
    }
  });

  it('0 字或非法权重按 1 计，全书都没有字数时退化为等权', () => {
    expect(getEpubBookProgress(0, [0, 100], 1)).toBeCloseTo(1 / 101);
    expect(getEpubBookProgress(0, [0, 0], 0.5)).toBeCloseTo(0.25);
    expect(getEpubBookProgress(0, [Number.NaN, 100], 0)).toBe(0);
  });

  it('没有章节或比例越界时仍有界', () => {
    expect(getEpubBookProgress(0, [], 0.5)).toBe(0);
    expect(getEpubBookProgress(0, [1, 1], -1)).toBe(0);
    expect(getEpubBookProgress(1, [1, 1], 2)).toBe(1);
  });
});

describe('getEpubBookPercentage', () => {
  it('条目等权时与原按章数等分结果一致', () => {
    expect(getEpubBookPercentage(0, [1, 1, 1, 1], 0.5)).toBe(13);
    expect(getEpubBookPercentage(2, [1, 1, 1, 1], 0.25)).toBe(56);
  });

  it('字数多的章节占更大百分比', () => {
    expect(getEpubBookPercentage(1, [100, 300], 0.5)).toBe(63);
    expect(getEpubBookPercentage(0, [100, 300], 1)).toBe(25);
  });

  it('章节为空或比例越界时仍有界', () => {
    expect(getEpubBookPercentage(0, [], 0.5)).toBe(0);
    expect(getEpubBookPercentage(0, [1, 1], -1)).toBe(0);
    expect(getEpubBookPercentage(1, [1, 1], 2)).toBe(100);
  });
});

describe('getEpubScrollProgress', () => {
  it('顶部为 0，底部为 1，中间按滚动距离推进', () => {
    expect(getEpubScrollProgress(0, 2000, 500)).toBe(0);
    expect(getEpubScrollProgress(750, 2000, 500)).toBe(0.5);
    expect(getEpubScrollProgress(1500, 2000, 500)).toBe(1);
  });

  it('不足一屏时按本章读完处理', () => {
    expect(getEpubScrollProgress(0, 500, 500)).toBe(1);
    expect(getEpubScrollProgress(0, 400, 500)).toBe(1);
  });
});

describe('resolveEpubSeekTarget', () => {
  it('整书起点与终点落在首尾章节', () => {
    expect(resolveEpubSeekTarget(0, [1, 1, 1, 1])).toEqual({
      chapterIndex: 0,
      chapterFraction: 0,
    });
    expect(resolveEpubSeekTarget(1, [1, 1, 1, 1])).toEqual({
      chapterIndex: 3,
      chapterFraction: 1,
    });
  });

  it('等权章节按章数等分', () => {
    const target = resolveEpubSeekTarget(0.3, [1, 1, 1, 1]);
    expect(target?.chapterIndex).toBe(1);
    expect(target?.chapterFraction).toBeCloseTo(0.2);
    expect(resolveEpubSeekTarget(0.5, [1, 1, 1, 1])).toEqual({
      chapterIndex: 2,
      chapterFraction: 0,
    });
  });

  it('按字数权重换算章节位置，并能在章内还原', () => {
    expect(resolveEpubSeekTarget(0.25, [100, 300])).toEqual({
      chapterIndex: 1,
      chapterFraction: 0,
    });
    const target = resolveEpubSeekTarget(0.3, [100, 300]);
    expect(target?.chapterIndex).toBe(1);
    expect(target?.chapterFraction).toBeCloseTo(20 / 300);

    const progress = getEpubBookProgress(1, [100, 300], 0.25);
    const roundTrip = resolveEpubSeekTarget(progress, [100, 300]);
    expect(roundTrip?.chapterIndex).toBe(1);
    expect(roundTrip?.chapterFraction).toBeCloseTo(0.25);
  });

  it('全书都没有字数时退化为等权', () => {
    expect(resolveEpubSeekTarget(0.5, [0, 0])).toEqual({
      chapterIndex: 1,
      chapterFraction: 0,
    });
  });

  it('没有章节或比例越界时返回可用结果', () => {
    expect(resolveEpubSeekTarget(0.5, [])).toBeNull();
    expect(resolveEpubSeekTarget(-1, [1, 1, 1, 1])).toEqual({
      chapterIndex: 0,
      chapterFraction: 0,
    });
    expect(resolveEpubSeekTarget(2, [1, 1, 1, 1])).toEqual({
      chapterIndex: 3,
      chapterFraction: 1,
    });
  });
});

describe('getEpubPageIndex', () => {
  it('能还原产生该进度的页下标', () => {
    for (const pageCount of [1, 5, 12]) {
      for (let page = 0; page < pageCount; page += 1) {
        expect(getEpubPageIndex((page + 1) / pageCount, pageCount)).toBe(page);
      }
    }
  });

  it('起点、终点和越界比例都夹在有效页内', () => {
    expect(getEpubPageIndex(0, 5)).toBe(0);
    expect(getEpubPageIndex(1, 5)).toBe(4);
    expect(getEpubPageIndex(-1, 5)).toBe(0);
    expect(getEpubPageIndex(2, 5)).toBe(4);
  });
});
