import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import type { ChatFeedPayload, CreatedChat, OpenChatResult } from '@shared/api/chat-api';
import type { ChatFeedEvent } from '@shared/types/chat/session';
import type { ChatSummary, RunStatus } from '@shared/types/chat/summary';
import type { ChatViewState } from '@/types/chat-view';
import {
  applyChatFeed,
  createEmptyChatViewState,
  hydrateChatView,
} from '@/stores/chat-view-projection';

/**
 * chatStore：聊天渲染层使用的唯一状态中心。
 *
 * - chat 列表与分支树拓扑
 * - 每个分支的聊天视图
 * - 每个分支的运行态
 *
 * 所有消息投影都由 chat-view-projection 完成：历史与实时共用同一套规则。
 */

/** 单个分支的渲染层状态；session 在本项目中等价于 branch。 */
export interface SessionData {
  view: ChatViewState;
  /** 是否正被某个对话界面占用。同一分支同一时刻只允许一处显示。 */
  isOccupied: boolean;
}

interface ChatStoreState {
  /** 对话列表，按最近活跃倒序。只存拓扑与元数据。 */
  chats: ChatSummary[];
  /** 分支 id → 该分支的视图；key 是 branchId。 */
  sessionsMap: Record<string, SessionData>;
  /**
   * 分支 id → 运行时状态。
   *
   * 这是分支状态的唯一投影来源：即使分支视图没有载入（不在 sessionsMap），
   * chat 列表、分支树也都能从这里读到 running/pending。
   */
  branchRunStatus: Record<string, RunStatus>;

  // ───────── chat 列表 ─────────
  /** 从主进程加载对话列表，并用后端快照补齐尚未有实时状态的分支。 */
  loadChats: () => Promise<void>;
  /** 用 fork/open 返回的最新 chat 替换本地项。 */
  upsertChat: (chat: ChatSummary) => void;
  /** 首次发送新建对话后，用最小信息插入列表。 */
  upsertCreatedChat: (chat: CreatedChat) => void;
  /** 本地更新对话标题，不重拉列表。 */
  updateChatTitle: (chatId: string, title: string) => void;
  /** 本地更新分支标题，不重拉列表。 */
  updateBranchTitle: (branchId: string, title: string) => void;
  /** 本地删除一个对话，同时清理其分支视图与运行状态。 */
  removeChat: (chatId: string) => void;
  /** 本地删除一个分支，同时清理视图与运行状态；对话没有分支时一并删除。 */
  removeBranch: (branchId: string) => void;

  // ───────── 会话生命周期 ─────────
  /** 从主进程载入完整日志并投影成聊天视图。 */
  loadSession: (sessionId: string) => Promise<void>;
  /** 打开对话并载入其当前分支；返回 chat 与当前分支信息。 */
  loadChat: (chatId: string) => Promise<OpenChatResult>;
  /** 标记会话被当前对话界面占用；已被占用则返回 false。 */
  claimSession: (sessionId: string) => boolean;
  /** 解除占用；会话空闲且无内容时一并删除缓存。 */
  releaseSession: (sessionId: string) => boolean;
  /** 无条件删除本地会话缓存。 */
  removeSession: (sessionId: string) => void;

  // ───────── 运行与推送 ─────────
  /** 用户发送消息时调用：置流式与占用标志。 */
  beginRequest: (sessionId: string) => void;
  /** 发送失败时回滚：清流式与占用标志，空会话则删除。 */
  rollbackRequest: (sessionId: string) => void;
  /** 应用一条后端推送（持久记录或临时事件）。 */
  applyFeed: (sessionId: string, feed: ChatFeedEvent) => void;
  /**
   * 批量应用后端推送。流式 token 可能每秒上百条，逐条 set 会触发同样次数的 React 渲染；
   * 合批后只在一次 set 内改完所有 feed，订阅方只收到一次通知。
   */
  applyFeeds: (feeds: ReadonlyArray<ChatFeedPayload>) => void;
}

function createEmptySessionData(): SessionData {
  return {
    view: createEmptyChatViewState(),
    isOccupied: false,
  };
}

/** 若会话条目不存在则按默认值初始化并返回。 */
function ensureSessionData(
  sessionsMap: Record<string, SessionData>,
  sessionId: string
): SessionData {
  if (!sessionsMap[sessionId]) {
    sessionsMap[sessionId] = createEmptySessionData();
  }
  return sessionsMap[sessionId];
}

/** 会话视图是否还没有任何可展示内容。 */
function hasNoContent(view: ChatViewState): boolean {
  return view.traces.length === 0 && view.preamble.length === 0;
}

/** 会话既不在流式、也没被占用时删除条目以释放内存；返回是否真的删除。 */
function deleteSessionIfIdle(sessionsMap: Record<string, SessionData>, sessionId: string): boolean {
  const session = sessionsMap[sessionId];
  if (!session) return false;
  if (session.view.runtime.isStreaming || session.isOccupied) return false;

  delete sessionsMap[sessionId];
  return true;
}

/** 从 feed 里提取运行态边界；普通 token 不改变分支状态。 */
function runStatusFromFeed(feed: ChatFeedEvent): RunStatus | undefined {
  if (feed.channel === 'transient' && feed.event.type === 'run_start') return 'running';
  if (feed.channel === 'log' && feed.entry.kind === 'run_end') return 'idle';
  return undefined;
}

export const useChatStore = create<ChatStoreState>()(
  immer(set => ({
    chats: [],
    sessionsMap: {},
    branchRunStatus: {},

    loadChats: async () => {
      try {
        const chats = await window.api.listChats();
        set(state => {
          state.chats = chats;
          for (const chat of chats) {
            for (const branch of chat.branches) {
              // 已由 feed 建立的状态优先；只有首次见到的分支才吃后端快照。
              if (!(branch.id in state.branchRunStatus)) {
                state.branchRunStatus[branch.id] = branch.runStatus;
              }
            }
          }
        });
      } catch {
        /* ignore */
      }
    },

    upsertChat: chat => {
      set(state => {
        const index = state.chats.findIndex(item => item.id === chat.id);
        if (index >= 0) state.chats[index] = chat;
        else state.chats.unshift(chat);

        for (const branch of chat.branches) {
          if (!(branch.id in state.branchRunStatus)) {
            state.branchRunStatus[branch.id] = branch.runStatus;
          }
        }
      });
    },

    upsertCreatedChat: created => {
      const chat: ChatSummary = {
        id: created.chatId,
        title: created.title,
        lastUpdatedBranchId: created.lastUpdatedBranchId,
        branches: [created.branch],
        runStatus: created.branch.runStatus,
        createdAt: created.createdAt,
        updatedAt: created.updatedAt,
      };
      set(state => {
        const index = state.chats.findIndex(item => item.id === chat.id);
        if (index >= 0) state.chats[index] = chat;
        else state.chats.unshift(chat);

        if (!(created.branch.id in state.branchRunStatus)) {
          state.branchRunStatus[created.branch.id] = created.branch.runStatus;
        }
      });
    },

    updateChatTitle: (chatId, title) => {
      set(state => {
        const chat = state.chats.find(item => item.id === chatId);
        if (chat) chat.title = title;
      });
    },

    updateBranchTitle: (branchId, title) => {
      set(state => {
        for (const chat of state.chats) {
          const branch = chat.branches.find(item => item.id === branchId);
          if (!branch) continue;
          branch.title = title;
          return;
        }
      });
    },

    removeChat: chatId => {
      set(state => {
        const chat = state.chats.find(item => item.id === chatId);
        if (chat) {
          for (const branch of chat.branches) {
            delete state.sessionsMap[branch.id];
            delete state.branchRunStatus[branch.id];
          }
        }
        state.chats = state.chats.filter(item => item.id !== chatId);
      });
    },

    removeBranch: branchId => {
      set(state => {
        delete state.sessionsMap[branchId];
        delete state.branchRunStatus[branchId];

        for (const chat of state.chats) {
          const index = chat.branches.findIndex(branch => branch.id === branchId);
          if (index < 0) continue;
          chat.branches.splice(index, 1);
          if (chat.branches.length === 0) {
            state.chats = state.chats.filter(item => item.id !== chat.id);
          } else if (chat.lastUpdatedBranchId === branchId) {
            chat.lastUpdatedBranchId = chat.branches[0]?.id ?? null;
          }
          return;
        }
      });
    },

    loadSession: async sessionId => {
      try {
        const { entries, run } = await window.api.openBranch({ branchId: sessionId });
        const view = hydrateChatView(entries, run.isRunning);

        set(state => {
          state.sessionsMap[sessionId] = {
            view,
            isOccupied: false,
          };
          state.branchRunStatus[sessionId] = run.isRunning ? 'running' : 'idle';
        });
      } catch {
        /* ignore */
      }
    },

    loadChat: async chatId => {
      const result = await window.api.openChat({ chatId });
      const view = hydrateChatView(result.entries, result.run.isRunning);

      set(state => {
        state.sessionsMap[result.activeBranch.id] = {
          view,
          isOccupied: false,
        };
        state.branchRunStatus[result.activeBranch.id] = result.run.isRunning ? 'running' : 'idle';
      });
      return result;
    },

    beginRequest: sessionId => {
      set(state => {
        const session = ensureSessionData(state.sessionsMap, sessionId);
        session.view.runtime.isStreaming = true;
        session.isOccupied = true;
        state.branchRunStatus[sessionId] = 'running';
      });
    },

    rollbackRequest: sessionId => {
      set(state => {
        const session = state.sessionsMap[sessionId];
        if (!session) return;

        session.view.runtime.isStreaming = false;
        session.view.runtime.activeRunId = undefined;
        session.view.runtime.streamingMessageId = undefined;
        session.view.runtime.turn = 0;
        session.isOccupied = false;
        state.branchRunStatus[sessionId] = 'idle';
        if (hasNoContent(session.view)) {
          delete state.sessionsMap[sessionId];
        }
      });
    },

    applyFeed: (sessionId, feed) => {
      set(state => {
        const session = ensureSessionData(state.sessionsMap, sessionId);
        applyChatFeed(session.view, feed);
        const status = runStatusFromFeed(feed);
        if (status) state.branchRunStatus[sessionId] = status;
      });
    },

    applyFeeds: feeds => {
      if (feeds.length === 0) return;

      set(state => {
        for (const { branchId, feed } of feeds) {
          const session = ensureSessionData(state.sessionsMap, branchId);
          applyChatFeed(session.view, feed);
          const status = runStatusFromFeed(feed);
          if (status) state.branchRunStatus[branchId] = status;
        }
      });
    },

    claimSession: sessionId => {
      let success = false;
      set(state => {
        const session = state.sessionsMap[sessionId];
        if (!session) return;
        if (session.isOccupied) {
          success = false;
          return;
        }

        session.isOccupied = true;
        success = true;
      });
      return success;
    },

    releaseSession: sessionId => {
      let deleted = false;
      set(state => {
        const session = state.sessionsMap[sessionId];
        if (!session) return;

        session.isOccupied = false;
        // 只回收消息视图；运行态属于分支本身，离开界面后仍可能被列表订阅。
        deleted = deleteSessionIfIdle(state.sessionsMap, sessionId);
      });
      return deleted;
    },

    removeSession: sessionId => {
      set(state => {
        delete state.sessionsMap[sessionId];
        delete state.branchRunStatus[sessionId];
      });
    },
  }))
);
