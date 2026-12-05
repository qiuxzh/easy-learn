import type {
  BranchCreate,
  BranchEntity,
  SessionLogEntryAppend,
  SessionLogEntryEntity,
} from './session';

/**
 * 分支的持久化接口。
 *
 * 分支是聚合根：删除分支时，事件的可达性回收也归这里管，跨表写入在实现内部包事务。
 */
export interface BranchRepo {
  /** 新建分支。 */
  create(input: BranchCreate): BranchEntity;
  /** 按 id 查询分支。 */
  findById(id: string): BranchEntity | undefined;
  /** 持久分支列表；chat/temp/subagent 由调用方过滤。 */
  listPersistent(): BranchEntity[];
  /** 某个对话下的全部分支。 */
  listByChat(chatId: string): BranchEntity[];
  /** 修改分支标题。 */
  updateTitle(input: { id: string; title: string }): void;
  /** 取分支当前末端；空分支返回 null。 */
  findTipEventId(id: string): string | null;
  /**
   * 是否还有别的分支把该事件当作末端。
   *
   * @param excludeBranchId 删除分支时传被删分支自身，避免把自身算成引用
   */
  existsByTipEventId(tipEventId: string, excludeBranchId?: string): boolean;
  /**
   * 删除分支并回收给定的事件，同一事务。
   *
   * @param input.id 要删除的分支
   * @param input.eventIds 已判定为不可达、可以一并删除的事件
   */
  deleteWithEvents(input: { id: string; eventIds: string[] }): void;
}

/** @deprecated 使用 BranchRepo。 */
export type SessionRepo = BranchRepo;

/** 分支日志中事件的持久化接口。 */
export interface SessionLogEntryRepo {
  /** 按 id 查询事件。 */
  findById(id: string): SessionLogEntryEntity | undefined;
  /** 某个事件的直接子节点 id，用于分叉点判断与可达性回收。 */
  listChildIds(parentId: string): string[];
  /**
   * 在分支当前末端追加事件并把分支引用移到它上面，同一事务。
   *
   * 父指针由实现从分支行读取，调用方不需要维护 tip。
   *
   * @returns 落库后的事件
   * @throws 分支不存在，事务整体回滚，避免留下没有分支引用的孤儿事件
   */
  appendToTip(input: SessionLogEntryAppend): SessionLogEntryEntity;
  /** 删除若干事件，用于可达性回收。 */
  deleteByIds(ids: string[]): void;
}
