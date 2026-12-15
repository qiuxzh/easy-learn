import { useCallback, useState } from 'react';
import { toast } from 'sonner';
import type { ForkBranchTarget } from '@shared/api/chat-api';
import { ForkBranchDialog } from '@/components/chat/ForkBranchDialog';
import { useChatStore } from '@/stores/chat-store';

/** useForkBranch 的入参。 */
interface UseForkBranchOptions {
  /** 从哪个分支 fork；未提供时不具备分支能力 */
  branchId?: string;
  /** 创建成功后的回调，宿主据此切到新分支 */
  onForked?: (branchId: string, chatId: string) => void;
}

interface ForkPoint {
  forkRunId: string;
  target: ForkBranchTarget;
  defaultTitle: string;
}

/**
 * useForkBranch：trace 级分支的交互与请求。
 *
 * 同一个入口同时支持「当前对话内分支」和「从这轮新建对话」；
 * 名称弹窗与提示都在这里收口，消息列表只负责把 run_end 分支点交进来。
 */
export function useForkBranch({ branchId, onForked }: UseForkBranchOptions) {
  const [point, setPoint] = useState<ForkPoint | null>(null);
  const [pending, setPending] = useState(false);

  const requestFork = useCallback(
    (forkRunId: string, target: ForkBranchTarget) => {
      if (branchId === undefined) return;

      const chats = useChatStore.getState().chats;
      const chat = chats.find(item => item.branches.some(branch => branch.id === branchId));
      const branch = chat?.branches.find(item => item.id === branchId);
      const sourceTitle = chat?.title || branch?.title || '分支';
      const defaultTitle =
        target === 'same-chat'
          ? `分支${(chat?.branches.length ?? 1) + 1}`
          : `${sourceTitle} (分支)`;
      setPoint({ forkRunId, target, defaultTitle });
    },
    [branchId]
  );

  const confirmFork = useCallback(
    async (title: string) => {
      if (branchId === undefined || point === null) return;

      setPending(true);
      try {
        const { chat, branch } = await window.api.forkBranch({
          sourceBranchId: branchId,
          forkRunId: point.forkRunId,
          target: point.target,
          title,
        });
        useChatStore.getState().upsertChat(chat);
        toast.success(point.target === 'same-chat' ? '分支已创建' : '新对话已创建');
        setPoint(null);
        onForked?.(branch.id, chat.id);
      } catch {
        toast.error('创建分支失败，请重试');
      } finally {
        setPending(false);
      }
    },
    [branchId, point, onForked]
  );

  const forkDialog =
    point === null ? null : (
      <ForkBranchDialog
        target={point.target}
        defaultTitle={point.defaultTitle}
        pending={pending}
        onOpenChange={open => {
          if (!open && !pending) setPoint(null);
        }}
        onConfirm={confirmFork}
      />
    );

  return { requestFork, forkDialog };
}
