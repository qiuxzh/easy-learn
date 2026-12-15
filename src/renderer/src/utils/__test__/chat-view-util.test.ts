import { describe, expect, it } from 'vitest';
import type { ChatTrace, UIMessageAssistant, UIPart } from '@/types/chat-view';
import { forkRunIdOfTrace, latestForkRunId, splitAssistantParts } from '../chat-view-util';

const text = (value: string): UIPart => ({ type: 'text', text: value });
const reasoning = (value: string): UIPart => ({ type: 'reasoning', text: value });
const toolCall = (id: string): UIPart => ({
  type: 'tool-call',
  toolCallId: id,
  toolName: 'read',
  input: '{}',
});

function assistant(id: string, status: UIMessageAssistant['status'] = 'done'): UIMessageAssistant {
  return {
    id,
    kind: 'assistant',
    timestamp: 0,
    parts: [text('回答')],
    status,
  };
}

function trace(overrides: Partial<ChatTrace>): ChatTrace {
  return {
    id: 'run-1',
    items: [],
    status: 'completed',
    ...overrides,
  };
}

describe('forkRunIdOfTrace', () => {
  it('运行中的 trace 不可分叉，即使已经有完成的助手消息', () => {
    const running = trace({
      status: 'running',
      items: [assistant('assistant-1')],
    });

    expect(forkRunIdOfTrace(running)).toBeUndefined();
  });

  it('空 run 使用 trace 的 run id 作为分支点', () => {
    const empty = trace({
      status: 'completed',
      forkEventId: 'run-end-1',
    });

    expect(forkRunIdOfTrace(empty)).toBe('run-1');
  });

  it('中止 / 失败 run 也使用 trace 的 run id', () => {
    expect(
      forkRunIdOfTrace(
        trace({ id: 'run-aborted', status: 'aborted', forkEventId: 'run-end-aborted' })
      )
    ).toBe('run-aborted');
    expect(
      forkRunIdOfTrace(trace({ id: 'run-error', status: 'error', forkEventId: 'run-end-error' }))
    ).toBe('run-error');
  });

  it('旧日志没有 run_end 时不可 fork', () => {
    const legacy = trace({
      status: 'completed',
      items: [assistant('assistant-1'), assistant('assistant-2')],
    });

    expect(forkRunIdOfTrace(legacy)).toBeUndefined();
  });
});

describe('latestForkRunId', () => {
  it('从后往前取最新一个可 fork 的 run', () => {
    const traces = [
      trace({ id: 'run-1', forkEventId: 'end-1' }),
      trace({ id: 'run-2', status: 'running', forkEventId: 'end-2' }),
      trace({ id: 'run-3' }),
    ];

    expect(latestForkRunId(traces)).toBe('run-1');
  });

  it('没有可 fork 的 run 时返回 undefined', () => {
    expect(latestForkRunId([])).toBeUndefined();
    expect(latestForkRunId([trace({ id: 'run-1' })])).toBeUndefined();
  });
});

describe('splitAssistantParts', () => {
  it('把思考放进过程，正文留作回答', () => {
    const result = splitAssistantParts([reasoning('先想一下'), text('答案是 2')]);

    expect(result.processParts).toEqual([reasoning('先想一下')]);
    expect(result.answerParts).toEqual([text('答案是 2')]);
  });

  it('把工具调用和调用前的过渡文本放进过程', () => {
    const parts = [text('先查一下'), toolCall('call-1'), text('查到了')];

    const result = splitAssistantParts(parts);

    expect(result.processParts).toEqual([text('先查一下'), toolCall('call-1')]);
    expect(result.answerParts).toEqual([text('查到了')]);
  });

  it('只有思考、没有收尾正文时整条消息都属于过程', () => {
    const parts = [reasoning('先查一下'), toolCall('call-1')];

    const result = splitAssistantParts(parts);

    expect(result.processParts).toEqual(parts);
    expect(result.answerParts).toEqual([]);
  });

  it('纯文本消息整条都是回答', () => {
    const parts = [text('直接回答')];

    const result = splitAssistantParts(parts);

    expect(result.processParts).toEqual([]);
    expect(result.answerParts).toEqual(parts);
  });

  it('最后一个非 text part 之后的所有 text 都算回答', () => {
    const parts = [
      reasoning('思考'),
      text('过渡'),
      reasoning('再想'),
      text('第一段'),
      text('第二段'),
    ];

    const result = splitAssistantParts(parts);

    expect(result.processParts).toEqual([reasoning('思考'), text('过渡'), reasoning('再想')]);
    expect(result.answerParts).toEqual([text('第一段'), text('第二段')]);
  });
});
