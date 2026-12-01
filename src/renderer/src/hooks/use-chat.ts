import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import type { StreamSendRequest, StreamSendResponse } from '@shared/api/chat-api';
import type { ImageContent, ThinkingLevel } from '@shared/types/chat';
import type { ChatTrace, UIMessage } from '@/types/chat-view';
import type { ChatStatus } from '@/components/chat/message/utils';
import { useChatStore } from '@/stores/chat-store';

/** 发送一条消息：先乐观置运行态，失败时回滚。 */
async function sendChatMessage(params: StreamSendRequest): Promise<StreamSendResponse> {
  useChatStore.getState().beginRequest(params.branchId);
  try {
    return await window.api.sendMessage(params);
  } catch (error) {
    useChatStore.getState().rollbackRequest(params.branchId);
    throw error;
  }
}

/** 中止指定分支的运行；中止本身幂等，失败不向上抛。 */
async function abortChatStream(branchId: string): Promise<void> {
  try {
    await window.api.streamAbort({ branchId });
  } catch {
    // 即使这次调用失败，运行也会自行走到收尾
  }
}

/** 稳定的空数组引用，避免 zustand selector 每次返回新数组导致无限渲染 */
const EMPTY_TRACES: ChatTrace[] = [];
const EMPTY_PREAMBLE: UIMessage[] = [];

/** 分支已被另一个对话界面占用时抛出：同一分支同一时刻只允许一处打开 */
export class BranchOccupiedError extends Error {
  constructor() {
    super('该分支正在别处使用');
    this.name = 'BranchOccupiedError';
  }
}

/** 对话界面持有的会话配置 */
export interface ChatOptions {
  /** 临时会话：落库时打标记、不进会话列表，界面卸载时连库一起删除 */
  ephemeral?: boolean;
}

/**
 * useChat：每个对话界面（SideChat / ChatPage / TempSideChat）独享一份聊天状态。
 * - activeSessionId 是当前分支 id；本项目中 session 与 branch 同义
 * - messages / isStreaming 从 chatStore 派生（订阅驱动）
 * - 组件卸载时自动 release 当前分支；临时分支额外删除库中的分支与 event
 */
export function useChat({ ephemeral = false }: ChatOptions = {}) {
  const [activeSessionId, setActiveSessionId] = useState<string>(() => crypto.randomUUID());
  /** 当前对话；新建会话尚未落库时为 null */
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  /** 正在从库里载入要切换到的会话；期间消息区只显示加载态 */
  const [isLoadingSession, setIsLoadingSession] = useState(false);

  // ref 用于在回调中读取当前 activeSessionId（通过 useEffect 同步，避开 render 赋值限制）
  const activeRef = useRef<string>(activeSessionId);
  useEffect(() => {
    activeRef.current = activeSessionId;
  }, [activeSessionId]);

  // 从 store 派生：聊天视图 / 分支状态
  const view = useChatStore(s => s.sessionsMap[activeSessionId]?.view);
  const traces = view?.traces ?? EMPTY_TRACES;
  const preamble = view?.preamble ?? EMPTY_PREAMBLE;
  const isStreaming = view?.runtime.isStreaming ?? false;

  /** 卸载清理要能判断该释放还是销毁，而 effect 闭包里读不到最新 props，这里用 effect 同步 */
  const ephemeralRef = useRef(ephemeral);
  useEffect(() => {
    ephemeralRef.current = ephemeral;
  }, [ephemeral]);

  /** 组件卸载：释放当前会话；临时会话连同挂载时创建的那个会话一起销毁 */
  useEffect(() => {
    // 挂载时的会话 id 在这里取：分支会把 activeSessionId 换成持久会话，清理时按当前值删会误删
    const ephemeralSessionId = activeRef.current;

    return () => {
      const currentId = activeRef.current;
      if (currentId) {
        useChatStore.getState().releaseSession(currentId);
      }
      if (!ephemeralRef.current) return;
      // 临时会话会在组件销毁时移除
      useChatStore.getState().removeSession(ephemeralSessionId);
      // 首条消息之前库里没有会话行，删除对不存在的会话是空操作；失败时没有可提示的地方，残留行不影响列表
      window.api.deleteBranch({ branchId: ephemeralSessionId }).catch((error: unknown) => {
        console.error('[useChat] 临时会话删除失败:', error);
      });
    };
  }, []);

  /** 切到指定分支。已被其它对话界面占用时抛 BranchOccupiedError */
  const switchSession = useCallback(async (sessionId: string, chatId?: string) => {
    const oldId = activeRef.current;
    if (oldId === sessionId) {
      if (chatId) setActiveChatId(chatId);
      return;
    }

    const store = useChatStore.getState();

    // 占用检查
    const target = store.sessionsMap[sessionId];
    if (target?.isOccupied) {
      throw new BranchOccupiedError();
    }

    // 不在内存里时要读库：先亮加载态，读库期间消息区显示加载中而不是空白
    const needsLoad = !target;
    if (needsLoad) {
      setIsLoadingSession(true);
    }

    try {
      if (needsLoad) {
        await useChatStore.getState().loadSession(sessionId);
        if (!useChatStore.getState().sessionsMap[sessionId]) {
          throw new Error('加载会话失败，请重试');
        }
      }

      // 加载成功后再占有，避免同一会话被多个对话界面同时打开
      if (!useChatStore.getState().claimSession(sessionId)) {
        throw new BranchOccupiedError();
      }

      // 新会话就绪后再释放旧会话：中途失败时仍停留在原来的会话上
      if (oldId) {
        useChatStore.getState().releaseSession(oldId);
      }

      setActiveSessionId(sessionId);
      setActiveChatId(chatId ?? null);
    } finally {
      if (needsLoad) {
        setIsLoadingSession(false);
      }
    }
  }, []);

  /** 切到对话的当前分支；分支视图不在内存时从后端载入。 */
  const switchChat = useCallback(async (chatId: string) => {
    let chats = useChatStore.getState().chats;
    let chat = chats.find(item => item.id === chatId);
    if (!chat) {
      await useChatStore.getState().loadChats();
      chats = useChatStore.getState().chats;
      chat = chats.find(item => item.id === chatId);
    }
    if (!chat) throw new Error('对话不存在');

    const branchId = chat.activeBranchId ?? chat.branches[0]?.id;
    if (!branchId) throw new Error('对话没有可用分支');

    const oldId = activeRef.current;
    if (oldId === branchId) {
      setActiveChatId(chatId);
      return;
    }

    const store = useChatStore.getState();
    const target = store.sessionsMap[branchId];
    if (target?.isOccupied) throw new BranchOccupiedError();

    if (!target) {
      await store.loadChat(chatId);
    }

    if (!useChatStore.getState().claimSession(branchId)) {
      throw new BranchOccupiedError();
    }

    if (oldId) {
      useChatStore.getState().releaseSession(oldId);
    }
    setActiveSessionId(branchId);
    setActiveChatId(chatId);
  }, []);

  /**
   * 发送输入区产出的一条消息：思考级别随消息带出。
   * 失败提示与「首条消息后刷新会话列表」也只在这里处理一次。
   */
  const sendMessage = useCallback(
    async (payload: {
      content: string;
      images: ImageContent[];
      /** 本条消息引用的资料 id，由主进程按 id 组装提示文案 */
      resourceIds: string[];
      thinkingLevel: ThinkingLevel;
    }) => {
      try {
        const result = await sendChatMessage({
          branchId: activeRef.current,
          text: payload.content,
          images: payload.images,
          resourceIds: payload.resourceIds,
          thinkingLevel: payload.thinkingLevel,
          ephemeral,
        });
        // 首次发送新建对话时，用后端返回的最小信息插入列表。
        if (result.createdChat) {
          useChatStore.getState().upsertCreatedChat(result.createdChat);
          setActiveChatId(result.createdChat.chatId);
        }
      } catch {
        toast.error('发送消息失败，请重试');
      }
    },
    [ephemeral]
  );

  /** 中止当前流式响应 */
  const abortStream = useCallback(async () => {
    await abortChatStream(activeRef.current);
  }, []);

  /** 开启新会话：当前会话已有记录时才换新的 id，空会话不重复新建 */
  const startNewSession = useCallback(() => {
    const oldId = activeRef.current;
    const current = useChatStore.getState().sessionsMap[oldId];
    const isEmpty =
      !current ||
      (current.view.traces.length === 0 &&
        current.view.preamble.length === 0 &&
        !current.view.runtime.isStreaming);
    if (isEmpty) return;

    useChatStore.getState().releaseSession(oldId);
    setActiveSessionId(crypto.randomUUID());
    setActiveChatId(null);
  }, []);

  /**
   * 无条件换一个新会话。
   * 删除当前会话后要用它：那时会话已不在 store 里，startNewSession 会提前返回。
   */
  const resetSession = useCallback(() => {
    const oldId = activeRef.current;
    if (oldId) {
      useChatStore.getState().releaseSession(oldId);
    }
    setActiveSessionId(crypto.randomUUID());
    setActiveChatId(null);
  }, []);

  const chatStatus: ChatStatus = isStreaming ? 'streaming' : 'ready';

  return {
    view,
    traces,
    preamble,
    isStreaming,
    chatStatus,
    activeSessionId,
    activeChatId, // 激活的session分支对应的chat对话
    isLoadingSession,
    switchSession,
    switchChat,
    sendMessage,
    abortStream,
    startNewSession,
    resetSession,
  };
}

/** 一个对话界面持有的会话接口；SideChat / ChatPage 与共用零件之间用它传状态，避免逐字段透传 */
export type ChatController = ReturnType<typeof useChat>;
