import { describe, expect, it } from 'vitest';
import type { UIPart } from '@/types/chat-view';
import { splitAssistantParts } from '../chat-view-util';

const text = (value: string): UIPart => ({ type: 'text', text: value });
const reasoning = (value: string): UIPart => ({ type: 'reasoning', text: value });
const toolCall = (id: string): UIPart => ({
  type: 'tool-call',
  toolCallId: id,
  toolName: 'read',
  input: '{}',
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
