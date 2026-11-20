/**
 * 资料正文的检索服务。
 *
 * 算法在 `@main/retrieval/bm25`，正文分片在 `resource_chunk`；这里只负责把两者接起来，
 * 并按资料 id 缓存索引。
 */
import type { ResourceChunkEntity } from '@main/contracts/resource-ocr';
import type { ResourceChunkRepo } from '@main/contracts/resource-ocr-repo';
import { Bm25Retriever } from '@main/retrieval/bm25/retriever';
import type { RetrievalDocument } from '@main/retrieval/types';

/** 一条命中：分片 + BM25 分数，越大越相关。 */
export interface ResourceSearchHit {
  chunk: ResourceChunkEntity;
  score: number;
}

/**
 * 一次检索的结果。预期内的失败用返回值表达，不抛异常；唯一的消费方是工具，
 * 它把这里的 message 原样转给模型。
 */
export type ResourceSearchResult =
  | { ok: true; hits: ResourceSearchHit[] }
  | { ok: false; message: string };

/** 检索层认识的文档：分片行加上参与计算的正文。 */
interface ResourceChunkDocument extends RetrievalDocument {
  chunk: ResourceChunkEntity;
}

/** 创建 ResourceRetrievalService 所需的依赖。 */
export interface ResourceRetrievalServiceDeps {
  /** 正文分片仓储。 */
  chunkRepo: ResourceChunkRepo;
}

/**
 * 在单个资料内做检索。
 *
 * 索引按资料缓存在实例里，`invalidate` 负责丢弃；分片被替换或删除后由写路径调用。
 * 只有被检索过的资料才占内存，未打开的资料保持零成本。
 */
export class ResourceRetrievalService {
  private readonly chunkRepo: ResourceChunkRepo;
  private readonly bm25Retriever: Bm25Retriever<ResourceChunkDocument>;

  constructor(deps: ResourceRetrievalServiceDeps) {
    this.chunkRepo = deps.chunkRepo;
    this.bm25Retriever = new Bm25Retriever<ResourceChunkDocument>({
      // 按分片序号返回：同分时用正文顺序兜底，结果稳定
      load: resourceId =>
        this.chunkRepo.listByResourceId(resourceId).map(chunk => ({
          id: chunk.id,
          content: chunk.text,
          chunk,
        })),
    });
  }

  /** 在指定资料中检索；没有分片时返回失败原因。 */
  async search(resourceId: string, query: string, topK: number): Promise<ResourceSearchResult> {
    if (this.chunkRepo.statByResource(resourceId).chunkCount === 0) {
      return { ok: false, message: '这份资料还没有可检索的正文分片' };
    }

    const hits = await this.bm25Retriever.search(resourceId, query, topK);
    return { ok: true, hits: hits.map(hit => ({ chunk: hit.document.chunk, score: hit.score })) };
  }

  /** 丢弃某个资料的内存索引；分片被替换或删除后调用。 */
  invalidate(resourceId: string): void {
    this.bm25Retriever.invalidate(resourceId);
  }
}
