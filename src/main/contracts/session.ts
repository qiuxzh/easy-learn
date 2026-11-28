import type { MessageSource } from '@shared/types/chat/session';

/** 会话日志里一条事件的种类。 */
export type SessionLogEntryKind =
  | 'message'
  | 'model_change'
  | 'thinking_change'
  | 'compaction'
  | 'run_end';

/** 分支类型：普通用户分支、子智能体执行分支、临时分支。 */
export type BranchKind = 'chat' | 'subagent' | 'temp';

/**
 * 分支实体。
 *
 * 一行只表示「一条消息历史的末端引用」，不持有消息内容；消息都在共享的
 * session_event DAG 中。chatId 可空，用于让 subagent/temp 不绑定到用户对话。
 */
export interface BranchEntity {
  /** 分支唯一标识。 */
  id: string;
  /** 所属对话；subagent / temp 为空。 */
  chatId: string | null;
  /** 分支展示名。 */
  title: string;
  /** 分支类型。 */
  kind: BranchKind;
  /** 当前分支末端事件 id；空分支为 null。 */
  tipEventId: string | null;
  /** 来源分支；main 分支为空。 */
  parentBranchId: string | null;
  /** 用户 fork 的分叉事件；main 分支为空。 */
  forkEventId: string | null;
  /** 创建时间，Unix 毫秒。 */
  createdAt: number;
  /** 最近活跃时间，Unix 毫秒。 */
  updatedAt: number;
}

/** @deprecated 使用 BranchEntity。保留别名以兼容尚未迁移的调用方。 */
export type SessionEntity = BranchEntity;

/** 会话日志中的一条事件。 */
export interface SessionLogEntryEntity {
  /** 事件唯一标识。 */
  id: string;
  /** 上一个事件；null 表示这是一条分支的根。 */
  parentId: string | null;
  /** 事件种类。 */
  kind: SessionLogEntryKind;
  /** 该种类专属字段，结构由 agent 层解释。 */
  payload: unknown;
  /** 消息来源；非 message 事件为 null。 */
  source: MessageSource | null;
  /** 创建时间，Unix 毫秒。 */
  createdAt: number;
}

/** 新建分支所需的字段。 */
export interface BranchCreate {
  /** 分支 id，由调用方生成。 */
  id: string;
  /** 所属对话；subagent / temp 为空。 */
  chatId?: string | null;
  /** 初始标题。 */
  title: string;
  /** 分支类型；默认 chat。 */
  kind?: BranchKind;
  /** 初始分支末端；新建空分支为 null。 */
  tipEventId?: string | null;
  /** 来源分支。 */
  parentBranchId?: string | null;
  /** 用户 fork 的分叉事件。 */
  forkEventId?: string | null;
  /** 当前时刻，Unix 毫秒。 */
  now: number;
}

/** @deprecated 使用 BranchCreate。 */
export type SessionCreate = BranchCreate;

/** 追加事件并移动分支引用所需的字段。 */
export interface SessionLogEntryAppend {
  /** 所属分支；不存在时事务整体回滚。 */
  sessionId: string;
  /** 事件 id，由调用方生成。 */
  id: string;
  /** 上一个事件。 */
  parentId: string | null;
  /** 事件种类。 */
  kind: SessionLogEntryKind;
  /** 该种类专属字段。 */
  payload: unknown;
  /** 消息来源；非 message 事件传 null。 */
  source: MessageSource | null;
  /** 当前时刻，Unix 毫秒。 */
  now: number;
}
