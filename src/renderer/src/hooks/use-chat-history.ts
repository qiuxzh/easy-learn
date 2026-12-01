import { useCallback, useEffect } from 'react';
import { toast } from 'sonner';
import { BranchOccupiedError, type ChatController } from '@/hooks/use-chat';
import { useChatStore } from '@/stores/chat-store';

/**
 * useChatHistory：chat 列表与分支树的状态和操作。
 *
 * 数据直接订阅 chatStore；所有写操作成功后只更新 store，不广播事件、不重拉列表。
 * 切换后的占用提示、重命名/删除失败提示、删除后的落点都在这里收口。
 */
export function useChatHistory(chat: ChatController) {
  const { activeChatId, activeSessionId, switchChat, switchSession, resetSession } = chat;
  const chats = useChatStore(state => state.chats);
  const loadChats = useChatStore(state => state.loadChats);

  useEffect(() => {
    void loadChats();
  }, [loadChats]);

  const selectChat = useCallback(
    async (chatId: string) => {
      try {
        await switchChat(chatId);
        return true;
      } catch (error) {
        if (error instanceof BranchOccupiedError) {
          toast.error(error.message);
        } else {
          toast.error('切换对话失败，请重试');
        }
        return false;
      }
    },
    [switchChat]
  );

  const selectBranch = useCallback(
    async (branchId: string, chatId: string) => {
      try {
        await switchSession(branchId, chatId);
        return true;
      } catch (error) {
        if (error instanceof BranchOccupiedError) {
          toast.error(error.message);
        } else {
          toast.error('切换分支失败，请重试');
        }
        return false;
      }
    },
    [switchSession]
  );

  const renameChat = useCallback(async (chatId: string, title: string) => {
    try {
      await window.api.renameChat({ chatId, title });
      useChatStore.getState().updateChatTitle(chatId, title);
    } catch (error) {
      toast.error('重命名对话失败，请重试');
      throw error;
    }
  }, []);

  const renameBranch = useCallback(async (branchId: string, title: string) => {
    try {
      await window.api.renameBranch({ branchId, title });
      useChatStore.getState().updateBranchTitle(branchId, title);
    } catch (error) {
      toast.error('重命名分支失败，请重试');
      throw error;
    }
  }, []);

  const deleteChat = useCallback(
    async (chatId: string) => {
      try {
        await window.api.deleteChat({ chatId });
      } catch {
        toast.error('删除对话失败，请重试');
        return;
      }

      useChatStore.getState().removeChat(chatId);
      if (chatId === activeChatId) resetSession();
      toast.success('对话已删除');
    },
    [activeChatId, resetSession]
  );

  const deleteBranch = useCallback(
    async (branchId: string) => {
      try {
        await window.api.deleteBranch({ branchId });
      } catch {
        toast.error('删除分支失败，请重试');
        return;
      }

      useChatStore.getState().removeBranch(branchId);

      if (branchId !== activeSessionId) {
        toast.success('分支已删除');
        return;
      }

      // 删的是当前分支：同 chat 还有分支就切过去，否则开新会话。
      const currentChat = activeChatId
        ? useChatStore.getState().chats.find(chat => chat.id === activeChatId)
        : undefined;
      const nextBranch = currentChat?.branches[0];
      if (nextBranch) {
        await switchSession(nextBranch.id, currentChat.id);
      } else {
        resetSession();
      }
      toast.success('分支已删除');
    },
    [activeChatId, activeSessionId, resetSession, switchSession]
  );

  return {
    chats,
    selectChat,
    selectBranch,
    renameChat,
    renameBranch,
    deleteChat,
    deleteBranch,
  };
}
