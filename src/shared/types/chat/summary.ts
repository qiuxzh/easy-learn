/** 分支运行状态：空闲、流式运行、等待用户处理。 */
export type RunStatus = 'idle' | 'running' | 'pending';

/** 分支摘要。 */
export interface BranchSummary {
  id: string;
  chatId: string | null;
  title: string;
  forkEventId: string | null;
  /** 是否为临时分支；临时分支不进入 chat 的分支列表。 */
  ephemeral: boolean;
  runStatus: RunStatus;
  updatedAt: number;
}

/** 对话摘要：用户可见的容器，包含其下所有持久分支。 */
export interface ChatSummary {
  id: string;
  title: string;
  /** 最后一次更新的持久分支；前端用作默认打开分支，不表示当前查看分支。 */
  lastUpdatedBranchId: string | null;
  branches: BranchSummary[];
  /** 聚合状态：任一分支 pending 为 pending，否则任一 running 为 running。 */
  runStatus: RunStatus;
  createdAt: number;
  updatedAt: number;
}
