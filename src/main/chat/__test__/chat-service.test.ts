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
import { assertSendable, ChatService, resolveForkSource } from '../chat-service';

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
        lastUpdatedBranchId: input.lastUpdatedBranchId ?? null,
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
    updateLastUpdatedBranch: input => {
      const row = rows.get(input.id);
      if (row) {
        rows.set(input.id, {
          ...row,
          lastUpdatedBranchId: input.lastUpdatedBranchId,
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
  chatRepo.updateLastUpdatedBranch({ id: chatId, lastUpdatedBranchId: branchId, now: NOW });
  const entry = persistence.append(branchId, {
    kind: 'run_end',
    payload: {
      runId: `run-${suffix}`,
      status: 'completed',
      startedAt: NOW - 1000,
      endedAt: NOW,
    },
  });
  return { chatId, branchId, runId: `run-${suffix}`, entryId: entry.id };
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

describe('resolveForkSource', () => {
  it('默认取源分支最新的 run_end', () => {
    const { chatRepo, branchRepo, persistence } = setup();
    const { chatId, branchId, entryId } = seedChat(chatRepo, branchRepo, persistence);

    const resolved = resolveForkSource(branchRepo, persistence, branchId);

    expect(resolved.source.id).toBe(branchId);
    expect(resolved.sourceChatId).toBe(chatId);
    expect(resolved.forkEventId).toBe(entryId);
  });

  it('可以显式指定 run id', () => {
    const { chatRepo, branchRepo, persistence } = setup();
    const { branchId, entryId } = seedChat(chatRepo, branchRepo, persistence);
    const second = persistence.append(branchId, {
      kind: 'run_end',
      payload: {
        runId: 'run-2',
        status: 'completed',
        startedAt: NOW,
        endedAt: NOW + 1,
      },
    });

    expect(resolveForkSource(branchRepo, persistence, branchId, 'run-1').forkEventId).toBe(entryId);
    expect(resolveForkSource(branchRepo, persistence, branchId).forkEventId).toBe(second.id);
  });

  it('源分支不存在时拒绝', () => {
    const { branchRepo, persistence } = setup();

    expect(() => resolveForkSource(branchRepo, persistence, 'missing')).toThrow('源分支不存在');
  });

  it('没有 run_end 时拒绝', () => {
    const { service, chatRepo, branchRepo, persistence } = setup();
    const { chatId } = seedChat(chatRepo, branchRepo, persistence);
    const empty = service.createEmptyBranch(chatId);

    expect(() => resolveForkSource(branchRepo, persistence, empty.branch.id)).toThrow(
      '当前分支还没有可接续的轮次'
    );
  });

  it('指定 run 不存在时拒绝', () => {
    const { chatRepo, branchRepo, persistence } = setup();
    const { branchId } = seedChat(chatRepo, branchRepo, persistence);

    expect(() => resolveForkSource(branchRepo, persistence, branchId, 'missing-run')).toThrow(
      '找不到分叉点，请刷新后重试'
    );
  });

  it('临时分支不能作为 fork 源', () => {
    const { service, chatRepo, branchRepo, persistence } = setup();
    const { branchId } = seedChat(chatRepo, branchRepo, persistence);
    const temp = service.createTempBranch(branchId);

    expect(() => resolveForkSource(branchRepo, persistence, temp.id)).toThrow('该分支不支持接续');
  });

  it('源分支不属于对话时拒绝', () => {
    const { branchRepo, persistence } = setup();
    branchRepo.create({ id: 'orphan', title: 'orphan', kind: 'chat', now: NOW });

    expect(() => resolveForkSource(branchRepo, persistence, 'orphan')).toThrow('源分支不属于对话');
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
      lastUpdatedBranchId: branchId,
      runStatus: 'idle',
    });
    expect(chats[0].branches).toEqual([
      expect.objectContaining({
        id: branchId,
        chatId,
        forkEventId: null,
        ephemeral: false,
        runStatus: 'idle',
      }),
    ]);
  });

  it('同一 chat 内 fork：新增 branch 并切换 lastUpdatedBranchId', () => {
    const { service, chatRepo, branchRepo, persistence } = setup();
    const { chatId, branchId, runId, entryId } = seedChat(chatRepo, branchRepo, persistence);

    const result = service.forkBranch({
      sourceBranchId: branchId,
      forkRunId: runId,
      target: 'same-chat',
      title: '尝试 2',
    });

    expect(result.chat.id).toBe(chatId);
    expect(result.chat.branches).toHaveLength(2);
    expect(result.chat.lastUpdatedBranchId).toBe(result.branch.id);
    expect(result.branch).toMatchObject({
      chatId,
      forkEventId: entryId,
      runStatus: 'idle',
    });
    expect(branchRepo.findById(branchId)?.tipEventId).toBe(entryId);
  });

  it('同 chat fork 省略标题时按当前分支数命名', () => {
    const { service, chatRepo, branchRepo, persistence } = setup();
    const { branchId, runId } = seedChat(chatRepo, branchRepo, persistence);

    const first = service.forkBranch({
      sourceBranchId: branchId,
      forkRunId: runId,
      target: 'same-chat',
    });
    const second = service.forkBranch({
      sourceBranchId: branchId,
      forkRunId: runId,
      target: 'same-chat',
    });

    expect(first.branch.title).toBe('分支2');
    expect(second.branch.title).toBe('分支3');
  });

  it('fork 省略 forkRunId 时从最新 run_end 分叉', () => {
    const { service, chatRepo, branchRepo, persistence } = setup();
    const { branchId, entryId } = seedChat(chatRepo, branchRepo, persistence);

    const result = service.forkBranch({
      sourceBranchId: branchId,
      target: 'same-chat',
    });

    expect(result.branch.forkEventId).toBe(entryId);
    expect(result.branch.ephemeral).toBe(false);
  });

  it('新建 chat 的 fork：共享分叉点，同时创建 chat 与 main branch', () => {
    const { service, chatRepo, branchRepo, persistence } = setup();
    const { chatId, branchId, runId, entryId } = seedChat(chatRepo, branchRepo, persistence);

    const result = service.forkBranch({
      sourceBranchId: branchId,
      forkRunId: runId,
      target: 'new-chat',
      title: '从这一刻开始',
    });

    expect(result.chat.id).not.toBe(chatId);
    expect(result.chat.title).toBe('从这一刻开始');
    expect(result.branch.chatId).toBe(result.chat.id);
    expect(result.branch.forkEventId).toBe(entryId);
    expect(result.chat.lastUpdatedBranchId).toBe(result.branch.id);
    expect(service.listChats()).toHaveLength(2);
  });

  it('run id 不在源分支上时拒绝 fork', () => {
    const { service, chatRepo, branchRepo, persistence } = setup();
    const { branchId } = seedChat(chatRepo, branchRepo, persistence);

    expect(() =>
      service.forkBranch({
        sourceBranchId: branchId,
        forkRunId: 'missing-run',
        target: 'new-chat',
      })
    ).toThrow('找不到分叉点');
  });

  it('临时分支不能 fork', () => {
    const { service, chatRepo, branchRepo, persistence } = setup();
    const { branchId } = seedChat(chatRepo, branchRepo, persistence);
    const temp = service.createTempBranch(branchId);

    expect(() =>
      service.forkBranch({
        sourceBranchId: temp.id,
        forkRunId: 'run-x',
        target: 'new-chat',
      })
    ).toThrow('该分支不支持接续');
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

  it('删除 lastUpdatedBranchId 指向的分支后切到剩余分支', async () => {
    const { service, chatRepo, branchRepo, persistence } = setup();
    const { chatId, branchId, runId } = seedChat(chatRepo, branchRepo, persistence);
    const forked = service.forkBranch({
      sourceBranchId: branchId,
      forkRunId: runId,
      target: 'same-chat',
    });

    await service.deleteBranch({ branchId: forked.branch.id });

    expect(chatRepo.findById(chatId)?.lastUpdatedBranchId).toBe(branchId);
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
    const { chatId, branchId, runId } = seedChat(chatRepo, branchRepo, persistence);
    service.forkBranch({
      sourceBranchId: branchId,
      forkRunId: runId,
      target: 'same-chat',
    });

    await service.deleteChat({ chatId });

    expect(chatRepo.findById(chatId)).toBeUndefined();
    expect(branchRepo.listByChat(chatId)).toEqual([]);
    expect(service.listChats()).toEqual([]);
  });
});

describe('ChatService 临时分支', () => {
  it('从最新 run_end 创建临时分支，挂在来源 chat 下且不改 lastUpdatedBranchId', () => {
    const { service, chatRepo, branchRepo, persistence } = setup();
    const { chatId, branchId, entryId } = seedChat(chatRepo, branchRepo, persistence);

    const branch = service.createTempBranch(branchId);

    expect(branch).toMatchObject({
      chatId,
      title: '临时分支',
      forkEventId: entryId,
      ephemeral: true,
      runStatus: 'idle',
    });
    const row = branchRepo.findById(branch.id);
    expect(row?.kind).toBe('chat');
    expect(row?.ephemeral).toBe(true);
    expect(row?.tipEventId).toBe(entryId);
    expect(persistence.load(branch.id).entries.map(entry => entry.id)).toEqual([entryId]);
    expect(chatRepo.findById(chatId)?.lastUpdatedBranchId).toBe(branchId);
    expect(service.listChats()).toHaveLength(1);
    expect(service.listChats()[0].branches).toHaveLength(1);

    const opened = service.openBranch({ branchId: branch.id });
    expect(opened.branch.chatId).toBe(chatId);
    expect(opened.entries.map(entry => entry.id)).toEqual([entryId]);
  });

  it('默认取链上最后一个 run_end', () => {
    const { service, chatRepo, branchRepo, persistence } = setup();
    const { branchId } = seedChat(chatRepo, branchRepo, persistence);
    const second = persistence.append(branchId, {
      kind: 'run_end',
      payload: {
        runId: 'run-2',
        status: 'completed',
        startedAt: NOW,
        endedAt: NOW + 1,
      },
    });

    const branch = service.createTempBranch(branchId);

    expect(branch.forkEventId).toBe(second.id);
  });

  it('可以显式指定 forkRunId', () => {
    const { service, chatRepo, branchRepo, persistence } = setup();
    const { branchId, runId, entryId } = seedChat(chatRepo, branchRepo, persistence);

    const branch = service.createTempBranch(branchId, runId);

    expect(branch.forkEventId).toBe(entryId);
  });

  it('没有 run_end 时拒绝创建', () => {
    const { service, chatRepo, branchRepo, persistence } = setup();
    const { chatId } = seedChat(chatRepo, branchRepo, persistence);
    branchRepo.create({ id: 'branch-empty', chatId, title: '空分支', kind: 'chat', now: NOW });

    expect(() => service.createTempBranch('branch-empty')).toThrow('当前分支还没有可接续的轮次');
  });

  it('显式 runId 不存在时拒绝', () => {
    const { service, chatRepo, branchRepo, persistence } = setup();
    const { branchId } = seedChat(chatRepo, branchRepo, persistence);

    expect(() => service.createTempBranch(branchId, 'missing-run')).toThrow('找不到分叉点');
  });

  it('临时分支不能再创建临时分支', () => {
    const { service, chatRepo, branchRepo, persistence } = setup();
    const { branchId } = seedChat(chatRepo, branchRepo, persistence);
    const temp = service.createTempBranch(branchId);

    expect(() => service.createTempBranch(temp.id)).toThrow('该分支不支持接续');
  });

  it('删除最后一个持久分支时临时分支一起删除', async () => {
    const { service, chatRepo, branchRepo, persistence } = setup();
    const { chatId, branchId } = seedChat(chatRepo, branchRepo, persistence);
    const temp = service.createTempBranch(branchId);

    await service.deleteBranch({ branchId });

    expect(chatRepo.findById(chatId)).toBeUndefined();
    expect(branchRepo.findById(temp.id)).toBeUndefined();
  });

  it('删除临时分支只删自己的行，源分支历史保留', async () => {
    const { service, chatRepo, branchRepo, persistence } = setup();
    const { chatId, branchId, entryId } = seedChat(chatRepo, branchRepo, persistence);
    const temp = service.createTempBranch(branchId);

    await service.deleteBranch({ branchId: temp.id });

    expect(branchRepo.findById(temp.id)).toBeUndefined();
    expect(chatRepo.findById(chatId)?.lastUpdatedBranchId).toBe(branchId);
    expect(persistence.load(branchId).entries.map(entry => entry.id)).toEqual([entryId]);
  });
});

describe('ChatService 空分支', () => {
  it('创建空分支并切换 lastUpdatedBranchId，源分支历史保留', () => {
    const { service, chatRepo, branchRepo, persistence } = setup();
    const { chatId, branchId, entryId } = seedChat(chatRepo, branchRepo, persistence);

    const result = service.createEmptyBranch(chatId);

    expect(result.branch).toMatchObject({
      chatId,
      title: '空分支',
      forkEventId: null,
      runStatus: 'idle',
    });
    expect(branchRepo.findById(result.branch.id)?.tipEventId).toBeNull();
    expect(branchRepo.findById(result.branch.id)?.ephemeral).toBe(false);
    expect(result.chat.lastUpdatedBranchId).toBe(result.branch.id);
    expect(chatRepo.findById(chatId)?.lastUpdatedBranchId).toBe(result.branch.id);

    const branches = service.listChats()[0].branches;
    expect(branches.map(branch => branch.id)).toContain(result.branch.id);
    expect(branches).toHaveLength(2);

    expect(service.openBranch({ branchId: result.branch.id }).entries).toEqual([]);
    expect(persistence.load(branchId).entries.map(entry => entry.id)).toEqual([entryId]);
  });

  it('连续创建时编号递增', () => {
    const { service, chatRepo, branchRepo, persistence } = setup();
    const { chatId } = seedChat(chatRepo, branchRepo, persistence);

    expect(service.createEmptyBranch(chatId).branch.title).toBe('空分支');
    expect(service.createEmptyBranch(chatId).branch.title).toBe('空分支 2');
  });

  it('空分支编号忽略临时分支的同名标题', () => {
    const { service, chatRepo, branchRepo, persistence } = setup();
    const { chatId, branchId } = seedChat(chatRepo, branchRepo, persistence);
    const temp = service.createTempBranch(branchId);
    service.renameBranch({ branchId: temp.id, title: '空分支' });

    expect(service.createEmptyBranch(chatId).branch.title).toBe('空分支');
  });

  it('目标对话不存在时拒绝', () => {
    const { service } = setup();

    expect(() => service.createEmptyBranch('missing')).toThrow('目标对话不存在');
  });
});
