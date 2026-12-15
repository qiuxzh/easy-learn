import type { BranchEntity, SessionLogEntryEntity } from '@main/contracts/session';
import type { BranchRepo, SessionLogEntryRepo } from '@main/contracts/session-repo';

/** 带内存表的分支仓储，供测试断言与直接造数据。 */
export interface FakeBranchRepo extends BranchRepo {
  rows: Map<string, BranchEntity>;
}

/** 带内存表的事件仓储，供测试断言与直接造数据。 */
export interface FakeEntryRepo extends SessionLogEntryRepo {
  entries: Map<string, SessionLogEntryEntity>;
}

/** 一对共享内存表的分支/事件仓储。 */
export interface FakeSessionRepos {
  branchRepo: FakeBranchRepo;
  entryRepo: FakeEntryRepo;
}

/**
 * 创建共享内存表的分支/事件仓储。
 *
 * 事件追加要移动分支 tip，所以两个仓储必须共享同一份分支表；
 * 删除分支时事件回收也由分支仓储直接完成，和真实实现的事务边界对应。
 */
export function createFakeSessionRepos(): FakeSessionRepos {
  const branches = new Map<string, BranchEntity>();
  const entries = new Map<string, SessionLogEntryEntity>();

  const branchRepo: FakeBranchRepo = {
    rows: branches,

    create: input => {
      const row: BranchEntity = {
        id: input.id,
        chatId: input.chatId ?? null,
        title: input.title,
        kind: input.kind ?? 'chat',
        tipEventId: input.tipEventId ?? null,
        ephemeral: input.ephemeral ?? false,
        forkEventId: input.forkEventId ?? null,
        createdAt: input.now,
        updatedAt: input.now,
      };
      branches.set(row.id, row);
      return row;
    },

    findById: id => branches.get(id),

    listPersistent: () =>
      [...branches.values()]
        .filter(row => row.kind === 'chat' && !row.ephemeral)
        .sort((a, b) => b.updatedAt - a.updatedAt),

    listByChat: chatId =>
      [...branches.values()]
        .filter(row => row.chatId === chatId)
        .sort((a, b) => b.updatedAt - a.updatedAt),

    updateTitle: input => {
      const row = branches.get(input.id);
      if (row) branches.set(input.id, { ...row, title: input.title });
    },

    findTipEventId: id => branches.get(id)?.tipEventId ?? null,

    existsByTipEventId: (tipEventId, excludeBranchId) =>
      [...branches.values()].some(
        row => row.id !== excludeBranchId && row.tipEventId === tipEventId
      ),

    deleteWithEvents: input => {
      branches.delete(input.id);
      for (const id of input.eventIds) entries.delete(id);
    },
  };

  const entryRepo: FakeEntryRepo = {
    entries,

    findById: id => entries.get(id),

    listChildIds: parentId =>
      [...entries.values()].filter(row => row.parentId === parentId).map(row => row.id),

    appendToTip: input => {
      const branch = branches.get(input.sessionId);
      if (!branch) throw new Error(`分支不存在: ${input.sessionId}`);

      const row: SessionLogEntryEntity = {
        id: input.id,
        parentId: branch.tipEventId,
        kind: input.kind,
        payload: input.payload,
        createdAt: input.now,
      };
      entries.set(row.id, row);
      branches.set(branch.id, {
        ...branch,
        tipEventId: row.id,
        updatedAt: input.now,
      });
      return row;
    },

    deleteByIds: ids => {
      for (const id of ids) entries.delete(id);
    },
  };

  return { branchRepo, entryRepo };
}
