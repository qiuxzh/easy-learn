import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { ChevronLeft, ChevronRight, Loader2, RotateCcw } from 'lucide-react';
import { ResizeHandle } from '@/components/layout/ResizeHandle';
import { usePanelWidth } from '@/hooks/use-panel-width';
import { cn } from '@/lib/utils';
import type { EpubTocItem, ResourceDetailDTO } from '@shared/types/library';
import { EpubOutline } from '@/components/preview/viewers/epub/EpubOutline';
import { EpubProgressBar } from '@/components/preview/viewers/epub/EpubProgressBar';
import {
  getEpubBookPercentage,
  getEpubBookProgress,
  getEpubPageIndex,
  getEpubScrollProgress,
  resolveEpubSeekTarget,
} from '@/components/preview/viewers/epub/epub-progress';
import {
  getEpubPageWidth,
  getEpubThemeValues,
  readStoredEpubTypography,
  storeEpubTypography,
  type EpubTypography,
} from '@/components/preview/viewers/epub/epub-theme';
import { EpubToolbar, type EpubViewMode } from '@/components/preview/viewers/epub/EpubToolbar';
import {
  loadEpubDocument,
  renderEpubChapter,
  resolveEpubChapterHref,
  type EpubDocumentModel,
} from '@/components/preview/viewers/epub/epub-document';

/**
 * EPUB 阅读器：自有章节文档渲染。
 *
 * 章节顺序、目录等结构由主进程解析，渲染进程只读取章节内容并转成受控 srcDoc；
 * 排版、翻页、主题都由本组件拥有，避免第三方分页引擎与阅读器 CSS 互相覆盖。
 */
export const EpubViewer = memo(function EpubViewer({
  detail,
}: {
  detail: ResourceDetailDTO;
}): ReactElement {
  const url = detail.resource.url;
  const docMeta = detail.docMeta?.format === 'epub' ? detail.docMeta : null;
  const sections = docMeta?.sections ?? null;
  const toc = docMeta?.toc ?? null;
  const frameRef = useRef<HTMLIFrameElement>(null);
  /** 组件根节点：判断自己是否处在保活但不可见的 Tab 里。 */
  const rootRef = useRef<HTMLDivElement>(null);
  const objectUrlsRef = useRef<string[]>([]);
  const pendingFragmentRef = useRef<string | null>(null);
  const pendingScrollRef = useRef<number | null>(0);
  /** 跨章定位时暂存目标章节内比例，章节文档加载完再消费。 */
  const pendingSeekRef = useRef<number | null>(null);
  const renderTokenRef = useRef(0);
  const lastRenderedChapterRef = useRef(-1);
  const scrollProgressFrameRef = useRef(0);

  const [epub, setEpub] = useState<EpubDocumentModel | null>(null);
  const [chapterIndex, setChapterIndex] = useState(0);
  const [srcDoc, setSrcDoc] = useState('');
  const [frameKey, setFrameKey] = useState(0);
  const [frameReady, setFrameReady] = useState(false);
  const [chapterLoading, setChapterLoading] = useState(false);
  const [loading, setLoading] = useState(Boolean(url));
  const [pageInfo, setPageInfo] = useState<{ current: number; total: number } | null>(null);
  const [pageIndex, setPageIndex] = useState(0);
  const [scrollProgress, setScrollProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [tocOpen, setTocOpen] = useState(false);
  const [mode, setMode] = useState<EpubViewMode>('scroll');
  const [typography, setTypography] = useState<EpubTypography>(readStoredEpubTypography);
  const [isDark, setIsDark] = useState(() => document.documentElement.classList.contains('dark'));

  const tocWidth = usePanelWidth({
    storageKey: 'epub-toc-width',
    defaultWidth: 216,
    min: 180,
    max: 360,
    edge: 'start',
  });

  const chapterWeights = useMemo(
    () => epub?.chapters.map(chapter => chapter.charCount) ?? [],
    [epub]
  );

  useEffect(() => {
    storeEpubTypography(typography);
  }, [typography]);

  useEffect(() => {
    const observer = new MutationObserver(() => {
      setIsDark(document.documentElement.classList.contains('dark'));
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);

  // 加载 EPUB 包；真正的章节文档在 epub/chapter/typography/theme 变化时再生成。
  useEffect(() => {
    if (!url || !docMeta) {
      setLoading(false);
      setError(!url ? '资料文件不存在' : 'EPUB 缺少结构数据，请重新导入');
      return;
    }

    let cancelled = false;
    let timedOut = false;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => {
      if (cancelled) return;
      timedOut = true;
      controller.abort();
      setError('打开 EPUB 超时，请检查文件是否损坏或过大');
      setLoading(false);
    }, 30_000);

    setLoading(true);
    setError(null);
    setEpub(null);
    setSrcDoc('');
    setChapterIndex(0);
    setFrameKey(value => value + 1);
    lastRenderedChapterRef.current = -1;
    pendingFragmentRef.current = null;
    pendingScrollRef.current = 0;
    pendingSeekRef.current = null;

    const staleUrls = objectUrlsRef.current;
    objectUrlsRef.current = [];
    if (staleUrls.length > 0) {
      window.setTimeout(() => staleUrls.forEach(urlValue => URL.revokeObjectURL(urlValue)), 500);
    }

    void (async () => {
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok) throw new Error(`无法读取资料（${response.status}）`);
      const nextEpub = await loadEpubDocument(await response.arrayBuffer(), docMeta);
      if (cancelled || timedOut) return;
      setEpub(nextEpub);
      setLoading(false);
    })()
      .catch(reason => {
        if (cancelled || controller.signal.aborted || timedOut) return;
        setError(reason instanceof Error ? reason.message : String(reason));
        setLoading(false);
      })
      .finally(() => window.clearTimeout(timeout));

    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [url, reloadKey, docMeta]);

  // 章节文档：一次只渲染一章，排版 CSS 由 renderEpubChapter 统一注入。
  useEffect(() => {
    if (!epub) return;

    const token = ++renderTokenRef.current;
    setChapterLoading(true);
    setFrameReady(false);
    setPageInfo(null);
    setPageIndex(0);
    setScrollProgress(pendingSeekRef.current ?? 0);
    setError(null);
    if (scrollProgressFrameRef.current) {
      window.cancelAnimationFrame(scrollProgressFrameRef.current);
      scrollProgressFrameRef.current = 0;
    }

    if (lastRenderedChapterRef.current === chapterIndex && frameRef.current?.contentWindow) {
      pendingScrollRef.current = frameRef.current.contentWindow.scrollY;
    }
    lastRenderedChapterRef.current = chapterIndex;

    const colors = getEpubThemeValues(typography);
    const pageWidth = getEpubPageWidth(typography);
    const rootStyle = getComputedStyle(document.documentElement);
    const mutedForeground =
      rootStyle.getPropertyValue('--muted-foreground').trim() || 'rgb(129 133 140)';
    const scrollbarSize = rootStyle.getPropertyValue('--scrollbar-size').trim() || '8px';
    const timeout = window.setTimeout(() => {
      if (token !== renderTokenRef.current) return;
      renderTokenRef.current += 1;
      setError('章节排版超时，请重试');
      setChapterLoading(false);
    }, 20_000);

    void renderEpubChapter(epub, chapterIndex, {
      backgroundColor: colors.background,
      foregroundColor: colors.foreground,
      linkColor: colors.primary,
      mutedForeground,
      scrollbarSize,
      fontSizePx: colors.fontSizePx,
      lineHeight: colors.lineHeight,
      pageWidth,
      dark: isDark,
      pageMode: mode === 'page',
    })
      .then(result => {
        if (token !== renderTokenRef.current) {
          result.objectUrls.forEach(urlValue => URL.revokeObjectURL(urlValue));
          return;
        }

        const previousUrls = objectUrlsRef.current;
        objectUrlsRef.current = result.objectUrls;
        setSrcDoc(result.srcDoc);
        setFrameKey(value => value + 1);
        setChapterLoading(false);
        // 等新 iframe 挂载后再释放旧 blob，避免旧画面闪成裂图。
        window.setTimeout(
          () => previousUrls.forEach(urlValue => URL.revokeObjectURL(urlValue)),
          1000
        );
      })
      .catch(reason => {
        if (token !== renderTokenRef.current) return;
        setError(reason instanceof Error ? reason.message : String(reason));
        setChapterLoading(false);
      })
      .finally(() => window.clearTimeout(timeout));

    return () => {
      window.clearTimeout(timeout);
      if (scrollProgressFrameRef.current) {
        window.cancelAnimationFrame(scrollProgressFrameRef.current);
        scrollProgressFrameRef.current = 0;
      }
    };
  }, [epub, chapterIndex, typography, isDark, mode]);

  useEffect(() => {
    return () => {
      objectUrlsRef.current.forEach(urlValue => URL.revokeObjectURL(urlValue));
      objectUrlsRef.current = [];
    };
  }, []);

  const chapter = epub?.chapters[chapterIndex] ?? null;
  const chapterFraction =
    mode === 'page' && pageInfo ? pageInfo.current / pageInfo.total : scrollProgress;
  const bookProgress = getEpubBookProgress(chapterIndex, chapterWeights, chapterFraction);
  const percentage = getEpubBookPercentage(chapterIndex, chapterWeights, chapterFraction);

  const jumpToChapter = useCallback(
    (index: number, fragment?: string) => {
      if (!epub) return;
      pendingSeekRef.current = null;
      const bounded = Math.min(epub.chapters.length - 1, Math.max(0, index));
      const sameChapter = bounded === chapterIndex;
      pendingFragmentRef.current = fragment ?? null;
      if (sameChapter) {
        const doc = frameRef.current?.contentDocument;
        const target = fragment ? doc?.getElementById(fragment) : null;
        target?.scrollIntoView({ block: 'start' });
        return;
      }
      pendingScrollRef.current = 0;
      setChapterIndex(bounded);
    },
    [epub, chapterIndex]
  );

  const applyPage = useCallback((index: number) => {
    const doc = frameRef.current?.contentDocument;
    const track = doc?.getElementById('epub-page-track');
    if (!track) return;

    const width = Number(track.dataset.pageWidth ?? 0);
    const gap = Number(track.dataset.pageGap ?? 0);
    if (!width) return;

    const bounded = Math.max(0, index);
    track.style.transform = `translateX(${-bounded * (width + gap)}px)`;
    setPageIndex(bounded);
    setPageInfo(previous => (previous ? { ...previous, current: bounded + 1 } : previous));
  }, []);

  const readPageMetrics = useCallback(
    (index = pageIndex) => {
      if (mode !== 'page') {
        setPageInfo(null);
        return null;
      }

      const doc = frameRef.current?.contentDocument;
      const track = doc?.getElementById('epub-page-track');
      const sentinel = doc?.getElementById('epub-page-sentinel');
      if (!track || !sentinel) return null;

      const width = Number(track.dataset.pageWidth ?? 0);
      const gap = Number(track.dataset.pageGap ?? 0);
      if (!width) return null;

      const total = Math.max(1, Math.ceil((sentinel.offsetLeft + 1) / (width + gap)));
      setPageInfo({ current: Math.min(total, index + 1), total });
      return { total };
    },
    [mode, pageIndex]
  );

  /** 滚动进度按帧合并，避免滚动过程中每个 scroll 事件都重渲整棵阅读器。 */
  const reportScrollProgress = useCallback(() => {
    const frameWindow = frameRef.current?.contentWindow;
    const doc = frameRef.current?.contentDocument;
    if (!frameWindow || !doc) return;
    const next = getEpubScrollProgress(
      frameWindow.scrollY,
      doc.documentElement.scrollHeight,
      frameWindow.innerHeight
    );
    setScrollProgress(previous => (Math.abs(previous - next) < 0.0005 ? previous : next));
  }, []);

  const seekToProgress = useCallback(
    (progress: number) => {
      if (!epub) return;
      const target = resolveEpubSeekTarget(progress, chapterWeights);
      if (!target) return;
      pendingFragmentRef.current = null;

      if (target.chapterIndex !== chapterIndex) {
        pendingSeekRef.current = target.chapterFraction;
        pendingScrollRef.current = 0;
        setChapterIndex(target.chapterIndex);
        return;
      }
      pendingSeekRef.current = null;

      if (mode === 'page') {
        const metrics = readPageMetrics();
        if (!metrics) return;
        const targetPage = getEpubPageIndex(target.chapterFraction, metrics.total);
        applyPage(targetPage);
        readPageMetrics(targetPage);
        return;
      }

      const frameWindow = frameRef.current?.contentWindow;
      const doc = frameRef.current?.contentDocument;
      if (!frameWindow || !doc) return;
      const maxScroll = Math.max(0, doc.documentElement.scrollHeight - frameWindow.innerHeight);
      frameWindow.scrollTo(0, maxScroll * target.chapterFraction);
      reportScrollProgress();
    },
    [applyPage, chapterIndex, chapterWeights, epub, mode, readPageMetrics, reportScrollProgress]
  );

  const formatProgressLabel = useCallback(
    (progress: number) => {
      if (!epub) return '';
      const target = resolveEpubSeekTarget(progress, chapterWeights);
      if (!target) return '';
      const percent = Math.round(Math.min(1, Math.max(0, progress)) * 100);
      return `${target.chapterIndex + 1} / ${chapterWeights.length} · ${percent}%`;
    },
    [chapterWeights, epub]
  );

  const turn = useCallback(
    (direction: 'prev' | 'next') => {
      const frame = frameRef.current;
      if (!epub || !frameReady || !frame) return;

      if (mode === 'page') {
        const metrics = readPageMetrics();
        if (!metrics) return;

        if (direction === 'next' && pageIndex >= metrics.total - 1) {
          jumpToChapter(chapterIndex + 1);
          return;
        }
        if (direction === 'prev' && pageIndex <= 0) {
          jumpToChapter(chapterIndex - 1);
          return;
        }
        applyPage(pageIndex + (direction === 'next' ? 1 : -1));
        return;
      }

      jumpToChapter(chapterIndex + (direction === 'next' ? 1 : -1));
    },
    [applyPage, epub, chapterIndex, frameReady, jumpToChapter, mode, pageIndex, readPageMetrics]
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      // display:none 的 Tab 里根节点没有布局盒，此时不响应，避免两个预览 Tab 互相翻章。
      if (!rootRef.current?.getClientRects().length) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('[role="slider"]')) return;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        turn('prev');
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        turn('next');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [turn]);

  const handleFrameLoad = useCallback(() => {
    setFrameReady(true);
    setChapterLoading(false);

    const frame = frameRef.current;
    const frameWindow = frame?.contentWindow;
    const doc = frame?.contentDocument;
    if (!frameWindow || !doc) return;

    if (mode === 'page') {
      applyPage(0);
      window.requestAnimationFrame(() => {
        const metrics = readPageMetrics(0);
        const seek = pendingSeekRef.current;
        if (seek === null) return;
        pendingSeekRef.current = null;
        if (!metrics) return;
        const targetPage = getEpubPageIndex(seek, metrics.total);
        applyPage(targetPage);
        readPageMetrics(targetPage);
      });
    } else {
      const seek = pendingSeekRef.current;
      pendingSeekRef.current = null;
      if (seek !== null) {
        const maxScroll = Math.max(0, doc.documentElement.scrollHeight - frameWindow.innerHeight);
        frameWindow.scrollTo(0, maxScroll * seek);
        pendingFragmentRef.current = null;
      } else if (pendingFragmentRef.current) {
        doc.getElementById(pendingFragmentRef.current)?.scrollIntoView({ block: 'start' });
        pendingFragmentRef.current = null;
      } else if (pendingScrollRef.current !== null) {
        frameWindow.scrollTo(0, pendingScrollRef.current);
        pendingScrollRef.current = null;
      } else {
        frameWindow.scrollTo(0, 0);
      }
      reportScrollProgress();
    }

    const onFrameKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'ArrowLeft') turn('prev');
      else if (event.key === 'ArrowRight') turn('next');
    };
    frameWindow.addEventListener('keydown', onFrameKeyDown);

    const onFrameScroll = (): void => {
      if (mode === 'page') {
        readPageMetrics();
        return;
      }
      if (scrollProgressFrameRef.current) return;
      scrollProgressFrameRef.current = window.requestAnimationFrame(() => {
        scrollProgressFrameRef.current = 0;
        reportScrollProgress();
      });
    };
    frameWindow.addEventListener('scroll', onFrameScroll, { passive: true });

    const onFrameClick = (event: MouseEvent): void => {
      const anchor = (event.target as Element | null)?.closest('a[href]');
      if (!anchor || !epub) return;
      const href = anchor.getAttribute('href') ?? '';
      const target = resolveEpubChapterHref(epub, chapterIndex, href);
      if (!target) return;
      event.preventDefault();
      jumpToChapter(target.chapterIndex, target.fragment);
    };
    doc.addEventListener('click', onFrameClick);
  }, [
    applyPage,
    epub,
    chapterIndex,
    jumpToChapter,
    mode,
    readPageMetrics,
    reportScrollProgress,
    turn,
  ]);

  const jumpTo = useCallback(
    (item: EpubTocItem, sectionIndex: number | null) => {
      const index = sectionIndex ?? item.sectionIndex;
      if (index === undefined || index === null) return;
      const fragment = item.href?.includes('#') ? item.href.split('#')[1] : undefined;
      jumpToChapter(index, fragment);
    },
    [jumpToChapter]
  );

  return (
    <div ref={rootRef} className="flex h-full min-h-0 flex-col">
      <EpubToolbar
        tocOpen={tocOpen}
        onToggleToc={() => setTocOpen(value => !value)}
        mode={mode}
        onModeChange={setMode}
        title={chapter?.title ?? ''}
        percentage={percentage}
        pageLabel={
          mode === 'page' && pageInfo ? `${pageInfo.current} / ${pageInfo.total} 页` : undefined
        }
        typography={typography}
        onTypographyChange={setTypography}
      />

      <div className="flex min-h-0 flex-1">
        {tocOpen && (
          <>
            <aside style={{ width: tocWidth.width }} className="shrink-0 overflow-hidden">
              <EpubOutline
                toc={toc}
                sections={sections}
                currentSectionIndex={chapterIndex}
                onJump={jumpTo}
                onClose={() => setTocOpen(false)}
              />
            </aside>
            <ResizeHandle label="调整目录宽度" onResize={tocWidth.resize} />
          </>
        )}

        <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden bg-background">
          <div className="relative min-h-0 flex-1 overflow-hidden">
            <iframe
              ref={frameRef}
              key={frameKey}
              title={chapter?.title ?? detail.resource.name}
              sandbox="allow-same-origin"
              srcDoc={srcDoc}
              className={cn('h-full w-full border-0 bg-background', !frameReady && 'invisible')}
              onLoad={handleFrameLoad}
            />

            <button
              type="button"
              title={mode === 'page' ? '上一页' : '上一章'}
              aria-label={mode === 'page' ? '上一页' : '上一章'}
              disabled={loading || chapterLoading || !frameReady}
              className="absolute left-2 top-1/2 z-10 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-stroke-3 bg-background/90 shadow-sm hover:bg-secondary disabled:opacity-30"
              onMouseDown={event => event.preventDefault()}
              onClick={() => turn('prev')}
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              title={mode === 'page' ? '下一页' : '下一章'}
              aria-label={mode === 'page' ? '下一页' : '下一章'}
              disabled={loading || chapterLoading || !frameReady}
              className="absolute right-2 top-1/2 z-10 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-stroke-3 bg-background/90 shadow-sm hover:bg-secondary disabled:opacity-30"
              onMouseDown={event => event.preventDefault()}
              onClick={() => turn('next')}
            >
              <ChevronRight className="h-4 w-4" />
            </button>

            {(loading || chapterLoading) && !error && (
              <div className="absolute inset-0 z-20 flex items-center justify-center gap-2 bg-background text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                {loading ? '正在打开 EPUB…' : '正在排版…'}
              </div>
            )}

            {error && (
              <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-background px-6 text-center text-sm text-muted-foreground">
                <span>无法打开 EPUB：{error}</span>
                <button
                  type="button"
                  onClick={() => setReloadKey(value => value + 1)}
                  className="flex h-8 items-center gap-1.5 rounded-md border border-stroke-3 px-3 text-xs text-foreground hover:bg-secondary"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  重试
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {epub && (
        <EpubProgressBar
          progress={bookProgress}
          formatLabel={formatProgressLabel}
          onStep={turn}
          onSeek={seekToProgress}
          disabled={loading || chapterLoading || !frameReady}
        />
      )}
    </div>
  );
});
