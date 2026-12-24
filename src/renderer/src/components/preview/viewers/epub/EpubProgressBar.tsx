import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactElement } from 'react';
import { cn } from '@/lib/utils';

interface EpubProgressBarProps {
  /** 整书阅读进度，0–1。 */
  progress: number;
  /** 当前或拖动目标位置的显示文本。 */
  formatLabel: (progress: number) => string;
  /** 方向键翻页；滚动模式下翻章。 */
  onStep: (direction: 'prev' | 'next') => void;
  /** 拖动、点击或键盘定位后提交跳转。 */
  onSeek: (progress: number) => void;
  disabled?: boolean;
}

const KEYBOARD_SEEK_STEP = 0.1;

function clampProgress(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function progressFromPointer(event: PointerEvent<HTMLDivElement>): number {
  const rect = event.currentTarget.getBoundingClientRect();
  if (rect.width <= 0) return 0;
  return clampProgress((event.clientX - rect.left) / rect.width);
}

/**
 * EPUB 底部整书进度条。
 *
 * 拖动时只预览目标位置，松手才提交跳转，避免拖动经过的每一章都触发排版。
 * 命中区由伪元素向外扩，视觉上仍是一条 4px 的细条。
 */
export const EpubProgressBar = function EpubProgressBar({
  progress,
  formatLabel,
  onStep,
  onSeek,
  disabled = false,
}: EpubProgressBarProps): ReactElement {
  const [scrubProgress, setScrubProgress] = useState<number | null>(null);
  const scrubbingRef = useRef(false);

  const displayProgress = clampProgress(scrubProgress ?? progress);
  const scrubbing = scrubProgress !== null;

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>): void => {
    if (disabled || event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.focus();
    event.currentTarget.setPointerCapture(event.pointerId);
    scrubbingRef.current = true;
    setScrubProgress(progressFromPointer(event));
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>): void => {
    if (!scrubbingRef.current) return;
    setScrubProgress(progressFromPointer(event));
  };

  const finishScrub = (event: PointerEvent<HTMLDivElement>): void => {
    if (!scrubbingRef.current) return;
    scrubbingRef.current = false;
    const target = progressFromPointer(event);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setScrubProgress(null);
    onSeek(target);
  };

  const handlePointerCancel = (): void => {
    scrubbingRef.current = false;
    setScrubProgress(null);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (disabled) return;
    let handled = true;
    switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowUp':
        onStep('prev');
        break;
      case 'ArrowRight':
      case 'ArrowDown':
        onStep('next');
        break;
      case 'PageUp':
        onSeek(clampProgress(progress - KEYBOARD_SEEK_STEP));
        break;
      case 'PageDown':
        onSeek(clampProgress(progress + KEYBOARD_SEEK_STEP));
        break;
      case 'Home':
        onSeek(0);
        break;
      case 'End':
        onSeek(1);
        break;
      default:
        handled = false;
    }
    if (!handled) return;
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <div
      role="slider"
      aria-label="阅读进度"
      aria-orientation="horizontal"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(displayProgress * 100)}
      aria-valuetext={formatLabel(displayProgress)}
      aria-disabled={disabled || undefined}
      tabIndex={disabled ? -1 : 0}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishScrub}
      onPointerCancel={handlePointerCancel}
      onLostPointerCapture={handlePointerCancel}
      onKeyDown={handleKeyDown}
      className={cn(
        'group relative z-10 h-1 w-full shrink-0 touch-none select-none bg-surface-2 outline-none transition-colors before:absolute before:inset-x-0 before:-top-2 before:bottom-0 before:content-[""] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
        disabled ? 'cursor-default opacity-60' : 'cursor-pointer'
      )}
    >
      <div
        className="pointer-events-none h-full bg-primary"
        style={{ width: `${displayProgress * 100}%` }}
      />
      <span
        className={cn(
          'pointer-events-none absolute bottom-full right-2 mb-1 rounded-sm bg-background px-1 text-[11px] shadow-sm transition-opacity',
          scrubbing
            ? 'text-primary opacity-100'
            : 'text-muted-foreground opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100'
        )}
      >
        {formatLabel(displayProgress)}
      </span>
    </div>
  );
};
