/** 用户可见的对话容器。 */
export interface ChatEntity {
  /** 对话唯一标识。 */
  id: string;
  /** 对话标题。 */
  title: string;
  /** 最后一次更新的持久分支；没有分支时为 null。 */
  lastUpdatedBranchId: string | null;
  /** 创建时间，Unix 毫秒。 */
  createdAt: number;
  /** 最近活跃时间，Unix 毫秒。 */
  updatedAt: number;
}

/** 新建对话所需的字段。 */
export interface ChatCreate {
  id: string;
  title: string;
  lastUpdatedBranchId?: string | null;
  now: number;
}
