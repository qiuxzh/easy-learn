import type { QuestionDifficultyDto, QuestionTypeDto } from '@shared/api/question-bank-api';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { DIFFICULTY_LABELS, QUESTION_TYPE_LABELS } from '@/utils/question-bank-util';

const DIFFICULTY_LEVELS: Record<QuestionDifficultyDto, number> = {
  easy: 1,
  fairly_easy: 2,
  medium: 3,
  fairly_hard: 4,
  hard: 5,
};

const DIFFICULTY_DOT_CLASSES: Record<QuestionDifficultyDto, string> = {
  easy: 'bg-difficulty-easy',
  fairly_easy: 'bg-difficulty-fairly-easy',
  medium: 'bg-difficulty-medium',
  fairly_hard: 'bg-difficulty-fairly-hard',
  hard: 'bg-difficulty-hard',
};

/** 题型徽章；所有题型使用统一的中性样式。 */
export function QuestionTypeBadge({ type }: { type: QuestionTypeDto }) {
  return <Badge variant="secondary">{QUESTION_TYPE_LABELS[type]}</Badge>;
}

/** 题目难度：五档点阵，已填充的点使用该档位独立的渐变色阶。 */
export function QuestionDifficulty({ difficulty }: { difficulty: QuestionDifficultyDto | null }) {
  if (!difficulty) return <span className="text-xs text-ink-caption">未标注</span>;
  const level = DIFFICULTY_LEVELS[difficulty];
  const label = DIFFICULTY_LABELS[difficulty];

  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap" title={`难度：${label}（${level}/5）`}>
      <span className="text-xs text-ink-secondary">{label}</span>
      <span className="inline-flex items-center gap-0.5" aria-hidden="true">
        {[1, 2, 3, 4, 5].map(index => (
          <span
            key={index}
            className={cn(
              'size-1.5 rounded-full',
              index <= level ? DIFFICULTY_DOT_CLASSES[difficulty] : 'bg-stroke-4'
            )}
          />
        ))}
      </span>
    </span>
  );
}
