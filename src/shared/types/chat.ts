/**
 * 内核与渲染层共享的核心类型：模型标识、消息内容、Agent 运行期事件。
 *
 * 会话日志事件、压缩结果与会话对外事件属于持久化/会话层契约，放在
 * `@shared/types/chat/session`。工具定义、模型装配、上下文装载等纯内核类型仍留在主进程。
 */

import type { ContextMessage } from '@shared/types/chat/context';

/** 内置的模型 API 种类。 */
export type KnownApi =
  | 'openai-completions'
  | 'mistral-conversations'
  | 'openai-responses'
  | 'azure-openai-responses'
  | 'openai-codex-responses'
  | 'anthropic-messages'
  | 'bedrock-converse-stream'
  | 'google-generative-ai'
  | 'google-vertex'
  | 'pi-messages';

/** 内置的模型服务商。 */
export type KnownProvider =
  | 'amazon-bedrock'
  | 'ant-ling'
  | 'anthropic'
  | 'google'
  | 'google-vertex'
  | 'openai'
  | 'azure-openai-responses'
  | 'openai-codex'
  | 'radius'
  | 'nvidia'
  | 'deepseek'
  | 'github-copilot'
  | 'xai'
  | 'groq'
  | 'cerebras'
  | 'openrouter'
  | 'vercel-ai-gateway'
  | 'zai'
  | 'zai-coding-cn'
  | 'mistral'
  | 'minimax'
  | 'minimax-cn'
  | 'moonshotai'
  | 'moonshotai-cn'
  | 'huggingface'
  | 'fireworks'
  | 'together'
  | 'baseten'
  | 'opencode'
  | 'opencode-go'
  | 'kimi-coding'
  | 'cloudflare-workers-ai'
  | 'cloudflare-ai-gateway'
  | 'qwen-token-plan'
  | 'qwen-token-plan-cn'
  | 'qwen-token-plan-individual'
  | 'xiaomi'
  | 'xiaomi-token-plan-cn'
  | 'xiaomi-token-plan-ams'
  | 'xiaomi-token-plan-sgp';

export type ProviderId = KnownProvider | string;

export type Api = KnownApi | (string & {});

export interface TextContent {
  type: 'text';
  text: string;
  textSignature?: string; // e.g., for OpenAI responses, message metadata (legacy id string or TextSignatureV1 JSON)
}

export interface ThinkingContent {
  type: 'thinking';
  thinking: string;
  thinkingSignature?: string; // Provider-specific opaque or serialized reasoning replay data
  /** When true, the thinking content was redacted by safety filters. The opaque
   *  encrypted payload is stored in `thinkingSignature` so it can be passed back
   *  to the API for multi-turn continuity. */
  redacted?: boolean;
}

export interface ImageContent {
  type: 'image';
  /** 附件 id，对应 attachment 表主键 */
  attachmentId: string;
  /** MIME 类型；日志不保存，发往模型前由读取环节查附件表补齐 */
  mimeType?: string;
  /** base64 数据；仅在发往模型前按需填入，不进入会话日志 */
  data?: string;
}

export interface ToolCall {
  type: 'toolCall';
  id: string;
  name: string;
  arguments: Record<string, any>;
  thoughtSignature?: string; // Google-specific: opaque signature for reusing thought context
  /** OpenAI Responses namespace for calls to dynamically loaded or namespaced tools. */
  namespace?: string;
}

export interface Usage {
  input: number;
  output: number;
  cacheRead?: number;
  /**
   * Reasoning/thinking tokens, when the provider reports them. This is a subset of
   * `output`: `output` already includes these tokens. Set to a number (possibly 0) by
   * providers that expose a reasoning breakdown; left undefined by providers that don't.
   */
  reasoning?: number;
  totalTokens: number;
}

/**
 * turn 结束的原因。前三条是 调用大模型本身可能会返回的
 * - "stop" : 正常结束，没请求工具
 * - "length" : 模型输出还没写完，就撞上了 maxTokens/上下文上限被掐断，消息不完整
 * - "toolUse" : 模型这一轮生成到一半停下，是因为它想调工具（输出里带 toolCall）
 * - "error" : provider 请求失败（网络、鉴权、超时、厂商报错等）。
 * - "aborted" : 请求被用户手动终止
 * - "deferred" : 模型这一轮并不是"完成"，而是"我挂起了，以后用这个句柄再取结果"。
 * - "pending" : 表示"还在流式生成，最终 reason 未知"
 */
export type StopReason =
  | 'pending'
  | 'stop'
  | 'length'
  | 'toolUse'
  | 'error'
  | 'aborted'
  | 'deferred';

/** 消息挂载的外部引用。 */
export interface MessageRef {
  id: string;
  name: string;
  kind: 'file' | 'folder';
}

export interface UserMessage {
  role: 'user';
  content: string | (TextContent | ImageContent)[];
  timestamp: number; // Unix timestamp in milliseconds
  /**
   * 这条消息挂载的外部引用。
   *
   * 内核不读取也不解释，只在发往模型前剥离；界面据此在气泡旁渲染。
   */
  refs?: MessageRef[];
}

export interface AssistantMessage {
  role: 'assistant';
  content: (TextContent | ThinkingContent | ToolCall)[];
  api: Api;
  provider: ProviderId;
  model: string;
  /** 本次请求的 token 用量。请求未结束或 provider 未上报时为 undefined。 */
  usage?: Usage;
  stopReason: StopReason;
  errorMessage?: string;
  rawStopReason?: string;
  /**
   * Provider indication of whether the model explicitly ended its turn.
   * Preserved for debugging and does not currently affect agent control flow.
   */
  endTurn?: boolean;
  timestamp: number; // Unix timestamp in milliseconds
}

export interface ToolResultMessage<TDetails = unknown> {
  role: 'toolResult';
  toolCallId: string;
  toolName: string;
  content: (TextContent | ImageContent)[]; // Supports text and images
  details?: TDetails;
  /**
   * Names from `Context.tools` that became available after this result.
   * Providers with native deferred tool loading use this as the load point;
   * other providers ignore it and use `Context.tools` normally.
   */
  addedToolNames?: string[];
  isError: boolean;
  timestamp: number; // Unix timestamp in milliseconds
}

export type Message = UserMessage | AssistantMessage | ToolResultMessage;

/**
 * Event protocol for AssistantMessageEventStream.
 *
 * Streams should emit `start` before partial updates, then terminate with either:
 * - `done` carrying the final successful AssistantMessage, or
 * - `error` carrying the final AssistantMessage with stopReason "error" or "aborted"
 *   and errorMessage.
 * partial 表示是一个可能未完成的AssistantMessage
 * contentIndex 是内容块的下标，让消费方在同一条 assistant 消息的多个（且可能同类型的）块中精确定位"当前这个 delta 属于哪一块"
 */
export type AssistantMessageEvent =
  | { type: 'start'; partial: AssistantMessage }
  | { type: 'text_start'; contentIndex: number; partial: AssistantMessage }
  | { type: 'text_delta'; contentIndex: number; delta: string; partial: AssistantMessage }
  | { type: 'text_end'; contentIndex: number; content: string; partial: AssistantMessage }
  | { type: 'thinking_start'; contentIndex: number; partial: AssistantMessage }
  | { type: 'thinking_delta'; contentIndex: number; delta: string; partial: AssistantMessage }
  | { type: 'thinking_end'; contentIndex: number; content: string; partial: AssistantMessage }
  | { type: 'toolcall_start'; contentIndex: number; partial: AssistantMessage }
  | { type: 'toolcall_delta'; contentIndex: number; delta: string; partial: AssistantMessage }
  | { type: 'toolcall_end'; contentIndex: number; toolCall: ToolCall; partial: AssistantMessage }
  | {
      type: 'done';
      reason: Extract<StopReason, 'stop' | 'length' | 'toolUse' | 'deferred'>;
      message: AssistantMessage;
    }
  | { type: 'error'; reason: Extract<StopReason, 'aborted' | 'error'>; error: AssistantMessage };

/**
 * AgentMessage：LLM 消息与调用方注入的上下文消息的联合。
 *
 * `Message` 保持 provider 层协议不变；上下文消息在 `convertToLlm` 里投影成 user 消息。
 */
export type AgentMessage = Message | ContextMessage;

/** 由助手消息发出的单个工具调用内容块。 */
export type AgentToolCall = Extract<AssistantMessage['content'][number], { type: 'toolCall' }>;

/**
 * Agent 为 UI 更新发出的事件。
 *
 * `agent_end` 是某次运行发出的最后一个事件，但被 await 的 `Agent.subscribe()`
 * 针对该事件的监听器仍属于该次运行结算的一部分。只有这些监听器结束后
 * Agent 才会变为空闲。
 */
export type AgentEvent =
  // Agent 生命周期
  | { type: 'agent_start' }
  | { type: 'agent_end'; messages: AgentMessage[] }
  // Turn 生命周期 - 一个 turn 指一次助手响应 + 任何工具调用/结果
  | { type: 'turn_start' }
  | { type: 'turn_end'; message: AgentMessage; toolResults: ToolResultMessage[] }
  // 消息生命周期 - 为用户、助手和工具结果消息发出
  | { type: 'message_start'; message: AgentMessage }
  // 仅在流式响应期间为助手消息发出
  | { type: 'message_update'; message: AgentMessage; assistantMessageEvent: AssistantMessageEvent }
  | { type: 'message_end'; message: AgentMessage }
  // 工具执行生命周期
  | { type: 'tool_execution_start'; toolCallId: string; toolName: string; args: any }
  // tool_execution_update
  | {
      type: 'tool_execution_end';
      toolCallId: string;
      toolName: string;
      /** 工具执行结果，形状由各工具决定；消费方需自行收窄后再读。 */
      result: unknown;
      isError: boolean;
    };

/** 思考级别。 */
export type ThinkingLevel = 'off' | 'medium' | 'max';
// export type ThinkingLevel = "off"  | "low" | "medium" | "high" | "xhigh" | "max";
