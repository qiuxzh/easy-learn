import { useState } from 'react';
import { ChevronLeft, ChevronRight, MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react';
import type { QuestionSetSummaryDto } from '@shared/api/question-bank-api';
import { Button } from '@/components/ui/button';
import { IconButton } from '@/components/ui/icon-button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { ScrollArea } from '@/components/ui/scroll-area';
import { cn } from '@/lib/utils';

const SET_COLOR_CLASSES: Record<string, string> = {
  blue: 'bg-info-ink',
  amber: 'bg-warn-ink',
  violet: 'bg-primary',
  green: 'bg-success-ink',
  rose: 'bg-danger-ink',
  teal: 'bg-info-ink',
};

interface QuestionSetSidebarProps {
  sets: QuestionSetSummaryDto[];
  activeSetId: string | null;
  collapsed: boolean;
  loading: boolean;
  onSelect: (setId: string) => void;
  onCreate: () => void;
  onEdit: (set: QuestionSetSummaryDto) => void;
  onDelete: (set: QuestionSetSummaryDto) => void;
  onToggleCollapse: () => void;
}

/** 题库页的题目集导航：切换、新建、编辑、删除题目集与折叠侧栏。 */
export function QuestionSetSidebar({
  sets,
  activeSetId,
  collapsed,
  loading,
  onSelect,
  onCreate,
  onEdit,
  onDelete,
  onToggleCollapse,
}: QuestionSetSidebarProps) {
  const [openSetId, setOpenSetId] = useState<string | null>(null);
  const totalQuestions = sets.reduce((sum, set) => sum + set.questionCount, 0);

  return (
    <aside
      className={cn(
        'flex min-h-0 shrink-0 flex-col overflow-hidden rounded-xl border-stroke-3 bg-card shadow-card hairline transition-[width]',
        collapsed ? 'w-14' : 'w-56'
      )}
      aria-label="题目集导航"
    >
      <header
        className={cn(
          'flex gap-2 p-2',
          collapsed ? 'flex-col items-center' : 'items-start justify-between'
        )}
      >
        {!collapsed && (
          <div className="min-w-0 px-2 pt-2">
            <div className="text-[11px] font-semibold tracking-widest text-ink-tertiary">
              LIBRARY
            </div>
            <h1 className="mt-0.5 text-lg font-semibold">题库</h1>
          </div>
        )}
        <div className={cn('flex items-center gap-0.5', collapsed && 'flex-col')}>
          <IconButton label="新建题目集" size="sm" onClick={onCreate}>
            <Plus />
          </IconButton>
          <IconButton
            label={collapsed ? '展开题目集侧栏' : '折叠题目集侧栏'}
            size="sm"
            onClick={onToggleCollapse}
          >
            {collapsed ? <ChevronRight /> : <ChevronLeft />}
          </IconButton>
        </div>
      </header>

      {!collapsed && (
        <div className="px-4 pb-4 text-xs text-ink-tertiary tabular-nums">
          {sets.length} 个题目集 · {totalQuestions} 道题
        </div>
      )}
      {!collapsed && <div className="px-4 pb-2 text-xs font-medium text-ink-tertiary">题目集</div>}

      <ScrollArea className="min-h-0 flex-1" scrollBarClassName="w-2">
        <div
          className={cn('flex flex-col gap-1', collapsed ? 'items-center px-1 pb-2' : 'px-2 pb-3')}
        >
          {loading ? (
            <div className="px-2 py-3 text-xs text-ink-tertiary">正在加载…</div>
          ) : sets.length === 0 ? (
            <p
              className={cn('px-2 py-3 text-xs text-ink-tertiary', collapsed && 'px-0 text-center')}
            >
              {collapsed ? '暂无' : '还没有题目集'}
            </p>
          ) : (
            sets.map(set => {
              const active = set.id === activeSetId;
              const dotClass = SET_COLOR_CLASSES[set.color] ?? 'bg-primary';

              if (collapsed) {
                return (
                  <Button
                    key={set.id}
                    type="button"
                    variant="ghost"
                    pressed={active}
                    size="md"
                    icon
                    aria-label={`${set.name}，${set.questionCount} 道题`}
                    aria-current={active ? 'true' : undefined}
                    title={`${set.name} · ${set.questionCount} 道题`}
                    onClick={() => onSelect(set.id)}
                  >
                    <span className={cn('size-2 rounded-full', dotClass)} aria-hidden="true" />
                  </Button>
                );
              }

              return (
                <div key={set.id} className="flex items-center gap-0.5">
                  <Button
                    type="button"
                    variant="ghost"
                    pressed={active}
                    size="md"
                    className="min-w-0 flex-1 justify-between gap-2 px-2.5"
                    aria-current={active ? 'true' : undefined}
                    onClick={() => onSelect(set.id)}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        className={cn('size-2 shrink-0 rounded-full', dotClass)}
                        aria-hidden="true"
                      />
                      <span className="truncate">{set.name}</span>
                    </span>
                    <span className="shrink-0 text-xs text-ink-tertiary tabular-nums">
                      {set.questionCount}
                    </span>
                  </Button>
                  <Popover
                    open={openSetId === set.id}
                    onOpenChange={open =>
                      setOpenSetId(previous =>
                        open ? set.id : previous === set.id ? null : previous
                      )
                    }
                  >
                    <PopoverTrigger asChild>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        icon
                        aria-label={`${set.name} 的更多操作`}
                      >
                        <MoreHorizontal />
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent align="start" side="right" className="w-40 p-1">
                      <div className="flex flex-col">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="w-full justify-start"
                          onClick={() => {
                            setOpenSetId(null);
                            onEdit(set);
                          }}
                        >
                          <Pencil />
                          编辑题目集
                        </Button>
                        <div className="my-1 h-px bg-stroke-2" aria-hidden="true" />
                        <Button
                          type="button"
                          variant="quiet"
                          tone="danger"
                          size="sm"
                          className="w-full justify-start"
                          onClick={() => {
                            setOpenSetId(null);
                            onDelete(set);
                          }}
                        >
                          <Trash2 />
                          删除题目集
                        </Button>
                      </div>
                    </PopoverContent>
                  </Popover>
                </div>
              );
            })
          )}
        </div>
      </ScrollArea>
    </aside>
  );
}
