import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import type { QuestionDto, SimilarQuestionRelationDto } from '@shared/api/question-bank-api';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { displayStem, previewText } from '@/utils/question-bank-util';
import { resolveSimilarityReason, type SimilarReasonValue } from '@/utils/similar-question-util';
import { SimilarQuestionFields } from './SimilarQuestionFields';

interface EditSimilarQuestionDialogProps {
  open: boolean;
  currentQuestion: QuestionDto;
  relatedQuestion: QuestionDto;
  relation: SimilarQuestionRelationDto;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}

/** 修改一条手动相似题的原因和相似度评分。 */
export function EditSimilarQuestionDialog({
  open,
  currentQuestion,
  relatedQuestion,
  relation,
  onOpenChange,
  onSaved,
}: EditSimilarQuestionDialogProps) {
  const resolved = resolveSimilarityReason(relation.reason);
  const [reason, setReason] = useState<SimilarReasonValue>(resolved.value);
  const [customReason, setCustomReason] = useState(resolved.custom);
  const [similarityScore, setSimilarityScore] = useState(relation.similarityScore);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const customReasonInvalid = reason === 'custom' && !customReason.trim();
  const disabled = saving;

  async function save(
    input: { reason: string | null; similarityScore: number },
    successMessage: string
  ): Promise<void> {
    if (disabled) return;
    setSaving(true);
    setError(null);
    try {
      const result = await window.api.questionBank.saveSimilarQuestion({
        questionId: currentQuestion.id,
        relatedQuestionId: relatedQuestion.id,
        reason: input.reason,
        similarityScore: input.similarityScore,
      });
      if (!result.success) {
        setError(result.error ?? '保存相似信息失败。');
        return;
      }
      onSaved();
      onOpenChange(false);
      toast.success(successMessage);
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : '保存相似信息失败。');
    } finally {
      setSaving(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (customReasonInvalid) {
      setError('请填写相似原因。');
      return;
    }
    const savedReason = reason === 'custom' ? customReason.trim() : reason;
    await save({ reason: savedReason, similarityScore }, '已更新相似信息');
  }

  async function handleDeleteReason(): Promise<void> {
    await save({ reason: null, similarityScore: relation.similarityScore }, '已删除原因');
  }

  return (
    <Dialog
      open={open}
      onOpenChange={nextOpen => {
        if (!saving) onOpenChange(nextOpen);
      }}
    >
      <DialogContent className="flex max-h-[calc(100%-4rem)] w-[calc(100%-2rem)] max-w-lg flex-col gap-0 overflow-hidden p-0">
        <form className="flex min-h-0 flex-1 flex-col" onSubmit={handleSubmit}>
          <DialogHeader className="shrink-0 border-b border-stroke-2 px-6 pt-5 pr-14 pb-4">
            <DialogTitle>编辑相似信息</DialogTitle>
          </DialogHeader>

          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-6 py-4">
            {relatedQuestion && (
              <div className="rounded-lg border border-stroke-2 bg-surface-1 px-3 py-2 text-xs text-ink-tertiary">
                <span className="font-medium text-ink-secondary">关联题目：</span>
                {previewText(displayStem(relatedQuestion))}
              </div>
            )}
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
              {relation?.reason != null && (
                <Button
                  type="button"
                  variant="quiet"
                  tone="danger"
                  size="sm"
                  disabled={disabled}
                  className="mr-auto sm:mr-2"
                  onClick={() => void handleDeleteReason()}
                >
                  删除原因
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                disabled={saving}
                onClick={() => onOpenChange(false)}
              >
                取消
              </Button>
              <Button type="submit" disabled={disabled || customReasonInvalid}>
                {saving ? '正在保存…' : '保存'}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
