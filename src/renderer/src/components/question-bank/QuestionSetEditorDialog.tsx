import { useState, type FormEvent } from 'react';
import type { QuestionSetDto } from '@shared/api/question-bank-api';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';

interface QuestionSetEditorDialogProps {
  open: boolean;
  /** 传入时编辑该题目集，否则新建。 */
  set?: QuestionSetDto | null;
  onOpenChange: (open: boolean) => void;
  onSaved: (set: QuestionSetDto) => void;
}

/** 新建或编辑题目集的名称与描述。 */
export function QuestionSetEditorDialog({
  open,
  set: existingSet = null,
  onOpenChange,
  onSaved,
}: QuestionSetEditorDialogProps) {
  const [name, setName] = useState(existingSet?.name ?? '');
  const [description, setDescription] = useState(existingSet?.description ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const editing = existingSet !== null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (saving) return;
    if (!name.trim()) {
      setError('请输入题目集名称。');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const result = existingSet
        ? await window.api.questionBank.updateSet({
            id: existingSet.id,
            name,
            description: description.trim(),
          })
        : await window.api.questionBank.createSet({
            name,
            description: description.trim() || undefined,
          });
      if (!result.success || !result.set) {
        setError(result.error ?? (editing ? '更新题目集失败。' : '创建题目集失败。'));
        return;
      }
      onSaved(result.set);
      onOpenChange(false);
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : editing
            ? '更新题目集失败。'
            : '创建题目集失败。'
      );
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
      <DialogContent>
        <form
          className="flex flex-col gap-4"
          onSubmit={handleSubmit}
          onInput={() => {
            if (error) setError(null);
          }}
        >
          <DialogHeader>
            <DialogTitle>{editing ? '编辑题目集' : '新建题目集'}</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-1.5 text-sm font-medium">
            <span>名称</span>
            <Input
              autoFocus
              value={name}
              onChange={event => setName(event.target.value)}
              placeholder="例如：机器学习基础"
              aria-label="题目集名称"
            />
          </div>
          <div className="flex flex-col gap-1.5 text-sm font-medium">
            <span>描述</span>
            <span className="text-xs font-normal text-ink-tertiary">可选</span>
            <Textarea
              value={description}
              onChange={event => setDescription(event.target.value)}
              rows={2}
              placeholder="这个题目集主要收什么内容？"
              aria-label="题目集描述"
            />
          </div>
          {error && (
            <p role="alert" className="text-sm text-danger-ink">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={() => onOpenChange(false)}
            >
              取消
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? '正在保存…' : editing ? '保存修改' : '创建题目集'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
