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
import type { AttachmentService } from '@main/service/attachment-service';
import { SessionRuntime } from '@main/agent/common-agent/session-runtime';
import type { AgentDefinition } from '@main/agent/common-agent/agent-definition';
import { createSessionRuntime } from '@main/agent/common-agent/create-session-runtime';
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

/** 创建 ChatService 所需的依赖。 */
export interface ChatServiceDeps {
  /** 分支行仓储。 */
  branchRepo: BranchRepo;
  /** 对话行仓储。 */
  chatRepo: ChatRepo;
  /** 分支日志：读取、追加与回收。 */
  persistence: SessionPersistence;
  /** 附件服务：删除分支回收的附件、按 id 读图片字节。 */
  attachmentService: Pick<AttachmentService, 'deleteAttachments' | 'readImageBase64'>;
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
  private readonly attachmentService: Pick<
    AttachmentService,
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
    this.attachmentService = deps.attachmentService;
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

    const branches = this.branchRepo.listByChat(chat.id);
    const activeBranchId =
      branches.find(branch => branch.id === chat.activeBranchId)?.id ?? branches[0]?.id;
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
   * 如果删除后对话已空，一并删除对话行；否则把 active branch 切到剩余分支。
   */
  async deleteBranch(request: DeleteBranchRequest): Promise<void> {
    const branch = this.branchRepo.findById(request.branchId);
    await this.runtimes.disposeBranch(request.branchId);
    const { attachmentIds } = this.persistence.drop(request.branchId);
    this.branchChatIds.delete(request.branchId);
    if (attachmentIds.length > 0) {
      await this.attachmentService.deleteAttachments(attachmentIds);
    }

    if (!branch?.chatId) return;
    const remaining = this.branchRepo.listByChat(branch.chatId);
    if (remaining.length === 0) {
      this.chatRepo.delete(branch.chatId);
      return;
    }
    const chat = this.chatRepo.findById(branch.chatId);
    if (chat?.activeBranchId === request.branchId) {
      this.chatRepo.updateActiveBranch({
        id: branch.chatId,
        activeBranchId: remaining[0].id,
        now: this.now(),
      });
    }
  }

  /**
   * 从某个已落库事件 fork。
   *
   * 同一 chat 内 fork 只新增 branch；新建 chat 则同时创建 chat 与 main branch。
   * 事件历史零拷贝共享。
   *
   * @throws DomainError 源分支/目标 chat 不存在，或分叉点不在源分支上
   */
  forkBranch(request: ForkBranchRequest): ForkBranchResult {
    const source = this.branchRepo.findById(request.sourceBranchId);
    if (!source) throw new DomainError('源分支不存在');

    const { entries } = this.persistence.load(source.id);
    if (!entries.some(entry => entry.id === request.forkEventId)) {
      throw new DomainError('找不到分叉点，请刷新后重试');
    }

    const now = this.now();
    if (request.target === 'same-chat') {
      if (!source.chatId) throw new DomainError('该分支不属于任何对话');
      const chat = this.chatRepo.findById(source.chatId);
      if (!chat) throw new DomainError('目标对话不存在');

      const branchCount = this.branchRepo.listByChat(chat.id).length;
      const title = request.title?.trim() || `分支${branchCount + 1}`;
      const branch = this.branchRepo.create({
        id: randomUUID(),
        chatId: chat.id,
        title,
        kind: 'chat',
        tipEventId: request.forkEventId,
        parentBranchId: source.id,
        forkEventId: request.forkEventId,
        now,
      });
      this.branchChatIds.set(branch.id, chat.id);
      this.chatRepo.updateActiveBranch({
        id: chat.id,
        activeBranchId: branch.id,
        now,
      });
      const updatedChat = this.chatRepo.findById(chat.id) ?? chat;
      return { chat: this.toChatSummary(updatedChat), branch: this.toBranchSummary(branch) };
    }

    const chatId = randomUUID();
    const chatTitle = request.title?.trim() || source.title || '新对话';
    this.chatRepo.create({ id: chatId, title: chatTitle, now });
    const branch = this.branchRepo.create({
      id: randomUUID(),
      chatId,
      title: chatTitle,
      kind: 'chat',
      tipEventId: request.forkEventId,
      parentBranchId: source.id,
      forkEventId: request.forkEventId,
      now,
    });
    this.branchChatIds.set(branch.id, chatId);
    this.chatRepo.updateActiveBranch({ id: chatId, activeBranchId: branch.id, now });
    const chat = this.chatRepo.findById(chatId);
    if (!chat) throw new DomainError('新对话创建失败');
    return { chat: this.toChatSummary(chat), branch: this.toBranchSummary(branch) };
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
      request.ephemeral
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
            activeBranchId: branch.id,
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

  /** 把对话行及其分支合成为 ChatSummary。 */
  private toChatSummary(chat: ChatEntity): ChatSummary {
    const branches = this.branchRepo.listByChat(chat.id).map(row => this.toBranchSummary(row));
    const activeBranchId =
      branches.find(branch => branch.id === chat.activeBranchId)?.id ?? branches[0]?.id ?? null;
    return {
      id: chat.id,
      title: chat.title,
      activeBranchId,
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
      parentBranchId: row.parentBranchId,
      forkEventId: row.forkEventId,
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
   * 首次发送消息时补建分支行。普通分支同时创建 chat；临时分支只建 kind=temp 的 branch。
   */
  private ensureBranchRow(
    branchId: string,
    text: string,
    imageCount: number,
    ephemeral = false
  ): { chatId: string | null; created: boolean } {
    const existing = this.branchRepo.findById(branchId);
    if (existing) {
      this.branchChatIds.set(branchId, existing.chatId);
      const now = this.now();
      if (existing.chatId) {
        // 发送新消息也要刷新对话的最近活跃时间与当前分支。
        this.chatRepo.updateActiveBranch({
          id: existing.chatId,
          activeBranchId: branchId,
          now,
        });
      }
      return { chatId: existing.chatId, created: false };
    }

    const title = titleFromText(text) || (imageCount > 0 ? '[图片]' : '');
    if (ephemeral) {
      this.branchRepo.create({ id: branchId, title, kind: 'temp', now: this.now() });
      this.branchChatIds.set(branchId, null);
      return { chatId: null, created: false };
    }

    const chatId = randomUUID();
    this.chatRepo.create({ id: chatId, title, now: this.now() });
    this.branchRepo.create({
      id: branchId,
      chatId,
      title,
      kind: 'chat',
      now: this.now(),
    });
    this.chatRepo.updateActiveBranch({
      id: chatId,
      activeBranchId: branchId,
      now: this.now(),
    });
    this.branchChatIds.set(branchId, chatId);
    return { chatId, created: true };
  }

  /** 由运行时池在首次 acquire 时调用；思考级别由 streamSend 在请求前设置。 */
  private createRuntime(branchId: string): SessionRuntime {
    const runtime = createSessionRuntime({
      definition: this.definition,
      modelRuntime: this.modelRuntime,
      branchId,
      persistence: this.persistence,
      readAttachment: id => this.attachmentService.readImageBase64(id),
    });
    runtime.subscribe(event => this.emitEvent(branchId, event));
    return runtime;
  }
}
