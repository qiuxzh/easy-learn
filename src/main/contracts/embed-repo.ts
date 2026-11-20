import type {
  EmbedIndex,
  EmbedIndexInsert,
  EmbedSourceType,
  InsertVectorRow,
  VectorCountBySource,
  VectorSearchHit,
  VectorSourceStat,
  VectorTableRef,
} from './embed';

/** 向量索引注册表的持久化接口。 */
export interface EmbedIndexRepo {
  /** 按模型指纹查询。 */
  findByFingerprint(fingerprint: string): EmbedIndex | undefined;
  /** 按主键查询。 */
  findById(id: number): EmbedIndex | undefined;
  /** 全部索引。 */
  listAll(): EmbedIndex[];
  /** 按模型标识查询。 */
  listByModelId(modelId: string): EmbedIndex[];
  /** 注册一套模型参数。 */
  create(data: EmbedIndexInsert): EmbedIndex;
  /** 记录最近使用时间。 */
  touch(id: number, usedAt: number, label?: string): void;
}

/** 运行时创建的向量表读写接口。 */
export interface EmbedVectorRepo {
  /** 确保向量表存在，返回物理描述。 */
  ensureTable(dimension: number, fingerprint: string): VectorTableRef;
  /** 批量写入向量。 */
  insertBatch(ref: VectorTableRef, rows: readonly InsertVectorRow[]): void;
  /** 某个资源已有的向量数。 */
  countBySource(tableName: string, sourceId: string): number;
  /** 某个来源的统计，含仍与分片对得上的行数与最近写入时间。 */
  statBySource(tableName: string, sourceId: string, sourceType: EmbedSourceType): VectorSourceStat;
  /** 某个来源已写过向量的分片 id，用于跳过已完成的部分。 */
  listChunkIds(tableName: string, sourceId: string, sourceType: EmbedSourceType): string[];
  /** 按资源聚合向量数。 */
  aggregateBySource(tableName: string): VectorCountBySource[];
  /** 在向量表里检索。 */
  searchBySource(
    ref: VectorTableRef,
    sourceId: string,
    queryValues: readonly number[],
    topK: number
  ): VectorSearchHit[];
  /** 删除某个资源的全部向量。 */
  deleteBySource(tableName: string, sourceType: EmbedSourceType, sourceId: string): void;
  /** 删除某个来源下分片已不存在的向量，返回删除的行数。 */
  deleteOrphans(tableName: string, sourceId: string, sourceType: EmbedSourceType): number;
}
