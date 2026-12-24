import { describe, expect, it } from 'vitest';
import { Type } from 'typebox';
import type {
  AssistantMessageEvent as PiAssistantMessageEvent,
  AssistantMessage as PiAssistantMessage,
  ToolCall as PiToolCall,
  Usage as PiUsage,
} from '@earendil-works/pi-ai';
import type {
  Api,
  AssistantMessage,
  ToolResultMessage,
  Usage,
  UserMessage,
} from '@shared/types/chat';
import type { Context, Model } from '../../types';
import {
  toAppAssistantMessage,
  toAppAssistantMessageEvent,
  toPiContext,
  toPiModel,
  toPiStreamOptions,
} from '../convert';

const usage: Usage = { input: 3, output: 2, cacheRead: 1, totalTokens: 6 };

const model: Model<Api> = {
  id: 'mock-model',
  name: 'Mock Model',
  api: 'openai-completions',
  provider: 'mock',
  baseUrl: 'http://127.0.0.1/v1',
  reasoning: false,
  input: ['text'],
  contextWindow: 128000,
  maxTokens: 8192,
};

function image(
  attachmentId: string,
  data?: string
): {
  type: 'image';
  attachmentId: string;
  data?: string;
  mimeType?: string;
} {
  return {
    type: 'image',
    attachmentId,
    ...(data !== undefined && { data }),
    mimeType: 'image/png',
  };
}

function piUsage(): PiUsage {
  return {
    input: 10,
    output: 5,
    cacheRead: 3,
    cacheWrite: 2,
    reasoning: 2,
    totalTokens: 20,
    cost: { input: 0.1, output: 0.2, cacheRead: 0, cacheWrite: 0, total: 0.3 },
  };
}

function piPartial(text: string): PiAssistantMessage {
  return {
    role: 'assistant',
    content: [{ type: 'text', text }],
    api: 'openai-completions',
    provider: 'mock',
    model: 'mock-model',
    usage: piUsage(),
    stopReason: 'pending',
    timestamp: 1,
  };
}

describe('toPiModel', () => {
  it('补齐零成本和思考级别兜底值，并允许模型配置覆盖', () => {
    expect(toPiModel(model)).toMatchObject({
      id: 'mock-model',
      api: 'openai-completions',
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      thinkingLevelMap: { off: 'none', medium: 'medium', max: 'max' },
    });

    expect(
      toPiModel({
        ...model,
        reasoning: true,
        thinkingLevelMap: { off: 'disabled', medium: 'low', max: 'high' },
      }).thinkingLevelMap
    ).toEqual({ off: 'disabled', medium: 'low', max: 'high' });
  });
});

describe('toPiStreamOptions', () => {
  it('off 用省略 reasoning 表示，其余支持字段原样传入', () => {
    const signal = new AbortController().signal;
    const off = toPiStreamOptions({
      maxTokens: 100,
      temperature: 0.3,
      toolChoice: 'none',
      reasoning: 'off',
      metadata: { user: 'u1' },
      signal,
    });

    expect(off).toEqual({
      maxTokens: 100,
      temperature: 0.3,
      toolChoice: 'none',
      metadata: { user: 'u1' },
      signal,
    });
    expect('reasoning' in off).toBe(false);

    expect(toPiStreamOptions({ reasoning: 'max' })).toEqual({ reasoning: 'max' });
    expect(toPiStreamOptions(undefined)).toEqual({});
  });
});

describe('toPiContext', () => {
  it('投影消息、工具和图片，补齐助手 usage，去掉应用专用字段', () => {
    const user: UserMessage = {
      role: 'user',
      content: [
        { type: 'text', text: '图片是什么', textSignature: 'text-sig' },
        image('img-1', 'aGVsbG8='),
      ],
      timestamp: 1,
      refs: [{ id: 'ref-1', name: '资料', kind: 'file' }],
    };
    const assistant: AssistantMessage = {
      role: 'assistant',
      content: [
        { type: 'thinking', thinking: '需要查资料', thinkingSignature: 'think-sig' },
        { type: 'text', text: '我来看看', textSignature: 'assistant-text-sig' },
        {
          type: 'toolCall',
          id: 'call-1',
          name: 'search',
          arguments: { query: '图片' },
          thoughtSignature: 'call-sig',
          namespace: 'ns',
        },
      ],
      api: 'openai-completions',
      provider: 'mock',
      model: 'mock-model',
      usage,
      stopReason: 'toolUse',
      timestamp: 2,
    };
    const toolResult: ToolResultMessage = {
      role: 'toolResult',
      toolCallId: 'call-1',
      toolName: 'search',
      content: [{ type: 'text', text: '找到一条' }, image('img-2', 'd29ybGQ=')],
      details: { rows: [1] },
      isError: false,
      timestamp: 3,
    };
    const emptyAssistant: AssistantMessage = {
      ...assistant,
      content: [],
      stopReason: 'error',
      errorMessage: '请求失败',
      timestamp: 4,
    };
    const context: Context = {
      systemPrompt: '  你是助手  ',
      messages: [user, assistant, toolResult, emptyAssistant],
      tools: [
        {
          name: 'search',
          description: '搜索资料',
          parameters: Type.Object({ query: Type.String() }),
        },
      ],
    };

    const result = toPiContext(context);
    expect(result.systemPrompt).toBe('你是助手');
    expect(result.messages).toHaveLength(3);
    expect(result.messages[0]).toEqual({
      role: 'user',
      content: [
        { type: 'text', text: '图片是什么', textSignature: 'text-sig' },
        { type: 'image', data: 'aGVsbG8=', mimeType: 'image/png' },
      ],
      timestamp: 1,
    });
    expect(result.messages[0]).not.toHaveProperty('refs');

    const piAssistant = result.messages[1] as PiAssistantMessage;
    expect(piAssistant.usage).toEqual({
      input: 3,
      output: 2,
      cacheRead: 1,
      cacheWrite: 0,
      totalTokens: 6,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    });
    expect(piAssistant.content[0]).toMatchObject({
      type: 'thinking',
      thinkingSignature: 'think-sig',
    });
    expect(piAssistant.content[2]).toMatchObject({
      type: 'toolCall',
      thoughtSignature: 'call-sig',
      namespace: 'ns',
      arguments: { query: '图片' },
    });

    const piToolResult = result.messages[2];
    expect(piToolResult).toEqual({
      role: 'toolResult',
      toolCallId: 'call-1',
      toolName: 'search',
      content: [
        { type: 'text', text: '找到一条' },
        { type: 'image', data: 'd29ybGQ=', mimeType: 'image/png' },
      ],
      isError: false,
      timestamp: 3,
    });
    expect(piToolResult).not.toHaveProperty('details');
    expect(result.tools?.[0]).toMatchObject({ name: 'search', description: '搜索资料' });
    expect((result.tools?.[0]?.parameters as { type?: string }).type).toBe('object');
  });

  it('图片没有在投影阶段补齐数据时拒绝请求', () => {
    expect(() =>
      toPiContext({
        messages: [{ role: 'user', content: [image('missing-data')], timestamp: 1 }],
      })
    ).toThrow('尚未读取为 base64');
  });
});

describe('pi-ai 返回转换', () => {
  it('只保留应用使用的 usage 和内容字段，并复制工具参数', () => {
    const piToolCall: PiToolCall = {
      type: 'toolCall',
      id: 'call-1',
      name: 'search',
      arguments: { query: '图片' },
      thoughtSignature: 'call-sig',
      namespace: 'ns',
      argumentsError: 'ignored',
    };
    const piMessage: PiAssistantMessage = {
      role: 'assistant',
      content: [
        {
          type: 'thinking',
          thinking: '需要查资料',
          thinkingSignature: 'think-sig',
          redacted: true,
        },
        { type: 'text', text: '我来看看', textSignature: 'text-sig' },
        piToolCall,
      ],
      api: 'openai-completions',
      provider: 'mock',
      model: 'mock-model',
      responseId: 'ignored-response-id',
      usage: piUsage(),
      stopReason: 'toolUse',
      rawStopReason: 'tool_calls',
      endTurn: false,
      timestamp: 123,
    };

    const local = toAppAssistantMessage(piMessage);
    expect(local).toEqual({
      role: 'assistant',
      content: [
        {
          type: 'thinking',
          thinking: '需要查资料',
          thinkingSignature: 'think-sig',
          redacted: true,
        },
        { type: 'text', text: '我来看看', textSignature: 'text-sig' },
        {
          type: 'toolCall',
          id: 'call-1',
          name: 'search',
          arguments: { query: '图片' },
          thoughtSignature: 'call-sig',
          namespace: 'ns',
        },
      ],
      api: 'openai-completions',
      provider: 'mock',
      model: 'mock-model',
      usage: { input: 10, output: 5, cacheRead: 3, reasoning: 2, totalTokens: 20 },
      stopReason: 'toolUse',
      rawStopReason: 'tool_calls',
      endTurn: false,
      timestamp: 123,
    });
    expect(local).not.toHaveProperty('responseId');
    expect(local.content[2]).not.toHaveProperty('argumentsError');
    expect((local.content[2] as PiToolCall).arguments).not.toBe(piToolCall.arguments);
  });

  it('每个事件都复制 partial，后续改写 pi-ai 对象不改变已发出的事件', () => {
    const piMessage = piPartial('你好');
    const event: PiAssistantMessageEvent = {
      type: 'text_delta',
      contentIndex: 0,
      delta: '你好',
      partial: piMessage,
    };

    const localEvent = toAppAssistantMessageEvent(event);
    if (localEvent.type !== 'text_delta') throw new Error('事件类型转换错误');
    expect(localEvent.partial.content).toEqual([{ type: 'text', text: '你好' }]);

    piMessage.content = [{ type: 'text', text: '被改写' }];
    expect(localEvent.partial.content).toEqual([{ type: 'text', text: '你好' }]);
  });

  it('覆盖流式事件、done 和 error 的类型映射', () => {
    const partial = piPartial('文本');
    const toolCall = {
      type: 'toolCall',
      id: 'call-1',
      name: 'search',
      arguments: {},
    } satisfies PiToolCall;
    const events: PiAssistantMessageEvent[] = [
      { type: 'start', partial },
      { type: 'text_start', contentIndex: 0, partial },
      { type: 'text_delta', contentIndex: 0, delta: '文本', partial },
      { type: 'text_end', contentIndex: 0, content: '文本', partial },
      { type: 'thinking_start', contentIndex: 0, partial },
      { type: 'thinking_delta', contentIndex: 0, delta: '思考', partial },
      { type: 'thinking_end', contentIndex: 0, content: '思考', partial },
      { type: 'toolcall_start', contentIndex: 0, partial },
      { type: 'toolcall_delta', contentIndex: 0, delta: '{}', partial },
      { type: 'toolcall_end', contentIndex: 0, toolCall, partial },
      { type: 'done', reason: 'stop', message: { ...partial, stopReason: 'stop' } },
      {
        type: 'error',
        reason: 'aborted',
        error: { ...partial, stopReason: 'aborted', errorMessage: '已中止' },
      },
    ];

    expect(events.map(event => toAppAssistantMessageEvent(event).type)).toEqual(
      events.map(event => event.type)
    );
  });
});
