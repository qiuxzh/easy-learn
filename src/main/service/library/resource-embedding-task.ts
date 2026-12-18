import { log } from '@main/logging';
import type { EmbeddingConfig } from '@main/contracts/config';
import type { InsertVectorRow, VectorTableRef } from '@main/contracts/embed';
import type { EmbedIndexRepo, EmbedVectorRepo } from '@main/contracts/embed-repo';
import type { ResourceChunkEntity } from '@main/contracts/resource-ocr';
import type { ResourceChunkRepo } from '@main/contracts/resource-ocr-repo';
import type { ResourceRepo } from '@main/contracts/resource-repo';
import type { TaskContext, TaskDefinition } from '@main/contracts/task';
import { TaskFailure } from '@main/contracts/task';
import type { TransactionRunner } from '@main/contracts/transaction';
import { encodeVector } from '@main/infra/embedding-identity';
import type { EmbedClientConfig, EmbedResult, ResolvedModel } from '@main/service/etl/embedding';
import { embedTexts, resolveActiveModel } from '@main/service/etl/embedding';

/** 任务类型；同一份资料同时只允许一个向量化任务。 */
export const RESOURCE_EMBEDDING_TASK_TYPE = 'embed-resource';

/** 配置缺省时一次请求提交的分片数与并发请求数。 */
const DEFAULT_BATCH_SIZE = 16;
const DEFAULT_CONCURRENCY = 3;

/** 单次请求的条数上限与并发上限；与服务端的常见限制对齐。 */
const MAX_BATCH_SIZE = 128;
const MAX_CONCURRENCY = 8;

/** 一整份资料的向量化上限时间；大书要跑很久，但仍要有个止损。 */
const TASK_TIMEOUT_MS = 60 * 60 * 1000;

/** 调向量接口的实现；测试可替换。 */
type EmbedCall = (
  config: EmbedClientConfig,
  texts: string[],
  options: { timeoutMs?: number; maxAttempts?: number; backoffMs?: number }
) => Promise<EmbedResult>;

export interface ResourceEmbeddingTaskDeps {
  transaction: TransactionRunner;
  embeddingConfig: EmbeddingConfig;
  resourceRepo: ResourceRepo;
  chunkRepo: ResourceChunkRepo;
  embedIndexRepo: EmbedIndexRepo;
  embedVectorRepo: EmbedVectorRepo;
  /** 向量化调用；省略时用真实实现。 */
  embed?: EmbedCall;
  /** 整份资料向量化成功后调用，携带本次实际使用的模型指纹；测试可省略。 */
  onComplete?: (resourceId: string, modelFingerprint: string) => void;
}

/**
 * 创建资料向量化任务。
 *
 * 一个任务处理一份资料的全部分片：先补齐缺失的向量，再刷新索引表的最近使用时间。
 * 已写过向量的分片会被跳过，所以失败后重跑只补没做完的部分；
 * payload 里带 `force: true` 时不跳过，全部分片重算（覆盖写同一批 chunk_id）。
 */
export function createResourceEmbeddingTask(deps: ResourceEmbeddingTaskDeps): TaskDefinition {
  return {
    taskType: RESOURCE_EMBEDDING_TASK_TYPE,
    // 向量化是网络密集的：同时只跑两份，避免把带宽与配额摊薄
    maxConcurrency: 2,
    timeoutMs: TASK_TIMEOUT_MS,
    run: ctx => runEmbedding(deps, ctx),
  };
}

async function runEmbedding(deps: ResourceEmbeddingTaskDeps, ctx: TaskContext): Promise<void> {
  const resourceId = readResourceId(ctx.payload);
  const resource = deps.resourceRepo.findById(resourceId);
  if (!resource || resource.kind !== 'file' || !isEmbeddable(resource.format)) {
    throw new TaskFailure('NO_RESOURCE', '资料不存在，或该格式不支持向量化', false);
  }

  const model = resolveActiveModel(deps.embeddingConfig, deps.embedIndexRepo);
  if (!model) {
    throw new TaskFailure('FAILED', '还没有可用的向量模型，请先在设置页配置并选择', false);
  }

  const chunks = deps.chunkRepo.listByResourceId(resourceId);
  if (chunks.length === 0) {
    throw new TaskFailure('FAILED', '这份资料还没有正文分片，先做正文分片', false);
  }

  const tuning = readTuning(deps.embeddingConfig);

  // 表已存在就先清掉分片已被换掉的旧向量：它们永远不会再被检索到，留着只会让「过期」一直挂着
  let table = model.index
    ? deps.embedVectorRepo.ensureTable(model.index.dimension, model.fingerprint)
    : null;
  if (table) {
    const removed = deps.embedVectorRepo.deleteOrphans(table.tableName, resourceId, 'resource');
    if (removed > 0) log.info(`向量化：清掉 ${removed} 行已失效的旧向量`);
  }

  // 强制重写时不查已写过的分片：全量重算，写回同一批 chunk_id
  const force = readForce(ctx.payload);
  const embedded = new Set(
    !force && table
      ? deps.embedVectorRepo.listChunkIds(table.tableName, resourceId, 'resource')
      : []
  );
  const pending = chunks.filter(chunk => !embedded.has(chunk.id));
  const total = chunks.length;
  let finished = total - pending.length;
  ctx.report(finished, total);

  const batches = splitBatches(pending, tuning.batchSize);

  // 索引表还没建时只能先单独跑一批：维度要等接口返回才知道，建好表才谈得上并发
  if (!table && batches.length > 0) {
    const first = batches.shift();
    if (first) {
      table = await embedBatch(deps, model, first, resourceId, null);
      finished += first.length;
      ctx.report(finished, total);
    }
  }

  if (table && batches.length > 0) {
    await runBatches({
      deps,
      ctx,
      model,
      table,
      batches,
      concurrency: tuning.concurrency,
      resourceId,
      onBatchDone: count => {
        finished += count;
        ctx.report(finished, total);
      },
    });
  }

  const index = deps.embedIndexRepo.findByFingerprint(model.fingerprint);
  if (index) deps.embedIndexRepo.touch(index.id, Date.now(), model.label);

  // 新空间的向量已经写完，旧模型为这份资料留下的向量再也不会被用到，顺手清掉
  if (table) purgeOtherSpaces(deps, resourceId, table.tableName);

  deps.onComplete?.(resourceId, model.fingerprint);
}

/**
 * 清掉这份资料在**其他模型**下生成的向量。
 *
 * 换模型后旧向量落进另一个向量空间，拿新模型的查询向量去比没有意义，留着只占空间，
 * 所以本次向量化完成时一并删除。只删这一份资料，别的资料在旧模型下的向量不受影响。
 *
 * 放在全部写入之后而不是之前：中途失败时旧模型的索引还能继续用，不至于两头空。
 * 单表删除失败只告警——旧表可能被手工清理过，不值得让整个任务失败。
 */
function purgeOtherSpaces(
  deps: ResourceEmbeddingTaskDeps,
  resourceId: string,
  currentTable: string
): void {
  for (const index of deps.embedIndexRepo.listAll()) {
    if (index.tableName === currentTable) continue;
    try {
      deps.embedVectorRepo.deleteBySource(index.tableName, 'resource', resourceId);
    } catch (error) {
      log.warn('向量化：清理其他模型的向量失败', resourceId, index.tableName, error);
    }
  }
}

interface BatchRun {
  deps: ResourceEmbeddingTaskDeps;
  ctx: TaskContext;
  model: ResolvedModel;
  table: VectorTableRef;
  batches: ResourceChunkEntity[][];
  concurrency: number;
  resourceId: string;
  onBatchDone(count: number): void;
}

/**
 * 按并发上限跑完剩余批次。
 *
 * 任一请求失败就停下并抛出第一个错误：剩下的分片下次重跑还会被捡起来，
 * 继续打完只会浪费额度。
 */
async function runBatches(job: BatchRun): Promise<void> {
  const queue = [...job.batches];
  let failure: Error | null = null;

  const worker = async (): Promise<void> => {
    while (failure === null) {
      ensureNotAborted(job.ctx);
      const batch = queue.shift();
      if (!batch) return;
      try {
        await embedBatch(job.deps, job.model, batch, job.resourceId, job.table);
        job.onBatchDone(batch.length);
      } catch (error) {
        failure ??= toError(error);
      }
    }
  };

  const width = Math.min(job.concurrency, queue.length);
  await Promise.all(Array.from({ length: width }, () => worker()));
  ensureNotAborted(job.ctx);
  if (failure) throw failure;
}

/**
 * 把一批分片写成向量。
 *
 * 表引用为空时说明这是本模型的第一批：用响应里的维度建表并登记索引，
 * 这一步必须独立于其它批次，所以调用方只会在串行阶段传空。
 */
async function embedBatch(
  deps: ResourceEmbeddingTaskDeps,
  model: ResolvedModel,
  batch: readonly ResourceChunkEntity[],
  resourceId: string,
  table: VectorTableRef | null
): Promise<VectorTableRef> {
  const call = deps.embed ?? embedTexts;
  const result = await call(
    { endpoint: model.endpoint, modelId: model.modelId, apiKey: model.apiKey },
    batch.map(chunk => chunk.text),
    {}
  );
  if (!result.ok) throw new TaskFailure('NETWORK', `向量化请求失败：${result.message}`);
  if (result.vectors.length !== batch.length) {
    throw new TaskFailure('FAILED', '向量服务返回的条数与请求条数不一致');
  }

  const target = table ?? createVectorTable(deps, model, result.dimension);
  const rows: InsertVectorRow[] = [];
  for (let index = 0; index < batch.length; index += 1) {
    const chunk = batch[index];
    const values = result.vectors[index];
    if (!chunk || !values) throw new TaskFailure('FAILED', '向量服务返回的数据不完整');
    rows.push({
      chunkId: chunk.id,
      sourceId: resourceId,
      sourceType: 'resource',
      vector: encodeVector(values, target.dimension),
    });
  }

  // 建表与写行各自在一个事务里：表名是动态的，DDL 与写入混在一起会让回滚语义变得难以解释
  deps.transaction(() => deps.embedVectorRepo.insertBatch(target, rows));
  return target;
}

/** 用接口返回的维度建表，并登记索引；两件事必须同事务，免得留下没有登记的表。 */
function createVectorTable(
  deps: ResourceEmbeddingTaskDeps,
  model: ResolvedModel,
  dimension: number
): VectorTableRef {
  return deps.transaction(() => {
    const table = deps.embedVectorRepo.ensureTable(dimension, model.fingerprint);
    const now = Date.now();
    deps.embedIndexRepo.create({
      fingerprint: model.fingerprint,
      tableName: table.tableName,
      modelId: model.modelId,
      dimension: table.dimension,
      lastLabel: model.label,
      createdAt: now,
      lastUsedAt: now,
    });
    return table;
  });
}

/** 配置里的批大小与并发；越界值在读取处夹取，写库时不校验。 */
function readTuning(config: EmbeddingConfig): { batchSize: number; concurrency: number } {
  const embedding = config.get();
  return {
    batchSize: clamp(embedding?.batchSize ?? DEFAULT_BATCH_SIZE, 1, MAX_BATCH_SIZE),
    concurrency: clamp(embedding?.concurrency ?? DEFAULT_CONCURRENCY, 1, MAX_CONCURRENCY),
  };
}

function splitBatches(
  chunks: readonly ResourceChunkEntity[],
  size: number
): ResourceChunkEntity[][] {
  const batches: ResourceChunkEntity[][] = [];
  for (let start = 0; start < chunks.length; start += size) {
    batches.push(chunks.slice(start, start + size));
  }
  return batches;
}

/** 只有切得出正文的格式才谈得上向量化。 */
function isEmbeddable(format: string | null): boolean {
  return format === 'pdf' || format === 'epub';
}

/** payload 里的 force；缺省或不是 true 都按「只补缺失」处理。 */
function readForce(payload: unknown): boolean {
  if (typeof payload !== 'object' || payload === null || !('force' in payload)) return false;
  const { force } = payload as { force: unknown };
  return force === true;
}

/** 任务 payload 里只接受 resourceId。 */
function readResourceId(payload: unknown): string {
  if (typeof payload !== 'object' || payload === null || !('resourceId' in payload)) {
    throw new TaskFailure('FAILED', '任务参数缺少 resourceId', false);
  }
  const { resourceId } = payload as { resourceId: unknown };
  if (typeof resourceId !== 'string') {
    throw new TaskFailure('FAILED', '任务参数里的 resourceId 不合法', false);
  }
  return resourceId;
}

function ensureNotAborted(ctx: TaskContext): void {
  if (ctx.signal.aborted) throw new Error('任务已中止');
}

function toError(value: unknown): Error {
  return value instanceof Error ? value : new Error(String(value));
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(Math.trunc(value), min), max);
}
