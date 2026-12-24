import { randomUUID } from 'node:crypto';
import type {
  ImageContent,
  MessageRef,
  TextContent,
  ThinkingLevel,
  UserMessage,
} from '@shared/types/chat';
import type { ContextMessage } from '@shared/types/chat/context';
import type { ChatFeedEvent } from '@shared/types/chat/session';
import type {
  ChatFeedPayload,
  DeleteBranchRequest,
  DeleteChatRequest,
  ForkBranchRequest,
  ForkBranchResult,
  OpenBranchRequest,
  OpenBranchResult,
  OpenChatRequest,
  OpenChatResult,
  RenameBranchRequest,
  RenameChatRequest,
  StreamAbortRequest,
  StreamSendRequest,
  StreamSendResponse,
} from '@shared/api/chat-api';
import type { BranchSummary, ChatSummary, RunStatus } from '@shared/types/chat/summary';
import { DomainError } from '@main/domain-error';
import type { UiEventPublisher } from '@main/contracts/ui-event-publisher';
import type { ModelConfig } from '@main/contracts/model-config';
import type { ImageAttachmentAdapter } from '@main/service/image-attachment-adapter';
import { SessionRuntime } from '@main/agent/common-agent/session-runtime';
import type { AgentDefinition } from '@main/agent/common-agent/agent-definition';
import { createSessionRuntime } from '@main/agent/common-agent/create-session-runtime';
import { findLatestRunEnd, findRunEnd } from '@main/agent/common-agent/util/session-projection';
import type { SessionPersistence } from '@main/agent/common-agent/session-persistence';
import { ModelRuntime } from '@main/agent/model/model-runtime';
import { buildChatSystemPrompt } from './system-prompts';
import { SessionRuntimePool } from './session-runtime-pool';
import type { LibraryService } from '@main/service/library/library-service';
import { buildResourceBindingMessage } from './context/resource-binding';
import type { BranchEntity } from '@main/contracts/session';
import type { BranchRepo } from '@main/contracts/session-repo';
import type { ChatEntity } from '@main/contracts/chat';
import type { ChatRepo } from '@main/contracts/chat-repo';

/** 会话标题最多保留的字数，超出部分截断。 */
const TITLE_MAX_LENGTH = 30;

/** 由首条消息压缩出标题。 */
function titleFromText(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, TITLE_MAX_LENGTH);
}

/** 多分支状态聚合：pending 优先，其次 running。 */
function aggregateRunStatus(statuses: RunStatus[]): RunStatus {
  if (statuses.includes('pending')) return 'pending';
  if (statuses.includes('running')) return 'running';
  return 'idle';
}

/**
 * 校验一次发送：正文与图片至少有一个。
 *
 * 资料引用不能单独构成一条消息，必须有正文或图片承载它。
 *
 * @throws DomainError 正文为空且没有图片
 */
export function assertSendable(request: Pick<StreamSendRequest, 'text' | 'images'>): void {
  if (!request.text.trim() && !request.images?.length) {
    throw new DomainError('消息内容不能为空');
  }
}

/**
 * 解析 fork 的源分支与分叉事件。
 *
 * 源分支必须是属于对话的持久分支；未指定 run 时取最新的 run_end。
 *
 * @throws DomainError 源分支不存在、不是持久对话分支，或找不到 run_end
 */
export function resolveForkSource(
  branchRepo: BranchRepo,
  persistence: SessionPersistence,
  sourceBranchId: string,
  forkRunId?: string
): { source: BranchEntity; sourceChatId: string; forkEventId: string } {
  const source = branchRepo.findById(sourceBranchId);
  if (!source) throw new DomainError('源分支不存在');
  if (source.kind !== 'chat' || source.ephemeral) throw new DomainError('该分支不支持接续');
  if (!source.chatId) throw new DomainError('源分支不属于对话');

  const { entries } = persistence.load(source.id);
  const runEnd = forkRunId ? findRunEnd(entries, forkRunId) : findLatestRunEnd(entries);
  if (!runEnd) {
    throw new DomainError(forkRunId ? '找不到分叉点，请刷新后重试' : '当前分支还没有可接续的轮次');
  }
  return { source, sourceChatId: source.chatId, forkEventId: runEnd.id };
}

/** 创建 ChatService 所需的依赖。 */
export interface ChatServiceDeps {
  /** 分支行仓储。 */
  branchRepo: BranchRepo;
  /** 对话行仓储。 */
  chatRepo: ChatRepo;
  /** 分支日志：读取、追加与回收。 */
  persistence: SessionPersistence;
  /** 图片附件适配层：删除分支回收的附件、按 id 读图片字节。 */
  imageAttachments: Pick<ImageAttachmentAdapter, 'deleteAttachments' | 'readImageBase64'>;
  /** 模型配置来源。 */
  modelConfig: ModelConfig;
  /** 事件出口。 */
  events: UiEventPublisher;
  /** 阅读智能体定义（系统提示 + 工具集），由 chat 模块组装。 */
  definition: AgentDefinition;
  /** 资料服务：把本轮引用的资料 id 取成简介，用于资料绑定上下文。 */
  libraryService: Pick<LibraryService, 'getResourceBriefs'>;
  /** 取当前时刻的 Unix 毫秒时间戳。默认 Date.now。 */
  now?: () => number;
}

/**
 * 对话与分支服务：前端与 agent 内核之间的唯一入口。
 * 负责 chat / branch 的增删改查、运行时池管理，以及把内核事件转发给渲染层。
 */
export class ChatService {
  /** 分支运行时池，负责创建、复用与空闲回收。 */
  private readonly runtimes: SessionRuntimePool;

  private readonly branchRepo: BranchRepo;
  private readonly chatRepo: ChatRepo;
  private readonly persistence: SessionPersistence;
  private readonly imageAttachments: Pick<
    ImageAttachmentAdapter,
    'deleteAttachments' | 'readImageBase64'
  >;
  private readonly modelConfig: ModelConfig;
  private readonly events: UiEventPublisher;
  private readonly definition: AgentDefinition;
  private readonly libraryService: Pick<LibraryService, 'getResourceBriefs'>;
  private readonly now: () => number;

  /** branchId → chatId 的缓存，避免每条 token 推送都查库。 */
  private readonly branchChatIds = new Map<string, string | null>();

  /** 模型配置运行时，全进程共用一份；配置变更后调用 reload 即可生效。 */
  private readonly modelRuntime: ModelRuntime;
  /** 退订模型配置变化。 */
  private readonly unsubscribe: () => void;

  constructor(deps: ChatServiceDeps) {
    this.branchRepo = deps.branchRepo;
    this.chatRepo = deps.chatRepo;
    this.persistence = deps.persistence;
    this.imageAttachments = deps.imageAttachments;
    this.modelConfig = deps.modelConfig;
    this.events = deps.events;
    this.definition = deps.definition;
    this.libraryService = deps.libraryService;
    this.now = deps.now ?? (() => Date.now());

    this.modelRuntime = ModelRuntime.create(() => this.modelConfig.getModels());
    this.unsubscribe = this.modelConfig.subscribeModels(() => this.modelRuntime.reload());
    this.runtimes = new SessionRuntimePool({
      createRuntime: branchId => this.createRuntime(branchId),
      onDispose: branchId => this.branchChatIds.delete(branchId),
    });
  }

  /** 停止监听配置并释放运行时池。应用退出时调用一次。 */
  async dispose(): Promise<void> {
    this.unsubscribe();
    await this.runtimes.disposeAll();
    this.branchChatIds.clear();
  }

  /**
   * 对话摘要列表，按 updatedAt 倒序。
   * 只含元数据与运行态，不加载消息内容。
   */
  listChats(): ChatSummary[] {
    return this.chatRepo.listPersistent().map(chat => this.toChatSummary(chat));
  }

  /**
   * 重命名对话。
   *
   * @throws DomainError 对话不存在
   */
  renameChat(request: RenameChatRequest): void {
    if (!this.chatRepo.findById(request.chatId)) throw new DomainError('对话不存在');
    this.chatRepo.updateTitle({
      id: request.chatId,
      title: request.title,
      now: this.now(),
    });
  }

  /**
   * 删除整个对话：逐条删除其分支，最后一条分支删除时对话行也会被清理。
   *
   * @throws DomainError 对话不存在
   */
  async deleteChat(request: DeleteChatRequest): Promise<void> {
    if (!this.chatRepo.findById(request.chatId)) throw new DomainError('对话不存在');
    const branches = this.branchRepo.listByChat(request.chatId);
    if (branches.length === 0) {
      this.chatRepo.delete(request.chatId);
      return;
    }
    for (const branch of branches) {
      await this.deleteBranch({ branchId: branch.id });
    }
  }

  /**
   * 打开对话：返回 chat 摘要、当前分支、完整日志与运行态快照。
   *
   * @throws DomainError 对话或分支不存在
   */
  openChat(request: OpenChatRequest): OpenChatResult {
    const chat = this.chatRepo.findById(request.chatId);
    if (!chat) throw new DomainError('对话不存在');

    const branches = this.branchRepo.listByChat(chat.id).filter(branch => !branch.ephemeral);
    const activeBranchId =
      branches.find(branch => branch.id === chat.lastUpdatedBranchId)?.id ?? branches[0]?.id;
    if (!activeBranchId) throw new DomainError('对话没有可用分支');

    const activeBranch = this.branchRepo.findById(activeBranchId);
    if (!activeBranch) throw new DomainError('分支不存在');

    const entries = this.persistence.load(activeBranch.id).entries;
    const runtime = this.runtimes.get(activeBranch.id);
    return {
      chat: this.toChatSummary(chat),
      activeBranch: this.toBranchSummary(activeBranch),
      entries,
      run: {
        isRunning: runtime?.isStreaming ?? false,
        streamingMessage: runtime?.agent.state.streamingMessage,
      },
    };
  }

  /**
   * 打开分支：返回摘要、完整日志与运行态快照。
   *
   * @throws DomainError 分支不存在
   */
  openBranch(request: OpenBranchRequest): OpenBranchResult {
    const row = this.branchRepo.findById(request.branchId);
    if (!row) throw new DomainError('分支不存在');

    const runtime = this.runtimes.get(request.branchId);
    const entries = this.persistence.load(request.branchId).entries;
    return {
      branch: this.toBranchSummary(row),
      entries,
      run: {
        isRunning: runtime?.isStreaming ?? false,
        streamingMessage: runtime?.agent.state.streamingMessage,
      },
    };
  }

  /**
   * 重命名分支。
   *
   * @throws DomainError 分支不存在
   */
  renameBranch(request: RenameBranchRequest): void {
    if (!this.branchRepo.findById(request.branchId)) throw new DomainError('分支不存在');
    this.branchRepo.updateTitle({ id: request.branchId, title: request.title });
  }

  /**
   * 删除分支：先释放运行时，再删除分支并回收不可达事件。
   * 如果删除后没有持久分支，一并删除对话行；否则把 lastUpdatedBranchId 切到剩余分支。
   */
  async deleteBranch(request: DeleteBranchRequest): Promise<void> {
    const branch = this.branchRepo.findById(request.branchId);
    await this.runtimes.disposeBranch(request.branchId);
    const { attachmentIds } = this.persistence.drop(request.branchId);
    this.branchChatIds.delete(request.branchId);
    if (attachmentIds.length > 0) {
      await this.imageAttachments.deleteAttachments(attachmentIds);
    }

    if (!branch?.chatId) return;
    const remaining = this.branchRepo.listByChat(branch.chatId).filter(item => !item.ephemeral);
    if (remaining.length === 0) {
      // 对话删除后不再存在属于它的分支；临时分支随 chat 一起清理。
      for (const temp of this.branchRepo.listByChat(branch.chatId).filter(item => item.ephemeral)) {
        await this.runtimes.disposeBranch(temp.id);
        const { attachmentIds } = this.persistence.drop(temp.id);
        this.branchChatIds.delete(temp.id);
        if (attachmentIds.length > 0) {
          await this.imageAttachments.deleteAttachments(attachmentIds);
        }
      }
      this.chatRepo.delete(branch.chatId);
      return;
    }
    const chat = this.chatRepo.findById(branch.chatId);
    if (chat?.lastUpdatedBranchId === request.branchId) {
      this.chatRepo.updateLastUpdatedBranch({
        id: branch.chatId,
        lastUpdatedBranchId: remaining[0].id,
        now: this.now(),
      });
    }
  }

  /**
   * 从某个已落库的 run_end fork。
   *
   * 同一 chat 内 fork 只新增 branch；新建 chat 则同时创建 chat 与 main branch。
   * 事件历史零拷贝共享。
   *
   * @throws DomainError 源分支/目标 chat 不存在，源分支不是持久对话分支，或 run_end 不在源分支上
   */
  forkBranch(request: ForkBranchRequest): ForkBranchResult {
    const { source, sourceChatId, forkEventId } = resolveForkSource(
      this.branchRepo,
      this.persistence,
      request.sourceBranchId,
      request.forkRunId
    );
    const now = this.now();

    if (request.target === 'same-chat') {
      const chat = this.chatRepo.findById(sourceChatId);
      if (!chat) throw new DomainError('目标对话不存在');

      const branchCount = this.branchRepo
        .listByChat(chat.id)
        .filter(branch => !branch.ephemeral).length;
      const title = request.title?.trim() || `分支${branchCount + 1}`;
      const branch = this.createForkedBranch({
        chatId: chat.id,
        title,
        forkEventId,
        ephemeral: false,
        now,
      });
      this.chatRepo.updateLastUpdatedBranch({
        id: chat.id,
        lastUpdatedBranchId: branch.id,
        now,
      });
      const updatedChat = this.chatRepo.findById(chat.id) ?? chat;
      return { chat: this.toChatSummary(updatedChat), branch: this.toBranchSummary(branch) };
    }

    const chatId = randomUUID();
    const chatTitle = request.title?.trim() || source.title || '新对话';
    this.chatRepo.create({ id: chatId, title: chatTitle, now });
    const branch = this.createForkedBranch({
      chatId,
      title: chatTitle,
      forkEventId,
      ephemeral: false,
      now,
    });
    this.chatRepo.updateLastUpdatedBranch({ id: chatId, lastUpdatedBranchId: branch.id, now });
    const chat = this.chatRepo.findById(chatId);
    if (!chat) throw new DomainError('新对话创建失败');
    return { chat: this.toChatSummary(chat), branch: this.toBranchSummary(branch) };
  }

  /**
   * 在指定 chat 下创建一条指向分叉点的分支，并登记它所属的 chat。
   */
  private createForkedBranch(input: {
    chatId: string;
    title: string;
    forkEventId: string;
    ephemeral: boolean;
    now: number;
  }): BranchEntity {
    const branch = this.branchRepo.create({
      id: randomUUID(),
      chatId: input.chatId,
      title: input.title,
      kind: 'chat',
      ephemeral: input.ephemeral,
      tipEventId: input.forkEventId,
      forkEventId: input.forkEventId,
      now: input.now,
    });
    this.branchChatIds.set(branch.id, input.chatId);
    return branch;
  }

  /**
   * 在当前对话里创建一个没有历史的空分支，并更新对话的 lastUpdatedBranchId。
   *
   * 空分支 tip 为 null，不复制事件、不继承上下文；发送第一条消息时从根开始。
   *
   * @throws DomainError 目标对话不存在
   */
  createEmptyBranch(chatId: string): ForkBranchResult {
    const chat = this.chatRepo.findById(chatId);
    if (!chat) throw new DomainError('目标对话不存在');

    const branches = this.branchRepo.listByChat(chatId);
    const emptyCount = branches.filter(
      branch => !branch.ephemeral && branch.title.startsWith('空分支')
    ).length;
    const title = emptyCount === 0 ? '空分支' : `空分支 ${emptyCount + 1}`;
    const now = this.now();
    const branch = this.branchRepo.create({
      id: randomUUID(),
      chatId,
      title,
      kind: 'chat',
      ephemeral: false,
      tipEventId: null,
      forkEventId: null,
      now,
    });
    this.branchChatIds.set(branch.id, chatId);
    this.chatRepo.updateLastUpdatedBranch({ id: chatId, lastUpdatedBranchId: branch.id, now });

    const updatedChat = this.chatRepo.findById(chatId) ?? chat;
    return { chat: this.toChatSummary(updatedChat), branch: this.toBranchSummary(branch) };
  }

  /**
   * 创建临时分支：从源分支最近一个可接续的 run_end 分叉。
   *
   * 临时分支挂在源 chat 下，但不进入 chat 的分支列表，也不更新该 chat 的
   * lastUpdatedBranchId；关闭承载界面时由前端删除。
   *
   * @throws DomainError 源分支不存在、源分支不是持久对话分支，或找不到 run_end
   */
  createTempBranch(sourceBranchId: string, forkRunId?: string): BranchSummary {
    const { sourceChatId, forkEventId } = resolveForkSource(
      this.branchRepo,
      this.persistence,
      sourceBranchId,
      forkRunId
    );
    const branch = this.createForkedBranch({
      chatId: sourceChatId,
      title: '临时分支',
      forkEventId,
      ephemeral: true,
      now: this.now(),
    });
    return this.toBranchSummary(branch);
  }

  /**
   * 发送用户消息：补建分支行、取得（或建立）运行时、同步本次运行的设置后发起运行。
   * 立即返回，不等待运行结束；运行期的失败由内核转成事件发出。
   *
   * @throws DomainError 分支正在运行中
   */
  async streamSend(request: StreamSendRequest): Promise<StreamSendResponse> {
    assertSendable(request);

    const thinkingLevel: ThinkingLevel = request.thinkingLevel ?? 'medium';
    // 首次组装要移动分支 tip，分支行必须先存在
    const { chatId, created } = this.ensureBranchRow(
      request.branchId,
      request.text,
      request.images?.length ?? 0,
      request.ephemeral,
      request.chatId
    );

    // acquire 会 pin 住 runtime，避免启动期间被空闲回收。
    const { runtime, release } = await this.runtimes.acquire(request.branchId);
    try {
      if (runtime.isStreaming) {
        throw new DomainError('分支正在运行中，请等待本轮结束后再发送');
      }

      runtime.setThinkingLevel(thinkingLevel);
      // 系统提示按本次请求现算：工具集或基础提示变化后下一轮即刻生效
      runtime.setSystemPrompt(await buildChatSystemPrompt(this.definition.tools ?? []));

      // 一次查询同时产出：气泡旁的引用快照、注入给模型的资料绑定
      let refs: MessageRef[] = [];
      let binding: ContextMessage | undefined;
      try {
        const briefs = this.libraryService.getResourceBriefs(request.resourceIds ?? []);
        refs = briefs.map(brief => ({ id: brief.id, name: brief.name, kind: brief.kind }));
        binding = buildResourceBindingMessage(briefs);
      } catch (error) {
        console.error('[ChatService] 资料绑定失败:', error);
      }

      // prompt() 直到运行结束才 resolve，因此不 await：请求需要立即返回。
      // prompt() 内部负责在失败/中断时补发 run_end；release 在结束时解除 pin。
      const content: (TextContent | ImageContent)[] = [];
      if (request.text) content.push({ type: 'text', text: request.text });
      if (request.images?.length) content.push(...request.images);
      const userMessage: UserMessage = {
        role: 'user',
        content,
        timestamp: Date.now(),
        ...(refs.length > 0 ? { refs } : {}),
      };
      void runtime
        .prompt(binding ? [userMessage, binding] : [userMessage])
        .catch((error: unknown) => {
          console.error('[ChatService] 运行失败:', error);
        })
        .finally(release);
    } catch (error) {
      release();
      throw error;
    }

    const chat = created && chatId ? this.chatRepo.findById(chatId) : undefined;
    const branch = created ? this.branchRepo.findById(request.branchId) : undefined;
    const createdChat =
      chat && branch
        ? {
            chatId: chat.id,
            title: chat.title,
            lastUpdatedBranchId: branch.id,
            createdAt: chat.createdAt,
            updatedAt: chat.updatedAt,
            branch: this.toBranchSummary(branch),
          }
        : null;
    return { branchId: request.branchId, chatId, createdChat };
  }

  /**
   * 中断分支正在进行的运行。
   *
   * @returns 分支不在池中（本就没有运行）时为 false
   */
  async streamAbort(request: StreamAbortRequest): Promise<boolean> {
    const runtime = this.runtimes.get(request.branchId);
    if (!runtime) return false;
    await runtime.abort();
    return true;
  }

  /** 把对话行及其持久分支合成为 ChatSummary；临时分支不进入 chat 分支列表。 */
  private toChatSummary(chat: ChatEntity): ChatSummary {
    const branches = this.branchRepo
      .listByChat(chat.id)
      .filter(row => !row.ephemeral)
      .map(row => this.toBranchSummary(row));
    const lastUpdatedBranchId =
      branches.find(branch => branch.id === chat.lastUpdatedBranchId)?.id ??
      branches[0]?.id ??
      null;
    return {
      id: chat.id,
      title: chat.title,
      lastUpdatedBranchId,
      branches,
      runStatus: aggregateRunStatus(branches.map(branch => branch.runStatus)),
      createdAt: chat.createdAt,
      updatedAt: chat.updatedAt,
    };
  }

  /** 把分支行与运行时状态合成为 BranchSummary。 */
  private toBranchSummary(row: BranchEntity): BranchSummary {
    return {
      id: row.id,
      chatId: row.chatId,
      title: row.title,
      forkEventId: row.forkEventId,
      ephemeral: row.ephemeral,
      runStatus: this.runStatusOf(row.id),
      updatedAt: row.updatedAt,
    };
  }

  /** 运行时状态；没有 runtime 即 idle。 */
  private runStatusOf(branchId: string): RunStatus {
    return this.runtimes.status(branchId);
  }

  /**
   * 把分支事件推送给渲染层。
   * 所有分支事件都会推送，后端不感知前端当前打开了哪个分支。
   */
  private emitEvent(branchId: string, feed: ChatFeedEvent): void {
    this.runtimes.touch(branchId);
    const chatId = this.chatIdOf(branchId);
    const payload: ChatFeedPayload = {
      branchId,
      ...(chatId ? { chatId } : {}),
      feed,
    };
    this.events.publish({ type: 'chat-feed', payload });
  }

  /** 读取并缓存 branch → chat 映射。 */
  private chatIdOf(branchId: string): string | null | undefined {
    if (this.branchChatIds.has(branchId)) return this.branchChatIds.get(branchId);
    const branch = this.branchRepo.findById(branchId);
    if (!branch) return undefined;
    this.branchChatIds.set(branchId, branch.chatId);
    return branch.chatId;
  }

  /**
   * 首次发送消息时补建分支行。普通分支同时创建 chat；临时分支只建 ephemeral 的 branch，
   * 生命周期由前端持有，界面关闭时删除。
   */
  private ensureBranchRow(
    branchId: string,
    text: string,
    imageCount: number,
    ephemeral = false,
    chatId?: string | null
  ): { chatId: string | null; created: boolean } {
    const existing = this.branchRepo.findById(branchId);
    if (existing) {
      this.branchChatIds.set(branchId, existing.chatId);
      const now = this.now();
      if (existing.chatId && !existing.ephemeral) {
        // 持久分支的消息或分支创建都刷新对话的最近活跃分支。
        this.chatRepo.updateLastUpdatedBranch({
          id: existing.chatId,
          lastUpdatedBranchId: branchId,
          now,
        });
      }
      // 临时分支从来源继承占位标题，首条新消息后换成用户内容。
      if (existing.ephemeral && existing.title === '临时分支') {
        const nextTitle = titleFromText(text) || (imageCount > 0 ? '[图片]' : '');
        if (nextTitle) this.branchRepo.updateTitle({ id: branchId, title: nextTitle });
      }
      return { chatId: existing.chatId, created: false };
    }

    const title = titleFromText(text) || (imageCount > 0 ? '[图片]' : '');
    if (ephemeral) {
      if (!chatId || !this.chatRepo.findById(chatId)) {
        throw new DomainError('临时分支必须属于对话');
      }
      this.branchRepo.create({
        id: branchId,
        chatId,
        title,
        kind: 'chat',
        ephemeral: true,
        now: this.now(),
      });
      this.branchChatIds.set(branchId, chatId);
      return { chatId, created: false };
    }

    const newChatId = randomUUID();
    this.chatRepo.create({ id: newChatId, title, now: this.now() });
    this.branchRepo.create({
      id: branchId,
      chatId: newChatId,
      title,
      kind: 'chat',
      ephemeral: false,
      now: this.now(),
    });
    this.chatRepo.updateLastUpdatedBranch({
      id: newChatId,
      lastUpdatedBranchId: branchId,
      now: this.now(),
    });
    this.branchChatIds.set(branchId, newChatId);
    return { chatId: newChatId, created: true };
  }

  /** 由运行时池在首次 acquire 时调用；思考级别由 streamSend 在请求前设置。 */
  private createRuntime(branchId: string): SessionRuntime {
    const runtime = createSessionRuntime({
      definition: this.definition,
      modelRuntime: this.modelRuntime,
      branchId,
      persistence: this.persistence,
      readAttachment: id => this.imageAttachments.readImageBase64(id),
    });
    runtime.subscribe(event => this.emitEvent(branchId, event));
    return runtime;
  }
}
