import type { TaskError, TaskProgress, TaskStatus } from './task';
import type { ResourceFormat } from './library';

/** 资料处理的三个阶段。 */
export type ProcessingStage = 'ocr' | 'chunk' | 'embedding';

/** 对某个阶段当前尝试的 task 操作。 */
export type ProcessingAttemptAction = 'pause' | 'resume' | 'cancel' | 'retry';

/** 对某份资料当前阶段的尝试执行操作。 */
export interface ProcessingAttemptActionInput {
  resourceId: string;
  stage: 'ocr' | 'embedding';
  action: ProcessingAttemptAction;
}

/**
 * 产物完备度。
 *
 * 只有「无」和「完整」；已经写入的部分页或部分向量不单独成为一种产物状态。
 */
export type ProductState = 'none' | 'complete';

/** 当前阶段任务的最小状态投影；front-end 不读取 TaskSnapshot。 */
export interface ProcessingAttempt {
  taskId: string;
  status: TaskStatus;
  progress: TaskProgress | null;
  error: TaskError | null;
}

/** 一个资料阶段的完整后端状态：产物状态 + task 尝试状态。 */
export interface ProcessingStageStatus {
  stage: ProcessingStage;
  productState: ProductState;
  completedAt: number | null;
  modelFingerprint: string | null;
  attempt: ProcessingAttempt | null;
}

export interface ProcessingOcrStageStatus extends ProcessingStageStatus {
  pageCount: number | null;
  donePages: number;
}

export interface ProcessingChunkStageStatus extends ProcessingStageStatus {
  chunkCount: number;
  chunkedAt: number | null;
}

export interface ProcessingEmbeddingStageStatus extends ProcessingStageStatus {
  /** 当前模型下仍能对上现存分片的向量数。 */
  vectorCount: number;
  /** 分片已经被换掉、当前模型表里仍残留的向量数。 */
  orphanedVectorCount: number;
  /** 当前选中的向量模型名；没有配置当前模型时为 null。 */
  modelLabel: string | null;
  /** 当前模型指纹；没有配置当前模型时为 null。 */
  currentModelFingerprint: string | null;
  /** 其他模型留下的向量；当前模型还没有向量时用于界面说明。 */
  previousModel: { label: string; vectorCount: number } | null;
}

/** 资料综合处理状态；显示状态由渲染层按 stage 状态和附加信息推导。 */
export interface ResourceProcessingStatusView {
  resourceId: string;
  /** 资料摘要，供全资料库状态列表直接展示。 */
  name: string;
  format: ResourceFormat;
  /** 从资料库根开始的目录路径，段间用 " / " 连接。 */
  folderPath: string;
  /** 读取时的状态中心全局修订号，用于丢弃乱序返回的旧快照。 */
  revision: number;
  hasTextLayer: boolean | null;
  ocr: ProcessingOcrStageStatus | null;
  chunk: ProcessingChunkStageStatus | null;
  embedding: ProcessingEmbeddingStageStatus | null;
}

/** 页面级处理能力；未配置只提示，不参与资料状态、分组与计数。 */
export interface ProcessingCapabilities {
  ocrAvailable: boolean;
  embeddingAvailable: boolean;
}

/** 状态中心推给渲染层的状态变更通知。 */
export interface ProcessingStatusChangedEvent {
  /** 本次变更后的状态中心全局修订号。 */
  revision: number;
  resourceIds: string[];
}
