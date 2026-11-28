import type { ChatFeedPayload } from '@shared/api/chat-api';
import type { ChatFeedEvent } from '@shared/types/chat/session';
import { useSessionStore } from '@/stores/session-store';

/**
 * chatStreamController：会话推送事件的唯一入口。
 *
 * 只把主进程推来的 feed 交给 sessionStore 的 reducer；
 * 持久记录与临时事件的区别由 feed.channel 表达，这里不做二次翻译。
 */

let initialized = false;

/** 流式 token 合批窗口。约 20fps，既能跟上输出，又避免每个 token 触发一次渲染。 */
const FLUSH_DELAY_MS = 50;

let pending: ChatFeedPayload[] = [];
let flushTimer: number | undefined;

/** 立即清空队列并交给 store；一次 set 内应用整批事件。 */
function flushPendingFeeds(): void {
  if (flushTimer !== undefined) {
    window.clearTimeout(flushTimer);
    flushTimer = undefined;
  }
  if (pending.length === 0) return;

  const batch = pending;
  pending = [];
  useSessionStore.getState().applyFeeds(batch);
}

/**
 * 日志记录和 run_start 是状态边界，立即 flush，避免 run_end 被延迟到下一帧；
 * 普通 token 延迟到合批窗口结束时统一应用。
 */
function shouldFlushImmediately(feed: ChatFeedEvent): boolean {
  return (
    feed.channel === 'log' || (feed.channel === 'transient' && feed.event.type === 'run_start')
  );
}

function handleChatFeed(payload: ChatFeedPayload): void {
  pending.push(payload);

  if (shouldFlushImmediately(payload.feed)) {
    flushPendingFeeds();
    return;
  }

  if (flushTimer === undefined) {
    flushTimer = window.setTimeout(flushPendingFeeds, FLUSH_DELAY_MS);
  }
}

/** 订阅后端推送。应用启动时调用一次，重复调用只生效一次。 */
export function ensureChatStreamControllerInitialized(): void {
  if (initialized) return;
  initialized = true;

  window.api.onChatFeed(handleChatFeed);
}
