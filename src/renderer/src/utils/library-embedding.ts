import type { TaskSnapshot } from '@shared/types/task';
import { isActiveTask, readTaskResourceId } from './task-payload';

/** 向量化任务类型；与主进程 `createResourceEmbeddingTask` 注册的 key 一致。 */
export const EMBEDDING_TASK_TYPE = 'embed-resource';

/**
 * 找某个资料要展示的向量化任务。
 *
 * 进行中的优先，其次取最近一次失败的任务；两者都没有就返回 undefined。
 */
export function findEmbeddingTask(
  tasks: readonly TaskSnapshot[],
  resourceId: string
): TaskSnapshot | undefined {
  let active: TaskSnapshot | undefined;
  let failed: TaskSnapshot | undefined;

  for (const task of tasks) {
    if (task.taskType !== EMBEDDING_TASK_TYPE) continue;
    if (readTaskResourceId(task.payload) !== resourceId) continue;

    if (isActiveTask(task)) {
      if (!active || task.createdAt > active.createdAt) active = task;
    } else if (task.status === 'failed') {
      if (!failed || task.createdAt > failed.createdAt) failed = task;
    }
  }

  return active ?? failed;
}

/** 向量化任务是否还在进行；进行中时界面不提供再次提交。 */
export function isEmbeddingRunning(task: TaskSnapshot | undefined): boolean {
  return task !== undefined && isActiveTask(task);
}
