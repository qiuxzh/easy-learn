import type {
  AgentMessage,
  ProviderId,
  ThinkingLevel,
  ToolCall,
  ToolResultMessage,
  Usage,
} from '@shared/types/chat';

/**
 * 一次压缩的结果。
 *
 * 用于写入 `SessionLogCompaction`，并作为会话层压缩流程的返回值。
 * 放在 shared 是因为它属于跨进程契约，主进程的压缩实现反过来依赖这里。
 */
export interface CompactionResult {
  /** 压缩摘要。 */
  summary: string;
  /** 保留区第一条日志记录的 id。 */
  firstKeptEventId: string;
  /** 压缩前的上下文 token 估算。 */
  tokensBefore: number;
  /** 压缩后的上下文 token 估算（摘要 + 保留区）。 */
  estimatedTokensAfter: number;
  /** 生成摘要那次 LLM 调用的用量。 */
  usage?: Usage;
}

/** 消息来源。人类输入与调用方注入的上下文分开，后者默认不进 UI、不进内核状态。 */
export type MessageSource = { kind: 'user' } | { kind: 'context' };

/** 会话日志中一条记录的公共字段。 */
export interface SessionLogEntryBase {
  /** 记录种类判别字段，取值见 SessionLogEntry 的各成员。 */
  kind: string;
  /** 稳定主键，也是分支点的寻址坐标。 */
  id: string;
  /** 上一个事件；null 表示分支根。 */
  parentId?: string | null;
  /** 来源，仅 message 事件使用。 */
  source?: MessageSource;
  /** 创建时间，Unix 毫秒。 */
  timestamp: number;
}

/** 一条 LLM 消息。进入 LLM 上下文。 */
export interface SessionLogMessage extends SessionLogEntryBase {
  kind: 'message';
  message: AgentMessage;
}

/** 模型变更。不进上下文，仅用于回放会话的运行期设置。 */
export interface SessionLogModelChange extends SessionLogEntryBase {
  kind: 'model_change';
  provider: ProviderId;
  modelId: string;
}

/** 思考级别变更。不进上下文，仅用于时间线展示。 */
export interface SessionLogThinkingChange extends SessionLogEntryBase {
  kind: 'thinking_change';
  thinkingLevel: ThinkingLevel;
}

/** 上下文压缩标记。不进上下文，但决定上下文的截断点。 */
export interface SessionLogCompaction extends SessionLogEntryBase {
  kind: 'compaction';
  /** 压缩摘要，用于顶替被截断的历史消息。 */
  summary: string;
  /** 从此事件（含）起的消息保留，之前的用 summary 顶替。指向 SessionLogMessage.id。 */
  firstKeptEventId: string;
  /** 压缩前的 token 数。 */
  tokensBefore: number;
  /** 生成摘要那次 LLM 调用的 token 用量。 */
  usage?: Usage;
}

/**
 * 一次运行的结束记录。
 *
 * 运行可能没有产出终态助手消息（启动失败、空 run、审批取消），
 * 这些情况无法只靠 message 表达，因此把运行结局单独记一条。
 */
export interface SessionLogRunEnd extends SessionLogEntryBase {
  kind: 'run_end';
  /** 本次运行 id；同一次运行的所有瞬时事件都带这个 id。 */
  runId: string;
  /** 运行结局。 */
  status: 'completed' | 'aborted' | 'error';
  /** 运行开始时间，Unix 毫秒。 */
  startedAt: number;
  /** 运行结束时间，Unix 毫秒，也是本记录的 timestamp。 */
  endedAt: number;
  /** 终态助手消息的记录 id；空 run 时为 undefined。 */
  assistantEntryId?: string;
  /** 运行失败原因，status 为 error 时才有。 */
  errorMessage?: string;
}

/** 会话日志中的一条记录。 */
export type SessionLogEntry =
  | SessionLogMessage
  | SessionLogModelChange
  | SessionLogThinkingChange
  | SessionLogCompaction
  | SessionLogRunEnd;

/**
 * 推给渲染层的助手流增量。
 *
 * 内核的 `AssistantMessageEvent` 每个 delta 都带一份完整的 `partial` 消息；
 * 流式时每秒上百条，整条消息会跟着重复传输和深拷贝。渲染层只消费增量本身，
 * 所以这里只保留界面需要的字段。
 */
export type ChatAssistantMessageEvent =
  | { type: 'text_start'; contentIndex: number }
  | { type: 'text_delta'; contentIndex: number; delta: string }
  | { type: 'text_end'; contentIndex: number; content: string }
  | { type: 'thinking_start'; contentIndex: number }
  | { type: 'thinking_delta'; contentIndex: number; delta: string }
  | { type: 'thinking_end'; contentIndex: number; content: string }
  | { type: 'toolcall_end'; contentIndex: number; toolCall: ToolCall };

/**
 * 只影响当前界面的瞬时事件：不落库，重开历史时不会重放。
 *
 * 与内核 `AgentEvent` 的区别：多了会话层生成的 `runId` 和消息 id，
 * 并把工具事件收敛成「开始 / 结束」两种界面关心的形态。
 */
export type ChatTransientEvent =
  | { type: 'run_start'; runId: string; startedAt: number }
  | { type: 'turn_start'; runId: string; turn: number }
  | {
      type: 'turn_end';
      runId: string;
      turn: number;
      message: AgentMessage;
      toolResults: ToolResultMessage[];
    }
  | { type: 'message_start'; messageId: string; message: AgentMessage }
  | {
      type: 'message_update';
      messageId: string;
      assistantMessageEvent: ChatAssistantMessageEvent;
    }
  | { type: 'tool_start'; toolCallId: string; toolName: string; args: unknown }
  | {
      type: 'tool_end';
      toolCallId: string;
      status: 'success' | 'error';
      endedAt: number;
    }
  | { type: 'compaction_start'; reason: 'manual' | 'threshold' | 'overflow' }
  | {
      type: 'compaction_end';
      reason: 'manual' | 'threshold' | 'overflow';
      aborted: boolean;
      errorMessage?: string;
    };

/**
 * 会话推送的统一载体。
 *
 * - `log`：已落库的会话日志记录，历史加载与实时送达共用同一个 reducer；
 * - `transient`：只影响当前界面的过程事件，不进入日志。
 */
export type ChatFeedEvent =
  | { channel: 'log'; entry: SessionLogEntry } // 已保存到数据库的事件
  | { channel: 'transient'; event: ChatTransientEvent }; // 只影响当前界面的过程事件
