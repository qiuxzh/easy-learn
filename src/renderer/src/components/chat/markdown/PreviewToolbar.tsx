import { Minus, Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { IconButton } from '@/components/ui/icon-button';
import { cn } from '@/lib/utils';

/** 判定「是否处于适应态」的容差：滚轮缩放后倍率是浮点数。 */
const FIT_EPSILON = 0.001;

/** 预览工具条属性。 */
type PreviewToolbarProps = {
  /** 相对「适应」的缩放倍率，1 为适应态 */
  zoom: number;
  /** 为 false 时禁用缩小：已经到下限 */
  canZoomOut?: boolean;
  /** 为 false 时禁用放大：已经到上限 */
  canZoomIn?: boolean;
  onZoomOut: () => void;
  onZoomIn: () => void;
  onFit: () => void;
  /** 传入后显示回到内容原始尺寸 */
  onActualSize?: () => void;
  /** 传入后末尾显示关闭键 */
  onClose?: () => void;
};

/**
 * 预览的缩放工具条：内联与全屏、mermaid/svg 与 markmap 共用，控件位置与档位因此一致。
 *
 * 适应态下淡出，指针进入或容器内部聚焦时才出现，静止画面不会被控件压住；带关闭键时保持常显，否则关闭入口会藏起来。
 * 淡出依赖父级声明 group/preview。
 */
export function PreviewToolbar({
  zoom,
  canZoomOut = true,
  canZoomIn = true,
  onZoomOut,
  onZoomIn,
  onFit,
  onActualSize,
  onClose,
}: PreviewToolbarProps) {
  const isFaded = !onClose && Math.abs(zoom - 1) < FIT_EPSILON;

  return (
    <div
      className={cn(
        'absolute bottom-2 left-1/2 z-10 flex -translate-x-1/2 items-center gap-0.5 rounded-full bg-card p-0.5 shadow-panel transition-opacity',
        isFaded
          ? 'pointer-events-none opacity-0 group-hover/preview:pointer-events-auto group-hover/preview:opacity-100 group-focus-within/preview:pointer-events-auto group-focus-within/preview:opacity-100'
          : 'opacity-100'
      )}
      role="toolbar"
      aria-label="预览工具"
    >
      <IconButton size="xs" label="缩小" disabled={!canZoomOut} onClick={onZoomOut}>
        <Minus />
      </IconButton>
      <span className="min-w-9 text-center text-xs tabular-nums text-ink-secondary">
        {Math.round(zoom * 100)}%
      </span>
      <IconButton size="xs" label="放大" disabled={!canZoomIn} onClick={onZoomIn}>
        <Plus />
      </IconButton>
      <span aria-hidden className="mx-0.5 h-4 w-px bg-stroke-4" />
      <Button variant="ghost" size="xs" onClick={onFit}>
        适应
      </Button>
      {onActualSize ? (
        <Button variant="ghost" size="xs" onClick={onActualSize}>
          1:1
        </Button>
      ) : null}
      {onClose ? (
        <>
          <span aria-hidden className="mx-0.5 h-4 w-px bg-stroke-4" />
          <IconButton size="xs" label="关闭预览" onClick={onClose}>
            <X />
          </IconButton>
        </>
      ) : null}
    </div>
  );
}
