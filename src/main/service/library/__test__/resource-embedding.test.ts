import { describe, expect, it, vi } from 'vitest';
import type { EmbeddingConfig } from '@main/contracts/config';
import type { EmbedIndex, InsertVectorRow, VectorSourceStat } from '@main/contracts/embed';
import type { EmbedIndexRepo, EmbedVectorRepo } from '@main/contracts/embed-repo';
import type { ResourceEntity } from '@main/contracts/resource';
import type { ResourceChunkEntity } from '@main/contracts/resource-ocr';
import type { ResourceChunkRepo } from '@main/contracts/resource-ocr-repo';
import type { ResourceRepo } from '@main/contracts/resource-repo';
import type { TaskContext, TaskEntity } from '@main/contracts/task';
import { TaskFailure } from '@main/contracts/task';
import type { TaskScheduler } from '@main/service/task/task-scheduler';
import { ResourceEmbeddingService } from '../resource-embedding-service';
import {
  RESOURCE_EMBEDDING_TASK_TYPE,
  createResourceEmbeddingTask,
} from '../resource-embedding-task';

/** 向量表名只是标识，测试里固定一份即可。 */
const TABLE = 'embed_vec_8_0123456789abcdef';

function createResource(id: string, format: ResourceEntity['format']): ResourceEntity {
  return {
    id,
    parentId: null,
    kind: 'file',
    name: `${id}.${format}`,
    format,
    blobPath: `library/${id}.${format}`,
    sizeBytes: 2048,
    lastOpenedAt: null,
    starred: false,
    createdAt: 1,
    updatedAt: 1,
  };
}

function createChunk(resourceId: string, idx: number): ResourceChunkEntity {
  return {
    id: `${resourceId}-chunk-${idx}`,
    resourceId,
    idx,
    text: `第 ${idx} 段正文`,
    locator: `pdf:${idx + 1}`,
    meta: null,
    createdAt: 10,
  };
}

function createConfig(
  selected?: string,
  tuning: { batchSize?: number; concurrency?: number } = {}
): EmbeddingConfig {
  return {
    get: () => ({
      models: {
        m: { modelId: 'text-embedding-v3', endpoint: 'https://embed.test/v1/embeddings' },
      },
      ...(selected ? { selected } : {}),
      ...tuning,
    }),
  };
}

function createIndexRow(): EmbedIndex {
  return {
    id: 1,
    fingerprint: 'fp-1',
    tableName: TABLE,
    modelId: 'text-embedding-v3',
    dimension: 8,
    lastLabel: 'm',
    createdAt: 1,
    lastUsedAt: 1,
  };
}

function createFakeResourceRepo(...resources: ResourceEntity[]): ResourceRepo {
  return {
    findById: (id: string) => resources.find(resource => resource.id === id),
  } as unknown as ResourceRepo;
}

function createFakeChunkRepo(
  rows: ResourceChunkEntity[],
  chunkedAt: number | null = null
): ResourceChunkRepo {
  return {
    statByResource: () => ({ chunkCount: rows.length, chunkedAt }),
    deleteForResource: () => {},
    listByResourceId: () => rows,
    replaceForResource: () => 0,
  };
}

function createFakeIndexRepo(row: EmbedIndex | undefined): EmbedIndexRepo & { touched: number[] } {
  const touched: number[] = [];
  return {
    touched,
    findByFingerprint: () => row,
    findById: () => row,
    listAll: () => (row ? [row] : []),
    listByModelId: () => (row ? [row] : []),
    create: () => {
      throw new Error('测试不该新建索引');
    },
    touch: (id: number) => {
      touched.push(id);
    },
  };
}

interface FakeVectorRepo extends EmbedVectorRepo {
  inserted: InsertVectorRow[][];
  orphanCalls: number;
}

function createFakeVectorRepo(
  state: { chunkIds?: string[]; stat?: VectorSourceStat } = {}
): FakeVectorRepo {
  const inserted: InsertVectorRow[][] = [];
  const fake: FakeVectorRepo = {
    inserted,
    orphanCalls: 0,
    ensureTable: () => ({ tableName: TABLE, dimension: 8 }),
    insertBatch: (_ref, rows) => {
      inserted.push([...rows]);
    },
    countBySource: () => 0,
    statBySource: () => state.stat ?? { count: 0, liveCount: 0, latestAt: null },
    listChunkIds: () => state.chunkIds ?? [],
    aggregateBySource: () => [],
    searchBySource: () => [],
    deleteBySource: () => {},
    deleteOrphans: () => {
      fake.orphanCalls += 1;
      return 0;
    },
  };
  return fake;
}

function createTask(id: string, status: TaskEntity['status'], payload: unknown): TaskEntity {
  return {
    id,
    taskType: RESOURCE_EMBEDDING_TASK_TYPE,
    status,
    progress: null,
    payload,
    error: null,
    createdAt: 1,
    updatedAt: 1,
    startedAt: null,
    failedAt: null,
  };
}

function createFakeTaskService(
  tasks: TaskEntity[] = []
): TaskScheduler & { enqueued: Array<{ taskType: string; payload: unknown }> } {
  const enqueued: Array<{ taskType: string; payload: unknown }> = [];
  const fake = {
    enqueued,
    enqueue: vi.fn((input: { taskType: string; payload: unknown }) => {
      enqueued.push(input);
      return createTask('task-new', 'queued', input.payload);
    }),
    list: vi.fn(() => tasks),
    listByType: vi.fn((taskType: string) => tasks.filter(task => task.taskType === taskType)),
  };
  return fake as unknown as TaskScheduler & {
    enqueued: Array<{ taskType: string; payload: unknown }>;
  };
}

function createService(options: {
  resource?: ResourceEntity;
  chunks?: ResourceChunkEntity[];
  chunkedAt?: number | null;
  config?: EmbeddingConfig;
  index?: EmbedIndex;
  /** 需要构造多张向量表的场景（换模型）时直接给一份注册表假实现。 */
  indexRepo?: EmbedIndexRepo;
  tasks?: TaskEntity[];
  vectorState?: { chunkIds?: string[]; stat?: VectorSourceStat };
}) {
  const chunkRepo = createFakeChunkRepo(options.chunks ?? [], options.chunkedAt ?? null);
  const embedIndexRepo = options.indexRepo ?? createFakeIndexRepo(options.index);
  const embedVectorRepo = createFakeVectorRepo(options.vectorState);
  const taskService = createFakeTaskService(options.tasks);

  const service = new ResourceEmbeddingService({
    resourceRepo: createFakeResourceRepo(options.resource ?? createResource('r-1', 'pdf')),
    chunkRepo,
    embedIndexRepo,
    embedVectorRepo,
    embeddingConfig: options.config ?? createConfig('m'),
    taskService,
  });

  return { service, chunkRepo, embedIndexRepo, embedVectorRepo, taskService };
}

describe('资料向量化状态', () => {
  it('没有可用的向量模型时是空状态', () => {
    const { service } = createService({ config: createConfig() });

    expect(service.getState('r-1')).toEqual({
      modelLabel: null,
      vectorCount: 0,
      embeddedAt: null,
      stale: false,
      previousModel: null,
    });
  });

  it('不支持向量化的格式返回空状态', () => {
    const { service } = createService({ resource: createResource('r-1', 'md') });

    expect(service.getState('r-1').modelLabel).toBeNull();
  });

  it('分片重建后旧向量仍留着时标记为过期', () => {
    const { service } = createService({
      index: createIndexRow(),
      chunkedAt: 50,
      vectorState: { stat: { count: 3, liveCount: 2, latestAt: 100 } },
    });

    expect(service.getState('r-1')).toEqual({
      modelLabel: 'm',
      vectorCount: 2,
      embeddedAt: 100,
      stale: true,
      previousModel: null,
    });
  });

  it('换模型后标出旧模型留下的向量', () => {
    const previous: EmbedIndex = {
      ...createIndexRow(),
      id: 2,
      fingerprint: 'fp-old',
      tableName: 'embed_vec_8_fedcba9876543210',
      lastLabel: '旧模型',
    };
    // 当前模型还没建过表，只能从注册表里找到旧模型
    const indexRepo: EmbedIndexRepo = {
      ...createFakeIndexRepo(undefined),
      listAll: () => [previous],
    };
    const { service, embedVectorRepo } = createService({ indexRepo });
    embedVectorRepo.countBySource = () => 12;

    expect(service.getState('r-1')).toEqual({
      modelLabel: 'm',
      vectorCount: 0,
      embeddedAt: null,
      stale: false,
      previousModel: { label: '旧模型', vectorCount: 12 },
    });
  });

  it('向量比分片新时不算过期', () => {
    const { service } = createService({
      index: createIndexRow(),
      chunkedAt: 50,
      vectorState: { stat: { count: 2, liveCount: 2, latestAt: 100 } },
    });

    expect(service.getState('r-1').stale).toBe(false);
  });
});

describe('资料向量化启动', () => {
  it('没有分片时拒绝启动', async () => {
    const { service } = createService({});

    await expect(service.start({ resourceId: 'r-1' })).rejects.toThrow(
      '这份资料还没有正文分片，先做正文分片'
    );
  });

  it('已有向量化任务在运行时拒绝启动', async () => {
    const { service } = createService({
      chunks: [createChunk('r-1', 0)],
      tasks: [createTask('task-old', 'running', { resourceId: 'r-1' })],
    });

    await expect(service.start({ resourceId: 'r-1' })).rejects.toThrow(
      '该资料已有向量化任务在运行'
    );
  });

  it('删除资料时清掉它在各模型表里的向量', () => {
    const { service, embedVectorRepo } = createService({
      chunks: [createChunk('r-1', 0)],
      index: createIndexRow(),
    });
    const deleted: string[] = [];
    embedVectorRepo.deleteBySource = (_table, _type, resourceId) => {
      deleted.push(resourceId);
    };

    service.dropVectors(['r-1', 'r-2']);

    expect(deleted).toEqual(['r-1', 'r-2']);
  });

  it('入队一个向量化任务', async () => {
    const { service, taskService } = createService({ chunks: [createChunk('r-1', 0)] });

    await expect(service.start({ resourceId: 'r-1' })).resolves.toEqual({ taskId: 'task-new' });
    expect(taskService.enqueued).toEqual([
      { taskType: RESOURCE_EMBEDDING_TASK_TYPE, payload: { resourceId: 'r-1' } },
    ]);
  });

  it('强制重写时把 force 带进任务参数', async () => {
    const { service, taskService } = createService({ chunks: [createChunk('r-1', 0)] });

    await service.start({ resourceId: 'r-1', force: true });

    expect(taskService.enqueued).toEqual([
      {
        taskType: RESOURCE_EMBEDDING_TASK_TYPE,
        payload: { resourceId: 'r-1', force: true },
      },
    ]);
  });
});

describe('资料向量化任务', () => {
  function createContext(payload: unknown): TaskContext {
    return {
      taskId: 'task-new',
      payload,
      signal: new AbortController().signal,
      workspaceDir: 'tmp',
      report: () => {},
    };
  }

  it('跳过已写过向量的分片，按批提交', async () => {
    const chunks = [0, 1, 2, 3, 4].map(idx => createChunk('r-1', idx));
    const embedVectorRepo = createFakeVectorRepo({
      chunkIds: ['r-1-chunk-0', 'r-1-chunk-1'],
    });
    const embedIndexRepo = createFakeIndexRepo(createIndexRow());
    const embed = vi.fn(async (_config, texts: string[]) => ({
      ok: true as const,
      vectors: texts.map(() => new Array(8).fill(0.1)),
      dimension: 8,
    }));

    const onComplete = vi.fn();
    const task = createResourceEmbeddingTask({
      transaction: fn => fn(),
      embeddingConfig: createConfig('m', { batchSize: 2, concurrency: 1 }),
      resourceRepo: createFakeResourceRepo(createResource('r-1', 'pdf')),
      chunkRepo: createFakeChunkRepo(chunks),
      embedIndexRepo,
      embedVectorRepo,
      embed,
      onComplete,
    });

    await task.run(createContext({ resourceId: 'r-1' }));

    expect(onComplete).toHaveBeenCalledWith('r-1', expect.stringMatching(/^sha256:/));
    expect(embed).toHaveBeenCalledTimes(2);
    expect(embed.mock.calls[0][1]).toHaveLength(2);
    expect(embed.mock.calls[1][1]).toHaveLength(1);
    expect(embedVectorRepo.inserted.map(batch => batch.length)).toEqual([2, 1]);
    expect(embedVectorRepo.inserted[0][0].sourceType).toBe('resource');
    expect(embedIndexRepo.touched).toEqual([1]);
  });

  it('强制重写时不跳过已有向量，全部分片重算', async () => {
    const chunks = [0, 1, 2].map(idx => createChunk('r-1', idx));
    const embedVectorRepo = createFakeVectorRepo({
      chunkIds: ['r-1-chunk-0', 'r-1-chunk-1'],
    });
    const embed = vi.fn(async (_config, texts: string[]) => ({
      ok: true as const,
      vectors: texts.map(() => new Array(8).fill(0.1)),
      dimension: 8,
    }));

    const task = createResourceEmbeddingTask({
      transaction: fn => fn(),
      embeddingConfig: createConfig('m', { batchSize: 3, concurrency: 1 }),
      resourceRepo: createFakeResourceRepo(createResource('r-1', 'pdf')),
      chunkRepo: createFakeChunkRepo(chunks),
      embedIndexRepo: createFakeIndexRepo(createIndexRow()),
      embedVectorRepo,
      embed,
    });

    await task.run(createContext({ resourceId: 'r-1', force: true }));

    expect(embed).toHaveBeenCalledTimes(1);
    expect(embed.mock.calls[0][1]).toHaveLength(3);
    expect(embedVectorRepo.inserted.map(batch => batch.map(row => row.chunkId))).toEqual([
      ['r-1-chunk-0', 'r-1-chunk-1', 'r-1-chunk-2'],
    ]);
  });

  it('向量化完成后清掉其他模型为这份资料生成的向量', async () => {
    const chunks = [0, 1].map(idx => createChunk('r-1', idx));
    const current = createIndexRow();
    const previous: EmbedIndex = {
      ...createIndexRow(),
      id: 2,
      fingerprint: 'fp-old',
      tableName: 'embed_vec_8_fedcba9876543210',
      modelId: 'old-embedding',
    };
    const base = createFakeIndexRepo(current);
    const embedIndexRepo: EmbedIndexRepo = {
      ...base,
      findByFingerprint: () => current,
      listAll: () => [current, previous],
    };
    const embedVectorRepo = createFakeVectorRepo();
    const removed: Array<{ table: string; source: string }> = [];
    embedVectorRepo.deleteBySource = (tableName, _type, resourceId) => {
      removed.push({ table: tableName, source: resourceId });
    };

    const task = createResourceEmbeddingTask({
      transaction: fn => fn(),
      embeddingConfig: createConfig('m', { batchSize: 2, concurrency: 1 }),
      resourceRepo: createFakeResourceRepo(createResource('r-1', 'pdf')),
      chunkRepo: createFakeChunkRepo(chunks),
      embedIndexRepo,
      embedVectorRepo,
      embed: vi.fn(async (_config, texts: string[]) => ({
        ok: true as const,
        vectors: texts.map(() => new Array(8).fill(0.1)),
        dimension: 8,
      })),
    });

    await task.run(createContext({ resourceId: 'r-1' }));

    // 只删旧表里的这一份资料，当前模型的表不动
    expect(removed).toEqual([{ table: previous.tableName, source: 'r-1' }]);
  });

  it('没有可用的向量模型时报失败', async () => {
    const task = createResourceEmbeddingTask({
      transaction: fn => fn(),
      embeddingConfig: createConfig(),
      resourceRepo: createFakeResourceRepo(createResource('r-1', 'pdf')),
      chunkRepo: createFakeChunkRepo([createChunk('r-1', 0)]),
      embedIndexRepo: createFakeIndexRepo(undefined),
      embedVectorRepo: createFakeVectorRepo(),
    });

    const failure = await task.run(createContext({ resourceId: 'r-1' })).catch(error => error);

    expect(failure).toBeInstanceOf(TaskFailure);
    expect(failure.message).toBe('还没有可用的向量模型，请先在设置页配置并选择');
    expect(failure.retryable).toBe(false);
  });
});
