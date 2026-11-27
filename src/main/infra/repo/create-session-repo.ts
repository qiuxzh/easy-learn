import { desc, eq, inArray } from 'drizzle-orm';
import type { DbHandle } from '@main/infra/db/connection';
import { sessionEventTable, agentSessionTable } from '@main/infra/db/schema';
import type { AgentSessionRow } from '@main/infra/db/schema';
import type { SessionEntity } from '@main/contracts/session';
import type { SessionRepo } from '@main/contracts/session-repo';

/** 会话行转换为领域记录。 */
function toSessionEntity(row: AgentSessionRow): SessionEntity {
  return { ...row };
}

/**
 * 创建会话仓储。
 *
 * 会话是聚合根，回收事件也归这里管：`deleteWithEvents` 在一个事务里删会话行与已经
 * 判定为不可达的事件。追加事件在 `createSessionLogEntryRepo` 里。
 *
 * @param handle 已打开的数据库连接，由装配根传入
 */
export function createSessionRepo(handle: DbHandle): SessionRepo {
  return {
    create: input =>
      toSessionEntity(
        handle.db
          .insert(agentSessionTable)
          .values({
            id: input.id,
            title: input.title,
            tipEventId: input.tipEventId ?? null,
            ephemeral: input.ephemeral ?? false,
            createdAt: input.now,
            updatedAt: input.now,
          })
          .returning()
          .get()
      ),

    findById: id => {
      const row = handle.db
        .select()
        .from(agentSessionTable)
        .where(eq(agentSessionTable.id, id))
        .get();
      return row ? toSessionEntity(row) : undefined;
    },

    listPersistent: () =>
      handle.db
        .select()
        .from(agentSessionTable)
        .where(eq(agentSessionTable.ephemeral, false))
        .orderBy(desc(agentSessionTable.updatedAt))
        .all()
        .map(toSessionEntity),

    updateTitle: input => {
      handle.db
        .update(agentSessionTable)
        .set({ title: input.title })
        .where(eq(agentSessionTable.id, input.id))
        .run();
    },

    findTipEventId: id => {
      const row = handle.db
        .select({ tipEventId: agentSessionTable.tipEventId })
        .from(agentSessionTable)
        .where(eq(agentSessionTable.id, id))
        .get();
      return row?.tipEventId ?? null;
    },

    existsByTipEventId: tipEventId =>
      handle.db
        .select({ id: agentSessionTable.id })
        .from(agentSessionTable)
        .where(eq(agentSessionTable.tipEventId, tipEventId))
        .limit(1)
        .get() !== undefined,

    deleteWithEvents: input => {
      handle.transaction(() => {
        handle.db.delete(agentSessionTable).where(eq(agentSessionTable.id, input.id)).run();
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
