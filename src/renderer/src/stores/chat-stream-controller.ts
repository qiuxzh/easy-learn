import type { ChatFeedPayload } from '@shared/api/chat-api';
import { useSessionStore } from '@/stores/session-store';

/**
 * chatStreamController：会话推送事件的唯一入口。
 *
 * 只把主进程推来的 feed 交给 sessionStore 的 reducer；
 * 持久记录与临时事件的区别由 feed.channel 表达，这里不做二次翻译。
 */

let initialized = false;

function handleChatFeed({ sessionId, feed }: ChatFeedPayload): void {
  useSessionStore.getState().applyFeed(sessionId, feed);
}

/** 订阅后端推送。应用启动时调用一次，重复调用只生效一次。 */
export function ensureChatStreamControllerInitialized(): void {
  if (initialized) return;
  initialized = true;

  window.api.onChatFeed(handleChatFeed);
}
