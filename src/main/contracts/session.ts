import type { MessageSource } from '@shared/types/chat/session';

/** 会话日志里一条事件的种类。 */
export type SessionLogEntryKind =
  | 'message'
  | 'model_change'
  | 'thinking_change'
  | 'compaction'
  | 'run_end';

/** 会话实体。会话只是「指向某个事件的分支末端引用」，不持有消息内容。很轻量 */
export interface SessionEntity {
  /** 会话唯一标识。 */
  id: string;
  /** 列表展示用的标题。 */
  title: string;
  /** 当前分支末端事件 id；空会话为 null。 */
  tipEventId: string | null;
  /** 临时会话不进列表，由渲染层在关闭时删除。 */
  ephemeral: boolean;
  /** 创建时间，Unix 毫秒。 */
  createdAt: number;
  /** 最近活跃时间，Unix 毫秒。 */
  updatedAt: number;
}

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

/** 新建会话所需的字段。 */
export interface SessionCreate {
  /** 会话 id，由调用方生成。 */
  id: string;
  /** 初始标题。 */
  title: string;
  /** 初始分支末端；新建空会话为 null。 */
  tipEventId?: string | null;
  /** 是否临时会话。 */
  ephemeral?: boolean;
  /** 当前时刻，Unix 毫秒。 */
  now: number;
}

/** 追加事件并移动会话引用所需的字段。 */
export interface SessionLogEntryAppend {
  /** 所属会话；不存在时事务整体回滚。 */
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
