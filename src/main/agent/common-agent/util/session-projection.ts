import type { AgentMessage, ProviderId } from '@shared/types/chat';
import type {
  SessionLogCompaction,
  SessionLogEntry,
  SessionLogRunEnd,
} from '@shared/types/chat/session';

/** 由会话日志推导出的上下文快照。 */
export interface SessionContext {
  /** 进入 LLM 上下文的消息，已按 compaction 截断。 */
  messages: AgentMessage[];
  /** 会话最近使用的模型；会话内还没有模型记录时为 null。 */
  model: { provider: ProviderId; modelId: string } | null;
}

/** 取最后一条 compaction entry，没有则返回 null。 */
export function getLatestCompaction(entries: SessionLogEntry[]): SessionLogCompaction | null {
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i];
    if (entry.kind === 'compaction') {
      return entry;
    }
  }
  return null;
}

/** 在分支链上按 runId 找 run_end；找不到返回 null。 */
export function findRunEnd(entries: SessionLogEntry[], runId: string): SessionLogRunEnd | null {
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i];
    if (entry.kind === 'run_end' && entry.runId === runId) {
      return entry;
    }
  }
  return null;
}

/** 取分支链上最后一个 run_end；没有 run_end 返回 null。 */
export function findLatestRunEnd(entries: SessionLogEntry[]): SessionLogRunEnd | null {
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i];
    if (entry.kind === 'run_end') {
      return entry;
    }
  }
  return null;
}

/** 扫描全部 entry，得到会话当前生效的模型。 */
function getSessionContextSettings(entries: SessionLogEntry[]): Pick<SessionContext, 'model'> {
  let model: SessionContext['model'] = null;

  for (const entry of entries) {
    if (entry.kind === 'model_change') {
      model = { provider: entry.provider, modelId: entry.modelId };
    } else if (entry.kind === 'message' && entry.message.role === 'assistant') {
      // 旧日志没有 model_change，用助手消息上的模型兜底
      model = { provider: entry.message.provider, modelId: entry.message.model };
    }
  }

  return { model };
}

/**
 * 把单条 entry 投影为进入 LLM 上下文的消息。
 * 变更类 entry 不产出消息；compaction 产出一条承载摘要的用户消息，顶替被它截断的历史。
 */
export function sessionLogEntryToContextMessages(entry: SessionLogEntry): AgentMessage[] {
  if (entry.kind === 'message') {
    return [entry.message];
  }
  if (entry.kind === 'compaction') {
    return [{ role: 'user', content: entry.summary, timestamp: entry.timestamp }];
  }
  return [];
}

/**
 * 计算参与 LLM 上下文的 entry 列表。
 * 传进来的 entry 列表本身就是一条分支（根 → 末端）；存在 compaction 时，最新 compaction 之前、firstKeptEventId 之前的 entry 由摘要顶替。
 */
export function buildContextEntries(entries: SessionLogEntry[]): SessionLogEntry[] {
  const compaction = getLatestCompaction(entries);
  if (!compaction) {
    return entries;
  }

  const compactionIdx = entries.findIndex(entry => entry.id === compaction.id);
  if (compactionIdx < 0) {
    return entries;
  }

  const contextEntries: SessionLogEntry[] = [compaction];
  let foundFirstKept = false;
  for (let i = 0; i < compactionIdx; i++) {
    if (entries[i].id === compaction.firstKeptEventId) {
      foundFirstKept = true;
    }
    if (foundFirstKept) {
      contextEntries.push(entries[i]);
    }
  }
  contextEntries.push(...entries.slice(compactionIdx + 1));
  return contextEntries;
}

/** 把一条分支合成为一次运行所需的上下文快照（含压缩摘要，供内核状态使用）。 */
export function buildSessionContext(entries: SessionLogEntry[]): SessionContext {
  const messages = buildContextEntries(entries).flatMap(sessionLogEntryToContextMessages);
  return { messages, ...getSessionContextSettings(entries) };
}

/** 由会话日志推导出的运行期投影。 */
export interface SessionProjection extends SessionContext {
  /** 最新压缩标记；没有则为 null。 */
  compaction: SessionLogCompaction | null;
}

/**
 * 从一条分支构建投影。
 *
 * 压缩摘要与上下文消息都进 `messages`：它们都是日志的确定性投影，重开与压缩重建时结果一致。
 */
export function buildSessionProjection(entries: SessionLogEntry[]): SessionProjection {
  const messages = buildContextEntries(entries).flatMap(sessionLogEntryToContextMessages);

  return {
    messages,
    ...getSessionContextSettings(entries),
    compaction: getLatestCompaction(entries),
  };
}
