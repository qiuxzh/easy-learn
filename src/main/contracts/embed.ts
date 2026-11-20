/** 向量索引注册表的一条记录。 */
export interface EmbedIndex {
  id: number;
  fingerprint: string;
  tableName: string;
  modelId: string;
  dimension: number;
  lastLabel: string | null;
  createdAt: number;
  lastUsedAt: number;
}

/** 写入向量索引注册表所需的字段。 */
export interface EmbedIndexInsert {
  id?: number;
  fingerprint: string;
  tableName: string;
  modelId: string;
  dimension: number;
  lastLabel?: string | null;
  createdAt: number;
  lastUsedAt: number;
}

/**
 * 可做向量化的资源类型。
 *
 * 描述的是运行时向量表 `source_type` 列的取值；新增资源类型时在这里扩。
 */
export type EmbedSourceType = 'flashcard' | 'resource';

/** 一张向量表的物理描述。维度随表走，写入时用它校验字节长度。 */
export interface VectorTableRef {
  tableName: string;
  dimension: number;
}

/** 写入一行向量所需的数据。 */
export interface InsertVectorRow {
  chunkId: string;
  sourceId: string;
  sourceType: EmbedSourceType;
  /** Float32 紧凑排列的向量字节，长度必须等于 dimension * 4 */
  vector: Buffer;
}

/** 按资源聚合的数量。 */
export interface VectorCountBySource {
  sourceId: string;
  count: number;
}

/**
 * 一张向量表里某个来源的统计。
 *
 * `count` 与 `liveCount` 的差就是「分片已经被换掉、向量还留着」的残留：
 * 分片重建后旧向量不删，界面据此显示「已过期」。
 */
export interface VectorSourceStat {
  /** 该来源的全部向量行数 */
  count: number;
  /** 其中文档仍然存在（分片表里查得到）的行数 */
  liveCount: number;
  /** 最近一次写入时间，Unix 毫秒；没有行时为 null */
  latestAt: number | null;
}

/** 一次向量检索的命中。 */
export interface VectorSearchHit {
  /** 文档标识，对应向量表的 chunk_id */
  documentId: string;
  /** 与查询向量的距离，越小越相关；度量由向量空间的指纹决定 */
  distance: number;
}
