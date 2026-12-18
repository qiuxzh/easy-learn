import { describe, expect, it } from 'vitest';
import type { EmbeddingConfig } from '@main/contracts/config';
import type { EmbedIndex } from '@main/contracts/embed';
import type { ResourceEntity } from '@main/contracts/resource';
import type { ResourceChunkState } from '@main/contracts/resource-ocr';
import type {
  ResourceProcessingStatusRecord,
  ResourceProcessingStatusRepo,
} from '@main/contracts/resource-processing-status';
import type { TaskEntity } from '@main/contracts/task';
import type { UiEvent } from '@main/contracts/ui-event-publisher';
import type { ResourceFormat } from '@shared/types/library';
import type { ProcessingStage } from '@shared/types/processing-status';
import { ProcessingStatusService } from '../processing-status-service';

const keyOf = (resourceId: string, stage: ProcessingStage) => resourceId + ':' + stage;

function resourceOf(
  id: string,
  format: ResourceFormat,
  parentId: string | null = null
): ResourceEntity {
  return {
    id,
    parentId,
    kind: 'file',
    name: id + '.' + format,
    format,
    blobPath: null,
    sizeBytes: null,
    lastOpenedAt: null,
    starred: false,
    createdAt: 1,
    updatedAt: 1,
  };
}

function pdfDocMeta(pageCount: number): string {
  return JSON.stringify({
    format: 'pdf',
    schemaVersion: 1,
    pageCount,
    hasTextLayer: false,
    toc: null,
    pageLabels: null,
  });
}

function setup() {
  const rows = new Map<string, ResourceProcessingStatusRecord>();
  const resources = new Map<string, ResourceEntity>();
  const docMeta = new Map<string, string | null>();
  let ocrPageCount = 0;
  let ocrLatestAt: number | null = null;
  let chunkState: ResourceChunkState = { chunkCount: 0, chunkedAt: null };
  const embeddings = new Map<string, EmbedIndex>();
  const vectorStats = new Map<
    string,
    { liveCount: number; count: number; latestAt: number | null }
  >();
  let now = 1_000;
  const tasks: TaskEntity[] = [];
  const events: UiEvent[] = [];
  const taskActions: Array<{ action: string; taskId: string }> = [];
  let embeddingConfigValue: ReturnType<EmbeddingConfig['get']> = undefined;
  let ocrToken = '';

  const statusRepo: ResourceProcessingStatusRepo = {
    listByResource: resourceId =>
      [...rows.values()].filter(record => record.resourceId === resourceId),
    get: (resourceId, stage) => rows.get(keyOf(resourceId, stage)),
    upsert: record => rows.set(keyOf(record.resourceId, record.stage), { ...record }),
    deleteStage: (resourceId, stage) => rows.delete(keyOf(resourceId, stage)),
  };

  const service = new ProcessingStatusService({
    statusRepo,
    resourceRepo: {
      findById: id => resources.get(id),
      findDocMeta: id => docMeta.get(id) ?? null,
      listFiles: () => [...resources.values()].filter(resource => resource.kind === 'file'),
    },
    pageRepo: { countPages: () => ocrPageCount, latestUpdatedAt: () => ocrLatestAt },
    chunkRepo: { statByResource: () => chunkState },
    embedIndexRepo: {
      findByFingerprint: fingerprint => embeddings.get(fingerprint),
      listAll: () => [...embeddings.values()],
    },
    embedVectorRepo: {
      statBySource: (tableName, resourceId) =>
        vectorStats.get(tableName + ':' + resourceId) ?? {
          liveCount: 0,
          count: 0,
          latestAt: null,
        },
      countBySource: (tableName, resourceId) =>
        vectorStats.get(tableName + ':' + resourceId)?.count ?? 0,
    },
    embeddingConfig: { get: () => embeddingConfigValue },
    ocrConfig: { get: () => ({ 'paddle-ocr': { token: ocrToken } }) },
    taskService: {
      pause: async (taskId: string) => {
        taskActions.push({ action: 'pause', taskId });
        return { ok: true as const };
      },
      resume: async (taskId: string) => {
        taskActions.push({ action: 'resume', taskId });
        return { ok: true as const };
      },
      cancel: async (taskId: string) => {
        taskActions.push({ action: 'cancel', taskId });
        return { ok: true as const };
      },
      retry: async (taskId: string) => {
        taskActions.push({ action: 'retry', taskId });
        return { ok: true as const };
      },
    },
    libraryOcrService: { start: async () => ({ taskId: 'ocr-task' }) },
    resourceEmbeddingService: { start: async () => ({ taskId: 'embedding-task' }) },
    libraryService: {
      chunkResource: async () => ({ chunkCount: 0, chunkedAt: null, stale: false }),
    },
    taskRepo: { list: () => tasks, findById: id => tasks.find(task => task.id === id) },
    events: { publish: event => events.push(event) },
    now: () => (now += 100),
  });

  return {
    service,
    resources,
    addResource: (format: ResourceFormat, pageCount?: number, parentId: string | null = null) => {
      const id = 'r-' + format + '-' + (resources.size + 1);
      resources.set(id, resourceOf(id, format, parentId));
      docMeta.set(id, format === 'pdf' ? pdfDocMeta(pageCount ?? 2) : null);
      return id;
    },
    setOcrToken: (token: string) => {
      ocrToken = token;
    },
    setOcrPageCount: (count: number, latestAt: number | null = null) => {
      ocrPageCount = count;
      ocrLatestAt = latestAt;
    },
    setChunkState: (state: ResourceChunkState) => {
      chunkState = state;
    },
    addEmbeddingIndex: (fingerprint: string, tableName: string) => {
      embeddings.set(fingerprint, {
        id: 1,
        fingerprint,
        tableName,
        modelId: 'embedding-model',
        dimension: 3,
        lastLabel: null,
        createdAt: 1,
        lastUsedAt: 1,
      });
    },
    setVectorStats: (tableName: string, resourceId: string, liveCount: number) => {
      vectorStats.set(tableName + ':' + resourceId, {
        liveCount,
        count: liveCount,
        latestAt: 1,
      });
    },
    tasks,
    events,
    taskActions,
    setEmbeddingModel: (label: string, modelId: string) => {
      embeddingConfigValue = {
        models: { [label]: { modelId, endpoint: 'https://embed.test/v1/embeddings' } },
        selected: label,
      };
    },
    row: (resourceId: string, stage: ProcessingStage) => rows.get(keyOf(resourceId, stage)),
  };
}

describe('ProcessingStatusService', () => {
  it('OCR 只有所有页落盘后才标记完整，部分页不算产物状态', () => {
    const { service, addResource, setOcrPageCount, row } = setup();
    const id = addResource('pdf', 2);

    setOcrPageCount(1, 1_500);
    service.refreshOcr(id);
    expect(row(id, 'ocr')).toMatchObject({
      productState: 'none',
      completedAt: null,
      modelFingerprint: null,
    });

    setOcrPageCount(2, 5_000);
    service.refreshOcr(id);
    expect(row(id, 'ocr')).toMatchObject({
      productState: 'complete',
      completedAt: 5_000,
    });

    service.refreshOcr(id);
    expect(row(id, 'ocr')?.completedAt).toBe(5_000);
  });

  it('重新识别启动后立即按清空后的页事实刷新 OCR 投影', async () => {
    const { service, addResource, setOcrPageCount, row } = setup();
    const id = addResource('pdf', 2);
    setOcrPageCount(2, 5_000);
    service.refreshOcr(id);
    expect(row(id, 'ocr')?.productState).toBe('complete');

    setOcrPageCount(0, null);
    await service.startOcr(id, true);
    expect(row(id, 'ocr')).toMatchObject({ productState: 'none', completedAt: null });
  });

  it('不是 PDF 的资料不保留 OCR 状态', () => {
    const { service, addResource, row } = setup();
    const id = addResource('epub');

    service.refreshOcr(id);
    expect(row(id, 'ocr')).toBeUndefined();
  });

  it('分片有内容才算完整，完成时间取最近一次切分时间', () => {
    const { service, addResource, setChunkState, row } = setup();
    const id = addResource('pdf');

    service.refreshChunk(id);
    expect(row(id, 'chunk')?.productState).toBe('none');

    setChunkState({ chunkCount: 2, chunkedAt: 9_000 });
    service.refreshChunk(id);
    expect(row(id, 'chunk')).toMatchObject({
      productState: 'complete',
      completedAt: 9_000,
    });
  });

  it('向量化只有在该指纹模型覆盖全部分片时记录完整产物', () => {
    const { service, addResource, addEmbeddingIndex, setChunkState, setVectorStats, row } = setup();
    const id = addResource('pdf');
    setChunkState({ chunkCount: 2, chunkedAt: 9_000 });
    addEmbeddingIndex('fp-1', 'embed_vec_3_fp1');

    setVectorStats('embed_vec_3_fp1', id, 1);
    expect(service.markEmbeddingComplete(id, 'fp-1')).toBe(false);
    expect(row(id, 'embedding')).toBeUndefined();

    setVectorStats('embed_vec_3_fp1', id, 2);
    expect(service.markEmbeddingComplete(id, 'fp-1')).toBe(true);
    expect(row(id, 'embedding')).toMatchObject({
      productState: 'complete',
      modelFingerprint: 'fp-1',
    });
    expect(row(id, 'embedding')?.completedAt).not.toBeNull();
  });

  it('读取综合状态时合并 task 尝试，并返回 PDF 文字层信息', () => {
    const { service, addResource, setOcrPageCount, tasks } = setup();
    const id = addResource('pdf', 2);
    setOcrPageCount(1, 1_500);
    service.refreshOcr(id);

    tasks.push({
      id: 'task-ocr',
      taskType: 'ocr-pdf',
      status: 'paused',
      progress: { kind: 'ratio', finished: 1, total: 2 },
      payload: { resourceId: id },
      error: null,
      createdAt: 1,
      updatedAt: 1,
      startedAt: 1,
      failedAt: null,
    });

    const view = service.getResourceStatus(id);
    expect(view).toMatchObject({
      resourceId: id,
      hasTextLayer: false,
      ocr: {
        productState: 'none',
        completedAt: null,
        attempt: {
          taskId: 'task-ocr',
          status: 'paused',
          progress: { kind: 'ratio', finished: 1, total: 2 },
        },
      },
      chunk: { productState: 'none', attempt: null },
      embedding: { productState: 'none', attempt: null },
    });
  });

  it('旧失败任务早于新的完整产物时不再作为当前尝试', () => {
    const { service, addResource, setOcrPageCount, tasks, row } = setup();
    const id = addResource('pdf', 2);
    tasks.push({
      id: 'task-old-failure',
      taskType: 'ocr-pdf',
      status: 'failed',
      progress: null,
      payload: { resourceId: id },
      error: { code: 'FAILED', message: 'failed before', retryable: true },
      createdAt: 1,
      updatedAt: 1,
      startedAt: 1,
      failedAt: 1_000,
    });

    setOcrPageCount(2, 5_000);
    service.refreshOcr(id);

    expect(row(id, 'ocr')?.completedAt).toBe(5_000);
    expect(service.getResourceStatus(id)?.ocr?.attempt).toBeNull();
  });

  it('状态刷新会发布带 revision 的变更事件', () => {
    const { service, addResource, setChunkState, events } = setup();
    const id = addResource('pdf');

    setChunkState({ chunkCount: 1, chunkedAt: 9_000 });
    service.refreshChunk(id);

    expect(events).toEqual([
      {
        type: 'library-processing-status-event',
        event: { revision: 1, resourceIds: [id] },
      },
    ]);
    expect(service.getResourceStatus(id)?.revision).toBe(1);
  });

  it('可以按 id 列表或列出全部文件的状态', () => {
    const { service, addResource } = setup();
    const pdf = addResource('pdf');
    const epub = addResource('epub');
    const text = addResource('txt');

    expect(service.listResourceStatuses()).toHaveLength(3);
    expect(
      service.listResourceStatuses([epub, 'missing', pdf]).map(item => item.resourceId)
    ).toEqual([epub, pdf]);
    expect(service.listResourceStatuses([text])[0]).toMatchObject({
      resourceId: text,
      ocr: null,
      chunk: null,
      embedding: null,
    });
  });

  it('读取状态时带上 OCR、分片计数和当前向量模型事实', () => {
    const {
      service,
      addResource,
      setOcrPageCount,
      setChunkState,
      addEmbeddingIndex,
      setVectorStats,
      setEmbeddingModel,
    } = setup();
    const id = addResource('pdf', 2);
    setOcrPageCount(1, 1_500);
    setChunkState({ chunkCount: 3, chunkedAt: 9_000 });
    setEmbeddingModel('my-model', 'text-embedding-v3');
    const fingerprint = service.getResourceStatus(id)?.embedding?.currentModelFingerprint;
    expect(fingerprint).toMatch(/^sha256:/);
    addEmbeddingIndex(fingerprint!, 'embed_vec_current');
    setVectorStats('embed_vec_current', id, 2);

    const view = service.getResourceStatus(id);
    expect(view?.ocr).toMatchObject({ pageCount: 2, donePages: 1 });
    expect(view?.chunk).toMatchObject({ chunkCount: 3, chunkedAt: 9_000 });
    expect(view?.embedding).toMatchObject({
      vectorCount: 2,
      modelLabel: 'my-model',
      currentModelFingerprint: fingerprint,
    });
  });

  it('task 的尝试、进度与失败事件都会通知对应资料', () => {
    const { service, addResource, setOcrPageCount, tasks, events } = setup();
    const id = addResource('pdf');
    setOcrPageCount(1, 1_000);
    service.refreshOcr(id);
    events.length = 0;

    const task: TaskEntity = {
      id: 'task-ocr',
      taskType: 'ocr-pdf',
      status: 'queued',
      progress: null,
      payload: { resourceId: id },
      error: null,
      createdAt: 1,
      updatedAt: 1,
      startedAt: null,
      failedAt: null,
    };
    tasks.push(task);
    service.handleTaskEvent({ type: 'created', task });
    service.handleTaskEvent({
      type: 'progress',
      taskId: task.id,
      progress: { kind: 'ratio', finished: 1, total: 2 },
    });
    tasks.splice(tasks.indexOf(task), 1, {
      ...task,
      status: 'failed',
      error: { code: 'FAILED', message: 'boom', retryable: false },
      failedAt: 2,
    });
    service.handleTaskEvent({
      type: 'settled',
      taskId: task.id,
      status: 'failed',
      error: { code: 'FAILED', message: 'boom', retryable: false },
    });

    expect(
      events.map(event =>
        event.type === 'library-processing-status-event' ? event.event.resourceIds[0] : null
      )
    ).toEqual([id, id, id]);
    expect(service.getResourceStatus(id)?.ocr?.attempt?.status).toBe('failed');
  });

  it('可按当前事实重建全部状态投影', () => {
    const {
      service,
      addResource,
      setOcrPageCount,
      setChunkState,
      setEmbeddingModel,
      addEmbeddingIndex,
      setVectorStats,
      row,
    } = setup();
    const id = addResource('pdf', 2);
    setOcrPageCount(2, 5_000);
    setChunkState({ chunkCount: 2, chunkedAt: 9_000 });
    setEmbeddingModel('my-model', 'text-embedding-v3');
    const fingerprint = service.getResourceStatus(id)?.embedding?.currentModelFingerprint;
    addEmbeddingIndex(fingerprint!, 'embed_vec_rebuild');
    setVectorStats('embed_vec_rebuild', id, 2);

    expect(service.rebuildResourceStatuses()).toBe(1);
    expect(row(id, 'ocr')).toMatchObject({ productState: 'complete', completedAt: 5_000 });
    expect(row(id, 'chunk')).toMatchObject({ productState: 'complete', completedAt: 9_000 });
    expect(row(id, 'embedding')).toMatchObject({
      productState: 'complete',
      modelFingerprint: fingerprint,
    });
  });

  it('阶段操作按当前尝试解析 taskId', async () => {
    const { service, addResource, tasks, taskActions } = setup();
    const id = addResource('pdf');
    tasks.push({
      id: 'task-current',
      taskType: 'ocr-pdf',
      status: 'paused',
      progress: null,
      payload: { resourceId: id },
      error: null,
      createdAt: 1,
      updatedAt: 1,
      startedAt: 1,
      failedAt: null,
    });

    expect(await service.actAttempt(id, 'ocr', 'resume')).toEqual({ ok: true });
    expect(taskActions).toEqual([{ action: 'resume', taskId: 'task-current' }]);
    expect(await service.actAttempt(id, 'embedding', 'cancel')).toEqual({
      ok: false,
      reason: 'not_found',
    });
  });

  it('列表带上名称、格式和目录路径', () => {
    const { service, addResource, resources } = setup();
    resources.set('folder-1', {
      id: 'folder-1',
      parentId: null,
      kind: 'folder',
      name: '学习笔记',
      format: null,
      blobPath: null,
      sizeBytes: null,
      lastOpenedAt: null,
      starred: false,
      createdAt: 1,
      updatedAt: 1,
    });
    const id = addResource('pdf', 2, 'folder-1');

    expect(service.getResourceStatus(id)).toMatchObject({
      resourceId: id,
      name: id + '.pdf',
      format: 'pdf',
      folderPath: '资料库 / 学习笔记',
    });
  });

  it('能力只取决于当前配置是否完整', () => {
    const { service, setOcrToken, setEmbeddingModel } = setup();
    expect(service.getCapabilities()).toEqual({ ocrAvailable: false, embeddingAvailable: false });
    setOcrToken('  token  ');
    expect(service.getCapabilities().ocrAvailable).toBe(true);
    setEmbeddingModel('my-model', 'text-embedding-v3');
    expect(service.getCapabilities().embeddingAvailable).toBe(true);
  });
});
