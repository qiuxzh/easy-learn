/**
 * 会话模块的 IPC 契约：主进程与渲染进程之间传递的请求、响应和推送负载。
 *
 * 这里只放传输层数据结构，不放会话事件、消息等内核/持久化模型；
 * 核心消息类型在 `@shared/types/chat`，会话事件在 `@shared/types/chat/session`。
 */

import type { AgentMessage, ImageContent, ThinkingLevel } from '@shared/types/chat';
import type { ChatFeedEvent, SessionLogEntry } from '@shared/types/chat/session';
import type { BranchSummary, ChatSummary } from '@shared/types/chat/summary';

/** 会话列表项。 */
export interface SessionSummary {
  id: string;
  title: string;
  /** 创建时间，Unix 毫秒。 */
  createdAt: number;
  /** 最近活跃时间，Unix 毫秒。列表按此倒序、并据此分组。 */
  updatedAt: number;
  /** 是否正在运行中。 */
  isRunning: boolean;
}

/** 会话运行态快照。 */
export interface SessionRunState {
  isRunning: boolean;
  /** 正在生成、尚未落库的那条助手消息；空闲时为 undefined。 */
  streamingMessage?: AgentMessage;
}

/** 打开会话请求。 */
export interface OpenSessionRequest {
  sessionId: string;
}

/** 打开会话响应：摘要、完整日志与运行态快照。 */
export interface OpenSessionResult {
  summary: SessionSummary;
  /** 完整会话日志。渲染层按记录投影，不直接消费消息。 */
  entries: SessionLogEntry[];
  run: SessionRunState;
}

/** 重命名会话请求。 */
export interface RenameSessionRequest {
  sessionId: string;
  title: string;
}

/** 删除会话请求。 */
export interface DeleteSessionRequest {
  sessionId: string;
}

/**
 * 分支会话请求：新会话的引用指向 `entryId` 那条助手消息，此前的历史由父指针天然共享。
 * 零拷贝——只写一行会话记录。
 */
export interface ForkSessionRequest {
  /** 被分支的父会话。 */
  sessionId: string;
  /** 分支点：某轮最后一条助手消息对应的日志记录 id（见 SessionLogEntryBase.id）。 */
  entryId: string;
  /** 新会话标题；省略或留空时按源会话标题自动命名。 */
  title?: string;
}

/** 分支会话响应：新会话的摘要，前端据此切换过去。 */
export interface ForkSessionResult {
  summary: SessionSummary;
}

/** fork 的目标容器。 */
export type ForkBranchTarget = 'same-chat' | 'new-chat';

/** 从某个已落库事件 fork。 */
export interface ForkBranchRequest {
  /** 源分支。 */
  sourceBranchId: string;
  /** 分叉事件；trace 级 fork 应传该 trace 的 run_end entry id。 */
  forkEventId: string;
  /** 在同一 chat 内建分支，还是新建 chat。 */
  target: ForkBranchTarget;
  /** 新分支或新对话标题。 */
  title?: string;
}

/** fork 结果：返回受影响的 chat 与新分支。 */
export interface ForkBranchResult {
  chat: ChatSummary;
  branch: BranchSummary;
}

/** 打开对话请求。 */
export interface OpenChatRequest {
  chatId: string;
}

/** 打开对话：返回 chat 摘要、当前分支、日志与运行态。 */
export interface OpenChatResult {
  chat: ChatSummary;
  activeBranch: BranchSummary;
  entries: SessionLogEntry[];
  run: SessionRunState;
}

/** 发送消息请求。 */
export interface StreamSendRequest {
  sessionId: string;
  text: string;
  /** 本次消息携带的图片附件 */
  images?: ImageContent[];
  /** 本次消息引用的资料 id：只传 id，提示文案由主进程按 id 组装 */
  resourceIds?: string[];
  /** 本次运行使用的思考级别。缺省视作 medium。 */
  thinkingLevel?: ThinkingLevel;
  /**
   * 本次创建的会话是否为临时会话。
   * 临时会话不进会话列表，且由前端在界面关闭时删除；会话行已存在时该标记不生效。
   */
  ephemeral?: boolean;
}

/** 发送消息响应。 */
export interface StreamSendResponse {
  sessionId: string;
}

/** 中止流式响应请求。 */
export interface StreamAbortRequest {
  sessionId: string;
}

/** 中止流式响应响应。 */
export interface StreamAbortResponse {
  success: boolean;
}

/** 后端推送给前端的会话事件。 */
export interface ChatFeedPayload {
  sessionId: string;
  /** 所属对话；subagent/temp 可能为空。 */
  chatId?: string;
  feed: ChatFeedEvent;
}
