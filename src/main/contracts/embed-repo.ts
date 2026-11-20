import type {
  EmbedIndex,
  EmbedIndexInsert,
  EmbedSourceType,
  InsertVectorRow,
  VectorCountBySource,
  VectorSearchHit,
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
}
