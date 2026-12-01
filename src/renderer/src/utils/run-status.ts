import type { RunStatus } from '@shared/types/chat/summary';

/** 聚合一组分支状态：pending 优先，其次 running。 */
export function aggregateRunStatus(statuses: RunStatus[]): RunStatus {
  if (statuses.includes('pending')) return 'pending';
  if (statuses.includes('running')) return 'running';
  return 'idle';
}
