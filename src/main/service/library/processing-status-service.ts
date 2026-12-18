import type { EmbeddingConfig, OcrConfig } from '@main/contracts/config';
import type { ResourceEntity } from '@main/contracts/resource';
import type { ResourceRepo } from '@main/contracts/resource-repo';
import type { ResourceChunkRepo, ResourceOcrPageRepo } from '@main/contracts/resource-ocr-repo';
import type { EmbedIndexRepo, EmbedVectorRepo } from '@main/contracts/embed-repo';
import type {
  ResourceProcessingStatusRecord,
  ResourceProcessingStatusRepo,
} from '@main/contracts/resource-processing-status';
import type { TaskEntity, TaskEvent } from '@main/contracts/task';
import type { TaskRepo } from '@main/contracts/task-repo';
import type { UiEventPublisher } from '@main/contracts/ui-event-publisher';
import type {
  ProcessingAttempt,
  ProcessingAttemptAction,
  ProcessingCapabilities,
  ProcessingChunkStageStatus,
  ProcessingEmbeddingStageStatus,
  ProcessingOcrStageStatus,
  ProcessingStage,
  ProcessingStageStatus,
  ResourceProcessingStatusView,
} from '@shared/types/processing-status';
import { modelFingerprint } from '@shared/utils/embedding-identity';
import { log } from '@main/logging';
import { readActiveEntry } from '@main/service/etl/embedding';
import { parsePdfDocMeta } from './doc-meta';
import { LIBRARY_OCR_TASK_TYPE, type LibraryOcrService } from './library-ocr-service';
import type { LibraryService } from './library-service';
import type { ResourceEmbeddingService } from './resource-embedding-service';
import type { TaskScheduler } from '@main/service/task/task-scheduler';
import type { TaskOpResult } from '@shared/types/task';
import type { ResourceChunkStateDTO, ResourceFormat } from '@shared/types/library';
import { RESOURCE_EMBEDDING_TASK_TYPE } from './resource-embedding-task';

export interface ProcessingStatusServiceDeps {
  statusRepo: ResourceProcessingStatusRepo;
  resourceRepo: Pick<ResourceRepo, 'findById' | 'findDocMeta' | 'listFiles'>;
  pageRepo: Pick<ResourceOcrPageRepo, 'countPages' | 'latestUpdatedAt'>;
  chunkRepo: Pick<ResourceChunkRepo, 'statByResource'>;
  embedIndexRepo: Pick<EmbedIndexRepo, 'findByFingerprint' | 'listAll'>;
  embedVectorRepo: Pick<EmbedVectorRepo, 'statBySource' | 'countBySource'>;
  embeddingConfig: EmbeddingConfig;
  ocrConfig: OcrConfig;
  taskRepo: Pick<TaskRepo, 'list' | 'findById'>;
  taskService: Pick<TaskScheduler, 'pause' | 'resume' | 'cancel' | 'retry'>;
  libraryOcrService: Pick<LibraryOcrService, 'start'>;
  resourceEmbeddingService: Pick<ResourceEmbeddingService, 'start'>;
  libraryService: Pick<LibraryService, 'chunkResource'>;
  /** 状态变化出口；测试可省略。 */
  events?: Pick<UiEventPublisher, 'publish'>;
  /** 当前时间，测试可覆盖。 */
  now?: () => number;
}

/**
 * 资料综合状态中心。
 *
 * 产物状态由写路径显式刷新到投影；task 尝试状态在读取时从 task 表合并。
 * 前端只读取这里返回的后端状态，并订阅这里发出的变更通知。
 */
export class ProcessingStatusService {
  private readonly statusRepo: ResourceProcessingStatusRepo;
  private readonly resourceRepo: Pick<ResourceRepo, 'findById' | 'findDocMeta' | 'listFiles'>;
  private readonly pageRepo: Pick<ResourceOcrPageRepo, 'countPages' | 'latestUpdatedAt'>;
  private readonly chunkRepo: Pick<ResourceChunkRepo, 'statByResource'>;
  private readonly embedIndexRepo: Pick<EmbedIndexRepo, 'findByFingerprint' | 'listAll'>;
  private readonly embedVectorRepo: Pick<EmbedVectorRepo, 'statBySource' | 'countBySource'>;
  private readonly embeddingConfig: EmbeddingConfig;
  private readonly ocrConfig: OcrConfig;
  private readonly taskRepo: Pick<TaskRepo, 'list' | 'findById'>;
  private readonly taskService: Pick<TaskScheduler, 'pause' | 'resume' | 'cancel' | 'retry'>;
  private readonly libraryOcrService: Pick<LibraryOcrService, 'start'>;
  private readonly resourceEmbeddingService: Pick<ResourceEmbeddingService, 'start'>;
  private readonly libraryService: Pick<LibraryService, 'chunkResource'>;
  private readonly events?: Pick<UiEventPublisher, 'publish'>;
  private readonly now: () => number;
  /**
   * 全局单调修订号：状态写入或 task 事件发布通知时自增，随阶段视图返回。
   * 只在进程内存中使用，供渲染层判断响应新旧、丢弃乱序旧结果；不持久化。
   */
  private revision = 0;
  /** task 事件只有 taskId；把当前已知的 taskId 映射到资料，用于进度与终态通知。 */
  private readonly taskResourceIds = new Map<string, string>();

  constructor(deps: ProcessingStatusServiceDeps) {
    this.statusRepo = deps.statusRepo;
    this.resourceRepo = deps.resourceRepo;
    this.pageRepo = deps.pageRepo;
    this.chunkRepo = deps.chunkRepo;
    this.embedIndexRepo = deps.embedIndexRepo;
    this.embedVectorRepo = deps.embedVectorRepo;
    this.embeddingConfig = deps.embeddingConfig;
    this.ocrConfig = deps.ocrConfig;
    this.taskRepo = deps.taskRepo;
    this.taskService = deps.taskService;
    this.libraryOcrService = deps.libraryOcrService;
    this.resourceEmbeddingService = deps.resourceEmbeddingService;
    this.libraryService = deps.libraryService;
    this.events = deps.events;
    this.now = deps.now ?? Date.now;
  }

  /** 读取一份资料的综合后端状态；返回 null 表示资料不存在或不是文件。 */
  getResourceStatus(resourceId: string): ResourceProcessingStatusView | null {
    const resource = this.resourceRepo.findById(resourceId);
    if (!resource || resource.kind !== 'file') return null;
    return this.buildView(resource, this.taskRepo.list());
  }

  /**
   * 列出资料的综合后端状态。
   *
   * 传入 resourceIds 时按传入顺序返回存在的文件；省略时返回全部文件（按名称）。
   */
  listResourceStatuses(resourceIds?: readonly string[]): ResourceProcessingStatusView[] {
    const resources =
      resourceIds === undefined
        ? this.resourceRepo.listFiles()
        : [...new Set(resourceIds)]
            .map(resourceId => this.resourceRepo.findById(resourceId))
            .filter((resource): resource is ResourceEntity => resource?.kind === 'file');
    const tasks = this.taskRepo.list();
    return resources.map(resource => this.buildView(resource, tasks));
  }

  /** 页面级处理能力：只表示当前配置能不能新建 / 重试任务。 */
  getCapabilities(): ProcessingCapabilities {
    const ocrAvailable = Boolean(this.ocrConfig.get()?.['paddle-ocr']?.token?.trim());
    const embeddingAvailable = readActiveEntry(this.embeddingConfig) !== null;
    return { ocrAvailable, embeddingAvailable };
  }

  private buildView(
    resource: ResourceEntity,
    tasks: readonly TaskEntity[]
  ): ResourceProcessingStatusView {
    const resourceId = resource.id;
    const isPdf = resource.format === 'pdf';
    const isChunkable = isPdf || resource.format === 'epub';

    return {
      resourceId,
      name: resource.name,
      format: resource.format as ResourceFormat,
      folderPath: this.buildFolderPath(resource),
      revision: this.revision,
      hasTextLayer: isPdf
        ? (parsePdfDocMeta(this.resourceRepo.findDocMeta(resourceId))?.hasTextLayer ?? null)
        : null,
      ocr: isPdf ? this.buildOcrStatus(resourceId, tasks) : null,
      chunk: isChunkable ? this.buildChunkStatus(resourceId, tasks) : null,
      embedding: isChunkable ? this.buildEmbeddingStatus(resourceId, tasks) : null,
    };
  }

  /** 资料的展示目录路径，根固定叫「资料库」。 */
  private buildFolderPath(resource: ResourceEntity): string {
    const segments: string[] = [];
    const seen = new Set<string>([resource.id]);
    let parentId = resource.parentId;
    while (parentId !== null && !seen.has(parentId)) {
      seen.add(parentId);
      const parent = this.resourceRepo.findById(parentId);
      if (!parent) break;
      segments.unshift(parent.name);
      parentId = parent.parentId;
    }
    segments.unshift('资料库');
    return segments.join(' / ');
  }

  private buildOcrStatus(
    resourceId: string,
    tasks: readonly TaskEntity[]
  ): ProcessingOcrStageStatus {
    const meta = parsePdfDocMeta(this.resourceRepo.findDocMeta(resourceId));
    return {
      ...this.buildStage(resourceId, 'ocr', LIBRARY_OCR_TASK_TYPE, tasks),
      pageCount: meta?.pageCount ?? null,
      donePages: this.pageRepo.countPages(resourceId),
    };
  }

  private buildChunkStatus(
    resourceId: string,
    tasks: readonly TaskEntity[]
  ): ProcessingChunkStageStatus {
    const stat = this.chunkRepo.statByResource(resourceId);
    return {
      ...this.buildStage(resourceId, 'chunk', null, tasks),
      chunkCount: stat.chunkCount,
      chunkedAt: stat.chunkedAt,
    };
  }

  private buildEmbeddingStatus(
    resourceId: string,
    tasks: readonly TaskEntity[]
  ): ProcessingEmbeddingStageStatus {
    const stage = this.buildStage(resourceId, 'embedding', RESOURCE_EMBEDDING_TASK_TYPE, tasks);
    const entry = readActiveEntry(this.embeddingConfig);
    if (!entry) {
      return {
        ...stage,
        vectorCount: 0,
        orphanedVectorCount: 0,
        modelLabel: null,
        currentModelFingerprint: null,
        previousModel: null,
      };
    }

    const fingerprint = modelFingerprint({
      endpoint: entry.endpoint,
      modelId: entry.modelId,
    });
    const index = this.embedIndexRepo.findByFingerprint(fingerprint);
    if (!index) {
      return {
        ...stage,
        vectorCount: 0,
        orphanedVectorCount: 0,
        modelLabel: entry.label,
        currentModelFingerprint: fingerprint,
        previousModel: this.findPreviousVectors(resourceId, fingerprint),
      };
    }

    const stat = this.embedVectorRepo.statBySource(index.tableName, resourceId, 'resource');
    return {
      ...stage,
      vectorCount: stat.liveCount,
      orphanedVectorCount: Math.max(stat.count - stat.liveCount, 0),
      modelLabel: entry.label,
      currentModelFingerprint: fingerprint,
      previousModel: stat.count === 0 ? this.findPreviousVectors(resourceId, fingerprint) : null,
    };
  }

  /** 其他模型给这份资料留下的向量。 */
  private findPreviousVectors(
    resourceId: string,
    currentFingerprint: string
  ): { label: string; vectorCount: number } | null {
    let vectorCount = 0;
    let label: string | null = null;

    for (const index of this.embedIndexRepo.listAll()) {
      if (index.fingerprint === currentFingerprint) continue;

      let count: number;
      try {
        count = this.embedVectorRepo.countBySource(index.tableName, resourceId);
      } catch (error) {
        log.warn('处理状态：统计其他模型的向量失败', resourceId, index.tableName, error);
        continue;
      }
      if (count === 0) continue;

      vectorCount += count;
      label ??= index.lastLabel ?? index.modelId;
    }

    return label === null ? null : { label, vectorCount };
  }

  /**
   * 按当前可见事实重建状态投影。
   *
   * 只用于旧数据库升级时的一次性回填，或投影损坏后的修复；全新数据库和全新资料
   * 的投影由写入路径初始化，不需要调用。不要放进普通启动或刷新流程。
   * 不会改写页、分片或向量本身；向量化取当前分片下已经完整覆盖的模型，
   * 多个模型同时完整时取最近一次写入。
   */
  rebuildResourceStatuses(resourceIds?: readonly string[]): number {
    const resources =
      resourceIds === undefined
        ? this.resourceRepo.listFiles()
        : [...new Set(resourceIds)]
            .map(resourceId => this.resourceRepo.findById(resourceId))
            .filter((resource): resource is ResourceEntity => resource?.kind === 'file');

    for (const resource of resources) {
      const isPdf = resource.format === 'pdf';
      const isChunkable = isPdf || resource.format === 'epub';
      if (isPdf) {
        this.refreshOcr(resource.id);
      } else {
        this.removeStage(resource.id, 'ocr');
      }

      if (isChunkable) {
        this.refreshChunk(resource.id);
        this.rebuildEmbedding(resource.id);
      } else {
        this.removeStage(resource.id, 'chunk');
        this.removeStage(resource.id, 'embedding');
      }
    }
    return resources.length;
  }

  private rebuildEmbedding(resourceId: string): void {
    const chunkCount = this.chunkRepo.statByResource(resourceId).chunkCount;
    let best: { fingerprint: string; latestAt: number | null } | null = null;

    if (chunkCount > 0) {
      for (const index of this.embedIndexRepo.listAll()) {
        let stat: ReturnType<EmbedVectorRepo['statBySource']>;
        try {
          stat = this.embedVectorRepo.statBySource(index.tableName, resourceId, 'resource');
        } catch (error) {
          log.warn('处理状态：重建时读取向量统计失败', resourceId, index.tableName, error);
          continue;
        }
        if (stat.liveCount < chunkCount) continue;
        if (!best || (stat.latestAt ?? 0) > (best.latestAt ?? 0)) {
          best = { fingerprint: index.fingerprint, latestAt: stat.latestAt };
        }
      }
    }

    if (best) {
      this.writeStage(resourceId, 'embedding', {
        complete: true,
        completedAt: best.latestAt ?? this.now(),
        modelFingerprint: best.fingerprint,
      });
    } else {
      this.writeStage(resourceId, 'embedding', { complete: false, completedAt: null });
    }
  }

  /**
   * 开始或重新开始 OCR；清空旧页由 OCR 服务负责。
   * restart 已同步清掉旧页，启动后立即按页事实校准投影，避免排队时取消后仍显示完整状态。
   */
  async startOcr(resourceId: string, restart = false): Promise<{ taskId: string }> {
    try {
      return await this.libraryOcrService.start(resourceId, { restart });
    } finally {
      if (restart) this.refreshOcr(resourceId);
    }
  }

  /** 开始向量化；force 为 true 时整份重写。 */
  startEmbedding(resourceId: string, force = false): Promise<{ taskId: string }> {
    return this.resourceEmbeddingService.start({ resourceId, force });
  }

  /** 同步重切正文分片；这是唯一没有 task 尝试状态的处理。 */
  chunkResource(resourceId: string): Promise<ResourceChunkStateDTO> {
    return this.libraryService.chunkResource(resourceId);
  }

  /**
   * 按资料和阶段对当前尝试执行 task 操作，调用方不再持有 taskId。
   *
   * @returns 与 task 操作一致的结果；没有当前尝试时返回 not_found
   */
  async actAttempt(
    resourceId: string,
    stage: 'ocr' | 'embedding',
    action: ProcessingAttemptAction
  ): Promise<TaskOpResult> {
    const view = this.getResourceStatus(resourceId);
    const attempt = stage === 'ocr' ? view?.ocr?.attempt : view?.embedding?.attempt;
    if (!attempt) return { ok: false, reason: 'not_found' };

    switch (action) {
      case 'pause':
        return this.taskService.pause(attempt.taskId);
      case 'resume':
        return this.taskService.resume(attempt.taskId);
      case 'cancel':
        return this.taskService.cancel(attempt.taskId);
      case 'retry':
        return this.taskService.retry(attempt.taskId);
    }
  }

  /**
   * 消费 task 系统的内部事件。
   *
   * 尝试状态和进度仍只从 task 读取；这里只负责把「资料的处理状态有变化」通知给渲染层。
   */
  handleTaskEvent(event: TaskEvent): void {
    if (event.type === 'progress') {
      const resourceId = this.resourceIdForTask(event.taskId);
      if (resourceId) this.publishChanged(resourceId);
      return;
    }

    if (event.type === 'settled') {
      const resourceId = this.resourceIdForTask(event.taskId);
      this.taskResourceIds.delete(event.taskId);
      if (resourceId) this.publishChanged(resourceId);
      return;
    }

    const task = event.task;
    const resourceId = readTaskResourceId(task.payload);
    if (
      !resourceId ||
      (task.taskType !== LIBRARY_OCR_TASK_TYPE && task.taskType !== RESOURCE_EMBEDDING_TASK_TYPE)
    ) {
      return;
    }
    this.taskResourceIds.set(task.id, resourceId);
    this.publishChanged(resourceId);
  }

  private resourceIdForTask(taskId: string): string | null {
    const cached = this.taskResourceIds.get(taskId);
    if (cached) return cached;

    const task = this.taskRepo.findById(taskId);
    if (!task) return null;
    if (task.taskType !== LIBRARY_OCR_TASK_TYPE && task.taskType !== RESOURCE_EMBEDDING_TASK_TYPE) {
      return null;
    }
    const resourceId = readTaskResourceId(task.payload);
    if (resourceId) this.taskResourceIds.set(taskId, resourceId);
    return resourceId;
  }

  /** 按 OCR 页事实刷新 OCR 产物状态；完成时间取最后写入的一页的时间。 */
  refreshOcr(resourceId: string): void {
    const resource = this.resourceRepo.findById(resourceId);
    if (!resource || resource.kind !== 'file' || resource.format !== 'pdf') {
      this.removeStage(resourceId, 'ocr');
      return;
    }

    const meta = parsePdfDocMeta(this.resourceRepo.findDocMeta(resourceId));
    const pageCount = meta?.pageCount ?? null;
    const donePages = this.pageRepo.countPages(resourceId);
    const complete = pageCount !== null && pageCount > 0 && donePages >= pageCount;
    const existing = this.statusRepo.get(resourceId, 'ocr');

    this.writeStage(resourceId, 'ocr', {
      complete,
      completedAt: complete
        ? (this.pageRepo.latestUpdatedAt(resourceId) ?? existing?.completedAt ?? this.now())
        : null,
    });
  }

  /** 按当前分片事实刷新分片产物状态。 */
  refreshChunk(resourceId: string): void {
    const resource = this.resourceRepo.findById(resourceId);
    if (
      !resource ||
      resource.kind !== 'file' ||
      (resource.format !== 'pdf' && resource.format !== 'epub')
    ) {
      this.removeStage(resourceId, 'chunk');
      return;
    }

    const stat = this.chunkRepo.statByResource(resourceId);
    const complete = stat.chunkCount > 0;
    this.writeStage(resourceId, 'chunk', {
      complete,
      completedAt: complete ? (stat.chunkedAt ?? this.now()) : null,
    });
  }

  /**
   * 在向量化任务成功后记录 embedding 完整产物。
   *
   * 只有该指纹对应模型下的全部现存分片都有向量时才写入，避免把半批结果当成完整产物。
   *
   * @returns 是否写入了完整产物状态
   */
  markEmbeddingComplete(resourceId: string, modelFingerprint: string): boolean {
    const resource = this.resourceRepo.findById(resourceId);
    if (
      !resource ||
      resource.kind !== 'file' ||
      (resource.format !== 'pdf' && resource.format !== 'epub')
    ) {
      return false;
    }

    const index = this.embedIndexRepo.findByFingerprint(modelFingerprint);
    if (!index) return false;

    const chunkCount = this.chunkRepo.statByResource(resourceId).chunkCount;
    if (chunkCount === 0) return false;

    const stat = this.embedVectorRepo.statBySource(index.tableName, resourceId, 'resource');
    if (stat.liveCount < chunkCount) return false;

    this.writeStage(resourceId, 'embedding', {
      complete: true,
      completedAt: stat.latestAt ?? this.now(),
      modelFingerprint,
    });
    return true;
  }

  private buildStage(
    resourceId: string,
    stage: ProcessingStage,
    taskType: string | null,
    tasks: readonly TaskEntity[]
  ): ProcessingStageStatus {
    const row = this.statusRepo.get(resourceId, stage);
    const completedAt = row?.completedAt ?? null;
    return {
      stage,
      productState: row?.productState ?? 'none',
      completedAt,
      modelFingerprint: row?.modelFingerprint ?? null,
      attempt:
        taskType === null ? null : this.findAttempt(resourceId, taskType, completedAt, tasks),
    };
  }

  private findAttempt(
    resourceId: string,
    taskType: string,
    completedAt: number | null,
    tasks: readonly TaskEntity[]
  ): ProcessingAttempt | null {
    let active: TaskEntity | undefined;
    let failed: TaskEntity | undefined;

    for (const task of tasks) {
      if (task.taskType !== taskType) continue;
      if (readTaskResourceId(task.payload) !== resourceId) continue;

      if (task.status === 'failed') {
        if (!failed || (task.failedAt ?? task.updatedAt) > (failed.failedAt ?? failed.updatedAt)) {
          failed = task;
        }
      } else if (!active || task.createdAt > active.createdAt) {
        active = task;
      }
    }

    if (active) return toAttempt(active);
    if (!failed) return null;

    const failedAt = failed.failedAt ?? failed.updatedAt;
    if (completedAt !== null && failedAt <= completedAt) return null;
    return toAttempt(failed);
  }

  private writeStage(
    resourceId: string,
    stage: ProcessingStage,
    state: {
      complete: boolean;
      completedAt: number | null;
      modelFingerprint?: string | null;
    }
  ): void {
    const record: ResourceProcessingStatusRecord = {
      resourceId,
      stage,
      productState: state.complete ? 'complete' : 'none',
      completedAt: state.completedAt,
      modelFingerprint: state.complete ? (state.modelFingerprint ?? null) : null,
      updatedAt: this.now(),
    };
    this.statusRepo.upsert(record);
    this.publishChanged(resourceId);
  }

  private removeStage(resourceId: string, stage: ProcessingStage): void {
    if (!this.statusRepo.get(resourceId, stage)) return;
    this.statusRepo.deleteStage(resourceId, stage);
    this.publishChanged(resourceId);
  }

  /** 发布当前资源的变更通知；自增 revision 供渲染层判断响应新旧。 */
  private publishChanged(resourceId: string): void {
    this.revision += 1;
    this.events?.publish({
      type: 'library-processing-status-event',
      event: { revision: this.revision, resourceIds: [resourceId] },
    });
  }
}

function readTaskResourceId(payload: unknown): string | null {
  if (typeof payload !== 'object' || payload === null || !('resourceId' in payload)) {
    return null;
  }
  const { resourceId } = payload as { resourceId: unknown };
  return typeof resourceId === 'string' ? resourceId : null;
}

function toAttempt(task: TaskEntity): ProcessingAttempt {
  return {
    taskId: task.id,
    status: task.status,
    progress: task.progress,
    error: task.error,
  };
}
