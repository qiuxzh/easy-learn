import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

/** 一个浮动聊天窗的实例；branchId 只在分支型浮窗里存在。 */
export interface FloatingChatSpec {
  id: string;
  /** 浮窗位置/尺寸的稳定槽位；关闭后槽位可复用 */
  slot: number;
  mode: 'branch' | 'empty';
  branchId?: string;
  /** 临时分支所属的对话；空临时分支必须挂在当前 chat 下 */
  chatId?: string | null;
  /** 是否临时分支；临时分支关闭浮窗时删除，普通分支保留 */
  temporary: boolean;
  title?: string;
}

/** 找最小空闲槽位，避免多个浮窗共用同一个 localStorage 位置。 */
function nextSlot(floats: FloatingChatSpec[]): number {
  const used = new Set(floats.map(item => item.slot));
  let slot = 0;
  while (used.has(slot)) slot += 1;
  return slot;
}

/**
 * 页面级浮窗管理：只持有浮窗清单，不持有 useChat。
 *
 * 每个浮窗自己挂载 TempChatPanel；临时分支关闭时删除，普通分支保留。
 */
export function useFloatingChats() {
  const [floats, setFloats] = useState<FloatingChatSpec[]>([]);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const openEmpty = useCallback((chatId?: string | null) => {
    setFloats(prev => [
      ...prev,
      {
        id: crypto.randomUUID(),
        slot: nextSlot(prev),
        mode: 'empty',
        chatId: chatId ?? null,
        temporary: true,
        title: '从空白开始',
      },
    ]);
  }, []);

  const openBranch = useCallback(async (sourceBranchId: string, forkRunId?: string) => {
    try {
      const branch = await window.api.createTempBranch({ sourceBranchId, forkRunId });
      if (!mountedRef.current) {
        void window.api.deleteBranch({ branchId: branch.id });
        return;
      }
      setFloats(prev => [
        ...prev,
        {
          id: crypto.randomUUID(),
          slot: nextSlot(prev),
          mode: 'branch',
          branchId: branch.id,
          chatId: branch.chatId,
          temporary: true,
          title: '接续当前分支',
        },
      ]);
    } catch {
      toast.error('打开临时聊失败，请重试');
    }
  }, []);

  /** 打开已有的正常分支，不新建、不切换任何 chat 的 lastUpdatedBranchId。 */
  const openExistingBranch = useCallback(
    (branchId: string, chatId: string | null, title: string) => {
      setFloats(prev => [
        ...prev,
        {
          id: crypto.randomUUID(),
          slot: nextSlot(prev),
          mode: 'branch',
          branchId,
          chatId,
          temporary: false,
          title,
        },
      ]);
    },
    []
  );

  const close = useCallback((id: string) => {
    setFloats(prev => prev.filter(item => item.id !== id));
  }, []);

  return { floats, openEmpty, openBranch, openExistingBranch, close };
}
