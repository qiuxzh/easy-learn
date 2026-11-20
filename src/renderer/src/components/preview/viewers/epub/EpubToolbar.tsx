import { memo, type ReactElement } from 'react';
import { List } from 'lucide-react';
import { IconButton } from '@/components/ui/icon-button';
import { SegmentedToggle } from '@/components/ui/segmented-toggle';
import { EpubTypography } from '@/components/preview/viewers/epub/EpubTypography';
import type { EpubTypography as EpubTypographyValue } from '@/components/preview/viewers/epub/epub-theme';

export type EpubViewMode = 'scroll' | 'page';

interface EpubToolbarProps {
  tocOpen: boolean;
  onToggleToc: () => void;
  mode: EpubViewMode;
  onModeChange: (mode: EpubViewMode) => void;
  /** 当前章节标题；取不到时父组件传空串，工具行显示占位。 */
  title: string;
  /** 整份文档的进度百分比，0–100。 */
  percentage: number;
  /** 翻页模式的当前页/总页；滚动模式不传。 */
  pageLabel?: string;
  typography: EpubTypographyValue;
  onTypographyChange: (value: EpubTypographyValue) => void;
}

const SEP = <span className="mx-1 h-4 w-px shrink-0 bg-stroke-3" />;

const MODE_OPTIONS: ReadonlyArray<{ value: EpubViewMode; label: string }> = [
  { value: 'scroll', label: '滚动' },
  { value: 'page', label: '翻页' },
];

/**
 * EPUB viewer 自己的 40px 工具行。
 *
 * 目录开关、模式、章节进度和排版都在这里；外层预览页只留槽位，不感知 rendition。
 */
export const EpubToolbar = memo(function EpubToolbar({
  tocOpen,
  onToggleToc,
  mode,
  onModeChange,
  title,
  percentage,
  pageLabel,
  typography,
  onTypographyChange,
}: EpubToolbarProps): ReactElement {
  return (
    <div className="relative z-10 flex h-10 shrink-0 items-center gap-1 overflow-hidden border-b border-stroke-3 bg-background px-2">
      <IconButton label={tocOpen ? '关闭目录' : '打开目录'} pressed={tocOpen} onClick={onToggleToc}>
        <List />
      </IconButton>

      {SEP}

      <SegmentedToggle value={mode} options={MODE_OPTIONS} onChange={onModeChange} />

      {pageLabel && (
        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{pageLabel}</span>
      )}

      {SEP}

      <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground" title={title || '—'}>
        {title || '—'}
      </span>
      <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
        {Math.round(percentage)}%
      </span>

      <span className="mx-1" />

      <EpubTypography value={typography} onChange={onTypographyChange} />
    </div>
  );
});
