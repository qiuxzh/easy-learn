import { useEffect } from 'react';
import { HardDrive, History, Library, ListChecks, Star } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useLibraryStore } from '@/stores/library-store';
import { formatBytes } from '@/utils/library-format';
import { matchesLibraryQuickFilter, type LibraryQuickFilter } from '@/utils/library-quick-filter';

/** 侧栏入口：数量取自当前目录，点击在主区过滤同一套网格/列表。 */
const FILTERS: Array<{
  value: Exclude<LibraryQuickFilter, 'all'>;
  label: string;
  icon: typeof Star;
}> = [
  { value: 'favorites', label: '收藏', icon: Star },
  { value: 'recent', label: '最近打开', icon: History },
];

export type LibrarySidebarSection = 'library' | 'processing-status';

/** 资料库左侧导航：资料库视图、处理状态与存储占用。 */
export function LibrarySidebar({
  section,
  onSelectSection,
}: {
  section: LibrarySidebarSection;
  onSelectSection: (section: LibrarySidebarSection) => void;
}) {
  const items = useLibraryStore(s => s.items);
  const quickFilter = useLibraryStore(s => s.quickFilter);
  const libraryActive = section === 'library';
  const setQuickFilter = useLibraryStore(s => s.setQuickFilter);
  const storageUsageBytes = useLibraryStore(s => s.storageUsageBytes);
  const loadStorageUsage = useLibraryStore(s => s.loadStorageUsage);

  useEffect(() => {
    void loadStorageUsage();
  }, [loadStorageUsage]);

  function countOf(filter: Exclude<LibraryQuickFilter, 'all'>): number {
    return items.filter(item => matchesLibraryQuickFilter(item, filter)).length;
  }

  return (
    <aside className="flex min-h-0 w-[200px] shrink-0 flex-col overflow-hidden rounded-md bg-background shadow-panel">
      <nav className="flex flex-col gap-0.5 px-2 py-1" aria-label="资料库导航">
        <button
          type="button"
          aria-pressed={libraryActive && quickFilter === 'all'}
          title="返回资料库全部条目"
          className={cn(
            'flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-sm hover:bg-secondary',
            libraryActive && quickFilter === 'all' && 'bg-secondary font-medium'
          )}
          onClick={() => {
            onSelectSection('library');
            setQuickFilter('all');
          }}
        >
          <Library className="h-4 w-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate">资料库</span>
          <span className="text-xs text-muted-foreground">{items.length}</span>
        </button>

        {FILTERS.map(({ value, label, icon: Icon }) => {
          const active = libraryActive && quickFilter === value;
          const count = countOf(value);

          return (
            <button
              key={value}
              type="button"
              aria-pressed={active}
              title={`筛选当前目录的${label}`}
              className={cn(
                'flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-sm hover:bg-secondary',
                active && 'bg-secondary font-medium'
              )}
              onClick={() => {
                onSelectSection('library');
                setQuickFilter(active ? 'all' : value);
              }}
            >
              <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate">{label}</span>
              <span className="text-xs text-muted-foreground">{count}</span>
            </button>
          );
        })}
      </nav>

      <div className="mx-3 mt-2">
        <button
          type="button"
          aria-pressed={section === 'processing-status'}
          title="查看处理状态"
          className={cn(
            'flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-sm hover:bg-secondary',
            section === 'processing-status' && 'bg-secondary font-medium'
          )}
          onClick={() => onSelectSection('processing-status')}
        >
          <ListChecks className="h-4 w-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate">处理状态</span>
        </button>
      </div>

      <div className="flex-1" />

      <div className="flex h-9 shrink-0 items-center gap-2 border-t border-stroke-3 px-3 text-xs text-muted-foreground">
        <HardDrive className="h-3.5 w-3.5" />
        已用 {formatBytes(storageUsageBytes)}
      </div>
    </aside>
  );
}
