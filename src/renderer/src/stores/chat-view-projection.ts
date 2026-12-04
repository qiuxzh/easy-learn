import type {
  AssistantMessage,
  TextContent,
  ToolCall,
  ToolResultMessage,
  UserMessage,
} from '@shared/types/chat';
import type {
  ChatFeedEvent,
  ChatTransientEvent,
  SessionLogEntry,
} from '@shared/types/chat/session';
import type {
  ChatTrace,
  ChatViewState,
  UIMessage,
  UIMessageAssistant,
  UIMessageContext,
  UIMessageNotice,
  UIMessageToolResult,
  UIMessageUser,
  UIPart,
  UIReasoningPart,
  UITextPart,
  UIToolCallPart,
} from '@/types/chat-view';

/** 创建一个空聊天视图。 */
export function createEmptyChatViewState(): ChatViewState {
  return {
    preamble: [],
    traces: [],
    runtime: {
      isStreaming: false,
      turn: 0,
    },
  };
}

/** 当前尚未被 run_end 关闭的 trace。 */
function currentTrace(view: ChatViewState): ChatTrace | undefined {
  const last = view.traces[view.traces.length - 1];
  return last?.status === 'running' ? last : undefined;
}

/** 创建一条运行中的 trace。 */
function createTrace(id: string, startedAt?: number): ChatTrace {
  return {
    id,
    items: [],
    status: 'running',
    startedAt,
  };
}

/** 确保有当前 trace；没有就创建一个。 */
function ensureTrace(view: ChatViewState, id: string, startedAt?: number): ChatTrace {
  const existing = currentTrace(view);
  if (existing) return existing;
  const trace = createTrace(id, startedAt);
  view.traces.push(trace);
  return trace;
}

/** 在 trace 或 preamble 中查找节点。 */
function findMessage(
  view: ChatViewState,
  messageId: string
): { message: UIMessage; trace?: ChatTrace } | undefined {
  for (const trace of view.traces) {
    const message = trace.items.find(item => item.id === messageId);
    if (message) return { message, trace };
  }
  const preamble = view.preamble.find(item => item.id === messageId);
  return preamble ? { message: preamble } : undefined;
}

/** 同 id 覆盖，否则追加。 */
function upsertItem(items: UIMessage[], message: UIMessage): void {
  const index = items.findIndex(item => item.id === message.id);
  if (index >= 0) {
    items[index] = message;
    return;
  }
  items.push(message);
}

function userContentToParts(message: UserMessage): UIPart[] {
  if (typeof message.content === 'string') {
    return [{ type: 'text', text: message.content }];
  }
  return message.content.map(part => {
    if (part.type === 'text') {
      return { type: 'text', text: part.text };
    }
    return { type: 'image', attachmentId: part.attachmentId };
  });
}

function assistantContentToParts(message: AssistantMessage): UIPart[] {
  return message.content.map(part => {
    if (part.type === 'text') {
      return { type: 'text', text: part.text, state: 'done' };
    }
    if (part.type === 'thinking') {
      return { type: 'reasoning', text: part.thinking, state: 'done' };
    }
    const toolCall = part as ToolCall;
    return {
      type: 'tool-call',
      toolCallId: toolCall.id,
      toolName: toolCall.name,
      input: JSON.stringify(toolCall.arguments ?? {}),
    };
  });
}

function assistantParts(message: AssistantMessage): UIPart[] {
  return assistantContentToParts(message);
}

function toolResultText(message: ToolResultMessage): string {
  return message.content
    .filter((part): part is TextContent => part.type === 'text')
    .map(part => part.text)
    .join('');
}

/** 找到工具调用 part，更新其执行状态。 */
function updateToolCallStatus(
  trace: ChatTrace,
  toolCallId: string,
  status: 'running' | 'success' | 'error'
): void {
  for (const item of trace.items) {
    if (item.kind !== 'assistant') continue;
    for (const part of item.parts) {
      if (part.type === 'tool-call' && part.toolCallId === toolCallId) {
        part.status = status;
        return;
      }
    }
  }
}

/** 关闭当前 Trace。 */
function closeTrace(
  view: ChatViewState,
  status: 'completed' | 'aborted' | 'error',
  runId: string,
  startedAt: number,
  endedAt: number,
  forkEventId: string
): void {
  const trace = currentTrace(view) ?? createTrace(runId, startedAt);
  if (!currentTrace(view)) {
    view.traces.push(trace);
  }
  trace.id = runId;
  trace.status = status;
  trace.startedAt = startedAt;
  trace.endedAt = endedAt;
  trace.forkEventId = forkEventId;
  view.runtime.isStreaming = false;
  view.runtime.activeRunId = undefined;
  view.runtime.streamingMessageId = undefined;
  view.runtime.turn = 0;
}

function addNotice(view: ChatViewState, notice: UIMessageNotice): void {
  const trace = currentTrace(view);
  if (trace) {
    upsertItem(trace.items, notice);
  } else {
    upsertItem(view.preamble, notice);
  }
}

function removeItem(view: ChatViewState, id: string): void {
  for (const trace of view.traces) {
    const index = trace.items.findIndex(item => item.id === id);
    if (index >= 0) {
      trace.items.splice(index, 1);
      return;
    }
  }
  const index = view.preamble.findIndex(item => item.id === id);
  if (index >= 0) view.preamble.splice(index, 1);
}

function appendContext(
  view: ChatViewState,
  entry: Extract<SessionLogEntry, { kind: 'message' }>
): void {
  if (entry.message.role !== 'context') return;
  const node: UIMessageContext = {
    id: entry.id,
    kind: 'context',
    name: entry.message.name,
    timestamp: entry.timestamp,
    parts: [{ type: 'text', text: entry.message.content }],
    details: entry.message.details,
  };
  const trace = currentTrace(view);
  if (trace) {
    upsertItem(trace.items, node);
  } else {
    upsertItem(view.preamble, node);
  }
}

/** 把一条日志记录投影进聊天视图。 */
export function reduceLogEntry(view: ChatViewState, entry: SessionLogEntry): void {
  if (entry.kind === 'message') {
    if (entry.message.role === 'context') {
      appendContext(view, entry);
      return;
    }
    if (entry.message.role === 'user') {
      let trace = currentTrace(view);
      // 流式 user 消息和落库 user 消息复用同一个 id，是同一个节点的提交，不能新开 trace
      const isSameUser = trace?.user?.id === entry.id;
      if (trace?.user && !isSameUser) {
        // 旧日志里 steering 会把第二条 user 写进同一个 run。旧 run 到这里已经产出了回答，
        // 按已完成关闭上一条 trace，再让新 user 开启下一条，不显示成“运行中断”。
        trace.status = trace.items.some(item => item.kind === 'assistant')
          ? 'completed'
          : 'interrupted';
        trace.endedAt = entry.timestamp;
        trace = undefined;
      }
      if (!trace) {
        trace = createTrace(entry.id, entry.timestamp);
        view.traces.push(trace);
      }
      trace.user = {
        id: entry.id,
        kind: 'user',
        timestamp: entry.timestamp,
        parts: userContentToParts(entry.message),
        refs: entry.message.refs,
      };
      return;
    }
    if (entry.message.role === 'assistant') {
      const trace = ensureTrace(view, entry.id, entry.timestamp);
      const node: UIMessageAssistant = {
        id: entry.id,
        kind: 'assistant',
        timestamp: entry.timestamp,
        parts: assistantParts(entry.message),
        status:
          entry.message.stopReason === 'aborted'
            ? 'aborted'
            : entry.message.stopReason === 'error'
              ? 'error'
              : 'done',
        usage: entry.message.usage,
        errorMessage: entry.message.errorMessage,
      };
      upsertItem(trace.items, node);
      if (view.runtime.streamingMessageId === entry.id) {
        view.runtime.streamingMessageId = undefined;
      }
      return;
    }
    if (entry.message.role !== 'toolResult') return;

    // toolResult
    const trace = ensureTrace(view, entry.id, entry.timestamp);
    const node: UIMessageToolResult = {
      id: entry.id,
      kind: 'tool-result',
      timestamp: entry.timestamp,
      toolCallId: entry.message.toolCallId,
      toolName: entry.message.toolName,
      output: toolResultText(entry.message),
      success: !entry.message.isError,
      details: entry.message.details,
    };
    updateToolCallStatus(
      trace,
      entry.message.toolCallId,
      entry.message.isError ? 'error' : 'success'
    );
    trace.items.push(node);
    return;
  }

  if (entry.kind === 'compaction') {
    const pendingId = view.runtime.compactionNoticeId;
    const pending = pendingId ? findMessage(view, pendingId) : undefined;
    const notice: UIMessageNotice = {
      id: entry.id,
      kind: 'notice',
      timestamp: entry.timestamp,
      notice: {
        type: 'compaction',
        state: 'done',
        tokensBefore: entry.tokensBefore,
      },
    };
    if (pending) {
      pending.message.id = entry.id;
      pending.message.timestamp = entry.timestamp;
      if (pending.message.kind === 'notice') pending.message.notice = notice.notice;
      view.runtime.compactionNoticeId = undefined;
      return;
    }
    addNotice(view, notice);
    return;
  }

  if (entry.kind === 'thinking_change') {
    addNotice(view, {
      id: entry.id,
      kind: 'notice',
      timestamp: entry.timestamp,
      notice: {
        type: 'thinking_change',
        thinkingLevel: entry.thinkingLevel,
      },
    });
    return;
  }

  if (entry.kind === 'run_end') {
    closeTrace(view, entry.status, entry.runId, entry.startedAt, entry.endedAt, entry.id);
  }
}

function ensureStreamingPart(
  message: UIMessageAssistant,
  contentIndex: number,
  type: 'text' | 'reasoning'
): UITextPart | UIReasoningPart {
  const existing = message.parts[contentIndex];
  if (existing?.type === type) return existing;
  const part: UITextPart | UIReasoningPart =
    type === 'text'
      ? { type: 'text', text: '', state: 'streaming' }
      : { type: 'reasoning', text: '', state: 'streaming' };
  message.parts[contentIndex] = part;
  return part;
}

function applyAssistantEvent(
  message: UIMessageAssistant,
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
    case 'thinking_delta': {
      const part = ensureStreamingPart(
        message,
        event.contentIndex,
        event.type === 'text_delta' ? 'text' : 'reasoning'
      );
      part.text += event.delta;
      return;
    }
    case 'text_end':
    case 'thinking_end': {
      const part = ensureStreamingPart(
        message,
        event.contentIndex,
        event.type === 'text_end' ? 'text' : 'reasoning'
      );
      part.text = event.content;
      part.state = 'done';
      return;
    }
    case 'toolcall_end': {
      const toolCall: ToolCall = event.toolCall;
      const part: UIToolCallPart = {
        type: 'tool-call',
        toolCallId: toolCall.id,
        toolName: toolCall.name,
        input: JSON.stringify(toolCall.arguments ?? {}),
        status: 'running',
      };
      message.parts[event.contentIndex] = part;
      return;
    }
    default:
      return;
  }
}

/** 把一条瞬时事件投影进聊天视图。 */
export function applyTransientEvent(view: ChatViewState, event: ChatTransientEvent): void {
  switch (event.type) {
    case 'run_start':
      view.runtime.isStreaming = true;
      view.runtime.activeRunId = event.runId;
      view.runtime.turn = 0;
      ensureTrace(view, event.runId, event.startedAt);
      return;

    case 'turn_start':
      view.runtime.turn = event.turn;
      return;

    case 'turn_end':
      return;

    case 'message_start': {
      const trace = ensureTrace(view, view.runtime.activeRunId ?? event.messageId, Date.now());
      view.runtime.streamingMessageId = event.messageId;
      if (event.message.role === 'assistant') {
        const node: UIMessageAssistant = {
          id: event.messageId,
          kind: 'assistant',
          timestamp: Date.now(),
          parts: [],
          status: 'streaming',
        };
        upsertItem(trace.items, node);
      } else if (event.message.role === 'user') {
        const node: UIMessageUser = {
          id: event.messageId,
          kind: 'user',
          timestamp: Date.now(),
          parts: userContentToParts(event.message),
          refs: event.message.refs,
        };
        trace.user = node;
      }
      return;
    }

    case 'message_update': {
      const found = findMessage(view, event.messageId);
      if (!found || found.message.kind !== 'assistant') return;
      applyAssistantEvent(found.message, event.assistantMessageEvent);
      return;
    }

    case 'tool_start': {
      const trace = currentTrace(view);
      if (trace) updateToolCallStatus(trace, event.toolCallId, 'running');
      return;
    }

    case 'tool_end': {
      const trace = currentTrace(view);
      if (trace) {
        updateToolCallStatus(
          trace,
          event.toolCallId,
          event.status === 'error' ? 'error' : 'success'
        );
      }
      return;
    }

    case 'compaction_start': {
      const noticeId = crypto.randomUUID();
      view.runtime.compactionNoticeId = noticeId;
      const notice: UIMessageNotice = {
        id: noticeId,
        kind: 'notice',
        timestamp: Date.now(),
        notice: { type: 'compaction', state: 'streaming' },
      };
      const trace = currentTrace(view);
      if (trace) trace.items.push(notice);
      else view.preamble.push(notice);
      return;
    }

    case 'compaction_end': {
      const noticeId = view.runtime.compactionNoticeId;
      if (!noticeId) return;
      const found = findMessage(view, noticeId);
      if (!found || found.message.kind !== 'notice') return;
      if (event.aborted) {
        removeItem(view, noticeId);
        view.runtime.compactionNoticeId = undefined;
        return;
      }
      found.message.notice = {
        type: 'compaction',
        state: event.errorMessage ? 'error' : 'done',
        errorText: event.errorMessage,
      };
      view.runtime.compactionNoticeId = undefined;
      return;
    }
  }
}

/** 把一条推送应用到聊天视图。 */
export function applyChatFeed(view: ChatViewState, feed: ChatFeedEvent): void {
  if (feed.channel === 'log') {
    reduceLogEntry(view, feed.entry);
    return;
  }
  applyTransientEvent(view, feed.event);
}

/**
 * 从历史日志重建聊天视图。
 * @param entries 当前分支日志
 * @param isRunning 会话是否仍在运行；为 true 时保留尾部 trace 的 running 状态
 */
export function hydrateChatView(entries: SessionLogEntry[], isRunning = false): ChatViewState {
  const view = createEmptyChatViewState();
  for (const entry of entries) {
    reduceLogEntry(view, entry);
  }

  const tail = view.traces[view.traces.length - 1];
  if (tail?.status === 'running' && !isRunning) {
    tail.status = 'interrupted';
  }
  view.runtime.isStreaming = isRunning;
  view.runtime.activeRunId = isRunning ? tail?.id : undefined;
  view.runtime.turn = 0;
  return view;
}
