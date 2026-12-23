import { DomainError } from '@main/domain-error';
import type {
  ChoiceQuestionPayload,
  FillBlankQuestionPayload,
  QuestionCreateInput,
  QuestionDifficulty,
  QuestionSource,
  ShortAnswerQuestionPayload,
  TrueFalseQuestionPayload,
} from '@main/contracts/question-bank';

const DIFFICULTIES: readonly QuestionDifficulty[] = [
  'easy',
  'fairly_easy',
  'medium',
  'fairly_hard',
  'hard',
];
const MAX_SIMILAR_REASON_LENGTH = 24;

export function normalizeSimilarityReason(reason: string | null | undefined): string | null {
  if (reason == null) return null;
  if (typeof reason !== 'string') throw new DomainError('相似原因格式无效。');
  const normalized = reason.trim();
  if (!normalized) return null;
  if ([...normalized].length > MAX_SIMILAR_REASON_LENGTH) {
    throw new DomainError(`相似原因最多 ${MAX_SIMILAR_REASON_LENGTH} 个字。`);
  }
  return normalized;
}

export function normalizeSimilarityScore(score: number): number {
  if (!Number.isInteger(score) || score < 1 || score > 10) {
    throw new DomainError('相似度评分必须是 1 到 10 的整数。');
  }
  return score;
}

function normalizeChoices(
  type: 'single_choice' | 'multiple_choice',
  payload: ChoiceQuestionPayload
): ChoiceQuestionPayload {
  if (!Array.isArray(payload.options)) throw new DomainError('选择题选项无效。');
  if (payload.options.length < 2) throw new DomainError('选择题至少需要两个选项。');

  const keys = new Set<string>();
  const options = payload.options.map(option => {
    const key = String(option.key ?? '').trim();
    const text = String(option.text ?? '').trim();
    if (!key) throw new DomainError('选项标识不能为空。');
    if (!text) throw new DomainError(`选项 ${key} 的内容不能为空。`);
    if (keys.has(key)) throw new DomainError(`选项标识「${key}」重复。`);
    if (typeof option.correct !== 'boolean') throw new DomainError('选项正确答案标记无效。');
    keys.add(key);
    return { key, text, correct: option.correct };
  });

  const correctCount = options.filter(option => option.correct).length;
  if (type === 'single_choice' && correctCount !== 1) {
    throw new DomainError('单选题必须有且只有一个正确选项。');
  }
  if (type === 'multiple_choice' && correctCount === 0) {
    throw new DomainError('多选题至少需要一个正确选项。');
  }
  return { options };
}

function normalizeTrueFalse(payload: TrueFalseQuestionPayload): TrueFalseQuestionPayload {
  if (typeof payload.answerBool !== 'boolean') throw new DomainError('判断题答案无效。');
  return { answerBool: payload.answerBool };
}

function normalizeFillBlank(payload: FillBlankQuestionPayload): FillBlankQuestionPayload {
  if (!Array.isArray(payload.blanks) || payload.blanks.length === 0) {
    throw new DomainError('填空题至少需要一个空位的答案。');
  }
  const blanks = payload.blanks.map((blank, index) => {
    const value = String(blank ?? '').trim();
    if (!value) throw new DomainError(`第 ${index + 1} 个空位的答案不能为空。`);
    return value;
  });
  return { blanks };
}

function normalizeShortAnswer(payload: ShortAnswerQuestionPayload): ShortAnswerQuestionPayload {
  const referenceAnswer = String(payload.referenceAnswer ?? '').trim();
  if (!referenceAnswer) throw new DomainError('简答题参考答案不能为空。');
  return { referenceAnswer };
}

function normalizeSources(sources: QuestionSource[]): QuestionSource[] {
  if (!Array.isArray(sources)) throw new DomainError('来源资料格式无效。');
  return sources.map(source => {
    const resourceId = String(source.resourceId ?? '').trim();
    if (!resourceId) throw new DomainError('来源资料缺少资源标识。');
    const locator = typeof source.locator === 'string' ? source.locator.trim() : '';
    return locator ? { resourceId, locator } : { resourceId };
  });
}

function normalizeTags(tags: string[]): string[] {
  if (!Array.isArray(tags)) throw new DomainError('标签格式无效。');
  const names = new Set<string>();
  for (const raw of tags) {
    const segments = String(raw ?? '')
      .split('::')
      .map(segment => segment.trim().normalize('NFC'))
      .filter(Boolean);
    if (segments.length > 0) names.add(segments.join('::'));
  }
  return [...names].sort();
}

function validateBlankPlaceholders(stem: string, blanks: string[]): void {
  const indexes = new Set<number>();
  for (const match of stem.matchAll(/\{\{(\d+)\}\}/g)) indexes.add(Number(match[1]));
  const validIndexes = [...indexes].every(index => index >= 1 && index <= blanks.length);
  if (indexes.size !== blanks.length || !validIndexes) {
    throw new DomainError('填空题题干中的空位数量与答案数量不一致。');
  }
}

interface QuestionContentBase {
  stem: string;
  explanation: string;
  difficulty: QuestionDifficulty | null;
  starred: boolean;
  tags: string[];
  sources: QuestionSource[];
}

export type QuestionContentWrite = QuestionContentBase &
  (
    | { type: 'single_choice' | 'multiple_choice'; payload: ChoiceQuestionPayload }
    | { type: 'true_false'; payload: TrueFalseQuestionPayload }
    | { type: 'fill_blank'; payload: FillBlankQuestionPayload }
    | { type: 'short_answer'; payload: ShortAnswerQuestionPayload }
  );

export function normalizeQuestionContent(input: QuestionCreateInput): QuestionContentWrite {
  const stem = input.stem.trim();
  if (!stem) throw new DomainError('题干不能为空。');

  const difficulty = input.difficulty ?? null;
  if (difficulty !== null && !DIFFICULTIES.includes(difficulty)) {
    throw new DomainError('题目难度无效。');
  }
  const common: QuestionContentBase = {
    stem,
    explanation: (input.explanation ?? '').trim(),
    difficulty,
    starred: input.starred === true,
    tags: normalizeTags(input.tags ?? []),
    sources: normalizeSources(input.sources ?? []),
  };

  switch (input.type) {
    case 'single_choice':
    case 'multiple_choice':
      return { ...common, type: input.type, payload: normalizeChoices(input.type, input.payload) };
    case 'true_false':
      return { ...common, type: input.type, payload: normalizeTrueFalse(input.payload) };
    case 'fill_blank': {
      const payload = normalizeFillBlank(input.payload);
      validateBlankPlaceholders(stem, payload.blanks);
      return { ...common, type: input.type, payload };
    }
    case 'short_answer':
      return { ...common, type: input.type, payload: normalizeShortAnswer(input.payload) };
  }
}
