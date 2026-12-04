import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { cn } from '@/lib/utils';
import { readThumb, rememberThumb } from './pdf-thumb-cache';

/** 位图固定按这个 CSS 宽度渲染，显示时再交给 CSS 缩放，避免侧栏拖动时反复重渲。 */
const RENDER_WIDTH = 200;
/** 位图像素比上限：再高只是占内存，缩略图看不出差别。 */
const MAX_DPR = 2;
/** 列表上下留白。 */
const PAD = 8;
/** 相邻两项之间的间距。 */
const GAP = 10;
/** 缩略图与页码之间的距离。 */
const LABEL_GAP = 4;
/** 页码行高。 */
const LABEL_HEIGHT = 14;
/** 缩略图最大显示宽度：侧栏拉到很宽时也不放大到糊。 */
const MAX_THUMB_WIDTH = 200;
interface PdfThumbProps {
  pdf: PDFDocumentProxy;
  pageNumber: number;
  width: number;
  height: number;
  active: boolean;
  onSelect: (page: number) => void;
}

/**
 * 单张缩略图。
 *
 * 渲染完转成 dataURL 存进文档级缓存：缩略图宽度是固定的，所以缩放正文不需要重渲，
 * 滚动回来时也能直接出图，不会二次解码整页。
 *
 * 这里不调用 page.cleanup()：页面代理与正文共用，清掉的可能是正文正在用的那份。
 */
const PdfThumb = memo(function PdfThumb({
  pdf,
  pageNumber,
  width,
  height,
  active,
  onSelect,
}: PdfThumbProps) {
  const [src, setSrc] = useState<string | null>(() => readThumb(pdf, pageNumber));
  const taskRef = useRef<RenderTask | null>(null);

  useEffect(() => {
    if (src) return;
    let cancelled = false;

    void (async () => {
      const page = await pdf.getPage(pageNumber);
      if (cancelled) return;

      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: RENDER_WIDTH / base.width });
      const dpr = Math.min(MAX_DPR, window.devicePixelRatio || 1);
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width * dpr);
      canvas.height = Math.round(viewport.height * dpr);

      const task = page.render({
        canvas,
        viewport,
        transform: dpr === 1 ? undefined : [dpr, 0, 0, dpr, 0, 0],
      });
      taskRef.current = task;
      await task.promise;
      taskRef.current = null;
      if (cancelled) return;

      try {
        const url = canvas.toDataURL('image/webp', 0.72);
        rememberThumb(pdf, pageNumber, url);
        setSrc(url);
      } catch {
        // toDataURL 在极端尺寸下可能失败；缩略图属于锦上添花，失败就留着占位
      }
    })().catch(() => {
      // 取消或渲染失败都只保留占位；正文渲染不受影响
    });

    return () => {
      cancelled = true;
      taskRef.current?.cancel();
      taskRef.current = null;
    };
  }, [pdf, pageNumber, src]);

  return (
    <button
      type="button"
      title={`第 ${pageNumber} 页`}
      aria-label={`第 ${pageNumber} 页`}
      aria-current={active ? 'page' : undefined}
      className="group flex flex-col items-center rounded-md"
      style={{ gap: LABEL_GAP }}
      onClick={() => onSelect(pageNumber)}
    >
      <span
        className={cn(
          'block overflow-hidden rounded-xs border bg-background transition-colors',
          active
            ? 'border-primary ring-1 ring-primary'
            : 'border-stroke-3 group-hover:border-stroke-4'
        )}
        style={{ width, height }}
      >
        {src ? (
          <img src={src} alt="" className="h-full w-full object-contain" draggable={false} />
        ) : (
          <span className="block h-full w-full bg-secondary" />
        )}
      </span>
      <span
        className={cn(
          'text-[10px] tabular-nums',
          active ? 'font-semibold text-foreground' : 'text-muted-foreground'
        )}
        style={{ height: LABEL_HEIGHT }}
      >
        {pageNumber}
      </span>
    </button>
  );
});

interface PdfThumbnailsProps {
  pdf: PDFDocumentProxy | null;
  pageCount: number;
  currentPage: number;
  /** 侧栏内宽（px），决定缩略图大小 */
  width: number;
  baseSize: { width: number; height: number };
  onJump: (page: number) => void;
}

/**
 * 缩略图列表。
 *
 * 只挂载可视范围内的几张：386 页全量挂 DOM 会立刻卡住，而缩略图本来只需要「附近几页」。
 * 列表高度按统一的格子算，所以定位是纯算术，不需要测量每一项。
 */
export const PdfThumbnails = memo(function PdfThumbnails({
  pdf,
  pageCount,
  currentPage,
  width,
  baseSize,
  onJump,
}: PdfThumbnailsProps) {
  const listRef = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(0);
  const frame = useRef(0);

  const thumbWidth = Math.max(64, Math.min(MAX_THUMB_WIDTH, width - PAD * 2));
  const ratio = baseSize.height / Math.max(baseSize.width, 1);
  const thumbHeight = Math.round(thumbWidth * ratio);
  const itemHeight = thumbHeight + LABEL_GAP + LABEL_HEIGHT + GAP;
  const totalHeight = pageCount * itemHeight + PAD * 2;

  useEffect(() => {
    const element = listRef.current;
    if (!element) return;
    const update = (): void => setViewportHeight(element.clientHeight);
    const observer = new ResizeObserver(update);
    observer.observe(element);
    update();
    return () => observer.disconnect();
  }, []);

  const handleScroll = useCallback((): void => {
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      setScrollTop(listRef.current?.scrollTop ?? 0);
    });
  }, []);

  useEffect(
    () => () => {
      if (frame.current) cancelAnimationFrame(frame.current);
    },
    []
  );

  // 当前页跟随：只在它离开可视区时才滚，读正文时列表不会一直动。
  useEffect(() => {
    const element = listRef.current;
    if (!element || viewportHeight <= 0) return;
    const top = PAD + (currentPage - 1) * itemHeight;
    const bottom = top + itemHeight;
    if (top < element.scrollTop + PAD) {
      element.scrollTop = Math.max(0, top - PAD);
    } else if (bottom > element.scrollTop + viewportHeight - PAD) {
      element.scrollTop = bottom - viewportHeight + PAD;
    }
  }, [currentPage, itemHeight, viewportHeight]);

  if (!pdf) {
    return (
      <div className="flex h-full items-center justify-center gap-2 text-xs text-muted-foreground">
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
        正在打开 PDF…
      </div>
    );
  }

  // 可视窗口上下各多挂一页，滚动时先出图再补位。
  const firstVisible = Math.floor((scrollTop - PAD) / itemHeight) + 1;
  const start = Math.max(1, firstVisible - 1);
  const end = Math.min(pageCount, firstVisible + Math.ceil(viewportHeight / itemHeight) + 1);
  const pages: number[] = [];
  for (let page = start; page <= end; page += 1) pages.push(page);

  return (
    <div ref={listRef} onScroll={handleScroll} className="h-full overflow-auto">
      <div className="relative" style={{ height: totalHeight }}>
        {pages.map(page => (
          <div
            key={page}
            className="absolute left-0 right-0 flex justify-center"
            style={{ top: PAD + (page - 1) * itemHeight }}
          >
            <PdfThumb
              pdf={pdf}
              pageNumber={page}
              width={thumbWidth}
              height={thumbHeight}
              active={page === currentPage}
              onSelect={onJump}
            />
          </div>
        ))}
      </div>
    </div>
  );
});
