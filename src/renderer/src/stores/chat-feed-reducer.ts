import type { ToolCall } from '@shared/types/chat';
import type {
  ChatFeedEvent,
  ChatTransientEvent,
  SessionLogEntry,
} from '@shared/types/chat/session';
import type {
  AppCompactionPart,
  AppReasoningPart,
  AppTextPart,
  AppToolResultPart,
  AppUIMessage,
  AppUIMessagePart,
} from '@/types/message';
import {
  assistantContentToParts,
  getLastAssistantMessage,
  markStreamingAsAbort,
  markStreamingAsDone,
  toolResultToText,
  userMessageToAppMessage,
} from '@/utils/message-util';

/** 单个会话在渲染层所需的全部状态。 */
export interface SessionData {
  /** 已渲染的消息列表，按时间顺序追加。 */
  messages: AppUIMessage[];
  /** 当前是否处于流式响应中。 */
  isStreaming: boolean;
  /** 是否正被某个对话界面占用。同一会话同一时刻只允许一处显示。 */
  isOccupied: boolean;
  /** 当前运行 id；没有运行时为 undefined。 */
  activeRunId?: string;
  /** 正在流式生成、尚未落库的助手消息 id。 */
  streamingMessageId?: string;
  /** 当前运行的 turn；从 1 开始。 */
  turn: number;
  /** 正在进行的压缩提示消息 id；压缩结束后清空。 */
  compactionMessageId?: string;
}

/** 创建空会话状态。 */
export function createEmptySessionData(): SessionData {
  return {
    messages: [],
    isStreaming: false,
    isOccupied: false,
    turn: 0,
  };
}

function findMessageIndex(session: SessionData, messageId: string): number {
  return session.messages.findIndex(message => message.id === messageId);
}

/** 写入消息：同 id 覆盖，否则追加。 */
function upsertMessage(session: SessionData, message: AppUIMessage): void {
  const index = findMessageIndex(session, message.id);
  if (index >= 0) {
    session.messages[index] = message;
    return;
  }
  session.messages.push(message);
}

function findToolCallPart(
  messages: AppUIMessage[],
  toolCallId: string
): { message: AppUIMessage; part: Extract<AppUIMessagePart, { type: 'tool-call' }> } | undefined {
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    for (const part of message.parts) {
      if (part.type === 'tool-call' && part.toolCallId === toolCallId) {
        return { message, part };
      }
    }
  }
  return undefined;
}

/** 把工具结果挂到它对应的助手消息上，与流式渲染的结构保持一致。 */
function attachToolResult(
  session: SessionData,
  entry: Extract<SessionLogEntry, { kind: 'message' }>
): void {
  if (entry.message.role !== 'toolResult') return;
  const { message } = entry;
  const found = findToolCallPart(session.messages, message.toolCallId);
  const target = found?.message ?? getLastAssistantMessage(session.messages);
  if (!target) return;

  const resultPart: AppToolResultPart = {
    type: 'tool-result',
    toolCallId: message.toolCallId,
    toolName: message.toolName,
    input: found ? found.part.input : '',
    output: toolResultToText(message),
    success: !message.isError,
    details: message.details,
  };
  target.parts.push(resultPart);
}

function applyCompactionEntry(
  session: SessionData,
  entry: Extract<SessionLogEntry, { kind: 'compaction' }>
): void {
  const pendingIndex = session.compactionMessageId
    ? findMessageIndex(session, session.compactionMessageId)
    : -1;
  const message: AppUIMessage = {
    id: entry.id,
    entryId: entry.id,
    role: 'system',
    parts: [{ type: 'compaction', state: 'done' }],
  };
  if (pendingIndex >= 0) {
    session.messages[pendingIndex] = message;
  } else {
    session.messages.push(message);
  }
  session.compactionMessageId = undefined;
}

/** 把一条已落库的日志记录投影到消息列表。 */
export function reduceLogEntry(session: SessionData, entry: SessionLogEntry): void {
  if (entry.kind === 'message') {
    if (entry.source?.kind === 'context') return;
    const { message } = entry;
    if (message.role === 'user') {
      upsertMessage(session, {
        ...userMessageToAppMessage(message, entry.id),
        entryId: entry.id,
      });
      return;
    }
    if (message.role === 'assistant') {
      const parts = assistantContentToParts(message);
      if (message.stopReason === 'aborted') {
        parts.push({ type: 'abort' });
      } else if (message.stopReason === 'error') {
        parts.push({ type: 'error', errorText: message.errorMessage || '模型调用失败' });
      }
      upsertMessage(session, {
        id: entry.id,
        entryId: entry.id,
        role: 'assistant',
        parts,
        usage: message.usage,
      });
      if (session.streamingMessageId === entry.id) {
        session.streamingMessageId = undefined;
      }
      return;
    }
    attachToolResult(session, entry);
    return;
  }

  if (entry.kind === 'compaction') {
    applyCompactionEntry(session, entry);
    return;
  }

  if (entry.kind === 'run_end') {
    // 只看本次 run 自己产出的助手消息，避免空 run 误收拾上一轮的回答
    const lastAssistant = entry.assistantEntryId
      ? session.messages.find(message => message.id === entry.assistantEntryId)
      : undefined;
    if (lastAssistant) {
      if (entry.status === 'aborted') {
        markStreamingAsAbort(lastAssistant.parts);
        if (!lastAssistant.parts.some(part => part.type === 'abort')) {
          lastAssistant.parts.push({ type: 'abort' });
        }
      } else if (entry.status === 'error') {
        markStreamingAsDone(lastAssistant.parts);
        if (!lastAssistant.parts.some(part => part.type === 'error')) {
          lastAssistant.parts.push({
            type: 'error',
            errorText: entry.errorMessage || '运行失败',
          });
        }
      } else {
        markStreamingAsDone(lastAssistant.parts);
      }
    } else if (entry.status === 'aborted' || entry.status === 'error') {
      // 空 run 也要有可展示的结果，否则界面上这次发送没有任何反馈
      session.messages.push({
        id: entry.id,
        entryId: entry.id,
        role: 'assistant',
        parts:
          entry.status === 'aborted'
            ? [{ type: 'abort' }]
            : [{ type: 'error', errorText: entry.errorMessage || '运行失败' }],
      });
    }
    session.isStreaming = false;
    session.activeRunId = undefined;
    session.streamingMessageId = undefined;
    session.turn = 0;
    return;
  }

  // model_change / thinking_change 只影响后续请求，不产生消息
}

function ensureStreamingPart(
  message: AppUIMessage,
  contentIndex: number,
  type: 'text' | 'reasoning'
): AppTextPart | AppReasoningPart {
  const existing = message.parts[contentIndex];
  if (existing && existing.type === type) return existing;
  const part: AppTextPart | AppReasoningPart =
    type === 'text'
      ? { type: 'text', text: '', state: 'streaming' }
      : { type: 'reasoning', text: '', state: 'streaming' };
  message.parts[contentIndex] = part;
  return part;
}

function appendDelta(
  message: AppUIMessage,
  contentIndex: number,
  type: 'text' | 'reasoning',
  delta: string
): void {
  const part = ensureStreamingPart(message, contentIndex, type);
  part.text += delta;
}

function applyAssistantEvent(
  message: AppUIMessage,
  event: Extract<ChatTransientEvent, { type: 'message_update' }>['assistantMessageEvent']
): void {
  switch (event.type) {
    case 'text_start':
    case 'thinking_start':
      ensureStreamingPart(
        message,
        event.contentIndex,
        event.type === 'text_start' ? 'text' : 'reasoning'
      );
      return;
    case 'text_delta':
    case 'thinking_delta':
      appendDelta(
        message,
        event.contentIndex,
        event.type === 'text_delta' ? 'text' : 'reasoning',
        event.delta
      );
      return;
    case 'text_end':
    case 'thinking_end': {
      const type = event.type === 'text_end' ? 'text' : 'reasoning';
      const part = ensureStreamingPart(message, event.contentIndex, type);
      part.text = event.content;
      part.state = 'done';
      return;
    }
    case 'toolcall_end': {
      const toolCall: ToolCall = event.toolCall;
      message.parts[event.contentIndex] = {
        type: 'tool-call',
        toolCallId: toolCall.id,
        toolName: toolCall.name,
        input: JSON.stringify(toolCall.arguments ?? {}),
      };
      return;
    }
    default:
      // start / toolcall_start / toolcall_delta / done / error 由后续落库记录收口
      return;
  }
}

/** 把一条瞬时事件应用到界面状态。 */
export function applyTransientEvent(session: SessionData, event: ChatTransientEvent): void {
  switch (event.type) {
    case 'run_start':
      session.isStreaming = true;
      session.activeRunId = event.runId;
      session.turn = 0;
      return;

    case 'turn_start':
      session.turn = event.turn;
      return;

    case 'turn_end': {
      const lastAssistant = getLastAssistantMessage(session.messages);
      if (lastAssistant) markStreamingAsDone(lastAssistant.parts);
      return;
    }

    case 'message_start':
      session.streamingMessageId = event.messageId;
      if (event.message.role === 'assistant') {
        upsertMessage(session, {
          id: event.messageId,
          role: 'assistant',
          parts: [],
        });
      } else if (event.message.role === 'user') {
        upsertMessage(session, {
          ...userMessageToAppMessage(event.message, event.messageId),
        });
      }
      return;

    case 'message_update': {
      const message = session.messages.find(item => item.id === event.messageId);
      if (!message) return;
      applyAssistantEvent(message, event.assistantMessageEvent);
      return;
    }

    case 'compaction_start': {
      const messageId: string = crypto.randomUUID();
      session.compactionMessageId = messageId;
      session.messages.push({
        id: messageId,
        role: 'system',
        parts: [{ type: 'compaction', state: 'streaming' }],
      });
      return;
    }

    case 'compaction_end': {
      const index = session.compactionMessageId
        ? findMessageIndex(session, session.compactionMessageId)
        : -1;
      session.compactionMessageId = undefined;
      if (index < 0) return;
      if (event.aborted) {
        session.messages.splice(index, 1);
        return;
      }
      const part: AppCompactionPart = {
        type: 'compaction',
        state: 'error',
        errorText: event.errorMessage || '上下文压缩失败',
      };
      const message = session.messages[index];
      message.parts = [part];
      return;
    }

    default:
      // tool_start / tool_end 不产生持久节点
      return;
  }
}

/** 应用一条推送：历史记录与实时记录共用同一套投影。 */
export function applyFeed(session: SessionData, feed: ChatFeedEvent): void {
  if (feed.channel === 'log') {
    reduceLogEntry(session, feed.entry);
    return;
  }
  applyTransientEvent(session, feed.event);
}

/** 从完整日志重建会话状态。 */
export function hydrateSession(entries: SessionLogEntry[]): SessionData {
  const session = createEmptySessionData();
  for (const entry of entries) reduceLogEntry(session, entry);
  session.isStreaming = false;
  session.activeRunId = undefined;
  session.streamingMessageId = undefined;
  session.turn = 0;
  return session;
}
