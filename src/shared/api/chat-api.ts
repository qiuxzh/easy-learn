/**
 * 会话模块的 IPC 契约：主进程与渲染进程之间传递的请求、响应和推送负载。
 *
 * 这里只放传输层数据结构，不放消息、日志等内核/持久化模型；
 * 核心消息类型在 `@shared/types/chat`，日志事件在 `@shared/types/chat/session`。
 *
 * 术语：Chat 是对话容器，Branch 是分支；本文件不再使用 session 表示分支。
 */

import type { AgentMessage, ImageContent, ThinkingLevel } from '@shared/types/chat';
import type { ChatFeedEvent, SessionLogEntry } from '@shared/types/chat/session';
import type { BranchSummary, ChatSummary } from '@shared/types/chat/summary';

/** 分支运行态快照。 */
export interface BranchRunState {
  isRunning: boolean;
  /** 正在生成、尚未落库的那条助手消息；空闲时为 undefined。 */
  streamingMessage?: AgentMessage;
}

/** 打开分支请求。 */
export interface OpenBranchRequest {
  branchId: string;
}

/** 打开分支响应：摘要、完整日志与运行态快照。 */
export interface OpenBranchResult {
  branch: BranchSummary;
  /** 完整分支日志。渲染层按记录投影，不直接消费消息。 */
  entries: SessionLogEntry[];
  run: BranchRunState;
}

/** 重命名分支请求。 */
export interface RenameBranchRequest {
  branchId: string;
  title: string;
}

/** 删除分支请求。 */
export interface DeleteBranchRequest {
  branchId: string;
}

/** fork 的目标容器。 */
export type ForkBranchTarget = 'same-chat' | 'new-chat';

/** 从某个已落库的 run_end 分叉。 */
export interface ForkBranchRequest {
  /** 源分支。 */
  sourceBranchId: string;
  /** 源分支上的 run id；缺省时取该分支最新一个 run_end。 */
  forkRunId?: string;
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

/** 重命名对话请求。 */
export interface RenameChatRequest {
  chatId: string;
  title: string;
}

/** 删除对话请求。 */
export interface DeleteChatRequest {
  chatId: string;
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
  run: BranchRunState;
}

/** 发送消息请求。 */
export interface StreamSendRequest {
  branchId: string;
  text: string;
  /** 本次消息携带的图片附件 */
  images?: ImageContent[];
  /** 本次消息引用的资料 id：只传 id，提示文案由主进程按 id 组装 */
  resourceIds?: string[];
  /** 本次运行使用的思考级别。缺省视作 medium。 */
  thinkingLevel?: ThinkingLevel;
  /**
   * 分支不存在时，本次创建的会话是否为临时分支。
   * 临时分支关闭界面时删除；分支行已存在时该标记不生效。
   */
  ephemeral?: boolean;
  /**
   * 懒创建临时分支所属的对话。临时分支必须属于某个对话；null 会被主进程拒绝。
   */
  chatId?: string | null;
}

/** 首次发送时新建对话的最小信息，避免为了插入列表返回完整 ChatSummary。 */
export interface CreatedChat {
  chatId: string;
  title: string;
  lastUpdatedBranchId: string;
  createdAt: number;
  updatedAt: number;
  branch: BranchSummary;
}

/** 发送消息响应。 */
export interface StreamSendResponse {
  branchId: string;
  /** 本次发送所属的对话。 */
  chatId?: string | null;
  /** 仅在本次发送新建对话时返回，供列表插入一项。 */
  createdChat?: CreatedChat | null;
}

/** 中止运行请求。 */
export interface StreamAbortRequest {
  branchId: string;
}

/** 中止运行响应。 */
export interface StreamAbortResponse {
  success: boolean;
}

/** 后端推送给前端的分支事件。 */
export interface ChatFeedPayload {
  branchId: string;
  /** 所属对话；subagent/temp 可能为空。 */
  chatId?: string;
  feed: ChatFeedEvent;
}
