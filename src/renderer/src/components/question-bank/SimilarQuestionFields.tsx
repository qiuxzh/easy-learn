import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { Slider } from '@/components/ui/slider';
import {
  MAX_SIMILAR_REASON_LENGTH,
  MAX_SIMILARITY_SCORE,
  MIN_SIMILARITY_SCORE,
  SIMILAR_REASON_OPTIONS,
  type SimilarReasonValue,
} from '@/utils/similar-question-util';

interface SimilarQuestionFieldsProps {
  reason: SimilarReasonValue;
  customReason: string;
  similarityScore: number;
  onReasonChange: (value: SimilarReasonValue) => void;
  onCustomReasonChange: (value: string) => void;
  onSimilarityScoreChange: (value: number) => void;
}

/** 手动相似题的共同表单：原因和 1～10 的相似度评分。 */
export function SimilarQuestionFields({
  reason,
  customReason,
  similarityScore,
  onReasonChange,
  onCustomReasonChange,
  onSimilarityScoreChange,
}: SimilarQuestionFieldsProps) {
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5 text-sm font-medium">
          <span>原因</span>
          <Select
            value={reason}
            onValueChange={value => onReasonChange(value as SimilarReasonValue)}
          >
            <SelectTrigger className="w-full h-8" aria-label="相似原因">
              <SelectValue />
            </SelectTrigger>
            <SelectContent
              position="popper"
              align="start"
              className="z-popover w-[var(--radix-select-trigger-width)] min-w-[var(--radix-select-trigger-width)]"
            >
              {SIMILAR_REASON_OPTIONS.map(option => (
                <SelectItem key={option.value} value={option.value} className="cursor-pointer">
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-col gap-1.5 text-sm font-medium">
          <span>
            相似度
            <span className="ml-1.5 text-xs font-normal text-ink-tertiary tabular-nums">
              {similarityScore} / {MAX_SIMILARITY_SCORE}
            </span>
          </span>
          <div className="flex h-8 items-center gap-3">
            <Slider
              value={[similarityScore]}
              min={MIN_SIMILARITY_SCORE}
              max={MAX_SIMILARITY_SCORE}
              step={1}
              aria-label="相似度评分"
              onValueChange={([value]) => onSimilarityScoreChange(value)}
            />
            <span className="w-5 shrink-0 text-right text-sm font-semibold tabular-nums">
              {similarityScore}
            </span>
          </div>
        </div>
      </div>

      {reason === 'custom' && (
        <Input
          autoFocus
          value={customReason}
          maxLength={MAX_SIMILAR_REASON_LENGTH}
          placeholder="填写相似原因"
          aria-label="自定义相似原因"
          onChange={event => onCustomReasonChange(event.target.value)}
        />
      )}
    </div>
  );
}
