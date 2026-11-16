import { List } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { IconButton } from '@/components/ui/icon-button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { SegmentedToggle } from '@/components/ui/segmented-toggle';

/** 正文字号；只提供三档，避免工具栏出现连续滑块。 */
export type MarkdownFontSize = 14 | 16 | 18;

/** 正文纸张宽度；三档拉开，宽度仍跟随可用空间收缩。 */
export type MarkdownReadingWidth = 720 | 800 | 900;

interface MarkdownToolbarProps {
  tocOpen: boolean;
  onToggleToc: () => void;
  fontSize: MarkdownFontSize;
  onFontSizeChange: (value: MarkdownFontSize) => void;
  readingWidth: MarkdownReadingWidth;
  onReadingWidthChange: (value: MarkdownReadingWidth) => void;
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
function parseFontSize(value: string): MarkdownFontSize {
  if (value === '14') return 14;
  if (value === '18') return 18;
  return 16;
}

function parseReadingWidth(value: string): MarkdownReadingWidth {
  if (value === '720') return 720;
  if (value === '900') return 900;
  return 800;
}

/**
 * Markdown 工具行：目录开关与排版设置。
 *
 * 目录开关是 viewer 自己的状态，不向预览页外层暴露；排版设置同样只活在本实例内。
 */
export function MarkdownToolbar({
  tocOpen,
  onToggleToc,
  fontSize,
  onFontSizeChange,
  readingWidth,
  onReadingWidthChange,
}: MarkdownToolbarProps) {
  return (
    <div className="relative z-10 flex h-10 shrink-0 items-center gap-1 border-b border-stroke-3 bg-background px-2">
      <IconButton label={tocOpen ? '关闭目录' : '打开目录'} pressed={tocOpen} onClick={onToggleToc}>
        <List />
      </IconButton>

      <span className="flex-1" />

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
    </div>
  );
}
