import type { ThinkingLevel } from '@shared/types/chat';
import type { AgentState } from '../core/agent';
import { Agent } from '../core/agent';
import type { StreamFn } from '../model/stream-fn';
import type { ModelRuntime } from '../model/model-runtime';
import type { Model } from '../model/types';
import type { AgentDefinition } from './agent-definition';
import { SessionRuntime } from './session-runtime';
import { createConvertToLlm } from './util/convert-to-llm';
import type { SessionManager } from './session-manager';

/** Agent 初始状态中由会话决定的字段。 */
type AgentInitialState = Partial<
  Omit<AgentState, 'pendingToolCalls' | 'isStreaming' | 'streamingMessage' | 'errorMessage'>
>;

/** 组装一次会话所需的输入。除品类与会话日志外都有默认行为。 */
export interface CreateSessionRuntimeOptions {
  /** 品类定义，决定系统提示与工具集。 */
  definition: AgentDefinition;
  /** 已建好的会话日志视图，由调用方按自己的仓储装配。 */
  sessionManager: SessionManager;
  /** 模型配置运行时，提供模型查询与流式实现。 */
  modelRuntime: ModelRuntime;
  /** 指定模型；省略时按"日志记录 → 配置默认"取。 */
  model?: Model<any>;
  /** 指定思考级别；省略时交给内核的默认值，不从日志回放。 */
  thinkingLevel?: ThinkingLevel;
  /** 覆盖流式实现，仅供测试使用。 */
  streamFn?: StreamFn;
  /** 按附件 id 读图片字节；省略时图片降级为占位文本。 */
  readAttachment?: (attachmentId: string) => { data: string; mimeType: string } | undefined;
}

/**
 * 组装会话：把品类定义、模型配置与会话日志合成一个可运行的 SessionRuntime。
 * 新建与重建是同一条路径——日志为空即新建，有日志则按日志回放上下文与运行期设置。
 */
export function createSessionRuntime(options: CreateSessionRuntimeOptions): SessionRuntime {
  const { definition, modelRuntime, sessionManager } = options;
  // 投影不含压缩摘要；摘要由 SessionRuntime 在请求期注入
  const projection = sessionManager.buildProjection();

  // 模型优先级：显式指定 → 日志中最近变更 → 配置默认模型
  const model =
    options.model ??
    (projection.model
      ? modelRuntime.getModel(projection.model.provider, projection.model.modelId)
      : undefined) ??
    modelRuntime.getDefaultModel();

  // 思考级别不从日志回放，只接受调用方显式指定；省略时用内核默认值
  const thinkingLevel = options.thinkingLevel;

  const initialState: AgentInitialState = {
    messages: projection.messages,
    systemPrompt: definition.systemPrompt,
    tools: definition.tools ?? [],
  };
  if (model) {
    initialState.model = model;
  }
  if (thinkingLevel !== undefined) {
    initialState.thinkingLevel = thinkingLevel;
  }

  const agent = new Agent({
    initialState,
    streamFn: options.streamFn ?? modelRuntime.createStreamFn(),
    // 上下文消息投影成 user 消息；图片以落盘路径入上下文，发往模型前在这里读成 base64，模型不支持时降级为占位文本
    convertToLlm: createConvertToLlm({
      supportsImage: model?.input.includes('image') ?? false,
      readAttachment: options.readAttachment,
    }),
  });

  return new SessionRuntime({ agent, sessionManager });
}
