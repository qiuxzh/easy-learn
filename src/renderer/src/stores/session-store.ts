import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import type { ChatFeedPayload } from '@shared/api/chat-api';
import type { ChatFeedEvent } from '@shared/types/chat/session';
import type { ChatViewState } from '@/types/chat-view';
import {
  applyChatFeed,
  createEmptyChatViewState,
  hydrateChatView,
} from '@/stores/chat-view-projection';

/**
 * sessionStore：聊天渲染层使用的会话状态中心。
 *
 * - 以 sessionId 为粒度存储
 * - 所有消息投影都由 chat-view-projection 完成：历史与实时共用同一套规则
 * - 该 store 只负责会话生命周期（载入、占用、释放）与把推送应用到视图
 */

/** 单个会话的渲染层状态。 */
export interface SessionData {
  view: ChatViewState;
  /** 是否正被某个对话界面占用。同一会话同一时刻只允许一处显示。 */
  isOccupied: boolean;
}

interface SessionState {
  /** 会话 id → 该会话的状态。 */
  sessionsMap: Record<string, SessionData>;

  // ───────── 会话生命周期 ─────────
  /** 从主进程载入完整日志并投影成聊天视图。 */
  loadSession: (sessionId: string) => Promise<void>;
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

export const useSessionStore = create<SessionState>()(
  immer(set => ({
    sessionsMap: {},

    loadSession: async sessionId => {
      try {
        const { entries, run } = await window.api.openSession({ sessionId });
        const view = hydrateChatView(entries, run.isRunning);

        set(state => {
          state.sessionsMap[sessionId] = {
            view,
            isOccupied: false,
          };
        });
      } catch {
        /* ignore */
      }
    },

    beginRequest: sessionId => {
      set(state => {
        const session = ensureSessionData(state.sessionsMap, sessionId);
        session.view.runtime.isStreaming = true;
        session.isOccupied = true;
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
        if (hasNoContent(session.view)) {
          delete state.sessionsMap[sessionId];
        }
      });
    },

    applyFeed: (sessionId, feed) => {
      set(state => {
        const session = ensureSessionData(state.sessionsMap, sessionId);
        applyChatFeed(session.view, feed);
      });
    },

    applyFeeds: feeds => {
      if (feeds.length === 0) return;

      set(state => {
        for (const { sessionId, feed } of feeds) {
          const session = ensureSessionData(state.sessionsMap, sessionId);
          applyChatFeed(session.view, feed);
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
        deleted = deleteSessionIfIdle(state.sessionsMap, sessionId);
      });
      return deleted;
    },

    removeSession: sessionId => {
      set(state => {
        delete state.sessionsMap[sessionId];
      });
    },
  }))
);
