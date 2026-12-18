import type { TaskOpFailureReason } from '@shared/types/task';
import type {
  ProcessingAttempt,
  ProcessingEmbeddingStageStatus,
  ProcessingOcrStageStatus,
  ResourceProcessingStatusView,
} from '@shared/types/processing-status';

/** 徽标语义色；与 Badge 的 tone 取值一致。 */
export type ProcessingDisplayTone = 'default' | 'info' | 'warn' | 'success' | 'danger';

export type OcrDisplayCode =
  | 'queued'
  | 'running'
  | 'paused'
  | 'failed'
  | 'unrecognized'
  | 'suggested'
  | 'recognized';

export type ChunkDisplayCode = 'unchunked' | 'complete' | 'expired';

export type EmbeddingDisplayCode =
  | 'queued'
  | 'running'
  | 'paused'
  | 'failed'
  | 'not_generated'
  | 'complete'
  | 'expired';

export interface ProcessingDisplay {
  code: OcrDisplayCode | ChunkDisplayCode | EmbeddingDisplayCode;
  label: string;
  tone: ProcessingDisplayTone;
}

export interface ResourceProcessingDisplay {
  ocr: (ProcessingDisplay & { code: OcrDisplayCode }) | null;
  chunk: (ProcessingDisplay & { code: ChunkDisplayCode }) | null;
  embedding: (ProcessingDisplay & { code: EmbeddingDisplayCode }) | null;
}

/** 有 task 尝试时显示尝试状态，优先于产物状态。 */
function attemptDisplay(
  attempt: ProcessingAttempt,
  runningLabel: string,
  failedLabel: string
): ProcessingDisplay | null {
  switch (attempt.status) {
    case 'queued':
      return { code: 'queued', label: '排队中', tone: 'info' };
    case 'running':
      return { code: 'running', label: runningLabel, tone: 'info' };
    case 'paused':
      return { code: 'paused', label: '已暂停', tone: 'warn' };
    case 'failed':
      return { code: 'failed', label: failedLabel, tone: 'danger' };
  }
}

/** 分片过期只针对 PDF；OCR 已完成且早于当前分片时成立。 */
export function isChunkExpired(view: ResourceProcessingStatusView): boolean {
  const { ocr, chunk } = view;
  return (
    ocr?.productState === 'complete' &&
    chunk?.productState === 'complete' &&
    ocr.completedAt !== null &&
    chunk.completedAt !== null &&
    ocr.completedAt > chunk.completedAt
  );
}

/** 扫描 PDF 尚无 OCR 产物时，没有可供分片的正文。 */
export function isChunkBlockedByOcr(view: ResourceProcessingStatusView): boolean {
  return (
    view.format === 'pdf' && view.hasTextLayer === false && view.ocr?.productState !== 'complete'
  );
}

/** 只有完整且未过期的分片，才是向量化的有效输入。 */
export function isChunkReadyForEmbedding(view: ResourceProcessingStatusView): boolean {
  return view.chunk?.productState === 'complete' && !isChunkExpired(view);
}

/**
 * 向量化过期：模型指纹不一致、分片在向量之后变化，或当前表里还留着对不上分片的旧向量。
 * 产物为无时不算过期。
 */
export function isEmbeddingExpired(view: ResourceProcessingStatusView): boolean {
  const embedding = view.embedding;
  if (!embedding || embedding.productState !== 'complete') return false;
  if (!isChunkReadyForEmbedding(view)) return true;
  if (
    embedding.currentModelFingerprint !== null &&
    embedding.modelFingerprint !== embedding.currentModelFingerprint
  ) {
    return true;
  }
  if (embedding.orphanedVectorCount > 0) return true;

  const chunkedAt = view.chunk?.chunkedAt ?? null;
  return embedding.completedAt !== null && chunkedAt !== null && chunkedAt > embedding.completedAt;
}

/** 把后端两维状态和附加信息推导成界面文案；不修改后端状态。 */
export function resolveProcessingDisplay(
  view: ResourceProcessingStatusView
): ResourceProcessingDisplay {
  return {
    ocr: resolveOcrDisplay(view.ocr, view.hasTextLayer),
    chunk: resolveChunkDisplay(view),
    embedding: resolveEmbeddingDisplay(view),
  };
}

/** 前置未满足时状态位显示的原因；不是渲染状态，也不进入计数或筛选。 */
export function describeProcessingBlockedReason(
  view: ResourceProcessingStatusView,
  stage: 'chunk' | 'embedding'
): string | null {
  if (resolveProcessingDisplay(view)[stage] !== null) return null;
  if (stage === 'chunk') return '需要完成文字识别';
  return isChunkExpired(view) ? '需要重新分片' : '需要完成正文分片';
}

function resolveOcrDisplay(
  ocr: ProcessingOcrStageStatus | null,
  hasTextLayer: boolean | null
): (ProcessingDisplay & { code: OcrDisplayCode }) | null {
  if (!ocr) return null;

  const attempt = ocr.attempt ? attemptDisplay(ocr.attempt, '识别中', '识别失败') : null;
  if (attempt) return attempt as ProcessingDisplay & { code: OcrDisplayCode };

  if (ocr.productState === 'complete') {
    return { code: 'recognized', label: '已识别', tone: 'success' };
  }
  if (hasTextLayer === false) {
    return { code: 'suggested', label: '建议识别', tone: 'warn' };
  }
  return { code: 'unrecognized', label: '未识别', tone: 'default' };
}

function resolveChunkDisplay(
  view: ResourceProcessingStatusView
): (ProcessingDisplay & { code: ChunkDisplayCode }) | null {
  const chunk = view.chunk;
  if (!chunk) return null;
  if (chunk.productState !== 'complete') {
    if (isChunkBlockedByOcr(view)) return null;
    return { code: 'unchunked', label: '未分片', tone: 'default' };
  }
  if (isChunkExpired(view)) return { code: 'expired', label: '已过期', tone: 'warn' };
  return { code: 'complete', label: '已完成', tone: 'success' };
}

function resolveEmbeddingDisplay(
  view: ResourceProcessingStatusView
): (ProcessingDisplay & { code: EmbeddingDisplayCode }) | null {
  const embedding = view.embedding;
  if (!embedding) return null;

  const attempt = embedding.attempt
    ? attemptDisplay(embedding.attempt, '向量化中', '向量化失败')
    : null;
  if (attempt) return attempt as ProcessingDisplay & { code: EmbeddingDisplayCode };

  if (embedding.productState !== 'complete') {
    if (!isChunkReadyForEmbedding(view)) return null;
    return { code: 'not_generated', label: '未生成', tone: 'default' };
  }
  if (isEmbeddingExpired(view)) return { code: 'expired', label: '已过期', tone: 'warn' };
  return { code: 'complete', label: '已生成', tone: 'success' };
}

export interface ProcessingProgress {
  finished: number;
  total: number;
  ratio: number;
}

/** OCR 进度：活动任务优先，没有任务时返回已识别页数 / 总页数。 */
export function resolveOcrProgress(ocr: ProcessingOcrStageStatus): ProcessingProgress | null {
  const task = ocr.attempt?.progress;
  if (task && task.total > 0) {
    return {
      finished: task.finished,
      total: task.total,
      ratio: Math.min(task.finished / task.total, 1),
    };
  }
  if (ocr.pageCount !== null && ocr.pageCount > 0) {
    return {
      finished: ocr.donePages,
      total: ocr.pageCount,
      ratio: Math.min(ocr.donePages / ocr.pageCount, 1),
    };
  }
  return null;
}

/** 向量化任务进度；没有进度时返回 null。 */
export function resolveEmbeddingProgress(
  embedding: ProcessingEmbeddingStageStatus
): ProcessingProgress | null {
  const task = embedding.attempt?.progress;
  if (!task || task.total <= 0) return null;
  return {
    finished: task.finished,
    total: task.total,
    ratio: Math.min(task.finished / task.total, 1),
  };
}

const TASK_OP_FAILURE_TEXT: Record<TaskOpFailureReason, string> = {
  not_found: '任务已结束',
  wrong_status: '任务状态已变化，请刷新后重试',
  still_running: '上一轮执行还没停止，请稍后再试',
  unsupported: '该任务不支持这个操作',
  abort_timeout: '任务未能及时停止',
};

/** 任务操作被拒绝时的提示文案。 */
export function describeTaskOpFailure(reason: TaskOpFailureReason): string {
  return TASK_OP_FAILURE_TEXT[reason];
}
