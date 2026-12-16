import type { ResourceDTO } from '@shared/types/library';

export type LibraryQuickFilter = 'all' | 'favorites' | 'recent';

/** 判断条目是否命中侧栏筛选。 */
export function matchesLibraryQuickFilter(item: ResourceDTO, filter: LibraryQuickFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'favorites') return item.starred;
  return item.lastOpenedAt !== null;
}
