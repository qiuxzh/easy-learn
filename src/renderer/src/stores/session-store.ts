import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import type { ChatFeedEvent } from '@shared/types/chat/session';
import {
  applyFeed as applySessionFeed,
  createEmptySessionData,
  hydrateSession,
  type SessionData,
} from '@/stores/chat-feed-reducer';

/**
 * sessionStore：聊天渲染层使用的会话状态中心。
 *
 * - 以会话 id 为粒度存储
 * - 消息投影全部交给 chat-feed-reducer：历史与实时共用同一套规则
 * - 该 store 只负责会话生命周期（载入、占用、释放）与把推送应用到 reducer
 */

interface SessionState {
  /** 会话 id → 该会话的状态。 */
  sessionsMap: Record<string, SessionData>;

  // ───────── 会话生命周期 ─────────
  /** 从主进程载入完整日志并投影成 UI 消息。 */
  loadSession: (sessionId: string) => Promise<void>;
  /** 标记会话被当前对话界面占用；已被占用则返回 false。 */
  claimSession: (sessionId: string) => boolean;
  /** 解除占用；会话空闲且无消息时一并删除缓存。 */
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

/** 会话既不在流式、也没被占用时删除条目以释放内存；返回是否真的删除。 */
function deleteSessionIfIdle(sessionsMap: Record<string, SessionData>, sessionId: string): boolean {
  const session = sessionsMap[sessionId];
  if (!session) return false;
  if (session.isStreaming || session.isOccupied) return false;

  delete sessionsMap[sessionId];
  return true;
}

export const useSessionStore = create<SessionState>()(
  immer(set => ({
    sessionsMap: {},

    loadSession: async sessionId => {
      try {
        const { entries, run } = await window.api.openSession({ sessionId });
        set(state => {
          const session = hydrateSession(entries);
          session.isStreaming = run.isRunning;
          state.sessionsMap[sessionId] = session;
        });
      } catch {
        /* ignore */
      }
    },

    beginRequest: sessionId => {
      set(state => {
        const session = ensureSessionData(state.sessionsMap, sessionId);
        session.isStreaming = true;
        session.isOccupied = true;
      });
    },

    rollbackRequest: sessionId => {
      set(state => {
        const session = state.sessionsMap[sessionId];
        if (!session) return;

        session.isStreaming = false;
        session.isOccupied = false;
        session.activeRunId = undefined;
        session.streamingMessageId = undefined;
        session.turn = 0;
        if (session.messages.length === 0) {
          delete state.sessionsMap[sessionId];
        }
      });
    },

    applyFeed: (sessionId, feed) => {
      set(state => {
        const session = ensureSessionData(state.sessionsMap, sessionId);
        applySessionFeed(session, feed);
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
