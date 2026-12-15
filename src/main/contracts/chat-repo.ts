import type { ChatCreate, ChatEntity } from './chat';

/** 对话的持久化接口。 */
export interface ChatRepo {
  /** 新建对话。 */
  create(input: ChatCreate): ChatEntity;
  /** 按 id 查询。 */
  findById(id: string): ChatEntity | undefined;
  /** 全部持久对话，按最近活跃倒序。 */
  listPersistent(): ChatEntity[];
  /** 更新对话标题。 */
  updateTitle(input: { id: string; title: string; now: number }): void;
  /** 更新最后一次活跃的持久分支。 */
  updateLastUpdatedBranch(input: {
    id: string;
    lastUpdatedBranchId: string | null;
    now: number;
  }): void;
  /** 删除对话行；分支与事件的回收由调用方负责。 */
  delete(id: string): void;
}
