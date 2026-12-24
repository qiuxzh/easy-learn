import type { ThinkingLevel } from '@shared/types/chat';
import type { AgentState } from '../core/agent';
import { Agent } from '../core/agent';
import type { StreamFn } from '../model/stream-fn';
import type { ModelRuntime } from '../model/model-runtime';
import type { Model } from '../model/types';
import type { AgentDefinition } from './agent-definition';
import { SessionRuntime } from './session-runtime';
import { createConvertToLlm } from './util/convert-to-llm';
import type { SessionPersistence } from './session-persistence';
import { buildSessionProjection } from './util/session-projection';

/** Agent 初始状态中由会话决定的字段。 */
type AgentInitialState = Partial<
  Omit<AgentState, 'pendingToolCalls' | 'isStreaming' | 'streamingMessage' | 'errorMessage'>
>;

/** 组装一次会话所需的输入。除品类与会话日志外都有默认行为。 */
export interface CreateSessionRuntimeOptions {
  /** 品类定义，决定系统提示与工具集。 */
  definition: AgentDefinition;
  /** 该运行时对应的分支 id。 */
  branchId: string;
  /** 分支日志的持久化入口。 */
  persistence: SessionPersistence;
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
  const { definition, modelRuntime, branchId, persistence } = options;
  // 投影不含压缩摘要；摘要由 SessionRuntime 在请求期注入
  const projection = buildSessionProjection(persistence.load(branchId).entries);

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

  let agent: Agent;
  // 模型可在会话存续期间切换，图片投影按请求实际使用的模型判断
  const convertToLlm = createConvertToLlm({
    supportsImage: () => agent.state.model.input.includes('image'),
    readAttachment: options.readAttachment,
  });

  agent = new Agent({
    initialState,
    streamFn: options.streamFn ?? modelRuntime.createStreamFn(),
    convertToLlm,
  });

  return new SessionRuntime({ agent, branchId, persistence });
}
