import { desc, eq } from 'drizzle-orm';
import type { DbHandle } from '@main/infra/db/connection';
import { chatTable } from '@main/infra/db/schema';
import type { ChatRow } from '@main/infra/db/schema';
import type { ChatEntity } from '@main/contracts/chat';
import type { ChatRepo } from '@main/contracts/chat-repo';

/** 对话行转换为领域记录。 */
function toChatEntity(row: ChatRow): ChatEntity {
  return { ...row };
}

/**
 * 创建对话仓储。
 *
 * @param handle 已打开的数据库连接，由装配根传入
 */
export function createChatRepo(handle: DbHandle): ChatRepo {
  return {
    create: input =>
      toChatEntity(
        handle.db
          .insert(chatTable)
          .values({
            id: input.id,
            title: input.title,
            lastUpdatedBranchId: input.lastUpdatedBranchId ?? null,
            createdAt: input.now,
            updatedAt: input.now,
          })
          .returning()
          .get()
      ),

    findById: id => {
      const row = handle.db.select().from(chatTable).where(eq(chatTable.id, id)).get();
      return row ? toChatEntity(row) : undefined;
    },

    listPersistent: () =>
      handle.db.select().from(chatTable).orderBy(desc(chatTable.updatedAt)).all().map(toChatEntity),

    updateTitle: input => {
      handle.db
        .update(chatTable)
        .set({ title: input.title, updatedAt: input.now })
        .where(eq(chatTable.id, input.id))
        .run();
    },

    updateLastUpdatedBranch: input => {
      handle.db
        .update(chatTable)
        .set({ lastUpdatedBranchId: input.lastUpdatedBranchId, updatedAt: input.now })
        .where(eq(chatTable.id, input.id))
        .run();
    },

    delete: id => {
      handle.db.delete(chatTable).where(eq(chatTable.id, id)).run();
    },
  };
}
