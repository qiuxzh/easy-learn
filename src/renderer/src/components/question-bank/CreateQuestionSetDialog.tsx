import { useState, type FormEvent } from 'react';
import type { QuestionSetDto } from '@shared/api/question-bank-api';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';

interface CreateQuestionSetDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (set: QuestionSetDto) => void;
}

/** 新建题目集对话框；题目集创建后成为当前题目集。 */
export function CreateQuestionSetDialog({
  open,
  onOpenChange,
  onCreated,
}: CreateQuestionSetDialogProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
      const result = await window.api.questionBank.createSet({
        name,
        description: description.trim() || undefined,
      });
      if (!result.success || !result.set) {
        setError(result.error ?? '创建题目集失败。');
        return;
      }
      onCreated(result.set);
      onOpenChange(false);
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : '创建题目集失败。');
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
            <DialogTitle>新建题目集</DialogTitle>
            <DialogDescription>题目集直接收纳题目；每道题只属于一个题目集。</DialogDescription>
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
              {saving ? '正在创建…' : '创建题目集'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
