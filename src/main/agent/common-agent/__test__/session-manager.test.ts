import { describe, expect, it } from 'vitest';
import type { AgentMessage } from '@shared/types/chat';
import type {
  SessionLogCompaction,
  MessageSource,
  SessionLogEntry,
  SessionLogMessage,
} from '@shared/types/chat/session';
import {
  buildContextEntries,
  buildSessionContext,
  buildSessionProjection,
  getLatestCompaction,
  sessionLogEntryToContextMessages,
} from '../session-manager';

const userMessage: AgentMessage = {
  role: 'user',
  content: '问题',
  timestamp: 1,
};

const assistantMessage: AgentMessage = {
  role: 'assistant',
  content: [{ type: 'text', text: '回答' }],
  api: 'openai-completions',
  provider: 'deepseek',
  model: 'deepseek-chat',
  stopReason: 'stop',
  timestamp: 2,
};

function messageEvent(
  id: string,
  message: AgentMessage,
  timestamp: number,
  source?: MessageSource
): SessionLogMessage {
  return { kind: 'message', id, timestamp, message, source };
}

/** 构造一条带压缩标记的日志：压缩点保留 a2 及其之后的消息。 */
function compactedEvents(): SessionLogEntry[] {
  const compaction: SessionLogCompaction = {
    kind: 'compaction',
    id: 'c1',
    timestamp: 4,
    summary: '摘要',
    firstKeptEventId: 'a2',
    tokensBefore: 100,
  };
  return [
    messageEvent('u1', userMessage, 1, { kind: 'user' }),
    messageEvent('a1', assistantMessage, 2),
    messageEvent('a2', assistantMessage, 3),
    compaction,
  ];
}

describe('SessionManager 投影', () => {
  it('压缩摘要作为普通用户消息排在最前，随后是保留区', () => {
    const projection = buildSessionProjection(compactedEvents());
    expect(projection.messages).toEqual([
      { role: 'user', content: '摘要', timestamp: 4 },
      assistantMessage,
    ]);
    expect(projection.compaction?.summary).toBe('摘要');
  });

  it('buildContextEntries 把摘要事件放在最前面，再接保留区', () => {
    const events = buildContextEntries(compactedEvents());
    expect(events.map(event => event.id)).toEqual(['c1', 'a2']);
    expect(events.flatMap(sessionLogEntryToContextMessages)).toEqual([
      { role: 'user', content: '摘要', timestamp: 4 },
      assistantMessage,
    ]);
  });

  it('buildSessionContext 产出摘要 + 保留区，并回放模型', () => {
    const events: SessionLogEntry[] = [
      ...compactedEvents(),
      {
        kind: 'model_change',
        id: 'm1',
        timestamp: 5,
        provider: 'deepseek',
        modelId: 'deepseek-chat',
      },
    ];
    const context = buildSessionContext(events);
    expect(context.messages).toHaveLength(2);
    expect(context.model).toEqual({ provider: 'deepseek', modelId: 'deepseek-chat' });
  });

  it('上下文消息参与回放，重开后的内核历史与日志一致', () => {
    const contextMessage: AgentMessage = {
      role: 'context',
      name: 'resource-binding',
      content: '绑定了资料',
      timestamp: 2,
    };
    const events: SessionLogEntry[] = [
      messageEvent('u1', userMessage, 1, { kind: 'user' }),
      messageEvent('ctx1', contextMessage, 2, { kind: 'context' }),
      messageEvent('a1', assistantMessage, 3),
    ];
    expect(buildSessionProjection(events).messages).toEqual([
      userMessage,
      contextMessage,
      assistantMessage,
    ]);
  });

  it('取最后一条压缩标记', () => {
    expect(getLatestCompaction(compactedEvents())?.id).toBe('c1');
  });

  it('压缩摘要使用压缩事件的时间戳，且不带任何外壳', () => {
    const projection = buildSessionProjection(compactedEvents());
    expect(projection.messages[0]).toEqual({
      role: 'user',
      content: '摘要',
      timestamp: 4,
    });
  });
});
