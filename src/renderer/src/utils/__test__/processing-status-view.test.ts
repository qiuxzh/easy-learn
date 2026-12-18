import { describe, expect, it } from 'vitest';
import type {
  ProcessingCapabilities,
  ProcessingChunkStageStatus,
  ProcessingEmbeddingStageStatus,
  ProcessingOcrStageStatus,
  ResourceProcessingStatusView,
} from '@shared/types/processing-status';
import {
  buildProcessingBlockedGroups,
  buildProcessingGroups,
  describeStageCell,
  filterStageRows,
  getGroupBatchActions,
  getRowActions,
  getStageQuickActions,
  isActionCapabilityAvailable,
  listStageViews,
  processingGroupKey,
  processingGroupSubLabels,
  statusFilterOptions,
} from '../processing-status-view';

const CAPABILITIES: ProcessingCapabilities = { ocrAvailable: true, embeddingAvailable: true };

const attempt = (
  status: 'queued' | 'running' | 'paused' | 'failed',
  progress: { finished: number; total: number } | null = null
) => ({
  taskId: 'task-' + status,
  status,
  progress: progress ? ({ kind: 'ratio', ...progress } as const) : null,
  error: null,
});

function ocr(overrides: Partial<ProcessingOcrStageStatus> = {}): ProcessingOcrStageStatus {
  return {
    stage: 'ocr',
    productState: 'none',
    completedAt: null,
    modelFingerprint: null,
    attempt: null,
    pageCount: 10,
    donePages: 0,
    ...overrides,
  };
}

function chunk(overrides: Partial<ProcessingChunkStageStatus> = {}): ProcessingChunkStageStatus {
  return {
    stage: 'chunk',
    productState: 'none',
    completedAt: null,
    modelFingerprint: null,
    attempt: null,
    chunkCount: 0,
    chunkedAt: null,
    ...overrides,
  };
}

function embedding(
  overrides: Partial<ProcessingEmbeddingStageStatus> = {}
): ProcessingEmbeddingStageStatus {
  return {
    stage: 'embedding',
    productState: 'none',
    completedAt: null,
    modelFingerprint: null,
    attempt: null,
    vectorCount: 0,
    orphanedVectorCount: 0,
    modelLabel: 'embedding',
    currentModelFingerprint: 'fp-current',
    previousModel: null,
    ...overrides,
  };
}

function view(
  id: string,
  overrides: Partial<ResourceProcessingStatusView> = {}
): ResourceProcessingStatusView {
  return {
    resourceId: id,
    name: id + '.pdf',
    format: 'pdf',
    folderPath: '资料库',
    revision: 1,
    hasTextLayer: true,
    ocr: ocr(),
    chunk: chunk(),
    embedding: embedding(),
    ...overrides,
  };
}

describe('处理状态页视图模型', () => {
  it('建议识别归在未识别组内并排在前面，计数也只算未识别', () => {
    const rows = [
      view('plain'),
      view('suggested', { hasTextLayer: false }),
      view('normal-b', { hasTextLayer: true }),
    ];
    const groups = buildProcessingGroups(listStageViews(rows, 'ocr'), 'ocr');
    expect(groups.map(group => group.key)).toEqual(['pending']);
    expect(groups[0]?.label).toBe('未识别');
    expect(groups[0]?.rows.map(row => row.resourceId)).toEqual(['suggested', 'normal-b', 'plain']);
    expect(processingGroupSubLabels(groups[0]!.rows, 'ocr', 'pending')).toEqual([
      { key: 'suggested', label: '含建议识别 1' },
    ]);
    expect(statusFilterOptions(rows, 'ocr')).toEqual([
      { key: 'all', label: '全部', count: 3 },
      { key: 'running', label: '进行中', count: 0 },
      { key: 'error', label: '失败', count: 0 },
      { key: 'pending', label: '未识别', count: 3 },
      { key: 'done', label: '已完成', count: 0 },
    ]);
  });

  it('暂停的任务归入进行中，分组补充计数分别统计排队与暂停', () => {
    const rows = [
      view('running', { ocr: ocr({ attempt: attempt('running', { finished: 3, total: 10 }) }) }),
      view('queued', { ocr: ocr({ attempt: attempt('queued') }) }),
      view('paused', { ocr: ocr({ attempt: attempt('paused', { finished: 3, total: 10 }) }) }),
    ];
    const groups = buildProcessingGroups(rows, 'ocr');
    expect(groups[0]).toMatchObject({ key: 'running', label: '进行中' });
    expect(groups[0]?.rows.map(row => row.resourceId)).toEqual(['running', 'queued', 'paused']);
    expect(processingGroupSubLabels(groups[0]!.rows, 'ocr', 'running')).toEqual([
      { key: 'queued', label: '含排队中 1' },
      { key: 'paused', label: '含已暂停 1' },
    ]);
  });

  it('分片只对 PDF 判过期，向量化在指纹不一致时过期', () => {
    const stalePdf = view('pdf', {
      ocr: ocr({ productState: 'complete', completedAt: 200 }),
      chunk: chunk({ productState: 'complete', completedAt: 100, chunkedAt: 100, chunkCount: 3 }),
    });
    const staleEpub = view('epub', {
      name: 'book.epub',
      format: 'epub',
      ocr: null,
      hasTextLayer: null,
      chunk: chunk({ productState: 'complete', completedAt: 100, chunkedAt: 100, chunkCount: 3 }),
    });
    expect(processingGroupKey(stalePdf, 'chunk')).toBe('stale');
    expect(processingGroupKey(staleEpub, 'chunk')).toBe('done');

    const mismatch = view('embed', {
      chunk: chunk({ productState: 'complete', completedAt: 100, chunkedAt: 100, chunkCount: 3 }),
      embedding: embedding({
        productState: 'complete',
        completedAt: 400,
        modelFingerprint: 'fp-old',
        currentModelFingerprint: 'fp-current',
        vectorCount: 3,
      }),
    });
    expect(processingGroupKey(mismatch, 'embedding')).toBe('stale');
    expect(processingGroupKey(mismatch, 'chunk')).toBe('done');
  });

  it('运行中与暂停的单元格显示进度计数和进度条信息', () => {
    const running = view('r', {
      ocr: ocr({ attempt: attempt('running', { finished: 3, total: 10 }) }),
    });
    expect(describeStageCell(running, 'ocr')).toMatchObject({
      group: 'running',
      code: 'running',
      label: '识别中 3/10 页',
      showProgress: true,
    });

    const embeddingRunning = view('e', {
      embedding: embedding({ attempt: attempt('running', { finished: 38, total: 214 }) }),
    });
    expect(describeStageCell(embeddingRunning, 'embedding')).toMatchObject({
      group: 'running',
      label: '向量化中 38/214',
      progress: { finished: 38, total: 214 },
    });
  });

  it('不同状态生成对应的行内操作，能力未配置时标识禁用依据', () => {
    const failedOcr = getRowActions(
      view('bad-ocr', {
        ocr: ocr({ attempt: attempt('failed') }),
      }),
      'ocr'
    );
    expect(failedOcr.map(action => action.label)).toEqual(['重试识别', '重新识别']);
    expect(failedOcr.map(action => action.capability)).toEqual(['ocr', 'ocr']);
    expect(failedOcr[1]?.confirm?.title).toBe('重新识别');
    expect(isActionCapabilityAvailable(failedOcr[0]!, CAPABILITIES)).toBe(true);
    expect(
      isActionCapabilityAvailable(failedOcr[0]!, { ...CAPABILITIES, ocrAvailable: false })
    ).toBe(false);

    const failedEmbedding = getRowActions(
      view('bad-embed', {
        embedding: embedding({ attempt: attempt('failed') }),
      }),
      'embedding'
    );
    expect(failedEmbedding.map(action => action.label)).toEqual(['重试向量化', '重新向量化']);

    const paused = getRowActions(
      view('paused', { ocr: ocr({ attempt: attempt('paused') }) }),
      'ocr'
    );
    expect(paused.map(action => action.label)).toEqual(['继续', '取消']);

    const pendingChunk = getRowActions(view('chunk'), 'chunk');
    expect(pendingChunk.map(action => action.label)).toEqual(['切分正文']);

    const completeChunk = getRowActions(
      view('chunk-done', {
        chunk: chunk({ productState: 'complete', completedAt: 100, chunkedAt: 100, chunkCount: 2 }),
      }),
      'chunk'
    );
    expect(completeChunk.map(action => action.label)).toEqual(['重新切分']);
    expect(completeChunk[0]?.confirm?.title).toBe('重新切分');

    const pendingEmbedding = getRowActions(
      view('embed-ready', {
        chunk: chunk({ productState: 'complete', completedAt: 100, chunkedAt: 100, chunkCount: 2 }),
      }),
      'embedding'
    );
    expect(pendingEmbedding.map(action => action.label)).toEqual(['生成向量']);
  });

  it('阶段工具栏批量操作按状态聚合目标', () => {
    const running = view('running', {
      ocr: ocr({ attempt: attempt('running', { finished: 1, total: 2 }) }),
    });
    const queued = view('queued', {
      name: 'queued.pdf',
      ocr: ocr({ attempt: attempt('queued') }),
    });
    const paused = view('paused', {
      name: 'paused.pdf',
      ocr: ocr({ attempt: attempt('paused') }),
    });
    const failed = view('failed', {
      name: 'failed.pdf',
      ocr: ocr({ attempt: attempt('failed') }),
    });
    const rows = [running, queued, paused, failed];
    const quick = getStageQuickActions(rows, 'ocr');
    expect(quick.map(action => [action.label, action.targets.map(row => row.resourceId)])).toEqual([
      ['一键暂停', ['running', 'queued']],
      ['重试失败项', ['failed']],
    ]);

    const chunkRows = [
      view('unchunked', { name: 'a.pdf' }),
      view('stale', {
        name: 'b.pdf',
        ocr: ocr({ productState: 'complete', completedAt: 200 }),
        chunk: chunk({ productState: 'complete', completedAt: 100, chunkedAt: 100, chunkCount: 2 }),
      }),
    ];
    const chunkQuick = getStageQuickActions(chunkRows, 'chunk');
    expect(chunkQuick).toHaveLength(1);
    expect(chunkQuick[0]?.targets.map(row => row.resourceId)).toEqual(['unchunked', 'stale']);
    expect(chunkQuick[0]?.confirm?.title).toBe('切分正文');
  });

  it('分组选中操作按所选行实际可执行的动作聚合', () => {
    const running = view('running', {
      ocr: ocr({ attempt: attempt('running', { finished: 1, total: 2 }) }),
    });
    const paused = view('paused', {
      name: 'paused.pdf',
      ocr: ocr({ attempt: attempt('paused', { finished: 1, total: 2 }) }),
    });
    const actions = getGroupBatchActions([running, paused], 'ocr', 'running');
    expect(
      actions.map(action => [action.label, action.targets.map(row => row.resourceId)])
    ).toEqual([
      ['暂停选中', ['running']],
      ['取消选中', ['running', 'paused']],
      ['继续选中', ['paused']],
    ]);
  });

  it('筛选按类型、名称和分组生效', () => {
    const rows = [
      view('a', { name: '英语真题.pdf', hasTextLayer: false }),
      view('b', { name: '英语词汇.pdf', hasTextLayer: true }),
      view('c', { name: '阅读的方法.epub', format: 'epub', ocr: null, hasTextLayer: null }),
    ];
    expect(
      filterStageRows(rows, 'ocr', { type: 'pdf', query: '英语', status: 'pending' }).map(
        row => row.resourceId
      )
    ).toEqual(['a', 'b']);
    expect(
      filterStageRows(rows, 'chunk', { type: 'epub', query: '', status: 'all' }).map(
        row => row.resourceId
      )
    ).toEqual(['c']);
    expect(filterStageRows(rows, 'ocr', { type: 'all', query: '', status: 'done' })).toEqual([]);
  });

  it('前置未满足时返回无状态，且不计数、不给开始操作', () => {
    const scanned = view('scanned', { hasTextLayer: false });
    expect(processingGroupKey(scanned, 'chunk')).toBeNull();
    expect(describeStageCell(scanned, 'chunk')).toBeNull();
    expect(getRowActions(scanned, 'chunk')).toEqual([]);

    const blockedEmbedding = view('blocked-embedding');
    expect(processingGroupKey(blockedEmbedding, 'embedding')).toBeNull();
    expect(describeStageCell(blockedEmbedding, 'embedding')).toBeNull();
    expect(getRowActions(blockedEmbedding, 'embedding')).toEqual([]);

    const rows = [scanned, blockedEmbedding, view('normal')];
    expect(
      buildProcessingBlockedGroups(rows, 'chunk').map(group => [group.label, group.rows.length])
    ).toEqual([['需要完成文字识别', 1]]);
    expect(
      buildProcessingBlockedGroups(rows, 'embedding').map(group => [group.label, group.rows.length])
    ).toEqual([['需要完成正文分片', 3]]);

    expect(
      buildProcessingGroups(rows, 'chunk').map(group => [group.key, group.rows.length])
    ).toEqual([['pending', 2]]);
    expect(statusFilterOptions(rows, 'chunk')).toEqual([
      { key: 'all', label: '全部', count: 3 },
      { key: 'pending', label: '未分片', count: 2 },
      { key: 'stale', label: '已过期', count: 0 },
      { key: 'done', label: '已完成', count: 0 },
    ]);
  });

  it('分片完成后向量化恢复未生成状态和生成操作', () => {
    const ready = view('embed-ready', {
      chunk: chunk({ productState: 'complete', completedAt: 100, chunkedAt: 100, chunkCount: 2 }),
    });
    expect(processingGroupKey(ready, 'embedding')).toBe('pending');
    expect(describeStageCell(ready, 'embedding')).toMatchObject({
      group: 'pending',
      label: '未生成',
    });
    expect(getRowActions(ready, 'embedding').map(action => action.label)).toEqual(['生成向量']);
  });
});
