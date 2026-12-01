import { describe, expect, it } from 'vitest';
import type { ChatFeedEvent } from '@shared/types/chat/session';
import { useChatStore } from '../chat-store';

const RUN_END_FEED: ChatFeedEvent = {
  channel: 'log',
  entry: {
    kind: 'run_end',
    id: 'r1',
    runId: 'run-1',
    status: 'completed',
    startedAt: 1,
    endedAt: 2,
    timestamp: 2,
  },
};

describe('chat-store', () => {
  it('释放视图后保留分支运行态，避免列表回退到过期快照', () => {
    const store = useChatStore.getState();

    store.beginRequest('branch-a');
    store.applyFeed('branch-a', RUN_END_FEED);
    store.releaseSession('branch-a');

    expect(useChatStore.getState().sessionsMap['branch-a']).toBeUndefined();
    expect(useChatStore.getState().branchRunStatus['branch-a']).toBe('idle');
  });
});
