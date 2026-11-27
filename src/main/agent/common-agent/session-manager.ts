import type { AgentMessage, ProviderId, ThinkingLevel } from '@shared/types/chat';
import type {
  SessionLogCompaction,
  MessageSource,
  SessionLogModelChange,
  SessionLogEntry,
  SessionLogEntryBase,
  SessionLogRunEnd,
  SessionLogThinkingChange,
} from '@shared/types/chat/session';
import { v4 as uuidv4 } from 'uuid';
import type {
  SessionLogEntryAppend,
  SessionLogEntryEntity,
  SessionLogEntryKind,
} from '@main/contracts/session';
import type { SessionLogEntryRepo } from '@main/contracts/session-repo';
import type { SessionRepo } from '@main/contracts/session-repo';

/** 会话日志所需的两个仓储，只在装配时由 `createSessionStore` 接收。 */
export interface SessionRepos {
  /** 会话行。 */
  sessionRepo: SessionRepo;
  /** 事件行。 */
  entryRepo: SessionLogEntryRepo;
}

/**
 * 由会话日志推导出的上下文快照。
 */
export interface SessionContext {
  /** 进入 LLM 上下文的消息，已按 compaction 截断。 */
  messages: AgentMessage[];
  /** 会话最近使用的模型；会话内还没有模型记录时为 null。 */
  model: { provider: ProviderId; modelId: string } | null;
}

/** 取最后一条 compaction entry，没有则返回 null。 */
export function getLatestCompaction(entries: SessionLogEntry[]): SessionLogCompaction | null {
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i];
    if (entry.kind === 'compaction') {
      return entry;
    }
  }
  return null;
}

/** 扫描全部 entry，得到会话当前生效的模型。 */
function getSessionContextSettings(entries: SessionLogEntry[]): Pick<SessionContext, 'model'> {
  let model: SessionContext['model'] = null;

  for (const entry of entries) {
    if (entry.kind === 'model_change') {
      model = { provider: entry.provider, modelId: entry.modelId };
    } else if (entry.kind === 'message' && entry.message.role === 'assistant') {
      // 旧日志没有 model_change，用助手消息上的模型兜底
      model = { provider: entry.message.provider, modelId: entry.message.model };
    }
  }

  return { model };
}

/**
 * 把单条 entry 投影为进入 LLM 上下文的消息。
 * 变更类 entry 不产出消息；compaction 产出一条承载摘要的用户消息，顶替被它截断的历史。
 */
export function sessionLogEntryToContextMessages(entry: SessionLogEntry): AgentMessage[] {
  if (entry.kind === 'message') {
    return [entry.message];
  }
  if (entry.kind === 'compaction') {
    return [{ role: 'user', content: entry.summary, timestamp: entry.timestamp }];
  }
  return [];
}

/**
 * 计算参与 LLM 上下文的 entry 列表。
 * 传进来的 entry 列表本身就是一条分支（根 → 末端）；存在 compaction 时，最新 compaction 之前、firstKeptEventId 之前的 entry 由摘要顶替。
 */
export function buildContextEntries(entries: SessionLogEntry[]): SessionLogEntry[] {
  const compaction = getLatestCompaction(entries);
  if (!compaction) {
    return entries;
  }

  const compactionIdx = entries.findIndex(entry => entry.id === compaction.id);
  if (compactionIdx < 0) {
    return entries;
  }

  const contextEntries: SessionLogEntry[] = [compaction];
  let foundFirstKept = false;
  for (let i = 0; i < compactionIdx; i++) {
    if (entries[i].id === compaction.firstKeptEventId) {
      foundFirstKept = true;
    }
    if (foundFirstKept) {
      contextEntries.push(entries[i]);
    }
  }
  contextEntries.push(...entries.slice(compactionIdx + 1));
  return contextEntries;
}

/** 把一条分支合成为一次运行所需的上下文快照（含压缩摘要，供内核状态使用）。 */
export function buildSessionContext(entries: SessionLogEntry[]): SessionContext {
  const messages = buildContextEntries(entries).flatMap(sessionLogEntryToContextMessages);
  return { messages, ...getSessionContextSettings(entries) };
}

/** 压缩摘要合成的用户消息。只在该请求的上下文里出现，不写入内核状态。 */
export function compactionSummaryMessage(compaction: SessionLogCompaction): AgentMessage {
  return { role: 'user', content: compaction.summary, timestamp: compaction.timestamp };
}

/** 由会话日志推导出的运行期投影。 */
export interface SessionProjection extends SessionContext {
  /** 最新压缩标记；没有则为 null。 */
  compaction: SessionLogCompaction | null;
}

/**
 * 从一条分支构建投影。
 *
 * 与 `buildSessionContext` 的区别：压缩摘要有意不放进 `messages`，由调用方在请求期
 * 通过 transformContext 注入；这样内核状态只含真实消息，摘要不会变成一条假消息。
 */
export function buildSessionProjection(entries: SessionLogEntry[]): SessionProjection {
  const compaction = getLatestCompaction(entries);
  let scoped = entries;

  if (compaction) {
    const compactionIdx = entries.findIndex(entry => entry.id === compaction.id);
    if (compactionIdx >= 0) {
      const firstKeptIdx = entries.findIndex(entry => entry.id === compaction.firstKeptEventId);
      const start =
        firstKeptIdx >= 0 && firstKeptIdx < compactionIdx ? firstKeptIdx : compactionIdx + 1;
      scoped = entries.slice(start);
    }
  }

  const messages = scoped
    .filter(
      (entry): entry is Extract<SessionLogEntry, { kind: 'message' }> => entry.kind === 'message'
    )
    .filter(entry => entry.source?.kind !== 'context')
    .map(entry => entry.message);

  return { messages, ...getSessionContextSettings(entries), compaction };
}

/**
 * 把库中的一行事件还原为内存结构。
 * payload 在 db 层以 unknown 存储，此处按 kind 收窄；未知 kind 返回 null 由调用方丢弃。
 */
function rowToEntry(row: SessionLogEntryEntity): SessionLogEntry | null {
  const base = {
    id: row.id,
    parentId: row.parentId,
    source: row.source ?? undefined,
    timestamp: row.createdAt,
  };
  switch (row.kind) {
    case 'message':
      return { ...base, kind: 'message', message: row.payload as AgentMessage };
    case 'model_change':
      return {
        ...base,
        kind: 'model_change',
        ...(row.payload as Pick<SessionLogModelChange, 'provider' | 'modelId'>),
      };
    case 'thinking_change':
      return {
        ...base,
        kind: 'thinking_change',
        ...(row.payload as Pick<SessionLogThinkingChange, 'thinkingLevel'>),
      };
    case 'compaction':
      return {
        ...base,
        kind: 'compaction',
        ...(row.payload as Pick<
          SessionLogCompaction,
          'summary' | 'firstKeptEventId' | 'tokensBefore' | 'usage'
        >),
      };
    case 'run_end':
      return {
        ...base,
        kind: 'run_end',
        ...(row.payload as Pick<
          SessionLogRunEnd,
          'runId' | 'status' | 'startedAt' | 'endedAt' | 'assistantEntryId' | 'errorMessage'
        >),
      };
    default:
      return null;
  }
}

/** 从 entry 的 payload 里提取它引用的附件 id */
function extractAttachmentIds(rows: SessionLogEntryEntity[]): string[] {
  const ids: string[] = [];
  for (const row of rows) {
    if (row.kind !== 'message') continue;
    const payload = row.payload as { message?: { content?: unknown } };
    const content = payload.message?.content;
    if (!Array.isArray(content)) continue;
    for (const block of content) {
      if (
        block &&
        typeof block === 'object' &&
        (block as { type?: unknown }).type === 'image' &&
        typeof (block as { attachmentId?: unknown }).attachmentId === 'string'
      ) {
        ids.push((block as { attachmentId: string }).attachmentId);
      }
    }
  }
  return ids;
}

/** 一个会话当前所在分支的快照。 */
export interface BranchSnapshot {
  /** 分支末端事件 id；空会话为 null。 */
  tipEventId: string | null;
  /** 从根到末端的事件序列，不认识的 kind 已被丢弃。 */
  entries: SessionLogEntry[];
}

/** 会话日志入口：仓储在创建时绑定，调用方只传 sessionId。 */
export interface SessionStore {
  /** 为某个会话建立运行时日志视图。 */
  open(sessionId: string): SessionManager;
  /** 只读地读取某个会话当前所在的分支。 */
  load(sessionId: string): BranchSnapshot;
  /** 追加一条记录并把分支引用移过去。 */
  append(input: SessionLogEntryAppend): SessionLogEntryEntity;
  /**
   * 删掉一个会话的引用，并回收只被它引用的记录。
   *
   * @returns 被回收的记录数量，以及这些记录引用过、已无人可达的附件 id
   */
  drop(sessionId: string): { count: number; attachmentIds: string[] };
}

/**
 * 创建会话日志入口。
 *
 * 仓储只在这里绑定一次；对外的函数只接收 sessionId，不再到处传仓储。
 *
 * @param repos 会话与日志记录两张表的仓储
 */
export function createSessionStore(repos: SessionRepos): SessionStore {
  /**
   * 沿父指针从某条记录回溯到根，再反转成「根 → 末端」的顺序。
   * 不认识的 kind 直接丢弃，但父指针取自原始行，所以中间被丢弃也不会断链。
   */
  const walkUp = (tipEventId: string): SessionLogEntry[] => {
    const entries: SessionLogEntry[] = [];
    let cursor: string | null = tipEventId;
    while (cursor !== null) {
      const row = repos.entryRepo.findById(cursor);
      // 父指针断了就到此为止，避免死循环
      if (!row) break;
      const entry = rowToEntry(row);
      if (entry) entries.push(entry);
      cursor = row.parentId;
    }
    return entries.reverse();
  };

  const load = (sessionId: string): BranchSnapshot => {
    const tipEventId = repos.sessionRepo.findTipEventId(sessionId);
    if (tipEventId === null) {
      return { tipEventId: null, entries: [] };
    }
    return { tipEventId, entries: walkUp(tipEventId) };
  };

  /**
   * 从某个分支末端向上收集不可达的事件行。
   *
   * 沿父指针往上走，遇到「还有别的孩子」或「还有别的会话把它当末端」就停下：那个节点及其祖先仍被别的分支可达，必须保留；它更靠近末端的那些节点已无人引用，可以删。
   * 向上走时要排除「自己是从哪个孩子走上来的」，否则每个节点都会因为那个孩子而被误判成有别的孩子。
   */
  const collectUnreachableRows = (tipEventId: string): SessionLogEntryEntity[] => {
    const rows: SessionLogEntryEntity[] = [];
    let cursor: string | null = tipEventId;
    let cameFrom: string | null = null;

    while (cursor !== null) {
      const row = repos.entryRepo.findById(cursor);
      if (!row) break;

      const otherChildren = repos.entryRepo.listChildIds(cursor).filter(id => id !== cameFrom);
      if (otherChildren.length > 0 || repos.sessionRepo.existsByTipEventId(cursor)) break;

      rows.push(row);
      cameFrom = cursor;
      cursor = row.parentId;
    }
    return rows;
  };

  const store: SessionStore = {
    open: sessionId => new SessionManager(sessionId, store),

    load,

    append: input => repos.entryRepo.appendAndMoveTip(input),

    drop: sessionId => {
      const tipEventId = repos.sessionRepo.findTipEventId(sessionId);
      const unreachableRows = tipEventId === null ? [] : collectUnreachableRows(tipEventId);

      // 会话与事件的删除在同一个事务里；附件属于另一个聚合，由调用方拿到 id 后清理
      repos.sessionRepo.deleteWithEvents({
        id: sessionId,
        eventIds: unreachableRows.map(row => row.id),
      });

      return {
        count: unreachableRows.length,
        attachmentIds: extractAttachmentIds(unreachableRows),
      };
    },
  };

  return store;
}

/* ───────────────────────────────── 运行时视图 ───────────────────────────────── */

/**
 * 单个会话的运行时日志视图：**当前所在的那条分支**，以及往它追加。
 * 会话本身只是「指向某个事件的引用」，所以这里同时维护那个引用（tip）并在每次追加后移动它。
 * 一个 sessionId 同时只应存在一个实例，由 SessionService 的运行时池保证。
 */
export class SessionManager {
  /** 所属会话 id。 */
  readonly sessionId: string;

  /** 已绑定仓储的会话日志，由 `SessionStore.open` 注入。 */
  private readonly store: SessionStore;

  /** 当前分支的 entry 序列（根 → 末端），不认识的 kind 已被丢弃。 */
  private entries: SessionLogEntry[] = [];
  /** 当前分支末端的事件 id；空会话为 null。 */
  private tip: string | null = null;

  constructor(sessionId: string, store: SessionStore) {
    this.sessionId = sessionId;
    this.store = store;
    this.load();
  }

  /** 从库重新载入当前分支，覆盖内存状态。 */
  load(): void {
    const branch = this.store.load(this.sessionId);
    this.entries = branch.entries;
    this.tip = branch.tipEventId;
  }

  /** 当前分支末端事件 id；空会话为 null。 */
  get tipEventId(): string | null {
    return this.tip;
  }

  /** 只读的当前分支 entry 序列。 */
  getEntries(): readonly SessionLogEntry[] {
    return this.entries;
  }

  /** 按 id 查 entry。只在当前分支上找，别的分支的 entry 不在这里。 */
  getEntry(id: string): SessionLogEntry | undefined {
    return this.entries.find(entry => entry.id === id);
  }

  /**
   * 往当前分支追加一条日志记录，并把会话的引用移到它上面。
   * 父 = 当前末端；写记录与移动引用在同一个事务里，失败时内存不变。
   * 变更类记录不承载消息，只用于回放会话的运行期设置。
   *
   * @returns 新记录的 id，供调用方随推送带给渲染层
   */
  private appendEntry(
    kind: SessionLogEntryKind,
    payload: unknown,
    source: MessageSource | null = null,
    id = uuidv4()
  ): string {
    const parentId = this.tip;

    const row = this.store.append({
      sessionId: this.sessionId,
      id,
      parentId,
      kind,
      payload,
      source,
      now: Date.now(),
    });

    const entry = rowToEntry(row);
    if (entry) {
      this.entries.push(entry);
    }
    this.tip = id;
    return id;
  }

  /**
   * 把一条 LLM 消息追加进当前分支。
   * @param id 消息在会话树里的记录 id；流式消息由会话层在 message_start 生成后传入
   * @param source 消息来源；默认视为人类输入
   * @returns 该消息在会话树里的记录 id
   */
  appendMessage(message: AgentMessage, id?: string, source?: MessageSource): string {
    // 只有人类输入标 user；assistant / toolResult 没有来源语义
    const resolved = source ?? (message.role === 'user' ? { kind: 'user' } : null);
    return this.appendEntry('message', message, resolved, id);
  }

  /** 记录一次运行结局，返回新事件 id。 */
  appendRunEnd(runEnd: Omit<SessionLogRunEnd, keyof SessionLogEntryBase>): string {
    return this.appendEntry('run_end', runEnd);
  }

  /** 记录一次模型变更，返回新事件 id。 */
  appendModelChange(provider: ProviderId, modelId: string): string {
    return this.appendEntry('model_change', { provider, modelId });
  }

  /** 记录一次思考级别变更，返回新事件 id。 */
  appendThinkingChange(thinkingLevel: ThinkingLevel): string {
    return this.appendEntry('thinking_change', { thinkingLevel });
  }

  /**
   * 追加一条压缩标记：summary 顶替 firstKeptEventId 之前的历史消息。
   * 被顶替的 entry 仍留在日志里，只是不再进入上下文。
   */
  appendCompaction(compaction: Omit<SessionLogCompaction, keyof SessionLogEntryBase>): string {
    return this.appendEntry('compaction', compaction);
  }

  /** 由当前分支构建上下文快照（含压缩摘要，供旧压缩逻辑使用）。 */
  buildContext(): SessionContext {
    return buildSessionContext(this.entries);
  }

  /** 由当前分支构建运行期投影；压缩摘要不在 messages 里。 */
  buildProjection(): SessionProjection {
    return buildSessionProjection(this.entries);
  }

  /** 当前分支上最后一条压缩标记。 */
  latestCompaction(): SessionLogCompaction | null {
    return getLatestCompaction(this.entries);
  }
}
