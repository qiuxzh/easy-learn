/**
 * PDF 滚动几何。
 *
 * 页面位置、命中测试、跳页、缩放锚点共用同一套坐标，任何一处自己重推都会错位。这里钉住「正运算与逆运算互为反函数」这一条，
 * 改留白或页间距时只要这条还成立，跳页就不会再错页。
 */
import { describe, expect, it } from 'vitest';
import { createPdfPageGeometry } from '../pdf-page-geometry';

const PAGE_HEIGHT = 842 * 1.05;
const PAGE_COUNT = 386;
const geometry = createPdfPageGeometry(PAGE_HEIGHT, PAGE_COUNT);

describe('createPdfPageGeometry', () => {
  it('pageAt 是 topOf 的逆：每一页的页顶都判给自己', () => {
    for (let page = 1; page <= PAGE_COUNT; page += 1) {
      expect(geometry.pageAt(geometry.topOf(page))).toBe(page);
    }
  });

  it('页顶往下偏几像素仍属于同一页，往上偏才回到上一页', () => {
    for (const page of [1, 2, 199, 200, 385, 386]) {
      const top = geometry.topOf(page);
      expect(geometry.pageAt(top + 1)).toBe(page);
      expect(geometry.pageAt(top + 2)).toBe(page);
      if (page > 1) expect(geometry.pageAt(top - 2)).toBe(page - 1);
    }
  });

  it('锚点的正逆互换：缩放前后视口中心停在同一位置', () => {
    for (const viewportHeight of [700, 900, 1600]) {
      for (const page of [1, 2, 200, 386]) {
        const top = geometry.topOf(page);
        const anchor = geometry.anchorAt(top, viewportHeight);

        expect(anchor).not.toBeNull();
        expect(anchor?.page).toBe(page);
        expect(geometry.scrollTopForAnchor(anchor!, viewportHeight)).toBeCloseTo(top, 0);
      }
    }
  });

  it('跳页后焦点页就是目标页，视口比整页还高时也一样', () => {
    for (const viewportHeight of [700, 900, 1600]) {
      for (const page of [1, 2, 200, 386]) {
        expect(geometry.focusAt(geometry.topOf(page), viewportHeight)).toBe(page);
      }
    }
  });

  it('内容高度正好容下最后一页与底部留白', () => {
    expect(geometry.contentHeight).toBeCloseTo(
      geometry.topOf(PAGE_COUNT) + geometry.pageHeight + geometry.pad,
      6
    );
  });
});
