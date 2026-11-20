import { describe, expect, it } from 'vitest';
import type { ResourceChunkEntity } from '@main/contracts/resource-ocr';
import type { ResourceChunkRepo } from '@main/contracts/resource-ocr-repo';
import { ResourceRetrievalService } from '../resource-retrieval-service';

function createChunk(resourceId: string, idx: number, text: string): ResourceChunkEntity {
  return {
    id: `${resourceId}-${idx}`,
    resourceId,
    idx,
    text,
    locator: `pdf:${idx + 1}`,
    meta: null,
    createdAt: 1,
  };
}

/** 只实现检索用到的方法；测试直接改传进来的数组来模拟分片变化。 */
function createFakeChunkRepo(rows: ResourceChunkEntity[]): ResourceChunkRepo {
  return {
    statByResource: () => ({ chunkCount: rows.length, chunkedAt: rows.at(-1)?.createdAt ?? null }),
    deleteForResource: () => {},
    listByResourceId: () => rows,
    replaceForResource: () => 0,
  };
}

describe('资料正文检索', () => {
  it('按相关度返回命中，并带回位置与分数', async () => {
    const rows = [
      createChunk('r-1', 0, '关键词检索依赖倒排索引，检索结果按相关度排序。'),
      createChunk('r-1', 1, '这一页讲的是排版与字体。'),
    ];
    const service = new ResourceRetrievalService({ chunkRepo: createFakeChunkRepo(rows) });

    const result = await service.search('r-1', '检索', 5);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.hits).toHaveLength(1);
    expect(result.hits[0].chunk.idx).toBe(0);
    expect(result.hits[0].chunk.locator).toBe('pdf:1');
    expect(result.hits[0].score).toBeGreaterThan(0);
  });

  it('没有分片时返回原因，不建空索引', async () => {
    const service = new ResourceRetrievalService({ chunkRepo: createFakeChunkRepo([]) });

    const result = await service.search('r-empty', '检索', 5);

    expect(result).toEqual({ ok: false, message: '这份资料还没有可检索的正文分片' });
  });

  it('分片变化后要 invalidate 才会重建索引', async () => {
    const rows = [createChunk('r-1', 0, '甲部分内容')];
    const service = new ResourceRetrievalService({ chunkRepo: createFakeChunkRepo(rows) });
    expect((await service.search('r-1', '甲', 5)).ok).toBe(true);

    rows[0] = createChunk('r-1', 0, '乙部分内容');

    const stale = await service.search('r-1', '乙', 5);
    expect(stale.ok && stale.hits).toHaveLength(0);

    service.invalidate('r-1');
    const rebuilt = await service.search('r-1', '乙', 5);
    expect(rebuilt.ok && rebuilt.hits.length).toBe(1);
  });
});
