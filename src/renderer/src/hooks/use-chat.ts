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
  /** 临时分支：关闭界面时连同分支与消息一起删除 */
  ephemeral?: boolean;
  /** 懒创建临时分支所属的对话；临时分支必须属于对话，null 会在发送时被拒绝 */
  chatId?: string | null;
  /** 预创建的分支 id：挂载时直接加载它，而不是随机开一个空分支 */
  initialBranchId?: string;
  /** 初始分支加载失败时通知宿主关闭界面 */
  onLoadError?: () => void;
}

/**
 * useChat：每个对话界面（SideChat / ChatPage / TempChatPanel）独享一份聊天状态。
 * - activeSessionId 是当前分支 id；本项目中 session 与 branch 同义
 * - messages / isStreaming 从 chatStore 派生（订阅驱动）
 * - 组件卸载时 release 当前分支；临时分支额外删除库中的分支与 event
 */
export function useChat({
  ephemeral = false,
  chatId = null,
  initialBranchId,
  onLoadError,
}: ChatOptions = {}) {
  const [activeSessionId, setActiveSessionId] = useState<string>(
    () => initialBranchId ?? crypto.randomUUID()
  );
  /** 当前对话；新建会话尚未落库时为 null */
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  /** 正在从库里载入要切换到的会话；期间消息区只显示加载态 */
  const [isLoadingSession, setIsLoadingSession] = useState(() =>
    Boolean(initialBranchId && !useChatStore.getState().sessionsMap[initialBranchId])
  );

  // ref 用于在回调中读取当前 activeSessionId（通过 useEffect 同步，避开 render 赋值限制）
  const activeRef = useRef<string>(activeSessionId);
  /** 组件是否仍然挂载；StrictMode 的模拟卸载会先 false 再 true，真正卸载保持 false */
  const mountedRef = useRef(true);
  useEffect(() => {
    activeRef.current = activeSessionId;
  }, [activeSessionId]);

  /** 卸载清理要能判断该释放还是销毁；effect 闭包读不到最新 props，用 ref 同步 */
  const ephemeralRef = useRef(ephemeral);
  useEffect(() => {
    ephemeralRef.current = ephemeral;
  }, [ephemeral]);

  // 从 store 派生：聊天视图 / 分支状态
  const view = useChatStore(s => s.sessionsMap[activeSessionId]?.view);
  const traces = view?.traces ?? EMPTY_TRACES;
  const preamble = view?.preamble ?? EMPTY_PREAMBLE;
  const isStreaming = view?.runtime.isStreaming ?? false;

  /** 加载失败回调可能在加载期间变化，用 ref 读取最新值，避免重新触发加载 */
  const onLoadErrorRef = useRef(onLoadError);
  useEffect(() => {
    onLoadErrorRef.current = onLoadError;
  }, [onLoadError]);

  /** 延迟删除的计时器：StrictMode 的模拟卸载不能立刻删掉预创建分支 */
  const deleteTimerRef = useRef<number | null>(null);
  /** 初始分支加载的代号；StrictMode 重跑 effect 时旧加载必须失效 */
  const loadGenerationRef = useRef(0);

  /** 组件卸载：释放当前会话；临时分支连同挂载时的分支一起删除。 */
  useEffect(() => {
    mountedRef.current = true;
    // StrictMode 会先模拟一次卸载；取消上一轮挂起的删除
    if (deleteTimerRef.current !== null) {
      window.clearTimeout(deleteTimerRef.current);
      deleteTimerRef.current = null;
    }

    // 挂载时的会话 id；后续分支可能被替换，清理时必须删最初那个临时分支
    const ephemeralSessionId = activeRef.current;

    return () => {
      mountedRef.current = false;
      const currentId = activeRef.current;
      if (currentId) {
        useChatStore.getState().releaseSession(currentId);
      }
      if (!ephemeralRef.current) return;
      useChatStore.getState().removeSession(ephemeralSessionId);
      // 延迟到下一个任务：StrictMode 的模拟卸载会紧接着重新挂载
      deleteTimerRef.current = window.setTimeout(() => {
        deleteTimerRef.current = null;
        window.api
          .deleteBranch({ branchId: ephemeralSessionId })
          .catch((error: unknown) => {
            console.error('[useChat] 临时分支删除失败:', error);
          })
          .finally(() => {
            useChatStore.getState().removeSession(ephemeralSessionId);
          });
      }, 0);
    };
  }, []);

  /** 预创建分支：挂载时加载并占有它；失败时通知宿主关闭界面 */
  useEffect(() => {
    if (!initialBranchId) return;

    // 每次跑 effect 都换一代；StrictMode 重跑时旧加载完成后不能再动 store
    loadGenerationRef.current += 1;
    const generation = loadGenerationRef.current;
    let disposed = false;
    const store = useChatStore.getState();
    const existing = store.sessionsMap[initialBranchId];

    if (existing) {
      if (existing.isOccupied) {
        toast.error('该分支正在别处使用');
        onLoadErrorRef.current?.();
        return;
      }
      if (!store.claimSession(initialBranchId)) {
        toast.error('该分支正在别处使用');
        onLoadErrorRef.current?.();
        return;
      }
      // 已有的会话不需要 loadSession，但挂载时可能因为 store 里还没有它而把加载态置为 true
      queueMicrotask(() => {
        if (mountedRef.current && generation === loadGenerationRef.current) {
          setIsLoadingSession(false);
        }
      });
      return;
    }

    void (async () => {
      try {
        await store.loadSession(initialBranchId);
        // 真正卸载后到达的加载结果要清掉，否则会在 store 里留下不可见的会话
        if (!mountedRef.current) {
          useChatStore.getState().removeSession(initialBranchId);
          return;
        }
        // 已经有新一轮 effect 接管时，旧加载不能删掉新会话
        if (generation !== loadGenerationRef.current) return;
        if (disposed) {
          useChatStore.getState().removeSession(initialBranchId);
          return;
        }
        if (!useChatStore.getState().sessionsMap[initialBranchId]) {
          toast.error('加载分支失败，请重试');
          onLoadErrorRef.current?.();
          return;
        }
        if (!useChatStore.getState().claimSession(initialBranchId)) {
          toast.error('该分支正在别处使用');
          onLoadErrorRef.current?.();
        }
      } finally {
        if (mountedRef.current && !disposed && generation === loadGenerationRef.current) {
          setIsLoadingSession(false);
        }
      }
    })();

    return () => {
      disposed = true;
    };
  }, [initialBranchId]);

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

    const branchId = chat.lastUpdatedBranchId ?? chat.branches[0]?.id;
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
          chatId: chatId ?? undefined,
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
    [chatId, ephemeral]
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
