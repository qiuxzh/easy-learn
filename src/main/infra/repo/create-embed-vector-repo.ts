import { getTableName } from 'drizzle-orm';
import type {
  EmbedSourceType,
  InsertVectorRow,
  VectorCountBySource,
  VectorSearchHit,
  VectorSourceStat,
  VectorTableRef,
} from '@main/contracts/embed';
import type { EmbedVectorRepo as EmbedVectorRepoContract } from '@main/contracts/embed-repo';
import type { DbHandle } from '@main/infra/db/connection';
import { buildVectorTableNames, encodeVector } from '@main/infra/embedding-identity';
import { assertVectorExtensionReady } from '@main/infra/db/vector-extension';
import { resourceChunkTable } from '@main/infra/db/schema';
import { VECTOR_DISTANCE } from '@shared/utils/embedding-identity';

/** 一行向量的字节数（Float32）。 */
const BYTES_PER_ELEMENT = 4;

/**
 * 分片表的物理表名。
 *
 * 向量的文档标识就是分片 id，判断「向量还对不对得上正文」要回这张表查；
 * 两者在同一层基础设施里，直接按表名关联即可，不必绕到服务层。
 */
const CHUNK_TABLE = getTableName(resourceChunkTable);

/**
 * 向量列的列名与存储类型。
 * 建表、声明维度、扫描三处引用的必须是同一份，所以收成常量而不是各写一遍字面量。
 */
const VECTOR_COLUMN = 'vector';
const VECTOR_TYPE = 'FLOAT32';

/**
 * 本连接内已声明过维度的向量表。
 *
 * 声明是**连接级**的：扩展不把它落库，新开一条连接必须重新声明，否则扫描报
 * `vector_full_scan: unable to retrieve context`。所以这个 Set 的生命周期必须与连接一致——
 * 连接是模块级单例，Set 放在这里即与之同生共死。
 *
 * 一条要守住的不变式：**向量表被 DROP 重建后要清掉对应条目**，否则会沿用旧声明。
 */
const declaredTables = new Set<string>();

/**
 * 确保这张向量表在当前连接上已声明维度。
 *
 * 声明只在内存里生效、不落库（原因见 `../vector-extension` 的文件说明），
 * 所以每次启动后的第一次扫描都要补一次；`declaredTables` 只是让重复调用不再真的声明一遍。
 */
function ensureVectorIndex(handle: DbHandle, ref: VectorTableRef): void {
  if (declaredTables.has(ref.tableName)) return;

  const options = `type=${VECTOR_TYPE},dimension=${ref.dimension},distance=${VECTOR_DISTANCE}`;
  handle.sqlite.prepare('SELECT vector_init(?, ?, ?)').get(ref.tableName, VECTOR_COLUMN, options);
  declaredTables.add(ref.tableName);
}

/** 一张向量表的总行数。扫描的 k 必须覆盖它，理由见 `searchBySource`。 */
function countAllRows(handle: DbHandle, tableName: string): number {
  const row = handle.sqlite.prepare(`SELECT COUNT(*) AS count FROM ${tableName}`).get() as
    | { count: number }
    | undefined;
  return row?.count ?? 0;
}

/**
 * 向量表的数据访问。
 *
 * 向量表是按模型在运行时创建的、表名不固定，drizzle 的静态 schema 表达不了，
 * 所以这里全部走原始 SQL。表名与索引名都由 `buildVectorTableNames` 从维度与指纹拼出，
 * 从构造上排除注入。扫描与维度声明由 `../vector-extension` 加载的 sqlite-vector 扩展提供。
 */
class EmbedVectorRepo {
  constructor(private readonly handle: DbHandle) {}

  /**
   * 确保某个模型的向量表存在，返回它的物理描述。
   *
   * 表名里带上维度：调试时看表名就知道维度，`vector_init` 用错维度也能一眼发现。
   * 后缀取指纹，所以同一个模型参数重复调用是幂等的。
   */
  ensureTable(dimension: number, fingerprint: string): VectorTableRef {
    const { tableName, sourceIndexName } = buildVectorTableNames(dimension, fingerprint);
    this.handle.sqlite.exec(`
      CREATE TABLE IF NOT EXISTS ${tableName} (
        id          INTEGER PRIMARY KEY,
        chunk_id    TEXT NOT NULL,
        source_id   TEXT NOT NULL,
        source_type TEXT NOT NULL,
        ${VECTOR_COLUMN} BLOB NOT NULL,
        created_at  INTEGER NOT NULL,
        UNIQUE(chunk_id)
      );
      CREATE INDEX IF NOT EXISTS ${sourceIndexName} ON ${tableName}(source_type, source_id);
    `);
    return { tableName, dimension };
  }

  /**
   * 批量写入向量。**必须在事务里调用**——本方法只写向量，调用方还要在同一事务里
   * 清掉对应的失败记录，否则会留下「向量已存在但仍有失败记录」的残留。
   *
   * 用 `ON CONFLICT ... DO UPDATE` 而不是 `INSERT OR REPLACE`：后者会删除再插入、
   * 换掉 rowid，而 sqlite-vector 的扫描结果要靠 rowid 关联回本表。
   */
  insertBatch(ref: VectorTableRef, rows: InsertVectorRow[]): void {
    if (rows.length === 0) return;

    const expectedBytes = ref.dimension * BYTES_PER_ELEMENT;
    for (const row of rows) {
      if (row.vector.length !== expectedBytes) {
        throw new Error(
          `向量字节数不符：期望 ${expectedBytes}（${ref.dimension} 维 Float32），实际 ${row.vector.length}`
        );
      }
    }

    const statement = this.handle.sqlite.prepare(`
      INSERT INTO ${ref.tableName} (chunk_id, source_id, source_type, ${VECTOR_COLUMN}, created_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(chunk_id) DO UPDATE SET
        source_id   = excluded.source_id,
        source_type = excluded.source_type,
        ${VECTOR_COLUMN} = excluded.${VECTOR_COLUMN},
        created_at  = excluded.created_at
    `);

    const now = Date.now();
    for (const row of rows) {
      statement.run(row.chunkId, row.sourceId, row.sourceType, row.vector, now);
    }
  }

  /** 某个资源在本模型下已完成的向量数量。 */
  countBySource(tableName: string, sourceId: string): number {
    const row = this.handle.sqlite
      .prepare(`SELECT COUNT(*) AS count FROM ${tableName} WHERE source_id = ?`)
      .get(sourceId) as { count: number } | undefined;
    return row?.count ?? 0;
  }

  /**
   * 某个来源的统计。
   *
   * 用 LEFT JOIN 一次拿到三个数：总行数、文档仍在的行数、最近写入时间。
   * 分片重建后旧向量按用户的选择保留，所以「总行数 > 文档仍在的行数」就是过期的证据。
   */
  statBySource(tableName: string, sourceId: string, sourceType: EmbedSourceType): VectorSourceStat {
    const row = this.handle.sqlite
      .prepare(
        `SELECT
           COUNT(*) AS count,
           COALESCE(SUM(CASE WHEN c.id IS NULL THEN 0 ELSE 1 END), 0) AS liveCount,
           MAX(v.created_at) AS latestAt
         FROM ${tableName} v
         LEFT JOIN ${CHUNK_TABLE} c ON c.id = v.chunk_id
         WHERE v.source_type = ? AND v.source_id = ?`
      )
      .get(sourceType, sourceId) as
      | { count: number; liveCount: number; latestAt: number | null }
      | undefined;

    return {
      count: row?.count ?? 0,
      liveCount: row?.liveCount ?? 0,
      latestAt: row?.latestAt ?? null,
    };
  }

  /** 某个来源已经写过向量的分片 id；重跑时据此跳过已完成的部分。 */
  listChunkIds(tableName: string, sourceId: string, sourceType: EmbedSourceType): string[] {
    const rows = this.handle.sqlite
      .prepare(
        `SELECT chunk_id AS chunkId FROM ${tableName} WHERE source_type = ? AND source_id = ?`
      )
      .all(sourceType, sourceId) as Array<{ chunkId: string }>;
    return rows.map(row => row.chunkId);
  }

  /** 一次拿到全部资源的向量数量，避免按书逐个查询。 */
  aggregateBySource(tableName: string): VectorCountBySource[] {
    return this.handle.sqlite
      .prepare(
        `SELECT source_id AS sourceId, COUNT(*) AS count FROM ${tableName} GROUP BY source_id`
      )
      .all() as VectorCountBySource[];
  }

  /**
   * 在某个资源的向量里检索最接近查询向量的若干条。
   *
   * **扫描范围必须覆盖整张表**：`vector_full_scan` 的 top-k 是在全表范围内选的，且过滤条件
   * 不下推（实测 `WHERE rowid <= ?` 只减少输出行数、耗时不变）。传 `topK` 会让目标资源的片段
   * 被别的资源挤掉，表现为静默漏召回；好在全表扫描的耗时与 k 无关，取全表行数是免费的。
   *
   * 查询向量收浮点数组：字节布局（Float32 小端）是本表的事，调用方不必知道。
   * 返回的只有文档标识与距离，正文由调用方按标识回查。
   */
  searchBySource(
    ref: VectorTableRef,
    sourceId: string,
    queryValues: readonly number[],
    topK: number
  ): VectorSearchHit[] {
    assertVectorExtensionReady();
    ensureVectorIndex(this.handle, ref);

    const queryVector = encodeVector(queryValues, ref.dimension);

    // k 必须绑成 BigInt：better-sqlite3 把**所有** JS number 绑成 REAL（实测 typeof(?) = 'real'），
    // 而 vector_full_scan 的第 4 个参数硬性要求 INTEGER，传 REAL 会报
    // "argument 4 must be of type INTEGER (got REAL)"。只有 BigInt 会被绑成 INTEGER。
    const scanLimit = BigInt(countAllRows(this.handle, ref.tableName));

    return this.handle.sqlite
      .prepare(
        `SELECT v.chunk_id AS documentId, s.distance AS distance
           FROM vector_full_scan(?, '${VECTOR_COLUMN}', ?, ?) AS s
           JOIN ${ref.tableName} v ON v.id = s.rowid
          WHERE v.source_id = ?
          ORDER BY s.distance
          LIMIT ?`
      )
      .all(ref.tableName, queryVector, scanLimit, sourceId, topK) as VectorSearchHit[];
  }

  /** 删除某个资源在本模型下的全部向量。用于删除资源与重新分片。 */
  deleteBySource(tableName: string, sourceType: EmbedSourceType, sourceId: string): void {
    this.handle.sqlite
      .prepare(`DELETE FROM ${tableName} WHERE source_type = ? AND source_id = ?`)
      .run(sourceType, sourceId);
  }

  /**
   * 删除某个来源下分片已不存在的向量，返回删除的行数。
   *
   * 分片重建会让旧向量的 chunk_id 失去对应的分片，重跑向量化前先清掉它们，
   * 否则「已过期」永远挂着、覆盖率也算不准。用子查询而不是 id 列表，避免参数个数随分片数膨胀。
   */
  deleteOrphans(tableName: string, sourceId: string, sourceType: EmbedSourceType): number {
    const info = this.handle.sqlite
      .prepare(
        `DELETE FROM ${tableName}
          WHERE source_type = ? AND source_id = ?
            AND chunk_id NOT IN (SELECT id FROM ${CHUNK_TABLE} WHERE resource_id = ?)`
      )
      .run(sourceType, sourceId, sourceId);
    return info.changes;
  }
}

/** 实现类不导出，调用方只依赖 contracts 里的接口。 */
export function createEmbedVectorRepo(handle: DbHandle): EmbedVectorRepoContract {
  return new EmbedVectorRepo(handle);
}
