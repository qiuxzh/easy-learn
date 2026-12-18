import { describe, expect, it } from 'vitest';
import type {
  ProcessingChunkStageStatus,
  ProcessingEmbeddingStageStatus,
  ProcessingOcrStageStatus,
  ResourceProcessingStatusView,
} from '@shared/types/processing-status';
import {
  describeProcessingBlockedReason,
  isChunkBlockedByOcr,
  isChunkExpired,
  isEmbeddingExpired,
  resolveProcessingDisplay,
} from '../library-processing-status';

function ocr(overrides: Partial<ProcessingOcrStageStatus> = {}): ProcessingOcrStageStatus {
  return {
    stage: 'ocr',
    productState: 'none',
    completedAt: null,
    modelFingerprint: null,
    attempt: null,
    pageCount: 2,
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

function view(overrides: Partial<ResourceProcessingStatusView> = {}): ResourceProcessingStatusView {
  return {
    resourceId: 'r-1',
    name: 'book.pdf',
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

describe('资料处理显示状态推导', () => {
  it('OCR 无尝试时按产物和文字层显示', () => {
    expect(resolveProcessingDisplay(view({ hasTextLayer: false })).ocr).toMatchObject({
      code: 'suggested',
      label: '建议识别',
    });
    expect(resolveProcessingDisplay(view({ hasTextLayer: null })).ocr).toMatchObject({
      code: 'unrecognized',
      label: '未识别',
    });
    expect(
      resolveProcessingDisplay(
        view({ ocr: ocr({ productState: 'complete', completedAt: 10, donePages: 2 }) })
      ).ocr
    ).toMatchObject({ code: 'recognized', label: '已识别' });
  });

  it('尝试状态覆盖产物状态', () => {
    const result = resolveProcessingDisplay(
      view({
        ocr: ocr({
          productState: 'complete',
          attempt: { taskId: 't1', status: 'paused', progress: null, error: null },
        }),
        embedding: embedding({
          productState: 'complete',
          attempt: { taskId: 't2', status: 'running', progress: null, error: null },
        }),
      })
    );
    expect(result.ocr).toMatchObject({ code: 'paused', label: '已暂停', tone: 'warn' });
    expect(result.embedding).toMatchObject({ code: 'running', label: '向量化中', tone: 'info' });
  });

  it('分片过期只在 OCR 完成时间晚于分片时成立', () => {
    const expired = view({
      ocr: ocr({ productState: 'complete', completedAt: 200 }),
      chunk: chunk({ productState: 'complete', completedAt: 100 }),
    });
    expect(isChunkExpired(expired)).toBe(true);
    expect(resolveProcessingDisplay(expired).chunk).toMatchObject({
      code: 'expired',
      label: '已过期',
    });

    const inOrder = view({
      ocr: ocr({ productState: 'complete', completedAt: 100 }),
      chunk: chunk({ productState: 'complete', completedAt: 100 }),
    });
    expect(isChunkExpired(inOrder)).toBe(false);
    expect(resolveProcessingDisplay(inOrder).chunk).toMatchObject({
      code: 'complete',
      label: '已完成',
    });

    const epub = view({ ocr: null, hasTextLayer: null });
    expect(isChunkExpired(epub)).toBe(false);
  });

  it('向量化无产物时显示未生成，完整产物按指纹与分片变化判断过期', () => {
    const none = view({
      chunk: chunk({ productState: 'complete', completedAt: 100, chunkedAt: 100, chunkCount: 2 }),
      embedding: embedding({ productState: 'none', modelFingerprint: 'fp-old' }),
    });
    expect(resolveProcessingDisplay(none).embedding).toMatchObject({
      code: 'not_generated',
      label: '未生成',
    });

    const wrongModel = view({
      embedding: embedding({
        productState: 'complete',
        completedAt: 500,
        modelFingerprint: 'fp-old',
      }),
    });
    expect(isEmbeddingExpired(wrongModel)).toBe(true);

    const chunkChanged = view({
      embedding: embedding({
        productState: 'complete',
        completedAt: 500,
        modelFingerprint: 'fp-current',
      }),
      chunk: chunk({ productState: 'complete', completedAt: 600, chunkedAt: 600 }),
    });
    expect(isEmbeddingExpired(chunkChanged)).toBe(true);

    const orphaned = view({
      embedding: embedding({
        productState: 'complete',
        completedAt: 500,
        modelFingerprint: 'fp-current',
        orphanedVectorCount: 1,
      }),
    });
    expect(isEmbeddingExpired(orphaned)).toBe(true);

    const valid = view({
      embedding: embedding({
        productState: 'complete',
        completedAt: 500,
        modelFingerprint: 'fp-current',
      }),
      chunk: chunk({ productState: 'complete', completedAt: 400, chunkedAt: 400 }),
    });
    expect(isEmbeddingExpired(valid)).toBe(false);
    expect(resolveProcessingDisplay(valid).embedding).toMatchObject({
      code: 'complete',
      label: '已生成',
    });
  });

  it('前置未满足时不产生该阶段的渲染状态', () => {
    const scanned = view({ hasTextLayer: false });
    expect(isChunkBlockedByOcr(scanned)).toBe(true);
    expect(resolveProcessingDisplay(scanned).chunk).toBeNull();
    expect(describeProcessingBlockedReason(scanned, 'chunk')).toBe('需要完成文字识别');

    const textPdf = view();
    expect(resolveProcessingDisplay(textPdf).chunk).toMatchObject({ code: 'unchunked' });
    const epub = view({ format: 'epub', ocr: null, hasTextLayer: null });
    expect(resolveProcessingDisplay(epub).chunk).toMatchObject({ code: 'unchunked' });

    expect(resolveProcessingDisplay(view()).embedding).toBeNull();
    expect(describeProcessingBlockedReason(view(), 'embedding')).toBe('需要完成正文分片');

    const staleChunk = view({
      ocr: ocr({ productState: 'complete', completedAt: 200 }),
      chunk: chunk({ productState: 'complete', completedAt: 100, chunkedAt: 100, chunkCount: 2 }),
    });
    expect(resolveProcessingDisplay(staleChunk).embedding).toBeNull();
    expect(describeProcessingBlockedReason(staleChunk, 'embedding')).toBe('需要重新分片');
  });

  it('分片失效后已有向量不能继续显示为已生成', () => {
    const oldEmbedding = embedding({
      productState: 'complete',
      completedAt: 50,
      modelFingerprint: 'fp-current',
      vectorCount: 2,
    });

    expect(isEmbeddingExpired(view({ embedding: oldEmbedding }))).toBe(true);
    expect(resolveProcessingDisplay(view({ embedding: oldEmbedding })).embedding).toMatchObject({
      code: 'expired',
      label: '已过期',
    });

    const staleChunk = view({
      ocr: ocr({ productState: 'complete', completedAt: 200 }),
      chunk: chunk({ productState: 'complete', completedAt: 100, chunkedAt: 100, chunkCount: 2 }),
      embedding: oldEmbedding,
    });
    expect(isEmbeddingExpired(staleChunk)).toBe(true);
    expect(resolveProcessingDisplay(staleChunk).embedding).toMatchObject({
      code: 'expired',
      label: '已过期',
    });
  });
});
