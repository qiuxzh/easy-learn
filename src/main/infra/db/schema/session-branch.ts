import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

/** 分支类型：普通用户分支、子智能体执行分支；临时性由 ephemeral 表达。 */
export type SessionBranchKind = 'chat' | 'subagent';

/**
 * 分支表。一行只保存「某个历史节点」的引用与归属，不保存消息内容。
 * 消息事件在 session_event 的共享 DAG 中，分支通过 tip_event_id 指向自己的末端。
 */
export const sessionBranchTable = sqliteTable('session_branch', {
  id: text().primaryKey(),
  /** 所属对话；subagent 可为空，用户分支必须属于某个对话。 */
  chatId: text('chat_id'),
  /** 分支展示名。 */
  title: text().notNull().default(''),
  /** 分支类型。 */
  kind: text().notNull().default('chat').$type<SessionBranchKind>(),
  /** 当前分支末端事件 id；空分支为 NULL。 */
  tipEventId: text('tip_event_id'),
  /** 临时分支标记；为 1 时不进 chat 分支列表，关闭承载界面后删除。 */
  ephemeral: integer('ephemeral', { mode: 'boolean' }).notNull().default(false),
  /** 用户 fork 的分叉事件；main 分支为空。 */
  forkEventId: text('fork_event_id'),
  /** 创建时间，Unix 毫秒。 */
  createdAt: integer('created_at')
    .notNull()
    .$defaultFn(() => Date.now()),
  /** 最近活跃时间，Unix 毫秒。追加 entry 时更新。 */
  updatedAt: integer('updated_at')
    .notNull()
    .$defaultFn(() => Date.now()),
});

export type SessionBranchRow = typeof sessionBranchTable.$inferSelect;
export type InsertSessionBranchRow = typeof sessionBranchTable.$inferInsert;

export const sessionBranchSQL = `
CREATE TABLE IF NOT EXISTS session_branch (
  id TEXT PRIMARY KEY,
  chat_id TEXT,
  title TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'chat',
  tip_event_id TEXT,
  ephemeral INTEGER NOT NULL DEFAULT 0,
  fork_event_id TEXT,
  created_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s', 'now') AS INTEGER) * 1000),
  updated_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s', 'now') AS INTEGER) * 1000)
);
`;

export const sessionBranchUpdatedAtIndexSQL = `
CREATE INDEX IF NOT EXISTS session_branch_updated_at_idx ON session_branch(updated_at DESC);
`;

export const sessionBranchTipIndexSQL = `
CREATE INDEX IF NOT EXISTS session_branch_tip_idx ON session_branch(tip_event_id);
`;

export const sessionBranchChatIndexSQL = `
CREATE INDEX IF NOT EXISTS session_branch_chat_idx ON session_branch(chat_id);
`;
