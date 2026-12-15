import { and, desc, eq, inArray, ne } from 'drizzle-orm';
import type { DbHandle } from '@main/infra/db/connection';
import { sessionBranchTable, sessionEventTable } from '@main/infra/db/schema';
import type { SessionBranchRow } from '@main/infra/db/schema';
import type { BranchEntity } from '@main/contracts/session';
import type { BranchRepo } from '@main/contracts/session-repo';

/** 分支行转换为领域记录。 */
function toBranchEntity(row: SessionBranchRow): BranchEntity {
  return { ...row };
}

/**
 * 创建分支仓储。
 *
 * 分支是聚合根，回收事件也归这里管：`deleteWithEvents` 在一个事务里删分支行与已经
 * 判定为不可达的事件。追加事件在 `createSessionLogEntryRepo` 里。
 *
 * @param handle 已打开的数据库连接，由装配根传入
 */
export function createBranchRepo(handle: DbHandle): BranchRepo {
  return {
    create: input =>
      toBranchEntity(
        handle.db
          .insert(sessionBranchTable)
          .values({
            id: input.id,
            chatId: input.chatId ?? null,
            title: input.title,
            kind: input.kind ?? 'chat',
            tipEventId: input.tipEventId ?? null,
            ephemeral: input.ephemeral ?? false,
            forkEventId: input.forkEventId ?? null,
            createdAt: input.now,
            updatedAt: input.now,
          })
          .returning()
          .get()
      ),

    findById: id => {
      const row = handle.db
        .select()
        .from(sessionBranchTable)
        .where(eq(sessionBranchTable.id, id))
        .get();
      return row ? toBranchEntity(row) : undefined;
    },

    listPersistent: () =>
      handle.db
        .select()
        .from(sessionBranchTable)
        .where(and(eq(sessionBranchTable.kind, 'chat'), eq(sessionBranchTable.ephemeral, false)))
        .orderBy(desc(sessionBranchTable.updatedAt))
        .all()
        .map(toBranchEntity),

    listByChat: chatId =>
      handle.db
        .select()
        .from(sessionBranchTable)
        .where(eq(sessionBranchTable.chatId, chatId))
        .orderBy(desc(sessionBranchTable.updatedAt))
        .all()
        .map(toBranchEntity),

    updateTitle: input => {
      handle.db
        .update(sessionBranchTable)
        .set({ title: input.title })
        .where(eq(sessionBranchTable.id, input.id))
        .run();
    },

    findTipEventId: id => {
      const row = handle.db
        .select({ tipEventId: sessionBranchTable.tipEventId })
        .from(sessionBranchTable)
        .where(eq(sessionBranchTable.id, id))
        .get();
      return row?.tipEventId ?? null;
    },

    existsByTipEventId: (tipEventId, excludeBranchId) =>
      handle.db
        .select({ id: sessionBranchTable.id })
        .from(sessionBranchTable)
        .where(
          excludeBranchId
            ? and(
                eq(sessionBranchTable.tipEventId, tipEventId),
                ne(sessionBranchTable.id, excludeBranchId)
              )
            : eq(sessionBranchTable.tipEventId, tipEventId)
        )
        .limit(1)
        .get() !== undefined,

    deleteWithEvents: input => {
      handle.transaction(() => {
        handle.db.delete(sessionBranchTable).where(eq(sessionBranchTable.id, input.id)).run();
        if (input.eventIds.length > 0) {
          handle.db
            .delete(sessionEventTable)
            .where(inArray(sessionEventTable.id, input.eventIds))
            .run();
        }
      });
    },
  };
}
