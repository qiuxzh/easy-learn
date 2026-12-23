import { useMemo, useState, type FormEvent } from 'react';
import { Check } from 'lucide-react';
import { toast } from 'sonner';
import type { QuestionDto } from '@shared/api/question-bank-api';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { QUESTION_TYPE_LABELS, displayStem, previewText } from '@/utils/question-bank-util';
import {
  DEFAULT_SIMILAR_REASON,
  DEFAULT_SIMILARITY_SCORE,
  type SimilarReasonValue,
} from '@/utils/similar-question-util';
import { QuestionDifficulty, QuestionTypeBadge } from './QuestionMeta';
import { SimilarQuestionFields } from './SimilarQuestionFields';

interface AddSimilarQuestionDialogProps {
  open: boolean;
  currentQuestion: QuestionDto;
  allQuestions: QuestionDto[];
  existingRelatedIds: string[];
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}

/** 手动添加相似题：在当前题目集内单选一道题，设置原因和相似度评分。 */
export function AddSimilarQuestionDialog({
  open,
  currentQuestion,
  allQuestions,
  existingRelatedIds,
  onOpenChange,
  onSaved,
}: AddSimilarQuestionDialogProps) {
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [reason, setReason] = useState<SimilarReasonValue>(DEFAULT_SIMILAR_REASON);
  const [customReason, setCustomReason] = useState('');
  const [similarityScore, setSimilarityScore] = useState(DEFAULT_SIMILARITY_SCORE);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const candidates = useMemo(() => {
    const related = new Set(existingRelatedIds);
    const query = search.trim().toLowerCase();
    return allQuestions.filter(question => {
      if (question.id === currentQuestion.id || related.has(question.id)) return false;
      if (!query) return true;
      const haystack = [
        displayStem(question),
        question.tags.join(' '),
        QUESTION_TYPE_LABELS[question.type],
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(query);
    });
  }, [allQuestions, currentQuestion.id, existingRelatedIds, search]);

  const customReasonInvalid = reason === 'custom' && !customReason.trim();

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (saving || !selectedId) return;
    if (customReasonInvalid) {
      setError('请填写相似原因。');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const result = await window.api.questionBank.saveSimilarQuestion({
        questionId: currentQuestion.id,
        relatedQuestionId: selectedId,
        reason: reason === 'custom' ? customReason.trim() : reason,
        similarityScore,
      });
      if (!result.success) {
        setError(result.error ?? '添加相似题失败。');
        return;
      }
      onSaved();
      onOpenChange(false);
      toast.success('已添加相似题');
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : '添加相似题失败。');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={nextOpen => {
        if (!saving) onOpenChange(nextOpen);
      }}
    >
      <DialogContent className="flex h-[calc(100%-4rem)] w-[calc(100%-2rem)] max-w-5xl flex-col gap-0 overflow-hidden p-0">
        <form className="flex min-h-0 flex-1 flex-col" onSubmit={handleSubmit}>
          <DialogHeader className="shrink-0 border-b border-stroke-2 px-6 pt-5 pr-14 pb-4">
            <DialogTitle>添加相似题</DialogTitle>
          </DialogHeader>

          <div className="flex min-h-0 flex-1 flex-col gap-3 px-6 py-4">
            <Input
              autoFocus
              value={search}
              placeholder="搜索题干或标签…"
              aria-label="搜索题干或标签"
              onChange={event => {
                setSearch(event.target.value);
                if (error) setError(null);
              }}
            />

            <div className="min-h-0 flex-1 overflow-y-auto pr-1 [scrollbar-gutter:stable]">
              {candidates.length === 0 ? (
                <div className="flex min-h-40 items-center justify-center rounded-lg border border-dashed border-stroke-3 bg-surface-1 px-4 text-sm text-ink-tertiary">
                  没有找到可添加的题目
                </div>
              ) : (
                <div
                  className="grid grid-cols-1 gap-2 sm:grid-cols-2"
                  role="radiogroup"
                  aria-label="选择相似题"
                >
                  {candidates.map(question => {
                    const selected = selectedId === question.id;
                    return (
                      <button
                        key={question.id}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        className={cn(
                          'flex h-full flex-col gap-2 rounded-lg border p-3 text-left transition-colors outline-none focus-visible:ring-1 focus-visible:ring-ring',
                          selected
                            ? 'border-primary bg-primary-surface'
                            : 'border-stroke-3 bg-card hover:bg-hover-fill'
                        )}
                        onClick={() => {
                          setSelectedId(question.id);
                          if (error) setError(null);
                        }}
                      >
                        <span className="flex items-center gap-2">
                          <span
                            className={cn(
                              'flex size-4 shrink-0 items-center justify-center rounded-full border',
                              selected
                                ? 'border-primary bg-primary text-primary-foreground'
                                : 'border-stroke-4'
                            )}
                            aria-hidden="true"
                          >
                            {selected && <Check className="size-3" />}
                          </span>
                          <QuestionTypeBadge type={question.type} />
                          <QuestionDifficulty difficulty={question.difficulty} />
                        </span>
                        <span className="line-clamp-3 text-sm leading-5 font-medium">
                          {previewText(displayStem(question))}
                        </span>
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
                              <span className="text-xs text-ink-caption">
                                +{question.tags.length - 3}
                              </span>
                            )}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <SimilarQuestionFields
              reason={reason}
              customReason={customReason}
              similarityScore={similarityScore}
              onReasonChange={value => {
                setReason(value);
                if (error) setError(null);
              }}
              onCustomReasonChange={value => {
                setCustomReason(value);
                if (error) setError(null);
              }}
              onSimilarityScoreChange={setSimilarityScore}
            />
          </div>

          <DialogFooter className="shrink-0 border-t border-stroke-2 px-6 py-4">
            {error && (
              <p role="alert" className="mr-auto self-center text-sm text-danger-ink">
                {error}
              </p>
            )}
            <div className="flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={saving}
                onClick={() => onOpenChange(false)}
              >
                取消
              </Button>
              <Button type="submit" disabled={saving || !selectedId || customReasonInvalid}>
                {saving ? '正在保存…' : '添加相似题'}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
