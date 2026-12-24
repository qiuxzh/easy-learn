import { ArrowLeft, Network, Plus, SearchX } from 'lucide-react';
import type { QuestionDto, QuestionSetSummaryDto } from '@shared/api/question-bank-api';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { cn } from '@/lib/utils';
import {
  displayStem,
  previewText,
  type QuestionFilters,
  type QuestionTagTreeNode,
} from '@/utils/question-bank-util';
import { QuestionActions } from './QuestionActions';
import { QuestionDetail } from './QuestionDetail';
import { QuestionFilterBar } from './QuestionFilterBar';
import { QuestionDifficulty, QuestionTypeBadge } from './QuestionMeta';

interface QuestionSplitViewProps {
  set: QuestionSetSummaryDto;
  questions: QuestionDto[];
  allQuestions: QuestionDto[];
  selectedQuestion: QuestionDto | null;
  revealed: boolean;
  tagTree: QuestionTagTreeNode[];
  filters: QuestionFilters;
  sourceNames: Record<string, string>;
  starPendingId: string | null;
  deleting: boolean;
  onFiltersChange: (patch: Partial<QuestionFilters>) => void;
  onClearFilters: () => void;
  onSelectQuestion: (questionId: string) => void;
  onViewQuestion: (questionId: string) => void;
  onToggleStar: (question: QuestionDto) => void;
  onEditQuestion: (question: QuestionDto) => void;
  onDeleteQuestion: (question: QuestionDto) => void;
  onToggleAnswer: () => void;
  onBack: () => void;
  onCreateQuestion: () => void;
  onOpenGraph: () => void;
}

/** 点题后的双栏：左侧当前筛选下的题单，右侧当前题详情。 */
export function QuestionSplitView({
  set,
  questions,
  allQuestions,
  selectedQuestion,
  revealed,
  tagTree,
  filters,
  sourceNames,
  starPendingId,
  deleting,
  onFiltersChange,
  onClearFilters,
  onSelectQuestion,
  onViewQuestion,
  onToggleStar,
  onEditQuestion,
  onDeleteQuestion,
  onToggleAnswer,
  onBack,
  onCreateQuestion,
  onOpenGraph,
}: QuestionSplitViewProps) {
  const selectedIndex = selectedQuestion
    ? questions.findIndex(question => question.id === selectedQuestion.id)
    : -1;

  return (
    <div className="flex min-h-0 min-w-0 flex-1 gap-1">
      <section
        className="flex w-80 min-h-0 shrink-0 flex-col overflow-hidden rounded-xl border-stroke-3 bg-card shadow-card hairline"
        aria-label="题目列表"
      >
        <header className="flex flex-col gap-3 border-b border-stroke-2 p-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs text-ink-tertiary">题目集</div>
              <h1 className="mt-0.5 truncate text-base font-semibold" title={set.name}>
                {set.name}
              </h1>
            </div>
            <Button type="button" variant="outline" size="sm" onClick={onCreateQuestion}>
              <Plus />
              录入
            </Button>
          </div>
          <QuestionFilterBar
            compact
            filters={filters}
            tagTree={tagTree}
            onChange={onFiltersChange}
            onClear={onClearFilters}
          />
        </header>

        <div className="px-3 py-2 text-xs text-ink-tertiary tabular-nums">
          当前 {questions.length} 题
        </div>

        <ScrollArea className="min-h-0 flex-1" scrollBarClassName="w-2">
          <div className="flex flex-col gap-1 px-2 pb-2">
            {questions.length === 0 ? (
              <div className="flex flex-col items-center gap-2 px-3 py-8 text-center">
                <SearchX className="size-5 text-ink-caption" aria-hidden="true" />
                <p className="text-sm text-ink-tertiary">没有符合条件的题目</p>
                <Button type="button" variant="outline" size="sm" onClick={onClearFilters}>
                  清除筛选
                </Button>
              </div>
            ) : (
              questions.map(question => {
                const selected = question.id === selectedQuestion?.id;
                return (
                  <div
                    key={question.id}
                    aria-current={selected ? 'true' : undefined}
                    className={cn(
                      'flex w-full flex-col gap-1.5 rounded-lg border px-3 py-2 text-left transition-colors',
                      selected
                        ? 'border-primary-border bg-primary-surface'
                        : 'border-transparent hover:bg-surface-2'
                    )}
                  >
                    <div className="flex items-center gap-2">
                      <span className="flex shrink-0 items-center gap-2">
                        <QuestionTypeBadge type={question.type} />
                        <QuestionDifficulty difficulty={question.difficulty} />
                      </span>
                      <span className="ml-auto">
                        <QuestionActions
                          question={question}
                          starPending={starPendingId === question.id}
                          deletePending={deleting}
                          onToggleStar={onToggleStar}
                          onDelete={onDeleteQuestion}
                          onView={onSelectQuestion}
                          onEdit={onEditQuestion}
                        />
                      </span>
                    </div>
                    <p className="line-clamp-2 text-left text-sm leading-5 font-medium">
                      {previewText(displayStem(question))}
                    </p>
                    {question.tags.length > 0 && (
                      <span className="truncate text-xs text-ink-tertiary">
                        {question.tags.slice(0, 2).join(' · ')}
                      </span>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </ScrollArea>
      </section>

      <section
        className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-xl border-stroke-3 bg-background shadow-card hairline"
        aria-label="题目详情"
      >
        <header className="flex shrink-0 items-center gap-3 border-b border-stroke-2 px-5 py-3">
          <div className="min-w-0 flex-1 truncate text-xs text-ink-tertiary">
            <span className="text-ink-secondary">{set.name}</span>
            {selectedQuestion && (
              <>
                {' / '}第 {selectedIndex + 1} / {questions.length} 题
              </>
            )}
          </div>
          {selectedQuestion && (
            <Button type="button" variant="outline" size="sm" onClick={onOpenGraph}>
              <Network />
              查看图谱
            </Button>
          )}
          {selectedQuestion && (
            <QuestionActions
              question={selectedQuestion}
              starPending={starPendingId === selectedQuestion.id}
              deletePending={deleting}
              onToggleStar={onToggleStar}
              onEdit={onEditQuestion}
              onDelete={onDeleteQuestion}
            />
          )}
          <Button type="button" variant="outline" size="sm" onClick={onBack}>
            <ArrowLeft />
            返回
          </Button>
        </header>

        <ScrollArea className="min-h-0 flex-1" scrollBarClassName="w-2">
          {selectedQuestion ? (
            <div className="mx-auto w-full max-w-3xl p-6">
              <QuestionDetail
                question={selectedQuestion}
                revealed={revealed}
                sourceNames={sourceNames}
                allQuestions={allQuestions}
                starPendingId={starPendingId}
                onToggleAnswer={onToggleAnswer}
                onViewQuestion={onViewQuestion}
                onToggleStar={onToggleStar}
              />
            </div>
          ) : (
            <div className="flex h-full min-h-80 flex-col items-center justify-center gap-2 p-6 text-center">
              <p className="text-sm text-ink-tertiary">当前筛选下没有可显示的题目</p>
              <Button type="button" variant="outline" size="sm" onClick={onClearFilters}>
                清除筛选
              </Button>
            </div>
          )}
        </ScrollArea>
      </section>
    </div>
  );
}
