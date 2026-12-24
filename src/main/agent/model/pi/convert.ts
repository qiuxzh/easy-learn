import type {
  Api as PiApi,
  AssistantMessage as PiAssistantMessage,
  AssistantMessageEvent as PiAssistantMessageEvent,
  Context as PiContext,
  ImageContent as PiImageContent,
  JsonObject as PiJsonObject,
  Message as PiMessage,
  Model as PiModel,
  SimpleStreamOptions as PiSimpleStreamOptions,
  TextContent as PiTextContent,
  ThinkingContent as PiThinkingContent,
  Tool as PiTool,
  ToolCall as PiToolCall,
  ToolResultMessage as PiToolResultMessage,
  Usage as PiUsage,
  UserMessage as PiUserMessage,
} from '@earendil-works/pi-ai';
import type {
  AssistantMessage,
  AssistantMessageEvent,
  ImageContent,
  Message,
  TextContent,
  ThinkingContent,
  ToolCall,
  Usage,
} from '@shared/types/chat';
import type { Context, Model, StreamOptions, Tool } from '../types';

const ZERO_COST = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };

const DEFAULT_THINKING_LEVEL_MAP = {
  off: 'none',
  medium: 'medium',
  max: 'max',
} as const;

/**
 * 把应用模型转换成 pi-ai 模型。
 *
 * 成本不参与应用功能，统一填零；思考级别先使用应用适配器的兜底值，再由模型配置覆盖。
 */
export function toPiModel(model: Model<any>): PiModel<PiApi> {
  return {
    id: model.id,
    name: model.name,
    api: model.api,
    provider: model.provider,
    baseUrl: model.baseUrl,
    reasoning: model.reasoning,
    thinkingLevelMap: { ...DEFAULT_THINKING_LEVEL_MAP, ...model.thinkingLevelMap },
    input: [...model.input],
    cost: { ...ZERO_COST },
    contextWindow: model.contextWindow,
    maxTokens: model.maxTokens,
  };
}

/**
 * 把应用的请求选项转换成 pi-ai 简单流接口的参数。
 *
 * 应用用 `off` 表示明确不思考，pi-ai 的该接口用省略 `reasoning` 表达这一档。
 */
export function toPiStreamOptions(options: StreamOptions | undefined): PiSimpleStreamOptions {
  const result: PiSimpleStreamOptions = {};
  if (options?.maxTokens !== undefined) result.maxTokens = options.maxTokens;
  if (options?.temperature !== undefined) result.temperature = options.temperature;
  if (options?.toolChoice !== undefined) result.toolChoice = options.toolChoice;
  if (options?.reasoning && options.reasoning !== 'off') result.reasoning = options.reasoning;
  if (options?.metadata !== undefined) result.metadata = options.metadata;
  if (options?.signal !== undefined) result.signal = options.signal;
  return result;
}

/** 把应用图片读成 pi-ai 的内联图片；未在投影阶段补齐的图片直接报请求错误。 */
function toPiImage(block: ImageContent): PiImageContent {
  if (!block.mimeType) {
    throw new Error(`图片 ${block.attachmentId} 缺少 mimeType，未能从附件表读取`);
  }
  if (!block.data) {
    throw new Error(`图片 ${block.attachmentId} 尚未读取为 base64`);
  }
  return { type: 'image', data: block.data, mimeType: block.mimeType };
}

function toPiText(block: TextContent): PiTextContent {
  return {
    type: 'text',
    text: block.text,
    ...(block.textSignature !== undefined && { textSignature: block.textSignature }),
  };
}

function toPiThinking(block: ThinkingContent): PiThinkingContent {
  return {
    type: 'thinking',
    thinking: block.thinking,
    ...(block.thinkingSignature !== undefined && { thinkingSignature: block.thinkingSignature }),
    ...(block.redacted !== undefined && { redacted: block.redacted }),
  };
}

function cloneArguments(args: PiJsonObject): Record<string, any> {
  return structuredClone(args);
}

function toPiToolCall(call: ToolCall): PiToolCall {
  return {
    type: 'toolCall',
    id: call.id,
    name: call.name,
    arguments: structuredClone(call.arguments),
    ...(call.thoughtSignature !== undefined && { thoughtSignature: call.thoughtSignature }),
    ...(call.namespace !== undefined && { namespace: call.namespace }),
  };
}

function toPiUserContent(
  content: string | (TextContent | ImageContent)[]
): PiUserMessage['content'] {
  if (typeof content === 'string') return content;
  return content.map(block => {
    if (block.type === 'text') return toPiText(block);
    return toPiImage(block);
  });
}

function toPiAssistantContent(content: AssistantMessage['content']): PiAssistantMessage['content'] {
  return content.map(block => {
    if (block.type === 'text') return toPiText(block);
    if (block.type === 'thinking') return toPiThinking(block);
    return toPiToolCall(block);
  });
}

function toPiUsage(usage: Usage | undefined): PiUsage {
  return {
    input: usage?.input ?? 0,
    output: usage?.output ?? 0,
    cacheRead: usage?.cacheRead ?? 0,
    cacheWrite: 0,
    ...(usage?.reasoning !== undefined && { reasoning: usage.reasoning }),
    totalTokens: usage?.totalTokens ?? 0,
    cost: { ...ZERO_COST, total: 0 },
  };
}

function toPiAssistantMessage(message: AssistantMessage): PiAssistantMessage | undefined {
  if (message.content.length === 0) return undefined;
  return {
    role: 'assistant',
    content: toPiAssistantContent(message.content),
    api: message.api,
    provider: message.provider,
    model: message.model,
    usage: toPiUsage(message.usage),
    stopReason: message.stopReason,
    ...(message.errorMessage !== undefined && { errorMessage: message.errorMessage }),
    ...(message.rawStopReason !== undefined && { rawStopReason: message.rawStopReason }),
    ...(message.endTurn !== undefined && { endTurn: message.endTurn }),
    timestamp: message.timestamp,
  };
}

function toPiToolResult(message: Extract<Message, { role: 'toolResult' }>): PiToolResultMessage {
  return {
    role: 'toolResult',
    toolCallId: message.toolCallId,
    toolName: message.toolName,
    content: message.content.map(block => {
      if (block.type === 'text') return toPiText(block);
      return toPiImage(block);
    }),
    isError: message.isError,
    timestamp: message.timestamp,
  };
}

/**
 * 把一条应用消息投影成 pi-ai 输入消息。
 *
 * 界面引用、工具执行详情和仅用于展示的字段不进入模型请求；空助手消息没有输入语义，直接丢弃。
 */
function toPiMessage(message: Message): PiMessage | undefined {
  if (message.role === 'user') {
    return {
      role: 'user',
      content: toPiUserContent(message.content),
      timestamp: message.timestamp,
    };
  }
  if (message.role === 'assistant') return toPiAssistantMessage(message);
  return toPiToolResult(message);
}

function toPiTool(tool: Tool): PiTool {
  return {
    name: tool.name,
    description: tool.description,
    parameters: Object.fromEntries(Object.entries(tool.parameters)),
  };
}

/** 把应用上下文转换成 pi-ai 请求上下文，保持系统提示、上下文消息与工具声明的原有顺序。 */
export function toPiContext(context: Context): PiContext {
  const systemPrompt = context.systemPrompt?.trim();
  const tools = context.tools?.map(toPiTool);
  return {
    ...(systemPrompt && { systemPrompt }),
    messages: context.messages.flatMap(message => toPiMessage(message) ?? []),
    ...(tools?.length && { tools }),
  };
}

function toAppToolCall(call: PiToolCall): ToolCall {
  return {
    type: 'toolCall',
    id: call.id,
    name: call.name,
    arguments: cloneArguments(call.arguments),
    ...(call.thoughtSignature !== undefined && { thoughtSignature: call.thoughtSignature }),
    ...(call.namespace !== undefined && { namespace: call.namespace }),
  };
}

function toAppAssistantBlock(
  block: PiAssistantMessage['content'][number]
): TextContent | ThinkingContent | ToolCall {
  if (block.type === 'text') {
    return {
      type: 'text',
      text: block.text,
      ...(block.textSignature !== undefined && { textSignature: block.textSignature }),
    };
  }
  if (block.type === 'thinking') {
    return {
      type: 'thinking',
      thinking: block.thinking,
      ...(block.thinkingSignature !== undefined && {
        thinkingSignature: block.thinkingSignature,
      }),
      ...(block.redacted !== undefined && { redacted: block.redacted }),
    };
  }
  if (block.type === 'toolCall') return toAppToolCall(block);
  throw new Error(`不支持的模型内容块类型: ${(block as { type?: unknown }).type}`);
}

function toAppUsage(usage: PiUsage): Usage {
  return {
    input: usage.input,
    output: usage.output,
    cacheRead: usage.cacheRead,
    ...(usage.reasoning !== undefined && { reasoning: usage.reasoning }),
    totalTokens: usage.totalTokens,
  };
}

/** 把 pi-ai 的助手消息转换成应用消息，去掉应用没有使用的成本和诊断字段，并对内容做独立复制。 */
export function toAppAssistantMessage(message: PiAssistantMessage): AssistantMessage {
  return {
    role: 'assistant',
    content: message.content.map(toAppAssistantBlock),
    api: message.api,
    provider: message.provider,
    model: message.model,
    usage: toAppUsage(message.usage),
    stopReason: message.stopReason,
    ...(message.errorMessage !== undefined && { errorMessage: message.errorMessage }),
    ...(message.rawStopReason !== undefined && { rawStopReason: message.rawStopReason }),
    ...(message.endTurn !== undefined && { endTurn: message.endTurn }),
    timestamp: message.timestamp,
  };
}

/** 把 pi-ai 的流事件转换成应用事件，同时复制其中的消息，避免消费方看到后续被改写的 partial。 */
export function toAppAssistantMessageEvent(event: PiAssistantMessageEvent): AssistantMessageEvent {
  switch (event.type) {
    case 'start':
      return { type: 'start', partial: toAppAssistantMessage(event.partial) };
    case 'text_start':
      return {
        type: 'text_start',
        contentIndex: event.contentIndex,
        partial: toAppAssistantMessage(event.partial),
      };
    case 'text_delta':
      return {
        type: 'text_delta',
        contentIndex: event.contentIndex,
        delta: event.delta,
        partial: toAppAssistantMessage(event.partial),
      };
    case 'text_end':
      return {
        type: 'text_end',
        contentIndex: event.contentIndex,
        content: event.content,
        partial: toAppAssistantMessage(event.partial),
      };
    case 'thinking_start':
      return {
        type: 'thinking_start',
        contentIndex: event.contentIndex,
        partial: toAppAssistantMessage(event.partial),
      };
    case 'thinking_delta':
      return {
        type: 'thinking_delta',
        contentIndex: event.contentIndex,
        delta: event.delta,
        partial: toAppAssistantMessage(event.partial),
      };
    case 'thinking_end':
      return {
        type: 'thinking_end',
        contentIndex: event.contentIndex,
        content: event.content,
        partial: toAppAssistantMessage(event.partial),
      };
    case 'toolcall_start':
      return {
        type: 'toolcall_start',
        contentIndex: event.contentIndex,
        partial: toAppAssistantMessage(event.partial),
      };
    case 'toolcall_delta':
      return {
        type: 'toolcall_delta',
        contentIndex: event.contentIndex,
        delta: event.delta,
        partial: toAppAssistantMessage(event.partial),
      };
    case 'toolcall_end':
      return {
        type: 'toolcall_end',
        contentIndex: event.contentIndex,
        toolCall: toAppToolCall(event.toolCall),
        partial: toAppAssistantMessage(event.partial),
      };
    case 'done':
      return {
        type: 'done',
        reason: event.reason,
        message: toAppAssistantMessage(event.message),
      };
    case 'error':
      return {
        type: 'error',
        reason: event.reason,
        error: toAppAssistantMessage(event.error),
      };
  }
}
