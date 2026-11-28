import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

/**
 * 对话表。Chat 是用户可见的容器，把多条 Branch 组织成一个可切换的对话。
 * active_branch_id 只表示当前查看的分支，不参与运行时生命周期。
 */
export const chatTable = sqliteTable('chat', {
  id: text().primaryKey(),
  /** 对话标题。 */
  title: text().notNull().default(''),
  /** 当前查看的分支 id；空对话为 NULL。 */
  activeBranchId: text('active_branch_id'),
  /** 创建时间，Unix 毫秒。 */
  createdAt: integer('created_at')
    .notNull()
    .$defaultFn(() => Date.now()),
  /** 最近活跃时间，Unix 毫秒。 */
  updatedAt: integer('updated_at')
    .notNull()
    .$defaultFn(() => Date.now()),
});

export type ChatRow = typeof chatTable.$inferSelect;
export type InsertChatRow = typeof chatTable.$inferInsert;

export const chatSQL = `
CREATE TABLE IF NOT EXISTS chat (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL DEFAULT '',
  active_branch_id TEXT,
  created_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s', 'now') AS INTEGER) * 1000),
  updated_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s', 'now') AS INTEGER) * 1000)
);
`;

export const chatUpdatedAtIndexSQL = `
CREATE INDEX IF NOT EXISTS chat_updated_at_idx ON chat(updated_at DESC);
`;
