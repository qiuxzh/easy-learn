import { cn } from '@/lib/utils';
import type { PanelResizeHandler } from '@/hooks/use-panel-width';

interface ResizeHandleProps {
  /** 可访问名，说明这条分隔条调整的是哪个面板 */
  label: string;
  /** 由 usePanelWidth 提供的拖拽起点 */
  onResize: PanelResizeHandler;
  orientation?: 'vertical' | 'horizontal';
  /** 隐藏 1px 分隔线；卡片间距布局里这条线会和卡边重复 */
  hideLine?: boolean;
  className?: string;
}

/**
 * 分栏之间的可拖拽分隔条。
 *
 * 平时就显出一条细线：完全透明的分隔条没人会想到能拖，命中区只有 6px，靠鼠标形状碰运气。
 * 悬停时线变主色并浮出一枚抓点，把「这里可以拖」说清楚。
 *
 * 分隔线只由这里画。两侧面板不要再加相邻的 border，否则会在卡片间距的两端各显一条，
 * 看起来是双线。卡片间距布局用 hideLine 隐去细线，悬停抓点与拖拽热区仍保留。
 */
export function ResizeHandle({
  label,
  onResize,
  orientation = 'vertical',
  hideLine = false,
  className,
}: ResizeHandleProps) {
  const vertical = orientation === 'vertical';

  return (
    <div
      role="separator"
      aria-orientation={orientation}
      aria-label={label}
      onPointerDown={onResize}
      className={cn(
        'group relative shrink-0',
        vertical ? 'w-px cursor-col-resize' : 'h-px cursor-row-resize',
        className
      )}
    >
      {/* 视觉上只占 1px，热区整体向右侧扩展，绝不越过分隔线。
          左分栏的滚动条（--scrollbar-size: 8px）正好贴在分栏边缘，热区一旦压过去，
          鼠标停在滚动条上就只认 resize，滚动条彻底点不动。右侧是相邻面板的留白，压过去没有代价。 */}
      <span
        aria-hidden="true"
        className={cn('absolute', vertical ? 'inset-y-0 left-0 w-2' : 'inset-x-0 top-0 h-2')}
      />
      {!hideLine && (
        <span
          className={cn(
            'pointer-events-none absolute bg-stroke-3 transition-colors group-hover:bg-primary/50',
            vertical ? 'inset-y-0 left-0 w-px' : 'inset-x-0 top-0 h-px'
          )}
        />
      )}
      <span
        className={cn(
          'pointer-events-none absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center justify-center gap-[2px] rounded-full bg-background opacity-0 shadow-sm ring-1 ring-stroke-3 transition-opacity group-hover:opacity-100',
          vertical ? 'h-7 w-[7px] flex-col' : 'h-[7px] w-7 flex-row'
        )}
      >
        <span className="h-[2px] w-[2px] rounded-full bg-ink-tertiary" />
        <span className="h-[2px] w-[2px] rounded-full bg-ink-tertiary" />
        <span className="h-[2px] w-[2px] rounded-full bg-ink-tertiary" />
      </span>
    </div>
  );
}
