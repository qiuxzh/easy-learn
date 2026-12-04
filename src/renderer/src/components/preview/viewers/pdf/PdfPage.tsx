import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { PDFDocumentProxy, PDFPageProxy, RenderTask } from 'pdfjs-dist/legacy/build/pdf.mjs';

export interface PdfPageProps {
  pdf: PDFDocumentProxy;
  pageNumber: number;
  scale: number;
  /** 首页尺寸，用于第一帧先撑出正确大小的白纸，真实尺寸渲染后校正。 */
  baseSize: { width: number; height: number };
  /**
   * 视口内的页立刻渲染；只为滚动平滑预挂的邻页等到主线程空闲再渲染。
   * 翻到新页时真正要看的只有一两页，让它们先画完，别被预渲染的邻页排队拖慢。
   */
  eager: boolean;
  /**
   * 该页已有的缩略图位图（dataURL），整页渲染完成前先铺上去占位。
   * 从缩略图跳页时手上正好有它，把「白纸等 200ms」变成「糊一帧再变清楚」。
   */
  previewSrc?: string | null;
}

/** 被主动取消的渲染/文字层任务会以这两个异常名收场，不该当成失败打日志。 */
const CANCEL_ERROR_NAMES = new Set(['RenderingCancelledException', 'AbortException']);

/** 连续缩放时合并重渲：停下这么久之后才按最终倍率重画一次。 */
const ZOOM_RENDER_DELAY = 140;

/**
 * 单张画布的像素上限。
 *
 * 3 倍放大 + 2 倍 DPR 时，一页 A4 就是 3500×5000 = 1800 万像素，光栅化要几百毫秒，
 * 主线程直接被占住。超过上限就按比例降采样：字会略软，但缩放跟得上手。
 */
const MAX_CANVAS_PIXELS = 16_000_000;

/** 等到主线程空闲再执行；不支持 idle 回调时退回定时器。 */
function scheduleIdle(task: () => void): () => void {
  if (typeof window.requestIdleCallback === 'function') {
    const id = window.requestIdleCallback(task, { timeout: 300 });
    return () => window.cancelIdleCallback(id);
  }
  const id = window.setTimeout(task, 150);
  return () => window.clearTimeout(id);
}

/**
 * 单页渲染单元：canvas 位图 + 可选文字层。
 *
 * 滚动与翻页两种容器共用这一个组件，切换模式只换容器、不重建文档。
 * 文字层只提供浏览器原生的选中与复制，不向对话暴露任何状态。
 * 纸张恒为白底：它是内容色而不是主题色，不随暗色模式翻转。
 *
 * 缩放分两步：先按比例把旧位图撑开（布局阶段，肉眼无断档），再在停手后重画清晰位图。
 * 一步到位地等重画，就是「纸变大了、字没变大」的那段空白。
 */
export const PdfPage = memo(function PdfPage({
  pdf,
  pageNumber,
  scale,
  baseSize,
  eager,
  previewSrc,
}: PdfPageProps) {
  /** 页在 1 倍下的真实尺寸；首帧先用首页尺寸占位，渲染回来后校正。 */
  const [intrinsic, setIntrinsic] = useState(baseSize);
  /** 纸张尺寸由倍率实时算出：等渲染回来再 setState 的话，纸会比内容晚一步变大。 */
  const width = intrinsic.width * scale;
  const height = intrinsic.height * scale;

  /** 整页位图是否已经画好；没画好时先把缩略图铺上去。 */
  const [previewing, setPreviewing] = useState(Boolean(previewSrc));
  const canvasHost = useRef<HTMLDivElement>(null);
  const textLayerHost = useRef<HTMLDivElement>(null);
  /** canvas 与文字层的公共变换层：重渲期间用它把旧位图先撑开，画面才不中断。 */
  const contentRef = useRef<HTMLDivElement>(null);
  const pageRef = useRef<PDFPageProxy | null>(null);
  /** 渲染序列号：快速缩放或翻页时丢掉过期结果。 */
  const sequence = useRef(0);
  const renderTask = useRef<RenderTask | null>(null);
  const textLayer = useRef<pdfjs.TextLayer | null>(null);
  /** 已完成的「页号@倍率」，用来避免 eager 翻转时把同一页重画一遍。 */
  const renderedKey = useRef<string | null>(null);
  /** 屏幕上这块位图是按哪个倍率画的；null 表示还没有位图。 */
  const paintedScale = useRef<number | null>(null);
  /** 当前这一轮渲染的启动入口：预挂的邻页滚进视口时用它立刻开画。 */
  const startRef = useRef<(() => void) | null>(null);
  /** eager 的最新值，供只在页号/倍率变化时才运行的渲染 effect 读取。 */
  const eagerRef = useRef(eager);

  // 倍率一变就把旧位图按比例撑开。新位图要几十到几百毫秒才画得出来，
  // 这期间不撑开，纸放大了、字还停在原尺寸，看起来就是「卡住一下再蹦出来」。
  useLayoutEffect(() => {
    const element = contentRef.current;
    if (!element) return;
    const painted = paintedScale.current;
    element.style.transform =
      painted !== null && painted !== scale ? `scale(${scale / painted})` : '';
  }, [scale]);

  useEffect(() => {
    const key = `${pageNumber}@${scale}`;
    if (renderedKey.current === key) {
      startRef.current = null;
      return;
    }

    let cancelled = false;
    let started = false;
    let cancelSchedule: (() => void) | null = null;
    const current = ++sequence.current;

    const renderPage = async (): Promise<void> => {
      const page = await pdf.getPage(pageNumber);
      if (cancelled) return;
      pageRef.current = page;

      // 每页都用自己的 viewport：PDF 允许横竖混排，复用首页尺寸会拉伸画布、
      // 让文字层与位图错位，选区会偏。
      const viewport = page.getViewport({ scale });
      if (cancelled) return;

      // 位图按 DPR 加密，但 canvas 的布局尺寸必须留在 zoom 空间——
      // 文字层的盒子与它同处这个空间，否则超出的 span 会被裁掉，选区短一截。
      const dpr = window.devicePixelRatio || 1;
      const pixels = viewport.width * viewport.height * dpr * dpr;
      const effectiveDpr =
        pixels > MAX_CANVAS_PIXELS ? dpr * Math.sqrt(MAX_CANVAS_PIXELS / pixels) : dpr;

      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width * effectiveDpr);
      canvas.height = Math.round(viewport.height * effectiveDpr);
      canvas.style.width = `${viewport.width}px`;
      canvas.style.height = `${viewport.height}px`;
      canvas.style.display = 'block';

      // 必须留住 RenderTask：只靠序列号丢弃结果的话，旧倍率的渲染仍会在 worker
      // 里做到底，快速缩放时等于排了一队没人要的活。
      const task = page.render({
        canvas,
        viewport,
        transform: effectiveDpr === 1 ? undefined : [effectiveDpr, 0, 0, effectiveDpr, 0, 0],
      });
      renderTask.current = task;
      await task.promise;

      if (cancelled || sequence.current !== current) return;
      renderTask.current = null;
      canvasHost.current?.replaceChildren(canvas);

      // 新位图本身就是对齐尺寸的，撤掉撑开变换；两件事在同一帧完成，不会闪。
      paintedScale.current = scale;
      if (contentRef.current) contentRef.current.style.transform = '';
      setPreviewing(false);
      setIntrinsic(previous => {
        const next = { width: viewport.width / scale, height: viewport.height / scale };
        return previous.width === next.width && previous.height === next.height ? previous : next;
      });

      const container = textLayerHost.current;
      if (!container) return;
      container.replaceChildren();
      container.style.width = `${viewport.width}px`;
      container.style.height = `${viewport.height}px`;
      const layer = new pdfjs.TextLayer({
        textContentSource: page.streamTextContent(),
        container,
        viewport,
      });
      textLayer.current = layer;
      await layer.render();
      if (cancelled || sequence.current !== current) return;
      textLayer.current = null;
      renderedKey.current = key;
    };

    /** 幂等：空闲回调、缩放定时器与「变可见」的唤醒都可能调它，只该真正启动一次。 */
    const start = (): void => {
      if (started) return;
      started = true;
      void renderPage().catch(error => {
        if (cancelled) return;
        const name = error instanceof Error ? error.name : '';
        if (CANCEL_ERROR_NAMES.has(name)) return;
        console.warn('[pdf-viewer] render page failed:', pageNumber, error);
      });
    };
    startRef.current = start;

    let cancelZoomDelay: (() => void) | null = null;
    if (eagerRef.current) {
      if (paintedScale.current === null) {
        // 还没画过：立刻画，别让空白多停一帧
        start();
      } else {
        // 已经有一张旧位图在屏幕上撑着：连续缩放时合并成一次重渲
        const timer = window.setTimeout(start, ZOOM_RENDER_DELAY);
        cancelZoomDelay = () => window.clearTimeout(timer);
      }
    } else {
      cancelSchedule = scheduleIdle(start);
    }

    return () => {
      startRef.current = null;
      cancelled = true;
      cancelSchedule?.();
      cancelZoomDelay?.();
      sequence.current += 1;
      // 先取消在跑的任务，再释放页面资源；反过来会让 cleanup 与渲染并发。
      renderTask.current?.cancel();
      renderTask.current = null;
      textLayer.current?.cancel();
      textLayer.current = null;
      pageRef.current?.cleanup();
      pageRef.current = null;
    };
  }, [pdf, pageNumber, scale]);

  // 预挂的邻页滚进视口：立刻开画，不等空闲回调。start 是幂等的，
  // 已经在跑的那次不会被取消，避免「等空闲时刚好被看见」而白画一遍。
  useEffect(() => {
    eagerRef.current = eager;
    if (eager) startRef.current?.();
  }, [eager]);

  return (
    <div
      className="relative shrink-0 overflow-hidden shadow-[0_1px_3px_rgba(15,17,21,.14),0_8px_24px_rgba(15,17,21,.07)]"
      style={{ width, height, backgroundColor: '#fff' }}
    >
      {/* 变换层与画布容器分开：canvas 由命令式 replaceChildren 塞进去，React 不能管那个容器 */}
      <div ref={contentRef} className="absolute inset-0 origin-top-left">
        <div ref={canvasHost} className="absolute inset-0" />
        <div ref={textLayerHost} className="textLayer" />
      </div>
      {previewing && previewSrc ? (
        <img
          src={previewSrc}
          alt=""
          draggable={false}
          className="pointer-events-none absolute inset-0 h-full w-full object-contain"
        />
      ) : null}
    </div>
  );
});
