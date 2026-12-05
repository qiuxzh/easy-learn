import type { AgentEvent, AgentMessage, ImageContent, ThinkingLevel } from '@shared/types/chat';
import type {
  ChatAssistantMessageEvent,
  ChatFeedEvent,
  ChatTransientEvent,
  SessionLogEntry,
} from '@shared/types/chat/session';
import { randomUUID } from 'node:crypto';
import { Agent, createUserMessage } from '../core/agent';
import type { PreRunHook, PreTurnHook } from '../core/types';
import type { SessionPersistence } from './session-persistence';
import { buildSessionContext, buildSessionProjection } from './util/session-projection';
import {
  CompactionPreparation,
  CompactionResult,
  CompactionSettings,
  CompactionSummary,
  DEFAULT_COMPACTION_SETTINGS,
  compact,
  estimateContextTokens,
  prepareCompaction,
  shouldCompact,
} from '@main/agent/common-agent/compaction/compaction';
import { Model } from '@main/agent/model/types';

/**
 * 把内核的助手流事件裁成界面真正消费的字段。
 *
 * 内核事件每个 delta 都带完整 partial 消息；原样转给渲染层会让每秒上百个 token
 * 重复序列化、深拷贝整段回答。这里只保留内容增量、索引和工具调用。
 */
function toUiAssistantEvent(
  event: Extract<AgentEvent, { type: 'message_update' }>['assistantMessageEvent']
): ChatAssistantMessageEvent | undefined {
  switch (event.type) {
    case 'text_start':
      return { type: 'text_start', contentIndex: event.contentIndex };
    case 'text_delta':
      return { type: 'text_delta', contentIndex: event.contentIndex, delta: event.delta };
    case 'text_end':
      return { type: 'text_end', contentIndex: event.contentIndex, content: event.content };
    case 'thinking_start':
      return { type: 'thinking_start', contentIndex: event.contentIndex };
    case 'thinking_delta':
      return { type: 'thinking_delta', contentIndex: event.contentIndex, delta: event.delta };
    case 'thinking_end':
      return { type: 'thinking_end', contentIndex: event.contentIndex, content: event.content };
    case 'toolcall_end':
      return { type: 'toolcall_end', contentIndex: event.contentIndex, toolCall: event.toolCall };
    default:
      return undefined;
  }
}

/** 构造 SessionRuntime 所需的依赖与会话级配置。 */
interface SessionRuntimeOptions {
  /** 已经装配好的内核 Agent，由组装层（createSessionRuntime）产出。 */
  agent: Agent;
  /** 该运行时对应的分支 id。 */
  branchId: string;
  /** 分支日志的持久化入口。 */
  persistence: SessionPersistence;
}

/**
 * 会话级消息变换：会话创建时装一次，随会话存续。
 *
 * 形状就是内核钩子的形状——消息列表进、消息列表出；会话层只负责转交给内核。
 */
export interface SessionTransforms {
  /** 每个 run 一次：用户消息之后、第一次模型请求之前。 */
  run?: PreRunHook;
  /** 每次模型请求前，包含第 1 个 turn。 */
  turn?: PreTurnHook;
}

/**
 * 会话运行时：把装配好的内核 Agent 与持久化日志绑在一起。
 * 只负责跑——订阅事件、落库、prompt/abort、维护运行期设置；
 * 模型选择、系统提示与工具集由组装层（createSessionRuntime）决定。
 * 一个 branchId 同时只应存在一个实例，由外部池保证唯一。
 */
export class SessionRuntime {
  /** 内核 Agent，状态与消息记录从它读取。 */
  readonly agent: Agent;
  /** 该运行时对应的分支 id。 */
  readonly branchId: string;
  private readonly persistence: SessionPersistence;

  /** 事件订阅者，由池 / IPC 层注册。 */
  private readonly listeners = new Set<(event: ChatFeedEvent) => Promise<void> | void>();
  /** 会话级运行标志：prompt/agent_start 置位，agent_end 且监听器结算完成后清除。 */
  private _isAgentRunActive = false;
  private _unsubscribeAgent: undefined | (() => void);

  /** 当前运行；没有运行（含启动前压缩阶段）时为 undefined。 */
  private _run:
    | {
        runId: string;
        startedAt: number;
        turn: number;
        assistantEntryId?: string;
      }
    | undefined;
  /** 正在流式生成的那条消息的 id；message_end 落库时复用。 */
  private _streamingMessageId: string | undefined;
  /** 压缩被用户中断；用于避免中断后仍然启动本次运行。 */
  private _compactionAborted = false;

  private compactionAbortController: AbortController | undefined;

  constructor(options: SessionRuntimeOptions) {
    this.agent = options.agent;
    this.branchId = options.branchId;
    this.persistence = options.persistence;
    // 用箭头函数包一层：内核按普通函数调用监听器，方法引用会丢失 this
    this._unsubscribeAgent = this.agent.subscribe(event => this._handleAgentEvent(event));
    this._initNextTurnRefresh();
  }

  /**
   * 安装会话级消息变换。会话创建时调用一次，随会话存续。
   *
   * 变换由业务层提供，会话层只把它转交给内核；这里不理解变换的内容。
   */
  useTransforms(transforms: SessionTransforms): void {
    if (transforms.run) this.agent.preRun = transforms.run;
    if (transforms.turn) this.agent.preTurn = transforms.turn;
  }

  /**
   * 内核事件的唯一出口。
   * 各分支按事件类型划分，落库、运行标志、队列展示都在这里同步。
   */
  private async _handleAgentEvent(event: AgentEvent): Promise<void> {
    if (event.type === 'agent_start') {
      await this._ensureRun();
      this._isAgentRunActive = true;
      return;
    }

    if (event.type === 'agent_end') {
      // 运行结局以最后一条助手消息为准；没有助手消息时视作空 run 正常结束
      const lastAssistant = [...event.messages]
        .reverse()
        .find(message => message.role === 'assistant');
      if (lastAssistant?.role === 'assistant' && lastAssistant.stopReason === 'aborted') {
        await this._finishRun('aborted');
      } else if (lastAssistant?.role === 'assistant' && lastAssistant.stopReason === 'error') {
        await this._finishRun('error', lastAssistant.errorMessage);
      } else {
        await this._finishRun('completed');
      }
      return;
    }

    if (event.type === 'turn_start') {
      if (!this._run) return;
      this._run.turn += 1;
      await this._emitTransient({
        type: 'turn_start',
        runId: this._run.runId,
        turn: this._run.turn,
      });
      return;
    }

    if (event.type === 'turn_end') {
      if (!this._run) return;
      await this._emitTransient({
        type: 'turn_end',
        runId: this._run.runId,
        turn: this._run.turn,
        message: event.message,
        toolResults: event.toolResults,
      });
      return;
    }

    if (event.type === 'message_start') {
      this._streamingMessageId = randomUUID();
      const { message } = event;
      if (message.role === 'user' || message.role === 'assistant') {
        await this._emitTransient({
          type: 'message_start',
          messageId: this._streamingMessageId,
          message,
        });
      }
      return;
    }

    if (event.type === 'message_update') {
      // 助手消息的流式增量，不落库
      if (event.message.role !== 'assistant' || !this._streamingMessageId) return;
      const assistantMessageEvent = toUiAssistantEvent(event.assistantMessageEvent);
      if (!assistantMessageEvent) return;
      await this._emitTransient({
        type: 'message_update',
        messageId: this._streamingMessageId,
        assistantMessageEvent,
      });
      return;
    }

    if (event.type === 'message_end') {
      const { message } = event;
      if (
        message.role !== 'user' &&
        message.role !== 'assistant' &&
        message.role !== 'toolResult' &&
        message.role !== 'context'
      ) {
        return;
      }

      // 消息 id 在 message_start 生成，落库时直接复用，前端无需再替换节点
      const messageId = this._streamingMessageId ?? randomUUID();
      this._streamingMessageId = undefined;
      const entry = this.persistence.append(this.branchId, {
        kind: 'message',
        payload: message,
        id: messageId,
      });
      if (message.role === 'assistant' && this._run) {
        this._run.assistantEntryId = entry.id;
      }
      await this._emitLog(entry);
      return;
    }

    if (event.type === 'tool_execution_start') {
      await this._emitTransient({
        type: 'tool_start',
        toolCallId: event.toolCallId,
        toolName: event.toolName,
        args: event.args,
      });
      return;
    }

    if (event.type === 'tool_execution_end') {
      await this._emitTransient({
        type: 'tool_end',
        toolCallId: event.toolCallId,
        status: event.isError ? 'error' : 'success',
        endedAt: Date.now(),
      });
    }
  }

  /** 把事件依次交给订阅者，严格串行。 */
  private async _emit(feed: ChatFeedEvent): Promise<void> {
    for (const listener of this.listeners) {
      await listener(feed);
    }
  }

  /** 推送一条已落库的日志记录。 */
  private async _emitLog(entry: SessionLogEntry): Promise<void> {
    await this._emit({ channel: 'log', entry });
  }

  /** 推送一条只影响当前界面的过程事件。 */
  private async _emitTransient(event: ChatTransientEvent): Promise<void> {
    await this._emit({ channel: 'transient', event });
  }

  /** 确保当前运行存在，并发出 run_start。 */
  private async _ensureRun(): Promise<void> {
    if (this._run) return;
    this._run = {
      runId: randomUUID(),
      startedAt: Date.now(),
      turn: 0,
    };
    await this._emitTransient({
      type: 'run_start',
      runId: this._run.runId,
      startedAt: this._run.startedAt,
    });
  }

  /** 结束当前运行：落一条 run_end，然后清掉运行期状态。 */
  private async _finishRun(
    status: 'completed' | 'aborted' | 'error',
    errorMessage?: string
  ): Promise<void> {
    const run = this._run;
    this._run = undefined;
    this._streamingMessageId = undefined;
    this._isAgentRunActive = false;
    if (!run) return;

    const entry = this.persistence.append(this.branchId, {
      kind: 'run_end',
      payload: {
        runId: run.runId,
        status,
        startedAt: run.startedAt,
        endedAt: Date.now(),
        assistantEntryId: run.assistantEntryId,
        errorMessage,
      },
    });
    await this._emitLog(entry);
  }

  /** 解除对内核 Agent 的事件订阅。 */
  private _disconnectFromAgent(): void {
    this._unsubscribeAgent?.();
    this._unsubscribeAgent = undefined;
  }

  /** 订阅会话事件，返回取消订阅的函数。 */
  subscribe(listener: (feed: ChatFeedEvent) => Promise<void> | void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** 会话是否正在运行。 */
  get isStreaming(): boolean {
    return this._isAgentRunActive;
  }

  /** 会话是否空闲。 */
  get isIdle(): boolean {
    return !this._isAgentRunActive;
  }

  /** 当前对话记录。 */
  get messages(): AgentMessage[] {
    return this.agent.state.messages;
  }

  /**
   * 设置会话思考级别，自下一次运行起生效。
   * 创建会话时不落库；之后只有真正变化才追加 thinking_change。
   */
  setThinkingLevel(thinkingLevel: ThinkingLevel): void {
    if (this.agent.state.thinkingLevel === thinkingLevel) {
      return;
    }
    this.agent.setThinkingLevel(thinkingLevel);
    const entry = this.persistence.append(this.branchId, {
      kind: 'thinking_change',
      payload: { thinkingLevel },
    });
    void this._emitLog(entry);
  }

  /**
   * 设置会话模型，自下一次运行起生效。
   * 创建会话时不落库；之后只有真正变化才追加 model_change。
   */
  setModel(model: Model<any>): void {
    const current = this.agent.state.model;
    if (current.provider === model.provider && current.id === model.id) {
      return;
    }
    this.agent.setModel(model);
    const entry = this.persistence.append(this.branchId, {
      kind: 'model_change',
      payload: { provider: model.provider, modelId: model.id },
    });
    void this._emitLog(entry);
  }

  /**
   * 设置系统提示，自下一次运行起生效。
   * 同样不落日志：提示词按每次运行的上下文（如当前关联的资料）现算，调用方负责组装。
   */
  setSystemPrompt(systemPrompt: string): void {
    this.agent.setSystemPrompt(systemPrompt);
  }

  /**
   * 发起一次运行。
   * 运行中调用会抛错，避免内核并发运行。
   */
  async prompt(
    input: string | AgentMessage | AgentMessage[],
    images?: ImageContent[]
  ): Promise<void> {
    if (this._isAgentRunActive) {
      throw new Error('会话正在运行中，请等待完成');
    }

    this._isAgentRunActive = true;
    this._compactionAborted = false;
    try {
      await this._ensureRun();
      // run 开始前先检查一次：单轮 run（模型不调工具）没有 turn 间钩子，只能在这里兜住
      await this._compactIfNeeded(this.agent.state.messages);
      if (this._compactionAborted) {
        // 压缩被中断时 run 还没真正启动，补一条 run_end 再返回
        await this._finishRun('aborted');
        return;
      }
      // 上下文既可以随本次输入进来，也可以由业务层安装的变换在请求前加入
      await this.agent.prompt(
        typeof input === 'string'
          ? [createUserMessage(input, images)]
          : Array.isArray(input)
            ? input
            : [input]
      );
    } catch (error) {
      // agent_end 未触发时不会有收尾逻辑，这里补运行结局
      const errorMessage = error instanceof Error ? error.message : String(error);
      await this._finishRun(this._compactionAborted ? 'aborted' : 'error', errorMessage);
      throw error;
    }
  }

  /** 中断当前运行。 */
  async abort(): Promise<void> {
    this.compactionAbortController?.abort();
    this.agent.abort();
  }

  /** 等待当前运行结束；没有运行时立即返回。 */
  waitForIdle(): Promise<void> {
    return this.agent.waitForIdle();
  }

  /** 释放会话：中断运行、等待这一轮落库完成、解除事件订阅。可重复调用。 */
  async dispose(): Promise<void> {
    await this.abort();
    await this.agent.waitForIdle();
    this._disconnectFromAgent();
  }

  /**
   * 把压缩挂到内核的 turn 钩子上：每个 turn 结束、下一次请求之前检查一次。
   * 只有真的压缩了才返回新的 context——否则换一份等价快照没有意义。
   */
  private _initNextTurnRefresh(): void {
    this.agent.prepareNextTurn = async turn => {
      const compacted = await this._compactIfNeeded(turn.context.messages);
      // 压缩被中断时不能再起下一个 turn，交给内核按 aborted 收尾
      if (this._compactionAborted) {
        throw new Error('上下文压缩已中断');
      }
      if (!compacted) return undefined;
      return { context: { ...turn.context, messages: this.agent.state.messages.slice() } };
    };
  }

  /**
   * 上下文接近窗口上限时就压缩一次，返回是否真的压缩了。
   * 检查点有两处：run 开始前与每个 turn 之间（见调用处）。
   */
  private async _compactIfNeeded(messages: AgentMessage[]): Promise<boolean> {
    const model = this.model;
    if (!model || model.contextWindow <= 0) return false;

    const settings = DEFAULT_COMPACTION_SETTINGS;
    // 压缩摘要已经是 state.messages 的第一条，估算直接用它
    if (!shouldCompact(estimateContextTokens(messages).tokens, model.contextWindow, settings)) {
      return false;
    }
    return this._runCompaction('threshold', settings);
  }

  /**
   * 执行一次压缩：准备摘要窗口 → 独立 LLM 请求生成摘要 → 落库并替换上下文。
   * 失败只发事件、不抛错；被中断时标记本次运行不再启动。
   */
  private async _runCompaction(
    reason: 'manual' | 'threshold' | 'overflow',
    settings: CompactionSettings
  ): Promise<boolean> {
    const model = this.model;
    if (!model) return false;

    const entries = this.persistence.load(this.branchId).entries;
    const preparation = prepareCompaction([...entries], settings);
    // 没有可摘要的内容（日志为空 / 末尾已是压缩标记 / 保留区已覆盖全部），不表演一次空压缩
    if (!preparation) return false;

    // 摘要请求可能耗时较长，期间允许用户中断
    this.compactionAbortController = new AbortController();
    const signal = this.compactionAbortController.signal;
    await this._emitTransient({ type: 'compaction_start', reason });

    const emitAborted = async (): Promise<false> => {
      this._compactionAborted = true;
      await this._emitTransient({
        type: 'compaction_end',
        reason,
        aborted: true,
      });
      return false;
    };

    try {
      const summary = await compact({
        streamFn: this.agent.streamFunction,
        model,
        messages: preparation.messagesToSummarize,
        previousSummary: preparation.previousSummary,
        signal,
      });

      if (signal.aborted) return emitAborted();

      const tokensBefore = estimateContextTokens(buildSessionContext(entries).messages).tokens;
      await this._commitCompaction(preparation, summary, tokensBefore);
      // 成功时只落 compaction 记录，不再发同语义的 compaction_end
      return true;
    } catch (error) {
      // 中断会让摘要请求以 AbortError 结束；这是主动取消，不是压缩失败
      if (signal.aborted) return emitAborted();

      const errorMessage = error instanceof Error ? error.message : 'compaction failed';
      await this._emitTransient({
        type: 'compaction_end',
        reason,
        aborted: false,
        errorMessage:
          reason === 'overflow'
            ? `Context overflow recovery failed: ${errorMessage}`
            : `Auto-compaction failed: ${errorMessage}`,
      });
      return false;
    } finally {
      this.compactionAbortController = undefined;
    }
  }

  /**
   * 落库 + 替换内存消息：写一条压缩记录，再把内核的 messages 换成"摘要 + 保留区"。
   * 摘要作为普通用户消息排在 `state.messages` 最前（见 `buildSessionProjection`）。
   * 内核每次 run 都从 state.messages 重新快照，不换这里的话压缩只对本次 run 有效。
   */
  private async _commitCompaction(
    preparation: CompactionPreparation,
    summary: CompactionSummary,
    tokensBefore: number
  ): Promise<CompactionResult> {
    const { firstKeptEventId } = preparation;
    const entry = this.persistence.append(this.branchId, {
      kind: 'compaction',
      payload: {
        ...summary,
        firstKeptEventId,
        tokensBefore,
      },
    });
    await this._emitLog(entry);

    const projection = buildSessionProjection(this.persistence.load(this.branchId).entries);
    this.agent.replaceMessages(projection.messages);

    return {
      ...summary,
      firstKeptEventId,
      tokensBefore,
      estimatedTokensAfter: estimateContextTokens(projection.messages).tokens,
    };
  }

  get model(): Model<any> | undefined {
    return this.agent.state.model;
  }
}
