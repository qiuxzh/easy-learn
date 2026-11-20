import { log } from '@main/logging';
import { DomainError } from '@main/domain-error';
import type { EmbeddingConfig } from '@main/contracts/config';
import type { EmbedIndexRepo, EmbedVectorRepo } from '@main/contracts/embed-repo';
import type { ResourceChunkRepo } from '@main/contracts/resource-ocr-repo';
import type { ResourceRepo } from '@main/contracts/resource-repo';
import type { TaskEntity } from '@main/contracts/task';
import type { TaskScheduler } from '@main/service/task/task-scheduler';
import type { EmbeddingStartInput, ResourceEmbeddingStateDTO } from '@shared/types/library';
import { resolveActiveModel } from '@main/service/etl/embedding';
import { RESOURCE_EMBEDDING_TASK_TYPE } from './resource-embedding-task';

export interface ResourceEmbeddingServiceDeps {
  resourceRepo: ResourceRepo;
  chunkRepo: ResourceChunkRepo;
  embedIndexRepo: EmbedIndexRepo;
  embedVectorRepo: EmbedVectorRepo;
  embeddingConfig: EmbeddingConfig;
  taskService: TaskScheduler;
}

/**
 * 资料向量化的用例层：读状态、启动任务。
 *
 * 不直接跑向量化：真正的执行在 `embed-resource` 任务里，进度与取消由任务系统负责。
 * 状态按当前选中的模型现算，不落库；换模型后旧向量仍留在各自的表里，只是不计入这里。
 */
export class ResourceEmbeddingService {
  private readonly resourceRepo: ResourceRepo;
  private readonly chunkRepo: ResourceChunkRepo;
  private readonly embedIndexRepo: EmbedIndexRepo;
  private readonly embedVectorRepo: EmbedVectorRepo;
  private readonly embeddingConfig: EmbeddingConfig;
  private readonly taskService: TaskScheduler;
  /** 正在启动的资源 id；挡住两次 IPC 同时入队。 */
  private readonly starting = new Set<string>();

  constructor(deps: ResourceEmbeddingServiceDeps) {
    this.resourceRepo = deps.resourceRepo;
    this.chunkRepo = deps.chunkRepo;
    this.embedIndexRepo = deps.embedIndexRepo;
    this.embedVectorRepo = deps.embedVectorRepo;
    this.embeddingConfig = deps.embeddingConfig;
    this.taskService = deps.taskService;
  }

  /**
   * 读取一份资料的向量化状态。
   *
   * @param resourceId 资料 id
   */
  getState(resourceId: string): ResourceEmbeddingStateDTO {
    const resource = this.resourceRepo.findById(resourceId);
    if (!resource || resource.kind !== 'file' || !isEmbeddable(resource.format)) {
      return emptyState(null);
    }

    const model = resolveActiveModel(this.embeddingConfig, this.embedIndexRepo);
    if (!model) return emptyState(null);

    // 当前模型还没建过表：这份资料只可能有别的模型留下的向量
    if (!model.index) {
      return {
        ...emptyState(model.label),
        previousModel: this.findPreviousVectors(resourceId, model.fingerprint),
      };
    }

    const table = this.embedVectorRepo.ensureTable(model.index.dimension, model.fingerprint);
    const stat = this.embedVectorRepo.statBySource(table.tableName, resourceId, 'resource');

    // 分片重建后旧向量按用户的选择保留：只要还有对不上分片的行，就说明这批向量已经过期
    const chunkedAt = this.chunkRepo.statByResource(resourceId).chunkedAt;
    const orphaned = stat.count > stat.liveCount;
    const olderThanChunks =
      stat.latestAt !== null && chunkedAt !== null && stat.latestAt < chunkedAt;

    return {
      modelLabel: model.label,
      vectorCount: stat.liveCount,
      embeddedAt: stat.latestAt,
      stale: orphaned || olderThanChunks,
      // 当前空间已经有向量时不必再扫：整份完成后旧空间的向量会被清掉，中途失败也会显示「失败」
      previousModel:
        stat.count === 0 ? this.findPreviousVectors(resourceId, model.fingerprint) : null,
    };
  }

  /**
   * 别的模型给这份资料留下的向量。
   *
   * 换模型后当前模型还没有向量，只看当前表会显示成「从没做过」；补一次跨表扫描，
   * 界面才能说明这些向量来自哪个模型。注册表按最近使用倒序，取第一个有命中的模型名。
   *
   * @param resourceId 资料 id
   * @param currentFingerprint 当前模型的指纹，跳过它自己的表
   */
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
        // 手工清理过数据库时表可能已经不在了；统计失败不该让整个状态读不出来
        log.warn('向量化：统计其他模型的向量失败', resourceId, index.tableName, error);
        continue;
      }
      if (count === 0) continue;

      vectorCount += count;
      label ??= index.lastLabel ?? index.modelId;
    }

    return label === null ? null : { label, vectorCount };
  }

  /**
   * 启动一份资料的向量化。
   *
   * 默认跳过已有向量、只补齐缺的部分；`force` 为 true 时不管有没有写过，全部分片重算，
   * 用于「向量看着不对、想整份重来」。强制重写是覆盖同一批 chunk_id，不会先删旧行，
   * 所以中途失败也不会把已有的向量清空。
   *
   * @param input 资料 id 与是否强制重写
   * @throws 资料不存在、格式不支持、没有分片或已有向量化任务
   */
  async start(input: EmbeddingStartInput): Promise<{ taskId: string }> {
    const { resourceId, force } = input;
    const resource = this.resourceRepo.findById(resourceId);
    if (!resource || resource.kind !== 'file' || !isEmbeddable(resource.format)) {
      throw new DomainError('该资料暂不支持向量化');
    }
    if (this.chunkRepo.statByResource(resourceId).chunkCount === 0) {
      throw new DomainError('这份资料还没有正文分片，先做正文分片');
    }
    if (this.starting.has(resourceId) || this.findActiveTask(resourceId)) {
      throw new DomainError('该资料已有向量化任务在运行');
    }

    this.starting.add(resourceId);
    try {
      const task = this.taskService.enqueue({
        taskType: RESOURCE_EMBEDDING_TASK_TYPE,
        payload: force ? { resourceId, force: true } : { resourceId },
      });
      return { taskId: task.id };
    } finally {
      this.starting.delete(resourceId);
    }
  }

  /**
   * 资料删除后清掉它在各个模型表里的向量。
   *
   * 向量表是运行时建的、没有外键级联，删资料不会自动带走它们；
   * 分片重建则相反，旧向量保留下来由界面标成「已过期」，等下次向量化时再清。
   *
   * @param resourceIds 已删除的资料 id
   */
  dropVectors(resourceIds: readonly string[]): void {
    if (resourceIds.length === 0) return;

    for (const index of this.embedIndexRepo.listAll()) {
      for (const resourceId of resourceIds) {
        try {
          this.embedVectorRepo.deleteBySource(index.tableName, 'resource', resourceId);
        } catch (error) {
          // 手工清理过数据库时表可能已经不在了；删资料不该因为清理向量而失败
          log.warn('向量化：清理资料向量失败', resourceId, index.tableName, error);
        }
      }
    }
  }

  /** 同一份资料正在排队、运行或暂停的任务。 */
  private findActiveTask(resourceId: string): TaskEntity | undefined {
    return this.taskService
      .listByType(RESOURCE_EMBEDDING_TASK_TYPE)
      .find(task => isActive(task) && readPayloadResourceId(task.payload) === resourceId);
  }
}

/** 空状态；没有模型时连模型名都拿不到。 */
function emptyState(modelLabel: string | null): ResourceEmbeddingStateDTO {
  return { modelLabel, vectorCount: 0, embeddedAt: null, stale: false, previousModel: null };
}

function isActive(task: TaskEntity): boolean {
  return task.status === 'queued' || task.status === 'running' || task.status === 'paused';
}

/** payload 里的 resourceId；不是这个形状就当没有。 */
function readPayloadResourceId(payload: unknown): string | null {
  if (typeof payload !== 'object' || payload === null || !('resourceId' in payload)) return null;
  const { resourceId } = payload as { resourceId: unknown };
  return typeof resourceId === 'string' ? resourceId : null;
}

function isEmbeddable(format: string | null): boolean {
  return format === 'pdf' || format === 'epub';
}
