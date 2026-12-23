import { Eye, Pencil, Star, Trash2 } from 'lucide-react';
import type { QuestionDto } from '@shared/api/question-bank-api';
import { IconButton } from '@/components/ui/icon-button';
import { cn } from '@/lib/utils';

interface QuestionActionsProps {
  question: QuestionDto;
  /** 星标请求进行中时禁用星标键。 */
  starPending?: boolean;
  /** 删除请求进行中时禁用删除键。 */
  deletePending?: boolean;
  onToggleStar: (question: QuestionDto) => void;
  onDelete: (question: QuestionDto) => void;
  /** 传入时显示查看键；详情页本身无需重复显示。 */
  onView?: (questionId: string) => void;
  /** 传入时显示编辑键。 */
  onEdit?: (question: QuestionDto) => void;
}

/** 题目卡片操作：星标切换、查看、编辑、删除；每个图标都有可访问名和悬浮提示。 */
export function QuestionActions({
  question,
  starPending = false,
  deletePending = false,
  onToggleStar,
  onDelete,
  onView,
  onEdit,
}: QuestionActionsProps) {
  return (
    <div className="flex shrink-0 items-center gap-0.5" role="group" aria-label="题目操作">
      <IconButton
        label={question.starred ? '取消星标' : '加星标'}
        disabled={starPending}
        aria-pressed={question.starred}
        onClick={() => onToggleStar(question)}
      >
        <Star className={cn(question.starred && 'fill-current text-warn-ink')} />
      </IconButton>
      {onView && (
        <IconButton label="查看题目" onClick={() => onView(question.id)}>
          <Eye />
        </IconButton>
      )}
      {onEdit && (
        <IconButton label="编辑题目" onClick={() => onEdit(question)}>
          <Pencil />
        </IconButton>
      )}
      <IconButton
        label="删除题目"
        tone="danger"
        disabled={deletePending}
        onClick={() => onDelete(question)}
      >
        <Trash2 />
      </IconButton>
    </div>
  );
}
