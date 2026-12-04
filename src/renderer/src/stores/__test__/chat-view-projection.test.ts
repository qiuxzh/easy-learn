import { describe, expect, it } from 'vitest';
import type { AssistantMessage, ToolResultMessage } from '@shared/types/chat';
import type {
  SessionLogCompaction,
  SessionLogEntry,
  SessionLogRunEnd,
} from '@shared/types/chat/session';
import {
  applyChatFeed,
  applyTransientEvent,
  createEmptyChatViewState,
  hydrateChatView,
} from '../chat-view-projection';

const ASSISTANT_BASE: Omit<AssistantMessage, 'content' | 'stopReason'> = {
  role: 'assistant',
  api: 'openai-completions',
  provider: 'deepseek',
  model: 'deepseek-chat',
  timestamp: 1,
};

function userEntry(id: string, timestamp: number): SessionLogEntry {
  return {
    kind: 'message',
    id,
    timestamp,
    source: { kind: 'user' },
    message: {
      role: 'user',
      content: '你好',
      timestamp,
    },
  };
}

function assistantEntry(
  id: string,
  timestamp: number,
  content: AssistantMessage['content'],
  stopReason: AssistantMessage['stopReason'] = 'stop'
): SessionLogEntry {
  return {
    kind: 'message',
    id,
    timestamp,
    message: {
      ...ASSISTANT_BASE,
      content,
      stopReason,
      timestamp,
    },
  };
}

function toolResultEntry(id: string, timestamp: number): SessionLogEntry {
  const message: ToolResultMessage = {
    role: 'toolResult',
    toolCallId: 'call-1',
    toolName: 'read_file',
    content: [{ type: 'text', text: '文件内容' }],
    isError: false,
    timestamp,
  };
  return { kind: 'message', id, timestamp, message };
}

function runEndEntry(
  id: string,
  runId: string,
  status: SessionLogRunEnd['status'],
  startedAt: number,
  endedAt: number,
  assistantEntryId?: string
): SessionLogRunEnd {
  return {
    kind: 'run_end',
    id,
    runId,
    status,
    startedAt,
    endedAt,
    assistantEntryId,
    timestamp: endedAt,
  };
}

describe('chat-view-projection', () => {
  it('把普通 user + assistant + run_end 投影成一条 trace', () => {
    const entries: SessionLogEntry[] = [
      userEntry('u1', 1),
      assistantEntry('a1', 2, [{ type: 'text', text: '你好' }]),
      runEndEntry('r1', 'run-1', 'completed', 1, 2, 'a1'),
    ];

    const view = hydrateChatView(entries);

    expect(view.traces).toHaveLength(1);
    expect(view.traces[0].id).toBe('run-1');
    expect(view.traces[0].status).toBe('completed');
    expect(view.traces[0].user?.id).toBe('u1');
    expect(view.traces[0].items).toHaveLength(1);
    expect(view.traces[0].items[0]).toMatchObject({
      kind: 'assistant',
      id: 'a1',
      status: 'done',
    });
    expect(view.preamble).toHaveLength(0);
  });

  it('工具调用、工具结果和后续回答都在同一个 trace 里', () => {
    const entries: SessionLogEntry[] = [
      userEntry('u1', 1),
      assistantEntry(
        'a1',
        2,
        [
          {
            type: 'toolCall',
            id: 'call-1',
            name: 'read_file',
            arguments: { path: 'a.md' },
          },
        ],
        'toolUse'
      ),
      toolResultEntry('t1', 3),
      assistantEntry('a2', 4, [{ type: 'text', text: '读完了' }]),
      runEndEntry('r1', 'run-1', 'completed', 1, 4, 'a2'),
    ];

    const view = hydrateChatView(entries);
    const trace = view.traces[0];

    expect(view.traces).toHaveLength(1);
    expect(trace.items.map(item => item.kind)).toEqual(['assistant', 'tool-result', 'assistant']);

    const firstAssistant = trace.items[0];
    expect(firstAssistant.kind).toBe('assistant');
    if (firstAssistant.kind === 'assistant') {
      const toolCall = firstAssistant.parts.find(part => part.type === 'tool-call');
      expect(toolCall).toMatchObject({
        toolCallId: 'call-1',
        status: 'success',
      });
    }

    const toolResult = trace.items[1];
    expect(toolResult).toMatchObject({
      kind: 'tool-result',
      toolCallId: 'call-1',
      output: '文件内容',
      success: true,
    });
  });

  it('旧日志里一个 run 内的第二条 user 会开新 trace，但上一条按已完成关闭', () => {
    const view = hydrateChatView([
      userEntry('u1', 1),
      assistantEntry('a1', 2, [{ type: 'text', text: '第一轮' }]),
      userEntry('u2', 3),
      assistantEntry('a2', 4, [{ type: 'text', text: '第二轮' }]),
      runEndEntry('r1', 'run-1', 'completed', 1, 4, 'a2'),
    ]);

    expect(view.traces).toHaveLength(2);
    expect(view.traces[0].user?.id).toBe('u1');
    expect(view.traces[0].status).toBe('completed');
    expect(view.traces[1].user?.id).toBe('u2');
    expect(view.traces[1].status).toBe('completed');
  });

  it('空 run 也能生成 error trace', () => {
    const view = hydrateChatView([runEndEntry('r1', 'run-1', 'error', 1, 2)]);

    expect(view.traces).toHaveLength(1);
    expect(view.traces[0].user).toBeUndefined();
    expect(view.traces[0].status).toBe('error');
    expect(view.traces[0].items).toHaveLength(0);
  });

  it('compaction 在首条 user 前进入 preamble，在 trace 内进入 items；model_change 忽略', () => {
    const compaction: SessionLogCompaction = {
      kind: 'compaction',
      id: 'c1',
      timestamp: 1,
      summary: '摘要',
      firstKeptEventId: 'u1',
      tokensBefore: 100,
    };

    const view = hydrateChatView([
      compaction,
      userEntry('u1', 2),
      assistantEntry('a1', 3, [{ type: 'text', text: '回答' }]),
      {
        kind: 'compaction',
        id: 'c2',
        timestamp: 4,
        summary: '第二次摘要',
        firstKeptEventId: 'a1',
        tokensBefore: 200,
      },
      {
        kind: 'model_change',
        id: 'm1',
        timestamp: 5,
        provider: 'deepseek',
        modelId: 'deepseek-chat',
      },
      runEndEntry('r1', 'run-1', 'completed', 2, 5, 'a1'),
    ]);

    expect(view.preamble).toHaveLength(1);
    expect(view.preamble[0]).toMatchObject({
      kind: 'notice',
      id: 'c1',
      notice: { type: 'compaction', state: 'done' },
    });

    expect(view.traces[0].items.map(item => item.kind)).toEqual(['assistant', 'notice']);
    const notices = view.traces[0].items.filter(item => item.kind === 'notice');
    expect(notices).toHaveLength(1);
    expect(notices[0].kind === 'notice' && notices[0].notice.type).toBe('compaction');
  });

  it('实时 user message 与落库 user message 复用同一个 id，不会拆成两条 trace', () => {
    const view = createEmptyChatViewState();

    applyTransientEvent(view, {
      type: 'run_start',
      runId: 'run-1',
      startedAt: 1,
    });
    applyTransientEvent(view, {
      type: 'message_start',
      messageId: 'u1',
      message: {
        role: 'user',
        content: '你好',
        timestamp: 1,
      },
    });
    applyChatFeed(view, {
      channel: 'log',
      entry: userEntry('u1', 1),
    });
    applyChatFeed(view, {
      channel: 'log',
      entry: assistantEntry('a1', 2, [{ type: 'text', text: '你好' }]),
    });
    applyChatFeed(view, {
      channel: 'log',
      entry: runEndEntry('r1', 'run-1', 'completed', 1, 2, 'a1'),
    });

    expect(view.traces).toHaveLength(1);
    expect(view.traces[0].user?.id).toBe('u1');
    expect(view.traces[0].status).toBe('completed');
  });

  it('实时 message_start/message_update 与落库 message 使用同一个节点', () => {
    const view = createEmptyChatViewState();

    applyTransientEvent(view, {
      type: 'run_start',
      runId: 'run-1',
      startedAt: 1,
    });
    applyTransientEvent(view, {
      type: 'message_start',
      messageId: 'a1',
      message: {
        ...ASSISTANT_BASE,
        content: [],
        stopReason: 'pending',
        timestamp: 1,
      },
    });
    applyTransientEvent(view, {
      type: 'message_update',
      messageId: 'a1',
      assistantMessageEvent: {
        type: 'text_delta',
        contentIndex: 0,
        delta: '回答',
      },
    });
    applyChatFeed(view, {
      channel: 'log',
      entry: assistantEntry('a1', 2, [{ type: 'text', text: '回答' }]),
    });
    applyChatFeed(view, {
      channel: 'log',
      entry: runEndEntry('r1', 'run-1', 'completed', 1, 2, 'a1'),
    });

    expect(view.traces).toHaveLength(1);
    expect(view.traces[0].items).toHaveLength(1);
    expect(view.traces[0].items[0]).toMatchObject({
      kind: 'assistant',
      id: 'a1',
      status: 'done',
      parts: [{ type: 'text', text: '回答', state: 'done' }],
    });
  });

  it('用户消息的 refs 带到用户节点上', () => {
    const view = createEmptyChatViewState();
    const entry: SessionLogEntry = {
      kind: 'message',
      id: 'u1',
      timestamp: 1,
      source: { kind: 'user' },
      message: {
        role: 'user',
        content: '你好',
        timestamp: 1,
        refs: [{ id: 'r1', name: '高等数学.pdf', kind: 'file' }],
      },
    };

    applyChatFeed(view, { channel: 'log', entry });

    expect(view.traces[0].user?.refs).toEqual([{ id: 'r1', name: '高等数学.pdf', kind: 'file' }]);
  });
});
