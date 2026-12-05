import { eq, inArray } from 'drizzle-orm';
import type { DbHandle } from '@main/infra/db/connection';
import { sessionEventTable, sessionBranchTable } from '@main/infra/db/schema';
import type { SessionLogEntryRow } from '@main/infra/db/schema';
import type {
  SessionLogEntryAppend,
  SessionLogEntryEntity,
  SessionLogEntryKind,
} from '@main/contracts/session';
import type { SessionLogEntryRepo } from '@main/contracts/session-repo';

/** 事件行转换为领域记录，kind 收窄回领域枚举。 */
function toEventRecord(row: SessionLogEntryRow): SessionLogEntryEntity {
  return { ...row, kind: row.kind as SessionLogEntryKind };
}

/**
 * 创建会话日志事件的仓储。
 *
 * 追加事件要同时移动分支的引用（tip），两者属于同一聚合，因此在实现内部包事务。
 *
 * @param handle 已打开的数据库连接，由装配根传入
 */
export function createSessionLogEntryRepo(handle: DbHandle): SessionLogEntryRepo {
  return {
    findById: id => {
      const row = handle.db
        .select()
        .from(sessionEventTable)
        .where(eq(sessionEventTable.id, id))
        .get();
      return row ? toEventRecord(row) : undefined;
    },

    listChildIds: parentId =>
      handle.db
        .select({ id: sessionEventTable.id })
        .from(sessionEventTable)
        .where(eq(sessionEventTable.parentId, parentId))
        .all()
        .map(row => row.id),

    appendToTip: (input: SessionLogEntryAppend) =>
      handle.transaction(() => {
        const branch = handle.db
          .select({ tipEventId: sessionBranchTable.tipEventId })
          .from(sessionBranchTable)
          .where(eq(sessionBranchTable.id, input.sessionId))
          .get();

        // 分支行不存在就整体回滚，避免留下一条没有任何分支引用的孤儿事件
        if (!branch) {
          throw new Error(`分支不存在: ${input.sessionId}`);
        }

        const row = handle.db
          .insert(sessionEventTable)
          .values({
            id: input.id,
            parentId: branch.tipEventId,
            kind: input.kind,
            createdAt: input.now,
            payload: input.payload,
          })
          .returning()
          .get();

        handle.db
          .update(sessionBranchTable)
          .set({ tipEventId: input.id, updatedAt: input.now })
          .where(eq(sessionBranchTable.id, input.sessionId))
          .run();

        return toEventRecord(row);
      }),

    deleteByIds: ids => {
      if (ids.length === 0) return;
      handle.db.delete(sessionEventTable).where(inArray(sessionEventTable.id, ids)).run();
    },
  };
}
