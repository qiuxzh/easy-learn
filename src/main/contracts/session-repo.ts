import type {
  SessionCreate,
  SessionLogEntryAppend,
  SessionLogEntryEntity,
  SessionEntity,
} from './session';

/**
 * 会话的持久化接口。
 *
 * 会话是聚合根：删除会话时，事件的可达性回收也归这里管，跨表写入在实现内部包事务。
 */
export interface SessionRepo {
  /** 新建会话。 */
  create(input: SessionCreate): SessionEntity;
  /** 按 id 查询会话。 */
  findById(id: string): SessionEntity | undefined;
  /** 会话列表用：排除临时会话，按最近活跃倒序。 */
  listPersistent(): SessionEntity[];
  /** 修改标题。 */
  updateTitle(input: { id: string; title: string }): void;
  /** 取会话当前分支末端；空会话返回 null。 */
  findTipEventId(id: string): string | null;
  /** 是否还有会话把该事件当作分支末端。 */
  existsByTipEventId(tipEventId: string): boolean;
  /**
   * 删除会话并回收给定的事件，同一事务。
   *
   * @param input.id 要删除的会话
   * @param input.eventIds 已判定为不可达、可以一并删除的事件
   */
  deleteWithEvents(input: { id: string; eventIds: string[] }): void;
}

/** 会话日志中事件的持久化接口。 */
export interface SessionLogEntryRepo {
  /** 按 id 查询事件。 */
  findById(id: string): SessionLogEntryEntity | undefined;
  /** 某个事件的直接子节点 id，用于分叉点判断与可达性回收。 */
  listChildIds(parentId: string): string[];
  /**
   * 追加事件并把会话引用移到它上面，同一事务。
   *
   * @returns 落库后的事件
   * @throws 会话不存在，事务整体回滚，避免留下没有分支引用的孤儿事件
   */
  appendAndMoveTip(input: SessionLogEntryAppend): SessionLogEntryEntity;
  /** 删除若干事件，用于可达性回收。 */
  deleteByIds(ids: string[]): void;
}
