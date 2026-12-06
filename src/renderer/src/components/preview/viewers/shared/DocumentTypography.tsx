import type { ReactElement } from 'react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { SegmentedToggle } from '@/components/ui/segmented-toggle';

/** 正文字号；只提供三档，避免工具栏出现连续滑块。 */
export type DocumentFontSize = 14 | 16 | 18;

/** 正文纸张宽度；三档拉开，宽度仍跟随可用空间收缩。 */
export type DocumentReadingWidth = 720 | 800 | 900;

interface DocumentTypographyProps {
  fontSize: DocumentFontSize;
  onFontSizeChange: (value: DocumentFontSize) => void;
  readingWidth: DocumentReadingWidth;
  onReadingWidthChange: (value: DocumentReadingWidth) => void;
}

const FONT_SIZE_OPTIONS = [
  { value: '14', label: '14' },
  { value: '16', label: '16' },
  { value: '18', label: '18' },
];

const READING_WIDTH_OPTIONS = [
  { value: '720', label: '720' },
  { value: '800', label: '800' },
  { value: '900', label: '900' },
];

/** 分段控件的值来自字符串，这里收敛回数字联合，避免把任意字符串带进样式。 */
function parseFontSize(value: string): DocumentFontSize {
  if (value === '14') return 14;
  if (value === '18') return 18;
  return 16;
}

function parseReadingWidth(value: string): DocumentReadingWidth {
  if (value === '720') return 720;
  if (value === '900') return 900;
  return 800;
}

/**
 * 文档阅读器共用的 Aa 弹层：字号与阅读宽度。
 *
 * 值由 viewer 自己持有，弹层只上报选择；设置不落盘，重开资料即回到默认档。
 */
export function DocumentTypography({
  fontSize,
  onFontSizeChange,
  readingWidth,
  onReadingWidthChange,
}: DocumentTypographyProps): ReactElement {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm" aria-label="排版设置" title="排版设置">
          <span className="text-body font-medium">Aa</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" side="bottom" className="w-64 p-3">
        <div className="mb-3 text-xs font-medium text-foreground">排版</div>

        <div className="flex items-center justify-between gap-3">
          <span className="shrink-0 text-xs text-muted-foreground">字号</span>
          <SegmentedToggle
            value={String(fontSize)}
            options={FONT_SIZE_OPTIONS}
            onChange={value => onFontSizeChange(parseFontSize(value))}
          />
        </div>

        <div className="mt-3 flex items-center justify-between gap-3">
          <span className="shrink-0 text-xs text-muted-foreground">阅读宽度</span>
          <SegmentedToggle
            value={String(readingWidth)}
            options={READING_WIDTH_OPTIONS}
            onChange={value => onReadingWidthChange(parseReadingWidth(value))}
          />
        </div>
      </PopoverContent>
    </Popover>
  );
}
