import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import { buildPdfTextLayerCSS } from '@/utils/pdf-text-layer-css';
import { ResizeHandle } from '@/components/layout/ResizeHandle';
import { usePanelWidth } from '@/hooks/use-panel-width';
import type { ResourceDetailDTO } from '@shared/types/library';
import { loadPdfDocument, readBasePageSize, type PdfDocumentHandle } from './pdf-document';
import { PdfToolbar, type PdfFitMode, type PdfViewMode } from './PdfToolbar';
import { PdfSidebar, type PdfSidebarTab } from './PdfSidebar';
import { PdfPage } from './PdfPage';
import { readThumb } from './pdf-thumb-cache';
import { createPdfPageGeometry, type PdfPageAnchor } from './pdf-page-geometry';

const MIN_SCALE = 0.5;
const MAX_SCALE = 3;
/** 翻页模式底部浮着页码条，适应高度时扣掉它，页面下沿才不会被压住。 */
const PAGE_MODE_RESERVED = 30;
/** 适应宽度时额外扣掉的滚动条宽度，否则「适应宽度」会刚好触发横向滚动。 */
const SCROLLBAR_ALLOWANCE = 10;
/** 适配结果与当前倍率相差小于这个值就不重算，避免滚动条忽隐忽现拉锯。 */
const FIT_EPSILON = 0.005;
/** 容器拖拽中的适配合并窗口：松手后这么久落一次最终尺寸。 */
const FIT_DEBOUNCE = 120;

/** 缩放倍率夹到范围内，并去掉浮点噪声，避免无意义的重渲。 */
function clampScale(value: number): number {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, Math.round(value * 100) / 100));
}

/**
 * PDF viewer：状态、工具行、目录、两种布局容器都归自己管。
 *
 * 双模式共用一个 PdfPage 渲染单元，切换只换容器、保持页码、不重载文档。
 * 页尺寸以第一页为占位基准；每页渲染时仍用该页自己的 viewport。
 *
 * 适配（适应宽度 / 适应高度）是持续状态而不是一次性动作：容器尺寸、阅读模式、
 * 页尺寸任一变化都会重算，用户手动缩放则退出适配。
 */
export const PdfViewer = memo(function PdfViewer({ detail }: { detail: ResourceDetailDTO }) {
  // 目录只认导入时写下的 docMeta：前端不解析、不回写，数据真身在主进程。
  const docMeta = detail.docMeta?.format === 'pdf' ? detail.docMeta : null;
  const toc = docMeta?.toc ?? null;
  const cachedPageCount = docMeta?.pageCount ?? 0;
  const url = detail.resource.url;

  const [handle, setHandle] = useState<PdfDocumentHandle | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pageCount, setPageCount] = useState(cachedPageCount || 1);
  const [baseSize, setBaseSize] = useState({ width: 595, height: 842 });
  const [mode, setMode] = useState<PdfViewMode>('scroll');
  const [fitMode, setFitMode] = useState<PdfFitMode | null>('width');
  const [scale, setScale] = useState(1);
  const [sidebarTab, setSidebarTab] = useState<PdfSidebarTab | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  /**
   * 滚动模式下挂载的页区间，以及其中真正落在视口内的子区间。
   * 只在区间变化时才改，滚动本身不触发重渲。
   */
  const [pageWindow, setPageWindow] = useState({
    start: 1,
    end: 1,
    visibleStart: 1,
    visibleEnd: 1,
  });

  // 侧栏宽度与正文一样记忆宽度：目录/缩略图是常驻导航，用户拖过的宽度下次该还在。
  const sidebar = usePanelWidth({
    storageKey: 'pdf-sidebar-width',
    defaultWidth: 232,
    min: 180,
    max: 420,
    edge: 'start',
  });

  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  /** 组件根节点：判断自己是否处在保活但不可见的 Tab 里。 */
  const rootRef = useRef<HTMLDivElement>(null);
  /** 内容区尺寸：高度用于算可视页范围，宽度用于适应宽度（目录开合会改变它）。 */
  const [viewport, setViewport] = useState({ width: 0, height: 0 });

  const zoomAnchor = useRef<PdfPageAnchor | null>(null);
  const scaleRef = useRef(scale);
  const scrollFrame = useRef(0);
  /** 从翻页切回滚动时要落到的页码；挂在 ref 上，避免把 currentPage 写进 effect 依赖。 */
  const pendingPage = useRef<number | null>(null);
  /** 上一次触发适配的「档位 + 文档」：换档换文档立即生效，容器在拖拽中变形则合并。 */
  const lastFitTrigger = useRef<{ fit: PdfFitMode | null; doc: PdfDocumentHandle | null }>({
    fit: null,
    doc: null,
  });

  // 打开文档：只在资料变化时重载；切模式、切目录形态都不碰它。
  useEffect(() => {
    if (!url) {
      setLoadError('资料文件不存在');
      return;
    }
    let cancelled = false;
    let loaded: PdfDocumentHandle | null = null;
    setHandle(null);
    setLoadError(null);

    void (async () => {
      const doc = await loadPdfDocument(url);
      if (cancelled) {
        await doc.destroy();
        return;
      }
      loaded = doc;
      setHandle(doc);
      setPageCount(doc.pdf.numPages);
      setBaseSize(await readBasePageSize(doc.pdf));
    })().catch(error => {
      if (!cancelled) setLoadError(String(error));
    });

    return () => {
      cancelled = true;
      if (loaded) void loaded.destroy();
    };
  }, [url]);

  /**
   * 滚动几何：页面位置、命中测试、跳页、缩放锚点全部走这一个对象。
   *
   * 布局里的 top 与总高度也取自它，所以改留白/间距只需要动几何模块里的常量，
   * 不会再出现「DOM 改了、某一份算术没改」。
   */
  const geometry = useMemo(
    () => createPdfPageGeometry(baseSize.height * scale, pageCount),
    [baseSize.height, scale, pageCount]
  );

  /** 记下视口中心对应的页内位置，供缩放后还原滚动位置。 */
  const captureAnchor = useCallback((): PdfPageAnchor | null => {
    const element = scrollRef.current;
    if (mode !== 'scroll' || !element) return null;
    // 已经停在最顶端时不记锚点：按视口中心锚定会把第一页的页顶顶出可视区，
    // 而顶部缩放本来就该「从顶部往下长」。
    if (element.scrollTop <= 0) return null;
    return geometry.anchorAt(element.scrollTop, element.clientHeight);
  }, [mode, geometry]);

  const changeScale = useCallback(
    (value: number): void => {
      const next = clampScale(value);
      if (next === scaleRef.current) return;
      zoomAnchor.current = captureAnchor();
      scaleRef.current = next;
      setScale(next);
    },
    [captureAnchor]
  );

  /**
   * 缩放后按锚点还原滚动位置。
   *
   * 内容是按绝对像素排布的：只改倍率不重算 scrollTop，视线会从正在读的那一行跳走。
   * 放在 layout 阶段执行，避免先画出错误位置再纠正。
   */
  useLayoutEffect(() => {
    const anchor = zoomAnchor.current;
    zoomAnchor.current = null;
    const element = scrollRef.current;
    if (!anchor || !element) return;
    element.scrollTop = geometry.scrollTopForAnchor(anchor, element.clientHeight);
  }, [geometry]);

  // 内容区尺寸同时被可视页范围与适配使用；开合目录、拖对话栏都会走到这里。
  useEffect(() => {
    const element = contentRef.current;
    if (!element) return;
    const update = (): void =>
      setViewport({ width: element.clientWidth, height: element.clientHeight });
    const observer = new ResizeObserver(update);
    observer.observe(element);
    update();
    return () => observer.disconnect();
  }, []);

  /** 适应宽度时的倍率；可用宽度不足（面板还没布局）时返回 null。 */
  const fitWidthScale = useCallback((): number | null => {
    const element = contentRef.current;
    if (!element || baseSize.width <= 0) return null;
    // 横向留白与纵向留白同源，改一处两边一起变
    const available = element.clientWidth - geometry.pad * 2 - SCROLLBAR_ALLOWANCE;
    return available > 0 ? available / baseSize.width : null;
  }, [baseSize.width, geometry.pad]);

  /** 适应高度（翻页模式下叫适应页）时的倍率。 */
  const fitHeightScale = useCallback((): number | null => {
    const element = contentRef.current;
    if (!element || baseSize.height <= 0) return null;
    const reserved = mode === 'page' ? PAGE_MODE_RESERVED : 0;
    const available = element.clientHeight - geometry.pad * 2 - reserved;
    return available > 0 ? available / baseSize.height : null;
  }, [baseSize.height, geometry.pad, mode]);

  const fitScaleOf = useCallback(
    (fit: PdfFitMode): number | null => (fit === 'width' ? fitWidthScale() : fitHeightScale()),
    [fitWidthScale, fitHeightScale]
  );

  /** 把滚动位置同步成页码与可视区间；只在值真的变化时才写 state。 */
  const syncPosition = useCallback((): void => {
    const element = scrollRef.current;
    if (!element) return;
    const top = element.scrollTop;
    const first = geometry.pageAt(top);
    const focused = viewport.height > 0 ? geometry.focusAt(top, viewport.height) : first;
    setCurrentPage(current => (current === focused ? current : focused));
    if (mode !== 'scroll' || viewport.height <= 0) return;

    const start = Math.max(1, first - 1);
    const end = Math.min(pageCount, geometry.pageAt(top + viewport.height) + 1);
    // 视口内真正看得见的页立刻渲染，上下各多挂的那一页留给空闲时间，
    // 否则跳页时要等三四页一起画完，看得见的那页反而排在后面。
    const visibleEnd = geometry.pageAt(top + Math.max(0, viewport.height - 2));
    setPageWindow(prev =>
      prev.start === start &&
      prev.end === end &&
      prev.visibleStart === first &&
      prev.visibleEnd === visibleEnd
        ? prev
        : { start, end, visibleStart: first, visibleEnd }
    );
  }, [geometry, mode, viewport.height, pageCount]);

  /**
   * 切回滚动模式时把滚动条落到当前页。
   *
   * 页码是两种模式共享的：滚动容器重新挂载后 scrollTop 是 0，不补这一步就会停在第一页，
   * 而工具行还显示着翻页模式留下的页码。放在适配之前，适配才能以正确位置为锚点。
   */
  useEffect(() => {
    const page = pendingPage.current;
    if (mode !== 'scroll' || page === null) return;
    pendingPage.current = null;
    const element = scrollRef.current;
    if (!element) return;
    element.scrollTop = geometry.topOf(page);
    syncPosition();
  }, [mode, geometry, syncPosition]);

  // 适配在容器尺寸（含宽度变化）、模式、页尺寸变化时重算，而不是只在点按钮时算一次。
  useEffect(() => {
    if (!fitMode || !handle || viewport.width <= 0 || viewport.height <= 0) return;

    const apply = (): void => {
      const next = fitScaleOf(fitMode);
      if (next !== null && Math.abs(clampScale(next) - scaleRef.current) > FIT_EPSILON) {
        changeScale(next);
      }
    };

    const previous = lastFitTrigger.current;
    lastFitTrigger.current = { fit: fitMode, doc: handle };
    if (previous.fit !== fitMode || previous.doc !== handle) {
      apply();
      return;
    }

    // 拖侧栏/拖对话栏时容器逐帧变形，每一帧都重算等于把当前页的 canvas 重渲几十次；
    // 合并成尾沿触发，松手后落一次最终尺寸。
    const timer = window.setTimeout(apply, FIT_DEBOUNCE);
    return () => window.clearTimeout(timer);
  }, [fitMode, handle, viewport, fitScaleOf, changeScale]);

  // 滚动事件按帧合并：一帧最多算一次，滚动落在一页内部时完全不触发重渲。
  const handleScroll = useCallback((): void => {
    if (scrollFrame.current) return;
    scrollFrame.current = requestAnimationFrame(() => {
      scrollFrame.current = 0;
      syncPosition();
    });
  }, [syncPosition]);

  useEffect(
    () => () => {
      if (scrollFrame.current) cancelAnimationFrame(scrollFrame.current);
    },
    []
  );

  // 倍率、模式、容器高度变化后重算可视区间，新文档挂载后同样补一次。
  useEffect(() => {
    syncPosition();
  }, [syncPosition, handle]);

  /** 要挂载的页，以及每页是否属于「视口内」——决定立即渲染还是等空闲。 */
  const pageSlots = useMemo(() => {
    if (mode !== 'scroll' || !handle) return [{ page: currentPage, eager: true }];
    const slots: Array<{ page: number; eager: boolean }> = [];
    for (let page = pageWindow.start; page <= pageWindow.end; page += 1) {
      slots.push({
        page,
        eager: page >= pageWindow.visibleStart && page <= pageWindow.visibleEnd,
      });
    }
    return slots;
  }, [mode, handle, pageWindow, currentPage]);

  const jumpTo = useCallback(
    (target: number): void => {
      const page = Math.min(pageCount, Math.max(1, Math.trunc(target)));
      setCurrentPage(page);
      // 滚动量由几何给出（页顶对齐视口顶部，含顶部留白），不再自己推。
      // 翻页模式下滚动容器没挂载，这一步自然跳过。
      const element = scrollRef.current;
      if (!element) return;
      element.scrollTop = geometry.topOf(page);
      syncPosition();
    },
    [pageCount, geometry, syncPosition]
  );

  const handleModeChange = useCallback(
    (next: PdfViewMode): void => {
      if (next === 'scroll' && mode !== 'scroll') pendingPage.current = currentPage;
      setMode(next);
    },
    [mode, currentPage]
  );

  /** 手动缩放：退出适配状态，之后容器变化不再覆盖用户的选择。 */
  const handleScaleChange = useCallback(
    (value: number): void => {
      setFitMode(null);
      changeScale(value);
    },
    [changeScale]
  );

  // 翻页模式的键盘翻页；输入框里打字时不要抢按键。
  useEffect(() => {
    if (mode !== 'page') return;
    const onKey = (event: KeyboardEvent): void => {
      // display:none 的 Tab 里根节点没有布局盒，此时不响应，避免两个预览 Tab 互相翻页。
      if (!rootRef.current?.getClientRects().length) return;
      const target = event.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA'].includes(target.tagName)) return;
      if (event.key === 'ArrowLeft' || event.key === 'PageUp') {
        event.preventDefault();
        jumpTo(currentPage - 1);
      } else if (event.key === 'ArrowRight' || event.key === 'PageDown' || event.key === ' ') {
        event.preventDefault();
        jumpTo(currentPage + 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mode, currentPage, jumpTo]);

  const rootStyle = {
    '--total-scale-factor': String(scale),
    '--scale-round-x': '1px',
    '--scale-round-y': '1px',
  } as CSSProperties;

  if (loadError) {
    return (
      <div className="flex h-full items-center justify-center px-6 text-center text-sm text-muted-foreground">
        无法打开 PDF：{loadError}
      </div>
    );
  }

  return (
    <div ref={rootRef} className="flex h-full min-h-0 flex-col" style={rootStyle}>
      <style>{buildPdfTextLayerCSS()}</style>

      <PdfToolbar
        activeTab={sidebarTab}
        onSelectTab={tab => setSidebarTab(current => (current === tab ? null : tab))}
        mode={mode}
        onModeChange={handleModeChange}
        currentPage={currentPage}
        pageCount={pageCount}
        onJump={jumpTo}
        scale={scale}
        onScaleChange={handleScaleChange}
        fitMode={fitMode}
        onFitWidth={() => setFitMode('width')}
        onFitHeight={() => setFitMode('page')}
      />

      <div className="flex min-h-0 flex-1">
        {sidebarTab !== null && (
          <>
            {/* 分隔线由 ResizeHandle 画，这里不再加 border，否则会显出双线 */}
            <div style={{ width: sidebar.width }} className="flex min-h-0 shrink-0 flex-col">
              <PdfSidebar
                tab={sidebarTab}
                onTabChange={setSidebarTab}
                onClose={() => setSidebarTab(null)}
                toc={toc}
                pdf={handle?.pdf ?? null}
                baseSize={baseSize}
                currentPage={currentPage}
                pageCount={pageCount}
                width={sidebar.width}
                onJump={jumpTo}
              />
            </div>
            <ResizeHandle label="调整侧栏宽度" onResize={sidebar.resize} />
          </>
        )}

        <div ref={contentRef} className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
          {!handle ? (
            <div className="flex h-full items-center justify-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              正在打开 PDF…
            </div>
          ) : mode === 'scroll' ? (
            <div
              ref={scrollRef}
              onScroll={handleScroll}
              className="min-h-0 flex-1 overflow-auto bg-secondary"
            >
              <div
                className="relative mx-auto"
                style={{ height: geometry.contentHeight, minWidth: '100%' }}
              >
                {pageSlots.map(slot => (
                  <div
                    key={slot.page}
                    className="absolute left-0 right-0 flex justify-center"
                    style={{ top: geometry.topOf(slot.page) }}
                  >
                    <PdfPage
                      pdf={handle.pdf}
                      pageNumber={slot.page}
                      scale={scale}
                      baseSize={baseSize}
                      eager={slot.eager}
                      previewSrc={readThumb(handle.pdf, slot.page)}
                    />
                  </div>
                ))}
              </div>
            </div>
          ) : (
            /* 翻页模式：滚动容器与居中的内层分开。
               直接在滚动容器上用 items-center，页面比容器高时顶部会溢出到不可滚区，
               看着就像被上方工具行压住。min-h-full + 内层居中可以两头都滚得到。 */
            <div className="relative min-h-0 flex-1">
              <div className="h-full overflow-auto bg-secondary">
                <div className="flex min-h-full items-center justify-center p-4">
                  <PdfPage
                    pdf={handle.pdf}
                    pageNumber={currentPage}
                    scale={scale}
                    baseSize={baseSize}
                    eager
                    previewSrc={readThumb(handle.pdf, currentPage)}
                  />
                </div>
              </div>

              <button
                type="button"
                title="上一页"
                aria-label="上一页"
                disabled={currentPage <= 1}
                className="absolute left-2 top-1/2 z-10 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-stroke-3 bg-background/90 shadow-sm hover:bg-secondary disabled:opacity-30"
                onClick={() => jumpTo(currentPage - 1)}
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                title="下一页"
                aria-label="下一页"
                disabled={currentPage >= pageCount}
                className="absolute right-2 top-1/2 z-10 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-stroke-3 bg-background/90 shadow-sm hover:bg-secondary disabled:opacity-30"
                onClick={() => jumpTo(currentPage + 1)}
              >
                <ChevronRight className="h-4 w-4" />
              </button>

              <div className="absolute bottom-2 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2 rounded-full border border-stroke-3 bg-background/90 px-3 py-1 text-[11px] text-muted-foreground shadow-sm">
                <span className="tabular-nums">
                  {currentPage} / {pageCount}
                </span>
                <span className="h-1 w-24 overflow-hidden rounded-full bg-stroke-3">
                  <span
                    className="block h-full rounded-full bg-primary"
                    style={{ width: `${(currentPage / Math.max(pageCount, 1)) * 100}%` }}
                  />
                </span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
});
