import type { MessageSource } from '@shared/types/chat/session';
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { v4 as uuidv4 } from 'uuid';

/**
 * 会话事件表。一条事件一行，不同 kind 的专属字段统一存入 payload JSON。
 *
 * 表是 append-only 的记录日志；分支、压缩切点与运行期设置都从这张表回放。
 */
export const sessionEventTable = sqliteTable('session_event', {
  id: text()
    .primaryKey()
    .$defaultFn(() => uuidv4()),
  /** 上一个事件。NULL 表示这是一条分支的根。 */
  parentId: text('parent_id'),
  /** 事件种类：message / model_change / thinking_change / compaction / run_end。 */
  kind: text().notNull(),
  /** 创建时间，Unix 毫秒。 */
  createdAt: integer('created_at')
    .notNull()
    .$defaultFn(() => Date.now()),
  /** 该种类专属字段的 JSON，具体结构由 agent 层的 SessionLogEntry 决定。 */
  payload: text({ mode: 'json' }).$type<unknown>().notNull(),
  /** 消息来源；非 message 事件为空。 */
  source: text({ mode: 'json' }).$type<MessageSource>(),
});

export type SessionLogEntryRow = typeof sessionEventTable.$inferSelect;
export type InsertSessionLogEntryRow = typeof sessionEventTable.$inferInsert;

export const sessionEventSQL = `
CREATE TABLE IF NOT EXISTS session_event (
  id TEXT PRIMARY KEY,
  parent_id TEXT,
  kind TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s', 'now') AS INTEGER) * 1000),
  payload TEXT NOT NULL,
  source TEXT
);
`;

export const sessionEventParentIndexSQL = `
CREATE INDEX IF NOT EXISTS session_event_parent_idx ON session_event(parent_id);
`;

export const sessionEventKindIndexSQL = `
CREATE INDEX IF NOT EXISTS session_event_kind_idx ON session_event(kind);
`;
