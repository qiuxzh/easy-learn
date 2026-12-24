import type { ReactNode } from 'react';
import { BookOpen, Network, Plus, RefreshCw, SearchX } from 'lucide-react';
import type { QuestionDto, QuestionSetSummaryDto } from '@shared/api/question-bank-api';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  hasActiveFilters,
  displayStem,
  previewText,
  type QuestionFilters,
  type QuestionTagTreeNode,
} from '@/utils/question-bank-util';
import { QuestionActions } from './QuestionActions';
import { QuestionFilterBar } from './QuestionFilterBar';
import { QuestionDifficulty, QuestionTypeBadge } from './QuestionMeta';

interface QuestionGridProps {
  set: QuestionSetSummaryDto;
  allQuestions: QuestionDto[];
  filteredQuestions: QuestionDto[];
  tagTree: QuestionTagTreeNode[];
  filters: QuestionFilters;
  loading: boolean;
  error: string | null;
  starPendingId: string | null;
  deleting: boolean;
  onFiltersChange: (patch: Partial<QuestionFilters>) => void;
  onClearFilters: () => void;
  onOpenQuestion: (questionId: string) => void;
  onToggleStar: (question: QuestionDto) => void;
  onEditQuestion: (question: QuestionDto) => void;
  onDeleteQuestion: (question: QuestionDto) => void;
  onCreateQuestion: () => void;
  onOpenGraph: () => void;
  onRetry: () => void;
}

function CenteredMessage({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex min-h-80 flex-col items-center justify-center rounded-xl border border-dashed border-stroke-3 bg-surface-1 px-6 py-12 text-center">
      <div className="mb-3 flex size-11 items-center justify-center rounded-full bg-primary-surface text-primary">
        {icon}
      </div>
      <h2 className="text-body-lg font-medium">{title}</h2>
      {description && <p className="mt-1 max-w-md text-body text-ink-tertiary">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/** 当前题目集的题目网格、搜索筛选与首期空状态。 */
export function QuestionGrid({
  set,
  allQuestions,
  filteredQuestions,
  tagTree,
  filters,
  loading,
  error,
  starPendingId,
  deleting,
  onFiltersChange,
  onClearFilters,
  onOpenQuestion,
  onToggleStar,
  onEditQuestion,
  onDeleteQuestion,
  onCreateQuestion,
  onOpenGraph,
  onRetry,
}: QuestionGridProps) {
  const activeFilters = hasActiveFilters(filters);

  return (
    <section
      className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-xl border-stroke-3 bg-background shadow-card hairline"
      aria-label={`${set.name} 的题目`}
    >
      <ScrollArea className="min-h-0 flex-1" scrollBarClassName="w-2">
        <div className="mx-auto flex w-full max-w-[1240px] flex-col gap-5 p-6">
          <header className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="text-xs font-medium text-ink-tertiary">题目集</div>
              <h1 className="mt-1 text-xl font-semibold tracking-tight">{set.name}</h1>
              {set.description && (
                <p className="mt-1 text-body text-ink-tertiary">{set.description}</p>
              )}
            </div>
            {allQuestions.length > 0 && (
              <div className="flex items-center gap-2">
                <Button type="button" variant="outline" onClick={onOpenGraph}>
                  <Network />
                  题目图谱
                </Button>
                <Button type="button" onClick={onCreateQuestion}>
                  <Plus />
                  手动录入
                </Button>
              </div>
            )}
          </header>

          <QuestionFilterBar
            filters={filters}
            tagTree={tagTree}
            onChange={onFiltersChange}
            onClear={onClearFilters}
          />

          {loading ? (
            <CenteredMessage
              icon={<BookOpen className="size-5" aria-hidden="true" />}
              title="正在加载题目…"
            />
          ) : error ? (
            <CenteredMessage
              icon={<RefreshCw className="size-5" aria-hidden="true" />}
              title="题目加载失败"
              description={error}
              action={
                <Button type="button" variant="outline" size="sm" onClick={onRetry}>
                  <RefreshCw />
                  重试
                </Button>
              }
            />
          ) : allQuestions.length === 0 ? (
            <CenteredMessage
              icon={<BookOpen className="size-5" aria-hidden="true" />}
              title="这个题目集还没有题目"
              action={
                <Button type="button" onClick={onCreateQuestion}>
                  <Plus />
                  手动录入
                </Button>
              }
            />
          ) : filteredQuestions.length === 0 ? (
            <CenteredMessage
              icon={<SearchX className="size-5" aria-hidden="true" />}
              title="没有符合条件的题目"
              action={
                <Button type="button" variant="outline" size="sm" onClick={onClearFilters}>
                  清除筛选
                </Button>
              }
            />
          ) : (
            <>
              <div className="text-xs text-ink-tertiary tabular-nums">
                <span>
                  {activeFilters ? (
                    <>
                      筛出{' '}
                      <strong className="font-medium text-foreground">
                        {filteredQuestions.length}
                      </strong>{' '}
                      题 · 共 {allQuestions.length} 题
                    </>
                  ) : (
                    <>
                      共{' '}
                      <strong className="font-medium text-foreground">{allQuestions.length}</strong>{' '}
                      题
                    </>
                  )}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
                {filteredQuestions.map(question => {
                  const visibleTags = question.tags.slice(0, 3);

                  return (
                    <article
                      key={question.id}
                      className="flex h-full min-h-40 w-full flex-col rounded-xl border border-stroke-3 bg-card p-4 text-left shadow-card transition-colors"
                    >
                      <div className="flex items-center gap-2">
                        <QuestionTypeBadge type={question.type} />
                        <QuestionDifficulty difficulty={question.difficulty} />
                        <span className="ml-auto">
                          <QuestionActions
                            question={question}
                            starPending={starPendingId === question.id}
                            deletePending={deleting}
                            onToggleStar={onToggleStar}
                            onDelete={onDeleteQuestion}
                            onView={onOpenQuestion}
                            onEdit={onEditQuestion}
                          />
                        </span>
                      </div>

                      <p className="mt-2 line-clamp-3 text-left text-sm leading-5 font-medium text-foreground">
                        {previewText(displayStem(question))}
                      </p>

                      {visibleTags.length > 0 && (
                        <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-4">
                          {visibleTags.map(tag => (
                            <span
                              key={tag}
                              className="max-w-44 truncate rounded-sm bg-surface-2 px-1.5 py-0.5 text-xs text-ink-secondary"
                              title={tag}
                            >
                              #{tag}
                            </span>
                          ))}
                          {question.tags.length > visibleTags.length && (
                            <span className="text-xs text-ink-caption">
                              +{question.tags.length - visibleTags.length}
                            </span>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </ScrollArea>
    </section>
  );
}
