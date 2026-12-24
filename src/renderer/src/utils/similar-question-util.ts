/** 手动相似题的原因选项；`custom` 表示使用自定义文本。 */
export const SIMILAR_REASON_OPTIONS = [
  { value: '相关', label: '相关' },
  { value: '解法类似', label: '解法类似' },
  { value: '相同题型', label: '相同题型' },
  { value: '同一章节', label: '同一章节' },
  { value: 'custom', label: '自定义…' },
] as const;

export type SimilarReasonValue = (typeof SIMILAR_REASON_OPTIONS)[number]['value'];

export const DEFAULT_SIMILAR_REASON: SimilarReasonValue = '相关';
export const DEFAULT_SIMILARITY_SCORE = 5;
export const MIN_SIMILARITY_SCORE = 1;
export const MAX_SIMILARITY_SCORE = 10;
export const MAX_SIMILAR_REASON_LENGTH = 24;

/** 把已保存的原因还原成下拉值；不属于预设的文本按自定义处理。 */
export function resolveSimilarityReason(reason: string | null): {
  value: SimilarReasonValue;
  custom: string;
} {
  if (reason == null) return { value: DEFAULT_SIMILAR_REASON, custom: '' };
  const preset = SIMILAR_REASON_OPTIONS.find(
    option => option.value !== 'custom' && option.value === reason
  );
  return preset ? { value: preset.value, custom: '' } : { value: 'custom', custom: reason };
}
