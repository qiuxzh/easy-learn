import type { QuestionSetSummaryDto } from '@shared/api/question-bank-api';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';

interface QuestionSetDeleteDialogProps {
  set: QuestionSetSummaryDto | null;
  deleting: boolean;
  onClose: () => void;
  onConfirm: () => void;
}

/** 删除空题目集前二次确认；删除中阻止重复提交与关闭。 */
export function QuestionSetDeleteDialog({
  set,
  deleting,
  onClose,
  onConfirm,
}: QuestionSetDeleteDialogProps) {
  return (
    <AlertDialog
      open={set !== null}
      onOpenChange={open => {
        if (!open && !deleting) onClose();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>删除题目集</AlertDialogTitle>
          <AlertDialogDescription>删除「{set?.name ?? ''}」后无法恢复。</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel className="cursor-pointer" disabled={deleting}>
            取消
          </AlertDialogCancel>
          <AlertDialogAction
            className="cursor-pointer"
            disabled={deleting}
            onClick={event => {
              event.preventDefault();
              onConfirm();
            }}
          >
            {deleting ? '正在删除…' : '删除'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
