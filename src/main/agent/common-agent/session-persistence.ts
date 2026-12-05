import type { AgentMessage } from '@shared/types/chat';
import type {
  SessionLogCompaction,
  SessionLogEntry,
  SessionLogModelChange,
  SessionLogRunEnd,
  SessionLogThinkingChange,
} from '@shared/types/chat/session';
import { v4 as uuidv4 } from 'uuid';
import type { SessionLogEntryEntity, SessionLogEntryKind } from '@main/contracts/session';
import type { BranchRepo, SessionLogEntryRepo } from '@main/contracts/session-repo';

/** 一个分支当前所在位置的快照。 */
export interface BranchSnapshot {
  /** 分支末端事件 id；空分支为 null。 */
  tipEventId: string | null;
  /** 从根到末端的事件序列，不认识的 kind 已被丢弃。 */
  entries: SessionLogEntry[];
}

/** 追加一条事件所需的业务字段；id、时间、父指针由持久化层补齐。 */
export interface SessionLogEntryDraft {
  /** 事件种类。 */
  kind: SessionLogEntryKind;
  /** 该种类专属字段，结构由调用方与 `rowToEntry` 的读取映射共同约定。 */
  payload: unknown;
  /** 事件 id；省略时生成。消息需要复用流式 id 时传入。 */
  id?: string;
}

/** 分支日志的持久化入口：读链、追加与删除回收。 */
export interface SessionPersistence {
  /** 读取某个分支当前所在位置的完整日志。 */
  load(branchId: string): BranchSnapshot;
  /** 把一条事件追加到分支末端，返回落库后的记录。 */
  append(branchId: string, draft: SessionLogEntryDraft): SessionLogEntry;
  /**
   * 删除分支并回收只被它引用的事件。
   *
   * @returns 被回收的记录数量，以及这些记录引用过、已无人可达的附件 id
   */
  drop(branchId: string): { count: number; attachmentIds: string[] };
}

/**
 * 把库中的一行事件还原为内存结构。
 * payload 在 db 层以 unknown 存储，此处按 kind 收窄；未知 kind 返回 null 由调用方丢弃。
 */
function rowToEntry(row: SessionLogEntryEntity): SessionLogEntry | null {
  const base = {
    id: row.id,
    parentId: row.parentId,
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

/** 从消息 entry 的 payload 里提取它引用的图片附件 id。 */
function extractAttachmentIds(rows: SessionLogEntryEntity[]): string[] {
  const ids: string[] = [];
  for (const row of rows) {
    if (row.kind !== 'message') continue;
    const message = row.payload as AgentMessage;
    if (!Array.isArray(message.content)) continue;
    for (const block of message.content) {
      if (block.type === 'image') ids.push(block.attachmentId);
    }
  }
  return ids;
}

/**
 * 基于两个仓储的分支日志实现。
 *
 * 这里是仓储之上唯一的会话日志入口：不持有每分支的内存副本，append 的 parent
 * 由仓储在事务中读取分支 tip 后写入，因此调用方只需要 branchId。
 */
export class RepositorySessionPersistence implements SessionPersistence {
  constructor(
    private readonly branchRepo: BranchRepo,
    private readonly entryRepo: SessionLogEntryRepo
  ) {}

  /** 读取某个分支当前所在位置的完整日志。 */
  load(branchId: string): BranchSnapshot {
    const tipEventId = this.branchRepo.findTipEventId(branchId);
    if (tipEventId === null) {
      return { tipEventId: null, entries: [] };
    }
    return { tipEventId, entries: this.walkUp(tipEventId) };
  }

  /** 把一条事件追加到分支末端，返回落库后的记录。 */
  append(branchId: string, draft: SessionLogEntryDraft): SessionLogEntry {
    return this.appendAtTip(branchId, draft.kind, draft.payload, draft.id);
  }

  /** 删除分支并回收只被它引用的事件。 */
  drop(branchId: string): { count: number; attachmentIds: string[] } {
    const tipEventId = this.branchRepo.findTipEventId(branchId);
    const unreachableRows =
      tipEventId === null ? [] : this.collectUnreachableRows(tipEventId, branchId);

    // 分支与事件的删除在同一个事务里；附件属于另一个聚合，由调用方拿到 id 后清理
    this.branchRepo.deleteWithEvents({
      id: branchId,
      eventIds: unreachableRows.map(row => row.id),
    });

    return {
      count: unreachableRows.length,
      attachmentIds: extractAttachmentIds(unreachableRows),
    };
  }

  /** 构造一条追加在分支 tip 上的事件，返回转化后的记录。 */
  private appendAtTip(
    branchId: string,
    kind: SessionLogEntryKind,
    payload: unknown,
    id = uuidv4()
  ): SessionLogEntry {
    const row = this.entryRepo.appendToTip({
      sessionId: branchId,
      id,
      kind,
      payload,
      now: Date.now(),
    });

    const entry = rowToEntry(row);
    if (!entry) {
      throw new Error(`无法还原事件: ${id}`);
    }
    return entry;
  }

  /**
   * 沿父指针从某条记录回溯到根，再反转成「根 → 末端」的顺序。
   * 不认识的 kind 直接丢弃，但父指针取自原始行，所以中间被丢弃也不会断链。
   *
   * TODO: 这里逐条 findById 是 O(n) 次查询，长分支可以改成递归 CTE 一次取回；
   * 当前先保持实现简单，属于后续性能优化。
   */
  private walkUp(tipEventId: string): SessionLogEntry[] {
    const entries: SessionLogEntry[] = [];
    let cursor: string | null = tipEventId;
    while (cursor !== null) {
      const row = this.entryRepo.findById(cursor);
      // 父指针断了就到此为止，避免死循环
      if (!row) break;
      const entry = rowToEntry(row);
      if (entry) entries.push(entry);
      cursor = row.parentId;
    }
    return entries.reverse();
  }

  /**
   * 从某个分支末端向上收集不可达的事件行。
   *
   * 沿父指针往上走，遇到「还有别的孩子」或「还有别的分支把它当末端」就停下：
   * 那个节点及其祖先仍被别的分支可达，必须保留；它更靠近末端的那些节点已无人引用，可以删。
   * 向上走时要排除「自己是从哪个孩子走上来的」，否则每个节点都会因为那个孩子而被误判成有别的孩子。
   *
   * 检查分支 tip 时必须排除正在删除的分支自己，否则第一个节点就会命中自身，
   * 导致任何事件都回收不掉。
   */
  private collectUnreachableRows(tipEventId: string, branchId: string): SessionLogEntryEntity[] {
    const rows: SessionLogEntryEntity[] = [];
    let cursor: string | null = tipEventId;
    let cameFrom: string | null = null;

    while (cursor !== null) {
      const row = this.entryRepo.findById(cursor);
      if (!row) break;

      const otherChildren = this.entryRepo.listChildIds(cursor).filter(id => id !== cameFrom);
      if (otherChildren.length > 0 || this.branchRepo.existsByTipEventId(cursor, branchId)) {
        break;
      }

      rows.push(row);
      cameFrom = cursor;
      cursor = row.parentId;
    }
    return rows;
  }
}
