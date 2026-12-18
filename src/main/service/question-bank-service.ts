import { DomainError } from '@main/domain-error';
import type {
  ChoiceQuestionPayload,
  FillBlankQuestionPayload,
  QuestionCreateInput,
  QuestionDifficulty,
  QuestionEntity,
  QuestionSetCreateInput,
  QuestionSetEntity,
  QuestionSetSummary,
  QuestionSource,
  QuestionTagCount,
  ShortAnswerQuestionPayload,
  TrueFalseQuestionPayload,
} from '@main/contracts/question-bank';
import type { QuestionRepo, QuestionSetRepo } from '@main/contracts/question-bank-repo';

const DIFFICULTIES: readonly QuestionDifficulty[] = [
  'easy',
  'fairly_easy',
  'medium',
  'fairly_hard',
  'hard',
];

/** 创建题库服务所需的依赖。 */
export interface QuestionBankServiceDeps {
  questionRepo: QuestionRepo;
  questionSetRepo: QuestionSetRepo;
  now?: () => number;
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

/**
 * 题库用例服务：题目集、题目创建、查询和标签引用查询。
 *
 * 领域错误抛 `DomainError`，由 IPC 层转换成面向用户的失败结果；服务不依赖 Electron 或数据库实现。
 */
export class QuestionBankService {
  private readonly questionRepo: QuestionRepo;
  private readonly questionSetRepo: QuestionSetRepo;
  private readonly now: () => number;

  constructor(deps: QuestionBankServiceDeps) {
    this.questionRepo = deps.questionRepo;
    this.questionSetRepo = deps.questionSetRepo;
    this.now = deps.now ?? (() => Date.now());
  }

  /** 查询全部题目集及各自题量，按创建时间升序。 */
  listQuestionSets(): QuestionSetSummary[] {
    return this.questionSetRepo.findQuestionSetSummaries();
  }

  /**
   * 新建题目集。
   *
   * @throws DomainError 名称去除空白后为空
   */
  createQuestionSet(input: QuestionSetCreateInput): QuestionSetEntity {
    const name = input.name.trim();
    if (!name) throw new DomainError('题目集名称不能为空。');
    const now = this.now();
    return this.questionSetRepo.createQuestionSet({
      name,
      description: (input.description ?? '').trim(),
      color: (input.color ?? '').trim() || 'blue',
      now,
    });
  }

  /**
   * 查询题目集内的全部题目。
   *
   * @throws DomainError 题目集不存在
   */
  listQuestions(setId: string): QuestionEntity[] {
    if (!this.questionSetRepo.findQuestionSetById(setId)) {
      throw new DomainError('题目集不存在。');
    }
    return this.questionRepo.findQuestionsBySetId(setId);
  }

  /**
   * 按 id 查询单道题目。
   *
   * @throws DomainError 题目不存在
   */
  getQuestion(id: string): QuestionEntity {
    const question = this.questionRepo.findQuestionById(id);
    if (!question) throw new DomainError('题目不存在。');
    return question;
  }

  /**
   * 查询题目集内正在被题目引用的标签名及数量。
   *
   * @throws DomainError 题目集不存在
   */
  listQuestionSetTags(setId: string): QuestionTagCount[] {
    if (!this.questionSetRepo.findQuestionSetById(setId)) {
      throw new DomainError('题目集不存在。');
    }
    return this.questionRepo.findTagCountsBySetId(setId);
  }

  /**
   * 新建题目并归属到指定题目集。
   *
   * @throws DomainError 题目集不存在、题干为空、难度无效或题型数据不符合该题型约束
   */
  createQuestion(input: QuestionCreateInput): QuestionEntity {
    if (!this.questionSetRepo.findQuestionSetById(input.setId)) {
      throw new DomainError('题目集不存在。');
    }
    const stem = input.stem.trim();
    if (!stem) throw new DomainError('题干不能为空。');

    const difficulty = input.difficulty ?? null;
    if (difficulty !== null && !DIFFICULTIES.includes(difficulty)) {
      throw new DomainError('题目难度无效。');
    }
    const now = this.now();
    const common = {
      setId: input.setId,
      stem,
      explanation: (input.explanation ?? '').trim(),
      difficulty,
      starred: input.starred === true,
      tags: normalizeTags(input.tags ?? []),
      sources: normalizeSources(input.sources ?? []),
      createdAt: now,
      updatedAt: now,
    };

    switch (input.type) {
      case 'single_choice':
      case 'multiple_choice':
        return this.questionRepo.createQuestion({
          ...common,
          type: input.type,
          payload: normalizeChoices(input.type, input.payload),
        });
      case 'true_false':
        return this.questionRepo.createQuestion({
          ...common,
          type: input.type,
          payload: normalizeTrueFalse(input.payload),
        });
      case 'fill_blank': {
        const payload = normalizeFillBlank(input.payload);
        validateBlankPlaceholders(stem, payload.blanks);
        return this.questionRepo.createQuestion({ ...common, type: input.type, payload });
      }
      case 'short_answer':
        return this.questionRepo.createQuestion({
          ...common,
          type: input.type,
          payload: normalizeShortAnswer(input.payload),
        });
    }
  }

  /**
   * 切换单道题目的星标，不改动题目其它字段。
   *
   * @throws DomainError 题目不存在或星标状态不是布尔值
   */
  setQuestionStarred(id: string, starred: boolean): QuestionEntity {
    if (typeof starred !== 'boolean') throw new DomainError('星标状态无效。');
    const existing = this.questionRepo.findQuestionById(id);
    if (!existing) throw new DomainError('题目不存在。');
    if (existing.starred === starred) return existing;
    const updated = this.questionRepo.updateQuestionStarred(id, starred, this.now());
    if (!updated) throw new DomainError('题目不存在。');
    return updated;
  }

  /**
   * 删除单道题目；它的标签引用由外键级联删除，最后一条引用的标签随之消失。
   *
   * @throws DomainError 题目不存在
   */
  deleteQuestion(id: string): void {
    if (!this.questionRepo.deleteQuestion(id)) throw new DomainError('题目不存在。');
  }
}
