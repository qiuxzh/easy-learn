import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, ChevronDown, Eye, Pencil, Plus, RefreshCw, Star, X } from 'lucide-react';
import { toast } from 'sonner';
import type {
  QuestionDto,
  SimilarQuestionRelationDto,
  SimilarQuestionTagCandidateDto,
} from '@shared/api/question-bank-api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { IconButton } from '@/components/ui/icon-button';
import { SegmentedToggle } from '@/components/ui/segmented-toggle';
import { cn } from '@/lib/utils';
import { displayStem, previewText } from '@/utils/question-bank-util';
import { DEFAULT_SIMILAR_REASON, DEFAULT_SIMILARITY_SCORE } from '@/utils/similar-question-util';
import { AddSimilarQuestionDialog } from './AddSimilarQuestionDialog';
import { EditSimilarQuestionDialog } from './EditSimilarQuestionDialog';
import { QuestionDifficulty, QuestionTypeBadge } from './QuestionMeta';

type SimilarTab = 'combined' | 'tag' | 'manual';

interface QuestionSimilarSectionProps {
  question: QuestionDto;
  allQuestions: QuestionDto[];
  starPendingId: string | null;
  onViewQuestion: (questionId: string) => void;
  onToggleStar: (question: QuestionDto) => void;
}

interface SimilarCardProps {
  question: QuestionDto;
  relation?: SimilarQuestionRelationDto;
  showManualBadge?: boolean;
  starPending: boolean;
  mutationPending: boolean;
  onToggleStar: () => void;
  onView: () => void;
  onEdit: () => void;
  onRemove: () => void;
  onConfirm: () => void;
}

function SimilarCard({
  question,
  relation,
  showManualBadge = false,
  starPending,
  mutationPending,
  onToggleStar,
  onView,
  onEdit,
  onRemove,
  onConfirm,
}: SimilarCardProps) {
  return (
    <article className="flex h-full flex-col gap-2 rounded-lg border border-stroke-3 bg-card p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <QuestionTypeBadge type={question.type} />
          <QuestionDifficulty difficulty={question.difficulty} />
        </div>
        <div className="flex shrink-0 items-center gap-0.5" role="group" aria-label="相似题操作">
          <IconButton
            label={question.starred ? '取消星标' : '加星标'}
            disabled={starPending}
            aria-pressed={question.starred}
            onClick={onToggleStar}
          >
            <Star className={cn(question.starred && 'fill-current text-warn-ink')} />
          </IconButton>
          <IconButton label="查看题目" onClick={onView}>
            <Eye />
          </IconButton>
          {relation ? (
            <>
              <IconButton label="编辑原因与评分" disabled={mutationPending} onClick={onEdit}>
                <Pencil />
              </IconButton>
              <IconButton
                label="移除相似标记"
                tone="danger"
                disabled={mutationPending}
                onClick={onRemove}
              >
                <X />
              </IconButton>
            </>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={mutationPending}
              onClick={onConfirm}
            >
              <Check />
              确认相似
            </Button>
          )}
        </div>
      </div>

      {relation && (
        <div className="flex flex-wrap items-center gap-2">
          {showManualBadge && <Badge variant="secondary">已手动标记</Badge>}
          <span className="text-xs text-ink-tertiary">
            相似度{' '}
            <span className="font-medium text-foreground tabular-nums">
              {relation.similarityScore}
            </span>
          </span>
        </div>
      )}

      <p className="line-clamp-2 text-sm leading-5 font-medium">
        {previewText(displayStem(question))}
      </p>

      {question.tags.length > 0 && (
        <span className="flex flex-wrap gap-1">
          {question.tags.slice(0, 3).map(tag => (
            <span
              key={tag}
              className="max-w-40 truncate rounded-sm bg-surface-2 px-1.5 py-0.5 text-xs text-ink-secondary"
              title={tag}
            >
              #{tag}
            </span>
          ))}
          {question.tags.length > 3 && (
            <span className="text-xs text-ink-caption">+{question.tags.length - 3}</span>
          )}
        </span>
      )}
    </article>
  );
}

/** 题目详情底部：相似题的手动标记、标签类似和综合推荐。 */
export function QuestionSimilarSection({
  question,
  allQuestions,
  starPendingId,
  onViewQuestion,
  onToggleStar,
}: QuestionSimilarSectionProps) {
  const [manual, setManual] = useState<SimilarQuestionRelationDto[]>([]);
  const [tagSimilar, setTagSimilar] = useState<SimilarQuestionTagCandidateDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [expanded, setExpanded] = useState(true);
  const [tab, setTab] = useState<SimilarTab>('combined');
  const [addOpen, setAddOpen] = useState(false);
  const [editing, setEditing] = useState<{
    question: QuestionDto;
    relation: SimilarQuestionRelationDto;
  } | null>(null);
  const [busyQuestionId, setBusyQuestionId] = useState<string | null>(null);

  const reload = useCallback(() => {
    setLoading(true);
    setError(null);
    setReloadNonce(value => value + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void window.api.questionBank
      .getSimilarQuestions(question.id)
      .then(result => {
        if (cancelled) return;
        if (!result.success) {
          setManual([]);
          setTagSimilar([]);
          setError(result.error ?? '加载相似题失败。');
          setLoading(false);
          return;
        }
        setManual(result.manual ?? []);
        setTagSimilar(result.tagSimilar ?? []);
        setLoading(false);
      })
      .catch(loadError => {
        if (cancelled) return;
        setManual([]);
        setTagSimilar([]);
        setError(loadError instanceof Error ? loadError.message : '加载相似题失败。');
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [question.id, reloadNonce]);

  const questionById = useMemo(
    () => new Map(allQuestions.map(item => [item.id, item])),
    [allQuestions]
  );
  const manualByQuestionId = useMemo(
    () => new Map(manual.map(item => [item.questionId, item])),
    [manual]
  );

  const manualEntries = useMemo(
    () =>
      manual.flatMap(relation => {
        const relatedQuestion = questionById.get(relation.questionId);
        return relatedQuestion ? [{ question: relatedQuestion, relation }] : [];
      }),
    [manual, questionById]
  );

  const tagEntries = useMemo(
    () =>
      tagSimilar.flatMap(candidate => {
        const relatedQuestion = questionById.get(candidate.questionId);
        return relatedQuestion ? [{ question: relatedQuestion, candidate }] : [];
      }),
    [tagSimilar, questionById]
  );

  const combinedTagEntries = useMemo(
    () => tagEntries.filter(entry => !manualByQuestionId.has(entry.candidate.questionId)),
    [tagEntries, manualByQuestionId]
  );

  const combinedCount = manualEntries.length + combinedTagEntries.length;
  const tabOptions: { value: SimilarTab; label: string }[] = [
    { value: 'combined', label: `综合推荐 ${combinedCount}` },
    { value: 'tag', label: `标签类似 ${tagEntries.length}` },
    { value: 'manual', label: `手动标记 ${manualEntries.length}` },
  ];

  async function handleConfirm(relatedQuestionId: string): Promise<void> {
    setBusyQuestionId(relatedQuestionId);
    try {
      const result = await window.api.questionBank.saveSimilarQuestion({
        questionId: question.id,
        relatedQuestionId,
        reason: DEFAULT_SIMILAR_REASON,
        similarityScore: DEFAULT_SIMILARITY_SCORE,
      });
      if (!result.success) {
        toast.error(result.error ?? '标记相似题失败。');
        return;
      }
      toast.success('已标记为相似题');
      reload();
    } catch (confirmError) {
      toast.error(confirmError instanceof Error ? confirmError.message : '标记相似题失败。');
    } finally {
      setBusyQuestionId(null);
    }
  }

  async function handleRemove(relatedQuestionId: string): Promise<void> {
    setBusyQuestionId(relatedQuestionId);
    try {
      const result = await window.api.questionBank.deleteSimilarQuestion({
        questionId: question.id,
        relatedQuestionId,
      });
      if (!result.success) {
        toast.error(result.error ?? '移除相似标记失败。');
        return;
      }
      toast.success('已移除相似标记');
      reload();
    } catch (removeError) {
      toast.error(removeError instanceof Error ? removeError.message : '移除相似标记失败。');
    } finally {
      setBusyQuestionId(null);
    }
  }

  function renderCards(tabValue: SimilarTab) {
    if (loading) {
      return (
        <p className="rounded-lg border border-dashed border-stroke-3 bg-background px-4 py-6 text-center text-sm text-ink-tertiary">
          正在计算相似题…
        </p>
      );
    }
    if (error) {
      return (
        <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-stroke-3 bg-background px-4 py-6 text-center">
          <p className="text-sm text-danger-ink">{error}</p>
          <Button type="button" variant="outline" size="sm" onClick={reload}>
            重试
          </Button>
        </div>
      );
    }

    if (tabValue === 'manual') {
      if (manualEntries.length === 0) {
        return <EmptySimilar message="还没有手动标记相似题" />;
      }
      return (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {manualEntries.map(({ question: relatedQuestion, relation }) => (
            <SimilarCard
              key={relatedQuestion.id}
              question={relatedQuestion}
              relation={relation}
              starPending={starPendingId === relatedQuestion.id}
              mutationPending={busyQuestionId === relatedQuestion.id}
              onToggleStar={() => onToggleStar(relatedQuestion)}
              onView={() => onViewQuestion(relatedQuestion.id)}
              onEdit={() => setEditing({ question: relatedQuestion, relation })}
              onRemove={() => void handleRemove(relatedQuestion.id)}
              onConfirm={() => undefined}
            />
          ))}
        </div>
      );
    }

    if (tabValue === 'tag') {
      if (tagEntries.length === 0) {
        return (
          <EmptySimilar
            message={
              question.tags.length === 0 ? '这道题还没有标签' : '当前题目集没有标签相似的题目'
            }
          />
        );
      }
      return (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {tagEntries.map(({ question: relatedQuestion, candidate }) => {
            const relation = manualByQuestionId.get(candidate.questionId);
            return (
              <SimilarCard
                key={relatedQuestion.id}
                question={relatedQuestion}
                relation={relation}
                showManualBadge
                starPending={starPendingId === relatedQuestion.id}
                mutationPending={busyQuestionId === relatedQuestion.id}
                onToggleStar={() => onToggleStar(relatedQuestion)}
                onView={() => onViewQuestion(relatedQuestion.id)}
                onEdit={() => relation && setEditing({ question: relatedQuestion, relation })}
                onRemove={() => void handleRemove(relatedQuestion.id)}
                onConfirm={() => void handleConfirm(relatedQuestion.id)}
              />
            );
          })}
        </div>
      );
    }

    if (manualEntries.length === 0 && combinedTagEntries.length === 0) {
      return <EmptySimilar message="还没有相似题" />;
    }

    return (
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {manualEntries.map(({ question: relatedQuestion, relation }) => (
          <SimilarCard
            key={relatedQuestion.id}
            question={relatedQuestion}
            relation={relation}
            starPending={starPendingId === relatedQuestion.id}
            mutationPending={busyQuestionId === relatedQuestion.id}
            onToggleStar={() => onToggleStar(relatedQuestion)}
            onView={() => onViewQuestion(relatedQuestion.id)}
            onEdit={() => setEditing({ question: relatedQuestion, relation })}
            onRemove={() => void handleRemove(relatedQuestion.id)}
            onConfirm={() => undefined}
          />
        ))}
        {combinedTagEntries.map(({ question: relatedQuestion }) => (
          <SimilarCard
            key={relatedQuestion.id}
            question={relatedQuestion}
            starPending={starPendingId === relatedQuestion.id}
            mutationPending={busyQuestionId === relatedQuestion.id}
            onToggleStar={() => onToggleStar(relatedQuestion)}
            onView={() => onViewQuestion(relatedQuestion.id)}
            onEdit={() => undefined}
            onRemove={() => undefined}
            onConfirm={() => void handleConfirm(relatedQuestion.id)}
          />
        ))}
      </div>
    );
  }

  return (
    <section
      className="flex flex-col gap-3 rounded-xl border border-stroke-3 bg-surface-1 p-4"
      aria-label="相似题目"
    >
      <header className="flex items-center justify-between gap-3">
        <button
          type="button"
          className="flex min-w-0 cursor-pointer items-center gap-2 rounded-md text-left outline-none focus-visible:ring-1 focus-visible:ring-ring"
          aria-expanded={expanded}
          onClick={() => setExpanded(value => !value)}
        >
          <ChevronDown
            className={cn(
              'size-4 shrink-0 text-ink-tertiary transition-transform',
              !expanded && '-rotate-90'
            )}
            aria-hidden="true"
          />
          <h2 className="text-sm font-medium">相似题目</h2>
        </button>
        <div className="flex items-center gap-1.5">
          <IconButton label="刷新相似题" size="sm" disabled={loading} onClick={reload}>
            <RefreshCw className={cn(loading && 'animate-spin')} />
          </IconButton>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={loading || error !== null}
            onClick={() => setAddOpen(true)}
          >
            <Plus />
            添加相似题
          </Button>
        </div>
      </header>

      {expanded && (
        <div className="flex flex-col gap-3">
          <div className="overflow-x-auto">
            <SegmentedToggle value={tab} options={tabOptions} onChange={setTab} />
          </div>
          {renderCards(tab)}
        </div>
      )}

      {addOpen && (
        <AddSimilarQuestionDialog
          open
          currentQuestion={question}
          allQuestions={allQuestions}
          existingRelatedIds={manual.map(item => item.questionId)}
          onOpenChange={setAddOpen}
          onSaved={reload}
        />
      )}
      {editing && (
        <EditSimilarQuestionDialog
          open
          currentQuestion={question}
          relatedQuestion={editing.question}
          relation={editing.relation}
          onOpenChange={nextOpen => {
            if (!nextOpen) setEditing(null);
          }}
          onSaved={reload}
        />
      )}
    </section>
  );
}

function EmptySimilar({ message }: { message: string }) {
  return (
    <p className="rounded-lg border border-dashed border-stroke-3 bg-background px-4 py-6 text-center text-sm text-ink-tertiary">
      {message}
    </p>
  );
}
