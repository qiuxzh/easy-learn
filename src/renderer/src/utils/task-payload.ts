import type { TaskSnapshot } from '@shared/types/task';

/**
 * 任务是否还在进行：排队、运行或暂停。
 *
 * 失败行不算进行中——它已经停下，只是还留在列表里等用户重试。
 */
export function isActiveTask(task: TaskSnapshot): boolean {
  return task.status === 'queued' || task.status === 'running' || task.status === 'paused';
}

/** 从任意任务 payload 里取 resourceId；不是这个形状就当没有。 */
export function readTaskResourceId(payload: unknown): string | null {
  if (typeof payload !== 'object' || payload === null || !('resourceId' in payload)) return null;
  const { resourceId } = payload as { resourceId: unknown };
  return typeof resourceId === 'string' ? resourceId : null;
}
