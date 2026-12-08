import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import pdfWorkerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import type {
  PDFDocumentLoadingTask,
  PDFDocumentProxy,
  PDFWorker,
} from 'pdfjs-dist/legacy/build/pdf.mjs';

/**
 * PDF viewer 的文档层：pdf.js 加载、每份文档独立的 worker、首页尺寸。
 *
 * worker 由文档独占：pdf.js 的 task.destroy() 会向 worker 发送全局 Terminate，
 * 多份文档共用一个 worker 时，关闭任意一份都会让其余文档的页面请求永远挂起。
 *
 * 只能用 legacy 构建：默认构建用了 Chromium 124 没有的 Promise.try。
 * 不用 workerSrc：file:// 下 pdf.js 会把 worker 包成 blob，CSP 拦截后退化为主线程 fake worker。
 * 不用 GlobalWorkerOptions.workerPort：它是全局单例，并发加载会互相覆盖。
 * useWorkerFetch:false，资源 URL 一律用 document.baseURI 拼成绝对地址。
 */

const PDFJS_ASSET_BASE = new URL('pdfjs/', document.baseURI).href;

export interface PdfDocumentHandle {
  pdf: PDFDocumentProxy;
  destroy: () => Promise<void>;
}

/**
 * 取文件字节并打开文档。
 *
 * worker 的生命周期随返回的 handle 走，调用方必须调用 destroy 释放；
 * task.destroy() 不会结束外部传入的 PDFWorker，销毁时由这里显式处理。
 *
 * @param url 文档地址，按 document.baseURI 解析
 * @returns 文档代理与释放函数
 * @throws 文件读取、worker 初始化或 PDF 解析失败
 */
export async function loadPdfDocument(url: string): Promise<PdfDocumentHandle> {
  const buffer = await (await fetch(url)).arrayBuffer();
  const worker = new Worker(pdfWorkerUrl, { type: 'module' });
  let pdfWorker: PDFWorker;
  try {
    pdfWorker = pdfjs.PDFWorker.create({ port: worker });
  } catch (error) {
    worker.terminate();
    throw error;
  }

  let task: PDFDocumentLoadingTask | null = null;
  try {
    task = pdfjs.getDocument({
      data: new Uint8Array(buffer),
      cMapUrl: `${PDFJS_ASSET_BASE}cmaps/`,
      cMapPacked: true,
      standardFontDataUrl: `${PDFJS_ASSET_BASE}standard_fonts/`,
      wasmUrl: `${PDFJS_ASSET_BASE}wasm/`,
      iccUrl: `${PDFJS_ASSET_BASE}iccs/`,
      worker: pdfWorker,
      useWorkerFetch: false,
      useSystemFonts: true,
    });
    const pdf = await task.promise;
    const loadingTask = task;
    return {
      pdf,
      destroy: async () => {
        try {
          await loadingTask.destroy();
        } finally {
          pdfWorker.destroy();
          worker.terminate();
        }
      },
    };
  } catch (error) {
    if (task) await task.destroy().catch(() => undefined);
    pdfWorker.destroy();
    worker.terminate();
    throw error;
  }
}

/**
 * 只取第一页尺寸，作为整份文档的占位基准。
 *
 * 实测 30 份真实/合成样本共 965 页里，与首页尺寸不同的页为 0；
 * 每页渲染时仍会用该页自己的 viewport，这里只用于撑准滚动条。
 */
export async function readBasePageSize(
  pdf: PDFDocumentProxy
): Promise<{ width: number; height: number }> {
  const page = await pdf.getPage(1);
  const viewport = page.getViewport({ scale: 1 });
  return { width: viewport.width, height: viewport.height };
}
