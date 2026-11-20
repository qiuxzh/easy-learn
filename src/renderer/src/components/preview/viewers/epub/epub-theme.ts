/**
 * EPUB 正文的排版覆盖。
 *
 * 文档内的 CSS 颜色、字号、行高、阅读宽度都以这里为准；图片与内嵌 SVG 不参与文字色覆盖。
 * 生成结果注入到每个 section 的 iframe，不能依赖父文档的 CSS 变量。
 */

export type EpubFontSize = 'small' | 'standard' | 'large';
export type EpubLineHeight = 'compact' | 'standard' | 'loose';
export type EpubReadingWidth = 'narrow' | 'standard' | 'wide';

/** Aa 弹层维护的排版状态；持久化到 localStorage，切 Tab/重开后保留。 */
export interface EpubTypography {
  fontSize: EpubFontSize;
  lineHeight: EpubLineHeight;
  readingWidth: EpubReadingWidth;
}

/** 默认排版与弹层选项共用同一份定义，避免两处值漂移。 */
export const DEFAULT_EPUB_TYPOGRAPHY: EpubTypography = {
  fontSize: 'standard',
  lineHeight: 'standard',
  readingWidth: 'standard',
};

export const EPUB_FONT_SIZE_OPTIONS = [
  { value: 'small', label: '小' },
  { value: 'standard', label: '标准' },
  { value: 'large', label: '大' },
] as const satisfies ReadonlyArray<{ value: EpubFontSize; label: string }>;

export const EPUB_LINE_HEIGHT_OPTIONS = [
  { value: 'compact', label: '紧凑' },
  { value: 'standard', label: '标准' },
  { value: 'loose', label: '宽松' },
] as const satisfies ReadonlyArray<{ value: EpubLineHeight; label: string }>;

export const EPUB_READING_WIDTH_OPTIONS = [
  { value: 'narrow', label: '窄' },
  { value: 'standard', label: '标准' },
  { value: 'wide', label: '宽' },
] as const satisfies ReadonlyArray<{ value: EpubReadingWidth; label: string }>;

const EPUB_TYPOGRAPHY_STORAGE_KEY = 'epub-reader-typography';

/** 读取 Aa 设置；损坏或旧值回退默认，避免一个坏 JSON 永久卡住阅读器。 */
export function readStoredEpubTypography(): EpubTypography {
  try {
    const raw = localStorage.getItem(EPUB_TYPOGRAPHY_STORAGE_KEY);
    if (!raw) return DEFAULT_EPUB_TYPOGRAPHY;
    const parsed = JSON.parse(raw) as Partial<EpubTypography> | null;
    if (
      parsed &&
      EPUB_FONT_SIZE_OPTIONS.some(option => option.value === parsed.fontSize) &&
      EPUB_LINE_HEIGHT_OPTIONS.some(option => option.value === parsed.lineHeight) &&
      EPUB_READING_WIDTH_OPTIONS.some(option => option.value === parsed.readingWidth)
    ) {
      return parsed as EpubTypography;
    }
  } catch {
    // 忽略损坏的本地值，使用默认排版。
  }
  return DEFAULT_EPUB_TYPOGRAPHY;
}

export function storeEpubTypography(typography: EpubTypography): void {
  try {
    localStorage.setItem(EPUB_TYPOGRAPHY_STORAGE_KEY, JSON.stringify(typography));
  } catch {
    // localStorage 不可用时只影响持久化，不影响当前阅读。
  }
}

const FONT_SIZE_PX: Record<EpubFontSize, number> = {
  small: 15,
  standard: 17,
  large: 20,
};

/** Aa 阅读宽度的正文宽度；不再用于 body padding。 */
export const EPUB_READING_MAX_WIDTH_PX = 800;

const LINE_HEIGHT_VALUE: Record<EpubLineHeight, number> = {
  compact: 1.6,
  standard: 1.85,
  loose: 2.1,
};

/** 阅读宽度越窄，正文两侧留白越大。 */
const READING_WIDTH_PADDING_PX: Record<EpubReadingWidth, number> = {
  narrow: 80,
  standard: 52,
  wide: 28,
};

interface ThemeColors {
  background: string;
  foreground: string;
  primary: string;
}

/** 当前排版档位对应的实际像素与颜色。 */
export interface EpubThemeValues extends ThemeColors {
  fontSizePx: number;
  lineHeight: number;
}

export function getEpubPageWidth(typography: EpubTypography): number {
  return EPUB_READING_MAX_WIDTH_PX - READING_WIDTH_PADDING_PX[typography.readingWidth] * 2;
}

/** 把档位换算成像素和实际颜色；必须在渲染进程调用，颜色取自当前 shadcn 主题。 */
export function getEpubThemeValues(typography: EpubTypography): EpubThemeValues {
  return {
    ...readThemeColors(),
    fontSizePx: FONT_SIZE_PX[typography.fontSize],
    lineHeight: LINE_HEIGHT_VALUE[typography.lineHeight],
  };
}

/** 从 shadcn 主题变量取实际颜色；回退值只防样式变量尚未挂载的瞬间。 */
function readThemeColors(): ThemeColors {
  const style = getComputedStyle(document.documentElement);
  const read = (name: string, fallback: string): string => {
    const value = style.getPropertyValue(name).trim();
    return value || fallback;
  };

  return {
    background: read('--background', 'rgb(255 255 255)'),
    foreground: read('--foreground', 'rgb(15 17 21)'),
    primary: read('--primary', 'rgb(15 17 21)'),
  };
}
