import type { QuestionDto } from '@shared/api/question-bank-api';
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

interface QuestionDeleteDialogProps {
  question: QuestionDto | null;
  deleting: boolean;
  onClose: () => void;
  onConfirm: () => void;
}

/** 删除题目前二次确认；删除中阻止重复提交与关闭。 */
export function QuestionDeleteDialog({
  question,
  deleting,
  onClose,
  onConfirm,
}: QuestionDeleteDialogProps) {
  return (
    <AlertDialog
      open={question !== null}
      onOpenChange={open => {
        if (!open && !deleting) onClose();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>删除题目</AlertDialogTitle>
          <AlertDialogDescription>删除后无法恢复。</AlertDialogDescription>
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
