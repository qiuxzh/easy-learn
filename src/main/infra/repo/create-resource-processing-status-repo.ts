import { and, eq } from 'drizzle-orm';
import type { DbHandle } from '@main/infra/db/connection';
import type { ResourceProcessingStatusRepo } from '@main/contracts/resource-processing-status';
import { resourceProcessingStatusTable } from '@main/infra/db/schema';

function toRecord(row: typeof resourceProcessingStatusTable.$inferSelect) {
  return {
    resourceId: row.resourceId,
    stage: row.stage,
    productState: row.productState,
    completedAt: row.completedAt,
    modelFingerprint: row.modelFingerprint,
    updatedAt: row.updatedAt,
  };
}

/** 创建资料阶段产物状态投影的仓储。 */
export function createResourceProcessingStatusRepo(handle: DbHandle): ResourceProcessingStatusRepo {
  return {
    listByResource: resourceId =>
      handle.db
        .select()
        .from(resourceProcessingStatusTable)
        .where(eq(resourceProcessingStatusTable.resourceId, resourceId))
        .all()
        .map(toRecord),

    get: (resourceId, stage) => {
      const row = handle.db
        .select()
        .from(resourceProcessingStatusTable)
        .where(
          and(
            eq(resourceProcessingStatusTable.resourceId, resourceId),
            eq(resourceProcessingStatusTable.stage, stage)
          )
        )
        .get();
      return row ? toRecord(row) : undefined;
    },

    upsert: record => {
      handle.db
        .insert(resourceProcessingStatusTable)
        .values({
          resourceId: record.resourceId,
          stage: record.stage,
          productState: record.productState,
          completedAt: record.completedAt,
          modelFingerprint: record.modelFingerprint,
          updatedAt: record.updatedAt,
        })
        .onConflictDoUpdate({
          target: [resourceProcessingStatusTable.resourceId, resourceProcessingStatusTable.stage],
          set: {
            productState: record.productState,
            completedAt: record.completedAt,
            modelFingerprint: record.modelFingerprint,
            updatedAt: record.updatedAt,
          },
        })
        .run();
    },

    deleteStage: (resourceId, stage) => {
      handle.db
        .delete(resourceProcessingStatusTable)
        .where(
          and(
            eq(resourceProcessingStatusTable.resourceId, resourceId),
            eq(resourceProcessingStatusTable.stage, stage)
          )
        )
        .run();
    },
  };
}
