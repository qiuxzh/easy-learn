/** 分支运行状态：空闲、流式运行、等待用户处理。 */
export type RunStatus = 'idle' | 'running' | 'pending';

/** 分支摘要。 */
export interface BranchSummary {
  id: string;
  chatId: string | null;
  title: string;
  parentBranchId: string | null;
  forkEventId: string | null;
  runStatus: RunStatus;
  updatedAt: number;
}

/** 对话摘要：用户可见的容器，包含其下所有分支。 */
export interface ChatSummary {
  id: string;
  title: string;
  activeBranchId: string | null;
  branches: BranchSummary[];
  /** 聚合状态：任一分支 pending 为 pending，否则任一 running 为 running。 */
  runStatus: RunStatus;
  createdAt: number;
  updatedAt: number;
}
