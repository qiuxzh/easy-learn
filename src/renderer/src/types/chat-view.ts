import type { MessageRef, ThinkingLevel, Usage } from '@shared/types/chat';
import type { ContextDetails } from '@shared/types/chat/context';

/** 文本展示块。 */
export interface UITextPart {
  type: 'text';
  text: string;
  state?: 'streaming' | 'done' | 'abort';
}

/** 思考展示块。 */
export interface UIReasoningPart {
  type: 'reasoning';
  text: string;
  state?: 'streaming' | 'done' | 'abort';
}

/** 工具调用展示块。工具结果单独作为 UIMessageToolResult。 */
export interface UIToolCallPart {
  type: 'tool-call';
  toolCallId: string;
  toolName: string;
  /** 已经序列化的调用参数，便于直接展示。 */
  input: string;
  status?: 'running' | 'success' | 'error';
}

/** 图片展示块。 */
export interface UIImagePart {
  type: 'image';
  attachmentId: string;
}

/** 渲染层展示块。 */
export type UIPart = UITextPart | UIReasoningPart | UIToolCallPart | UIImagePart;

/** 所有渲染节点的公共字段。 */
export interface UIMessageBase {
  /** 稳定 id：流式消息用 messageId，落库消息用 entry id。 */
  id: string;
  /** 创建时间，Unix 毫秒。 */
  timestamp: number;
}

/** 用户输入。 */
export interface UIMessageUser extends UIMessageBase {
  kind: 'user';
  parts: UIPart[];
  /** 消息挂载的外部引用；由日志消息原样带过来。 */
  refs?: MessageRef[];
}

/** 助手消息。 */
export interface UIMessageAssistant extends UIMessageBase {
  kind: 'assistant';
  parts: UIPart[];
  status: 'streaming' | 'done' | 'aborted' | 'error';
  usage?: Usage;
  errorMessage?: string;
}

/** 工具结果。工具结果不并进 assistant parts，由渲染层按 toolCallId 关联。 */
export interface UIMessageToolResult extends UIMessageBase {
  kind: 'tool-result';
  toolCallId: string;
  toolName: string;
  output: string;
  success: boolean;
  details?: unknown;
}

/** 调用方注入的上下文消息。 */
export interface UIMessageContext extends UIMessageBase {
  kind: 'context';
  /** 上下文类型，也是包裹标签名，如 `resource-binding`。 */
  name: string;
  parts: UIPart[];
  /** 结构化展示数据；由上下文消息的 details 原样带过来，没有时退回 parts 渲染。 */
  details?: ContextDetails;
}

/** 非对话的过程提示。 */
export type UINotice =
  | {
      type: 'compaction';
      state: 'streaming' | 'done' | 'error';
      errorText?: string;
      tokensBefore?: number;
    }
  | {
      type: 'thinking_change';
      thinkingLevel: ThinkingLevel;
    };

/** 过程提示节点。 */
export interface UIMessageNotice extends UIMessageBase {
  kind: 'notice';
  notice: UINotice;
}

/** 渲染层消息节点。 */
export type UIMessage =
  | UIMessageUser
  | UIMessageAssistant
  | UIMessageToolResult
  | UIMessageContext
  | UIMessageNotice;

/** 一次 run 的渲染单元。 */
export interface ChatTrace {
  /** trace id，等于 runId。 */
  id: string;
  /** 触发本次 run 的用户消息；空 run / 启动失败时可能没有。 */
  user?: UIMessageUser;
  /** user 之后、run_end 之前的全部节点。 */
  items: UIMessage[];
  status: 'running' | 'completed' | 'aborted' | 'error' | 'interrupted';
  startedAt?: number;
  endedAt?: number;
  /** run_end 日志记录 id，作为 trace 级分叉点；空 trace 也可能有。 */
  forkEventId?: string;
}

/** 运行期临时状态。 */
export interface ChatRuntimeState {
  isStreaming: boolean;
  activeRunId?: string;
  streamingMessageId?: string;
  turn: number;
  /** 正在进行的压缩提示 id；成功后由 log compaction 替换。 */
  compactionNoticeId?: string;
}

/** 一份聊天视图。 */
export interface ChatViewState {
  /** 首条 trace 之前、没有 run 归属的节点（主要是 context / compaction / thinking change）。 */
  preamble: UIMessage[];
  traces: ChatTrace[];
  runtime: ChatRuntimeState;
}
