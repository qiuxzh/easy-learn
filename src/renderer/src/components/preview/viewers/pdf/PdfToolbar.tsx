import { memo, useEffect, useState, type FormEvent } from 'react';
import { LayoutGrid, List, Minus, MoveHorizontal, MoveVertical, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { IconButton } from '@/components/ui/icon-button';
import { Input } from '@/components/ui/input';
import { SegmentedToggle } from '@/components/ui/segmented-toggle';
import type { PdfSidebarTab } from './PdfSidebar';

export type PdfViewMode = 'scroll' | 'page';

/** 适配档位：按宽度铺满 / 整页塞进一屏。 */
export type PdfFitMode = 'width' | 'page';

interface PdfToolbarProps {
  /** 当前侧栏页签；null 表示侧栏收起 */
  activeTab: PdfSidebarTab | null;
  /** 点当前页签收起侧栏，点另一枚换页签并展开 */
  onSelectTab: (tab: PdfSidebarTab) => void;
  mode: PdfViewMode;
  onModeChange: (mode: PdfViewMode) => void;
  currentPage: number;
  pageCount: number;
  onJump: (page: number) => void;
  scale: number;
  onScaleChange: (scale: number) => void;
  /** 当前适配档位；null 表示用户手动缩放过，两个适配键都不处于按下态 */
  fitMode: PdfFitMode | null;
  onFitWidth: () => void;
  onFitHeight: () => void;
}

const SEP = <span className="mx-1 h-4 w-px shrink-0 bg-stroke-3" />;

const MODE_OPTIONS: ReadonlyArray<{ value: PdfViewMode; label: string }> = [
  { value: 'scroll', label: '滚动' },
  { value: 'page', label: '翻页' },
];

/**
 * 40px 工具行，完全由 PDF viewer 自己渲染；app 层只留了这 40px 槽位。
 *
 * 目录与缩略图是两个入口、一块面板：点当前页签收起，点另一枚直接换过去。
 */
export const PdfToolbar = memo(function PdfToolbar({
  activeTab,
  onSelectTab,
  mode,
  onModeChange,
  currentPage,
  pageCount,
  onJump,
  scale,
  onScaleChange,
  fitMode,
  onFitWidth,
  onFitHeight,
}: PdfToolbarProps) {
  const [pageInput, setPageInput] = useState(String(currentPage));

  useEffect(() => {
    setPageInput(String(currentPage));
  }, [currentPage]);

  const commitPage = (event?: FormEvent): void => {
    event?.preventDefault();
    const target = Number.parseInt(pageInput, 10);
    if (Number.isFinite(target) && target > 0) {
      onJump(Math.min(Math.max(pageCount, 1), Math.floor(target)));
    } else {
      setPageInput(String(currentPage));
    }
  };

  return (
    <div className="relative z-10 flex h-10 shrink-0 items-center gap-1 overflow-hidden border-b border-stroke-3 bg-background px-2">
      <IconButton
        label={activeTab === 'outline' ? '收起目录' : '展开目录'}
        pressed={activeTab === 'outline'}
        onClick={() => onSelectTab('outline')}
      >
        <List />
      </IconButton>
      <IconButton
        label={activeTab === 'thumbs' ? '收起缩略图' : '展开缩略图'}
        pressed={activeTab === 'thumbs'}
        onClick={() => onSelectTab('thumbs')}
      >
        <LayoutGrid />
      </IconButton>

      {SEP}

      <SegmentedToggle value={mode} options={MODE_OPTIONS} onChange={onModeChange} />

      {SEP}

      <form
        onSubmit={commitPage}
        className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground"
      >
        <Input
          value={pageInput}
          onChange={event => setPageInput(event.target.value)}
          onBlur={() => commitPage()}
          inputMode="numeric"
          aria-label="当前页码"
          className="h-6 w-10 px-1 text-center text-xs tabular-nums"
        />
        <span className="tabular-nums">/ {pageCount}</span>
      </form>

      <span className="min-w-2 flex-1" />

      <IconButton label="缩小" size="xs" onClick={() => onScaleChange(scale - 0.1)}>
        <Minus />
      </IconButton>
      <span className="w-11 shrink-0 text-center text-xs tabular-nums text-muted-foreground">
        {Math.round(scale * 100)}%
      </span>
      <IconButton label="放大" size="xs" onClick={() => onScaleChange(scale + 0.1)}>
        <Plus />
      </IconButton>

      {SEP}

      {/* 中区被对话栏挤窄时只留图标：两个文字按钮并排要 128px，图标版只要 60px */}
      <Button
        variant="ghost"
        size="xs"
        title="适应宽度"
        pressed={fitMode === 'width'}
        onClick={onFitWidth}
      >
        <MoveHorizontal />
        <span className="hidden xl:inline">适应宽度</span>
      </Button>
      <Button
        variant="ghost"
        size="xs"
        title="适应高度"
        pressed={fitMode === 'page'}
        onClick={onFitHeight}
      >
        <MoveVertical />
        <span className="hidden xl:inline">适应高度</span>
      </Button>
    </div>
  );
});
