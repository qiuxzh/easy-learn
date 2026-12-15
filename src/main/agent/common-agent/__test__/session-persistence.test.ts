import { beforeEach, describe, expect, it } from 'vitest';
import type {
  AssistantMessage,
  ImageContent,
  ToolResultMessage,
  UserMessage,
} from '@shared/types/chat';
import type { BranchKind } from '@main/contracts/session';
import { RepositorySessionPersistence } from '../session-persistence';
import { buildSessionProjection } from '../util/session-projection';
import { createFakeSessionRepos, type FakeSessionRepos } from './fake-session-repos';

/** 一条普通用户消息。 */
function userMessage(text: string): UserMessage {
  return { role: 'user', content: text, timestamp: 1 };
}

/** 一条带图片附件的用户消息。 */
function imageMessage(attachmentId: string): UserMessage {
  const content: UserMessage['content'] = [{ type: 'image', attachmentId } as ImageContent];
  return { role: 'user', content, timestamp: 1 };
}

/** 一条助手消息。 */
function assistantMessage(text: string): AssistantMessage {
  return {
    role: 'assistant',
    content: [{ type: 'text', text }],
    api: 'openai-completions',
    provider: 'deepseek',
    model: 'deepseek-chat',
    stopReason: 'stop',
    timestamp: 2,
  };
}

describe('RepositorySessionPersistence', () => {
  let repos: FakeSessionRepos;
  let persistence: RepositorySessionPersistence;

  beforeEach(() => {
    repos = createFakeSessionRepos();
    persistence = new RepositorySessionPersistence(repos.branchRepo, repos.entryRepo);
  });

  /** 建一条没有事件的分支；tip 可直接指向已有事件。 */
  function createBranch(
    id: string,
    tipEventId: string | null = null,
    kind: BranchKind = 'chat',
    ephemeral = false
  ): void {
    repos.branchRepo.create({ id, title: id, kind, ephemeral, tipEventId, now: 1 });
  }

  it('append 追加到分支 tip 并移动 tip', () => {
    createBranch('b');

    const first = persistence.append('b', {
      kind: 'message',
      payload: userMessage('一'),
    });
    const second = persistence.append('b', {
      kind: 'message',
      payload: userMessage('二'),
    });

    expect(first.kind).toBe('message');
    expect(first.parentId).toBeNull();
    expect(second.parentId).toBe(first.id);
    expect(persistence.load('b').entries.map(entry => entry.id)).toEqual([first.id, second.id]);
    expect(repos.branchRepo.findTipEventId('b')).toBe(second.id);
  });

  it('向不存在的分支追加时抛错', () => {
    expect(() =>
      persistence.append('missing', { kind: 'message', payload: userMessage('hi') })
    ).toThrow('分支不存在');
  });

  it('删除分支时回收独占事件', () => {
    createBranch('b');
    const first = persistence.append('b', {
      kind: 'message',
      payload: userMessage('一'),
    });
    const second = persistence.append('b', {
      kind: 'message',
      payload: userMessage('二'),
    });

    const result = persistence.drop('b');

    expect(result.count).toBe(2);
    expect(repos.entryRepo.findById(first.id)).toBeUndefined();
    expect(repos.entryRepo.findById(second.id)).toBeUndefined();
    expect(repos.branchRepo.findById('b')).toBeUndefined();
  });

  it('删除空分支只删分支行', () => {
    createBranch('empty', null, 'chat', true);

    expect(persistence.drop('empty')).toEqual({ count: 0, attachmentIds: [] });
    expect(repos.branchRepo.findById('empty')).toBeUndefined();
  });

  it('删除无新消息的分支时保留父分叉点', () => {
    createBranch('source');
    const first = persistence.append('source', {
      kind: 'message',
      payload: userMessage('一'),
    });
    const second = persistence.append('source', {
      kind: 'message',
      payload: userMessage('二'),
    });
    createBranch('temp', second.id, 'chat', true);

    expect(persistence.drop('temp').count).toBe(0);
    expect(repos.entryRepo.findById(second.id)).toBeDefined();
    expect(persistence.load('source').entries.map(entry => entry.id)).toEqual([
      first.id,
      second.id,
    ]);
  });

  it('删除父分支时保留无新消息子分支的分叉点', () => {
    createBranch('source');
    const first = persistence.append('source', {
      kind: 'message',
      payload: userMessage('一'),
    });
    const second = persistence.append('source', {
      kind: 'message',
      payload: userMessage('二'),
    });
    createBranch('temp', second.id, 'chat', true);

    expect(persistence.drop('source').count).toBe(0);
    expect(repos.entryRepo.findById(second.id)).toBeDefined();
    expect(persistence.load('temp').entries.map(entry => entry.id)).toEqual([first.id, second.id]);
  });

  it('父分支前进后删除时，子分支的分叉点仍保留', () => {
    createBranch('source');
    const shared = persistence.append('source', {
      kind: 'message',
      payload: userMessage('shared'),
    });
    const exclusive = persistence.append('source', {
      kind: 'message',
      payload: userMessage('exclusive'),
    });
    createBranch('temp', shared.id, 'chat', true);

    const result = persistence.drop('source');

    expect(result.count).toBe(1);
    expect(repos.entryRepo.findById(exclusive.id)).toBeUndefined();
    expect(repos.entryRepo.findById(shared.id)).toBeDefined();
    expect(persistence.load('temp').entries.map(entry => entry.id)).toEqual([shared.id]);
  });

  it('两个分支共享同一个 tip 时逐个回收', () => {
    createBranch('t1');
    const first = persistence.append('t1', {
      kind: 'message',
      payload: userMessage('一'),
    });
    const second = persistence.append('t1', {
      kind: 'message',
      payload: userMessage('二'),
    });
    createBranch('t2', second.id, 'chat', true);

    expect(persistence.drop('t1').count).toBe(0);
    expect(repos.entryRepo.findById(second.id)).toBeDefined();

    expect(persistence.drop('t2').count).toBe(2);
    expect(repos.entryRepo.findById(first.id)).toBeUndefined();
    expect(repos.entryRepo.findById(second.id)).toBeUndefined();
  });

  it('回收独占消息时返回图片附件，不返回共享祖先的附件', () => {
    createBranch('source');
    const shared = persistence.append('source', {
      kind: 'message',
      payload: imageMessage('att-shared'),
    });
    const exclusive = persistence.append('source', {
      kind: 'message',
      payload: imageMessage('att-exclusive'),
    });
    createBranch('temp', shared.id, 'chat', true);

    const result = persistence.drop('source');

    expect(result.attachmentIds).toEqual(['att-exclusive']);
    expect(repos.entryRepo.findById(shared.id)).toBeDefined();
    expect(repos.entryRepo.findById(exclusive.id)).toBeUndefined();
  });

  it('投影使用压缩摘要顶替被截断的历史', () => {
    createBranch('b');
    persistence.append('b', { kind: 'message', payload: userMessage('旧问题') });
    const kept = persistence.append('b', {
      kind: 'message',
      payload: assistantMessage('旧回答'),
    });
    persistence.append('b', {
      kind: 'compaction',
      payload: {
        summary: '摘要',
        firstKeptEventId: kept.id,
        tokensBefore: 100,
      },
    });

    const projection = buildSessionProjection(persistence.load('b').entries);

    expect(projection.messages.map(message => message.role)).toEqual(['user', 'assistant']);
    expect(projection.messages[0].content).toBe('摘要');
    expect(projection.compaction?.summary).toBe('摘要');
  });

  it('append 支持各类事件并返回对应记录', () => {
    createBranch('b');

    const thinking = persistence.append('b', {
      kind: 'thinking_change',
      payload: { thinkingLevel: 'medium' },
    });
    const model = persistence.append('b', {
      kind: 'model_change',
      payload: { provider: 'deepseek', modelId: 'deepseek-chat' },
    });
    const runEnd = persistence.append('b', {
      kind: 'run_end',
      payload: { runId: 'run-1', status: 'completed', startedAt: 1, endedAt: 2 },
    });

    expect(thinking.kind).toBe('thinking_change');
    expect(model.kind).toBe('model_change');
    expect(runEnd.kind).toBe('run_end');
    expect(persistence.load('b').entries.map(entry => entry.kind)).toEqual([
      'thinking_change',
      'model_change',
      'run_end',
    ]);
  });

  it('回收工具结果里的图片附件', () => {
    createBranch('b');
    const toolResult: ToolResultMessage = {
      role: 'toolResult',
      toolCallId: 'call-1',
      toolName: 'screenshot',
      content: [{ type: 'image', attachmentId: 'att-tool' }],
      isError: false,
      timestamp: 1,
    };
    persistence.append('b', { kind: 'message', payload: toolResult });

    expect(persistence.drop('b').attachmentIds).toEqual(['att-tool']);
  });
});
