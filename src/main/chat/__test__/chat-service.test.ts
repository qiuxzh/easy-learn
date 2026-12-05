import { describe, expect, it } from 'vitest';
import type { ChatEntity } from '@main/contracts/chat';
import type { ChatRepo } from '@main/contracts/chat-repo';
import type { ModelConfig } from '@main/contracts/model-config';
import type { UiEvent, UiEventPublisher } from '@main/contracts/ui-event-publisher';
import type { AgentDefinition } from '@main/agent/common-agent/agent-definition';
import type { ImageContent } from '@shared/types/chat';
import { RepositorySessionPersistence } from '@main/agent/common-agent/session-persistence';
import {
  createFakeSessionRepos,
  type FakeSessionRepos,
} from '@main/agent/common-agent/__test__/fake-session-repos';
import { assertSendable, ChatService } from '../chat-service';

const NOW = 1_700_000_000_000;

const modelConfig: ModelConfig = {
  getModels: () => ({ providers: {} }),
  subscribeModels: () => () => {},
};

const definition: AgentDefinition = {
  id: 'test',
  systemPrompt: '',
  tools: [],
};

/** 内存 chat 仓储。 */
function createFakeChatRepo(): ChatRepo & { rows: Map<string, ChatEntity> } {
  const rows = new Map<string, ChatEntity>();
  return {
    rows,
    create: input => {
      const row: ChatEntity = {
        id: input.id,
        title: input.title,
        activeBranchId: input.activeBranchId ?? null,
        createdAt: input.now,
        updatedAt: input.now,
      };
      rows.set(row.id, row);
      return row;
    },
    findById: id => rows.get(id),
    listPersistent: () => [...rows.values()].sort((a, b) => b.updatedAt - a.updatedAt),
    updateTitle: input => {
      const row = rows.get(input.id);
      if (row) rows.set(input.id, { ...row, title: input.title, updatedAt: input.now });
    },
    updateActiveBranch: input => {
      const row = rows.get(input.id);
      if (row) {
        rows.set(input.id, {
          ...row,
          activeBranchId: input.activeBranchId,
          updatedAt: input.now,
        });
      }
    },
    delete: id => {
      rows.delete(id);
    },
  };
}

/** 建一个 chat + main branch，并落一条 run_end 作为 fork 点。 */
function seedChat(
  chatRepo: ReturnType<typeof createFakeChatRepo>,
  branchRepo: FakeSessionRepos['branchRepo'],
  persistence: RepositorySessionPersistence,
  suffix = '1'
) {
  const chatId = `chat-${suffix}`;
  const branchId = `branch-${suffix}`;
  chatRepo.create({ id: chatId, title: `对话 ${suffix}`, now: NOW });
  branchRepo.create({
    id: branchId,
    chatId,
    title: `对话 ${suffix}`,
    kind: 'chat',
    now: NOW,
  });
  chatRepo.updateActiveBranch({ id: chatId, activeBranchId: branchId, now: NOW });
  const entry = persistence.append(branchId, {
    kind: 'run_end',
    payload: {
      runId: `run-${suffix}`,
      status: 'completed',
      startedAt: NOW - 1000,
      endedAt: NOW,
    },
  });
  return { chatId, branchId, entryId: entry.id };
}

function setup(events: UiEvent[] = []) {
  const chatRepo = createFakeChatRepo();
  const repos = createFakeSessionRepos();
  const persistence = new RepositorySessionPersistence(repos.branchRepo, repos.entryRepo);
  const publisher: UiEventPublisher = { publish: event => events.push(event) };
  const service = new ChatService({
    branchRepo: repos.branchRepo,
    chatRepo,
    persistence,
    attachmentService: {
      deleteAttachments: async () => {},
      readImageBase64: () => undefined,
    },
    modelConfig,
    events: publisher,
    definition,
    libraryService: { getResourceBriefs: () => [] },
    now: () => NOW,
  });
  return { service, chatRepo, branchRepo: repos.branchRepo, persistence };
}

const image: ImageContent = { type: 'image', attachmentId: 'attachment-1' };

describe('assertSendable', () => {
  it('纯图片可以发送', () => {
    expect(() => assertSendable({ text: '', images: [image] })).not.toThrow();
  });

  it('纯文字可以发送', () => {
    expect(() => assertSendable({ text: '你好' })).not.toThrow();
  });

  it('没有正文也没有图片时拒绝，资料引用不能单独成条', () => {
    expect(() => assertSendable({ text: '   ' })).toThrow('消息内容不能为空');
    expect(() => assertSendable({ text: '', images: [] })).toThrow('消息内容不能为空');
  });
});

describe('ChatService chat / fork', () => {
  it('listChats 返回 chat、分支和 idle 状态', () => {
    const { service, chatRepo, branchRepo, persistence } = setup();
    const { chatId, branchId } = seedChat(chatRepo, branchRepo, persistence);

    const chats = service.listChats();

    expect(chats).toHaveLength(1);
    expect(chats[0]).toMatchObject({
      id: chatId,
      activeBranchId: branchId,
      runStatus: 'idle',
    });
    expect(chats[0].branches).toEqual([
      expect.objectContaining({
        id: branchId,
        chatId,
        parentBranchId: null,
        forkEventId: null,
        runStatus: 'idle',
      }),
    ]);
  });

  it('同一 chat 内 fork：新增 branch 并切换 activeBranch', () => {
    const { service, chatRepo, branchRepo, persistence } = setup();
    const { chatId, branchId, entryId } = seedChat(chatRepo, branchRepo, persistence);

    const result = service.forkBranch({
      sourceBranchId: branchId,
      forkEventId: entryId,
      target: 'same-chat',
      title: '尝试 2',
    });

    expect(result.chat.id).toBe(chatId);
    expect(result.chat.branches).toHaveLength(2);
    expect(result.chat.activeBranchId).toBe(result.branch.id);
    expect(result.branch).toMatchObject({
      chatId,
      parentBranchId: branchId,
      forkEventId: entryId,
      runStatus: 'idle',
    });
    expect(branchRepo.findById(branchId)?.tipEventId).toBe(entryId);
  });

  it('同 chat fork 省略标题时按当前分支数命名', () => {
    const { service, chatRepo, branchRepo, persistence } = setup();
    const { branchId, entryId } = seedChat(chatRepo, branchRepo, persistence);

    const first = service.forkBranch({
      sourceBranchId: branchId,
      forkEventId: entryId,
      target: 'same-chat',
    });
    const second = service.forkBranch({
      sourceBranchId: branchId,
      forkEventId: entryId,
      target: 'same-chat',
    });

    expect(first.branch.title).toBe('分支2');
    expect(second.branch.title).toBe('分支3');
  });

  it('新建 chat 的 fork：共享分叉点，同时创建 chat 与 main branch', () => {
    const { service, chatRepo, branchRepo, persistence } = setup();
    const { chatId, branchId, entryId } = seedChat(chatRepo, branchRepo, persistence);

    const result = service.forkBranch({
      sourceBranchId: branchId,
      forkEventId: entryId,
      target: 'new-chat',
      title: '从这一刻开始',
    });

    expect(result.chat.id).not.toBe(chatId);
    expect(result.chat.title).toBe('从这一刻开始');
    expect(result.branch.chatId).toBe(result.chat.id);
    expect(result.branch.forkEventId).toBe(entryId);
    expect(result.branch.parentBranchId).toBe(branchId);
    expect(result.chat.activeBranchId).toBe(result.branch.id);
    expect(service.listChats()).toHaveLength(2);
  });

  it('openChat 返回当前分支日志', () => {
    const { service, chatRepo, branchRepo, persistence } = setup();
    const { chatId, branchId, entryId } = seedChat(chatRepo, branchRepo, persistence);

    const result = service.openChat({ chatId });

    expect(result.chat.id).toBe(chatId);
    expect(result.activeBranch.id).toBe(branchId);
    expect(result.entries.map(entry => entry.id)).toEqual([entryId]);
    expect(result.run.isRunning).toBe(false);
  });

  it('删除 active branch 后切到剩余 branch', async () => {
    const { service, chatRepo, branchRepo, persistence } = setup();
    const { chatId, branchId, entryId } = seedChat(chatRepo, branchRepo, persistence);
    const forked = service.forkBranch({
      sourceBranchId: branchId,
      forkEventId: entryId,
      target: 'same-chat',
    });

    await service.deleteBranch({ branchId: forked.branch.id });

    expect(chatRepo.findById(chatId)?.activeBranchId).toBe(branchId);
    expect(branchRepo.listByChat(chatId)).toHaveLength(1);
  });

  it('renameChat 更新对话标题', () => {
    const { service, chatRepo, branchRepo, persistence } = setup();
    const { chatId } = seedChat(chatRepo, branchRepo, persistence);

    service.renameChat({ chatId, title: '新标题' });

    expect(chatRepo.findById(chatId)?.title).toBe('新标题');
  });

  it('deleteChat 删除全部分支与对话', async () => {
    const { service, chatRepo, branchRepo, persistence } = setup();
    const { chatId, branchId, entryId } = seedChat(chatRepo, branchRepo, persistence);
    service.forkBranch({
      sourceBranchId: branchId,
      forkEventId: entryId,
      target: 'same-chat',
    });

    await service.deleteChat({ chatId });

    expect(chatRepo.findById(chatId)).toBeUndefined();
    expect(branchRepo.listByChat(chatId)).toEqual([]);
    expect(service.listChats()).toEqual([]);
  });
});
