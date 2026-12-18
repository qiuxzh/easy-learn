import { describe, expect, it, vi } from 'vitest';
import type {
  QuestionCreateInput,
  QuestionEntity,
  QuestionSetEntity,
  QuestionSetSummary,
  QuestionWrite,
} from '@main/contracts/question-bank';
import type { QuestionRepo, QuestionSetRepo } from '@main/contracts/question-bank-repo';
import { QuestionBankService } from '../question-bank-service';

const NOW = 1_700_000_000_000;

function createSet(overrides: Partial<QuestionSetEntity> = {}): QuestionSetEntity {
  return {
    id: 'set-1',
    name: '机器学习基础',
    description: '模型评估',
    color: 'blue',
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function createQuestion(input: QuestionWrite): QuestionEntity {
  const common = {
    id: input.id ?? 'question-1',
    setId: input.setId,
    stem: input.stem,
    explanation: input.explanation,
    difficulty: input.difficulty,
    starred: input.starred,
    tags: input.tags,
    sources: input.sources,
    createdAt: input.createdAt ?? NOW,
    updatedAt: input.updatedAt,
  };
  switch (input.type) {
    case 'single_choice':
    case 'multiple_choice':
      return { ...common, type: input.type, payload: input.payload };
    case 'true_false':
      return { ...common, type: input.type, payload: input.payload };
    case 'fill_blank':
      return { ...common, type: input.type, payload: input.payload };
    case 'short_answer':
      return { ...common, type: input.type, payload: input.payload };
  }
}

function createFakeSetRepo(overrides: Partial<QuestionSetRepo> = {}): QuestionSetRepo {
  return {
    findQuestionSetSummaries: vi.fn(() => []),
    findQuestionSetById: vi.fn(() => createSet()),
    createQuestionSet: vi.fn(input => createSet({ name: input.name, description: input.description })),
    ...overrides,
  } as QuestionSetRepo;
}

function createFakeQuestionRepo(overrides: Partial<QuestionRepo> = {}): QuestionRepo {
  return {
    findQuestionById: vi.fn(() => undefined),
    findQuestionsBySetId: vi.fn(() => []),
    findTagCountsBySetId: vi.fn(() => []),
    createQuestion: vi.fn(createQuestion),
    updateQuestionStarred: vi.fn(() => undefined),
    deleteQuestion: vi.fn(() => false),
    ...overrides,
  } as QuestionRepo;
}

function choiceInput(setId = 'set-1') {
  return {
    setId,
    type: 'single_choice',
    stem: '以下哪个是监督学习算法？',
    payload: {
      options: [
        { key: 'A', text: '线性回归', correct: true },
        { key: 'B', text: 'K-means', correct: false },
      ],
    },
  } satisfies QuestionCreateInput;
}

describe('QuestionBankService 题目集与查询', () => {
  it('列出题目集摘要', () => {
    const summaries: QuestionSetSummary[] = [{ ...createSet(), questionCount: 3 }];
    const service = new QuestionBankService({
      questionRepo: createFakeQuestionRepo(),
      questionSetRepo: createFakeSetRepo({ findQuestionSetSummaries: vi.fn(() => summaries) }),
    });

    expect(service.listQuestionSets()).toEqual(summaries);
  });

  it('新建题目集时去掉名称和描述空白，并补默认颜色与时间', () => {
    const setRepo = createFakeSetRepo({
      createQuestionSet: vi.fn(input => createSet({ name: input.name, description: input.description, color: input.color, createdAt: input.now, updatedAt: input.now })),
    });
    const service = new QuestionBankService({
      questionRepo: createFakeQuestionRepo(),
      questionSetRepo: setRepo,
      now: () => NOW,
    });

    service.createQuestionSet({ name: '  概率论  ', description: '  期末梳理  ' });
    expect(setRepo.createQuestionSet).toHaveBeenCalledWith({
      name: '概率论',
      description: '期末梳理',
      color: 'blue',
      now: NOW,
    });
  });

  it('题目集名称不能为空', () => {
    const setRepo = createFakeSetRepo();
    const service = new QuestionBankService({
      questionRepo: createFakeQuestionRepo(),
      questionSetRepo: setRepo,
    });

    expect(() => service.createQuestionSet({ name: '   ' })).toThrow('题目集名称不能为空');
    expect(setRepo.createQuestionSet).not.toHaveBeenCalled();
  });

  it('题目集不存在时拒绝查询题目、标签和新建题目', () => {
    const questionRepo = createFakeQuestionRepo();
    const service = new QuestionBankService({
      questionRepo,
      questionSetRepo: createFakeSetRepo({ findQuestionSetById: vi.fn(() => undefined) }),
    });

    expect(() => service.listQuestions('missing')).toThrow('题目集不存在');
    expect(() => service.listQuestionSetTags('missing')).toThrow('题目集不存在');
    expect(() => service.createQuestion(choiceInput('missing'))).toThrow('题目集不存在');
    expect(questionRepo.createQuestion).not.toHaveBeenCalled();
  });

  it('单题不存在时报错，存在时返回', () => {
    const question: QuestionEntity = createQuestion({
      ...choiceInput(),
      type: 'single_choice',
      payload: choiceInput().payload,
      explanation: '',
      difficulty: null,
      starred: false,
      tags: [],
      sources: [],
      updatedAt: NOW,
    });
    const missingService = new QuestionBankService({
      questionRepo: createFakeQuestionRepo(),
      questionSetRepo: createFakeSetRepo(),
    });
    const foundService = new QuestionBankService({
      questionRepo: createFakeQuestionRepo({ findQuestionById: vi.fn(() => question) }),
      questionSetRepo: createFakeSetRepo(),
    });

    expect(() => missingService.getQuestion('missing')).toThrow('题目不存在');
    expect(foundService.getQuestion(question.id)).toEqual(question);
  });
});

describe('QuestionBankService 新建题目', () => {
  it('保存单题时规范化标签、来源和所有文本，并写入统一时间', () => {
    const questionRepo = createFakeQuestionRepo();
    const service = new QuestionBankService({
      questionRepo,
      questionSetRepo: createFakeSetRepo(),
      now: () => NOW,
    });
    const input = choiceInput();
    if (input.type !== 'single_choice') throw new Error('unexpected type');

    const saved = service.createQuestion({
      ...input,
      stem: '  以下哪个是监督学习算法？  ',
      explanation: '  线性回归需要标签。  ',
      difficulty: 'easy',
      starred: true,
      tags: [' 模型评估 :: 过拟合 ', '模型评估::过拟合', ' :: ', ''],
      sources: [{ resourceId: ' res-ml ', locator: ' 第 3 章 ' }],
      payload: {
        options: [
          { key: ' A ', text: ' 线性回归 ', correct: true },
          { key: 'B', text: 'K-means', correct: false },
        ],
      },
    });

    expect(questionRepo.createQuestion).toHaveBeenCalledWith({
      setId: 'set-1',
      type: 'single_choice',
      stem: '以下哪个是监督学习算法？',
      payload: {
        options: [
          { key: 'A', text: '线性回归', correct: true },
          { key: 'B', text: 'K-means', correct: false },
        ],
      },
      explanation: '线性回归需要标签。',
      difficulty: 'easy',
      starred: true,
      tags: ['模型评估::过拟合'],
      sources: [{ resourceId: 'res-ml', locator: '第 3 章' }],
      createdAt: NOW,
      updatedAt: NOW,
    });
    expect(saved.id).toBe('question-1');
  });

  it('题干为空或难度不在五档内时拒绝保存', () => {
    const questionRepo = createFakeQuestionRepo();
    const service = new QuestionBankService({
      questionRepo,
      questionSetRepo: createFakeSetRepo(),
    });

    expect(() => service.createQuestion({ ...choiceInput(), stem: '  ' })).toThrow('题干不能为空');
    expect(() =>
      service.createQuestion({ ...choiceInput(), difficulty: 'impossible' as never })
    ).toThrow('题目难度无效');
    expect(questionRepo.createQuestion).not.toHaveBeenCalled();
  });

  it('单选题必须恰好一个正确项；多选至少一个正确项', () => {
    const service = new QuestionBankService({
      questionRepo: createFakeQuestionRepo(),
      questionSetRepo: createFakeSetRepo(),
    });
    const options = [
      { key: 'A', text: 'A', correct: true },
      { key: 'B', text: 'B', correct: true },
    ];

    expect(() =>
      service.createQuestion({ ...choiceInput(), type: 'single_choice', payload: { options } })
    ).toThrow('单选题必须有且只有一个正确选项');
    expect(() =>
      service.createQuestion({
        ...choiceInput(),
        type: 'multiple_choice',
        payload: { options: options.map(option => ({ ...option, correct: false })) },
      })
    ).toThrow('多选题至少需要一个正确选项');
  });

  it('选择题拒绝空选项内容和重复的选项标识', () => {
    const service = new QuestionBankService({
      questionRepo: createFakeQuestionRepo(),
      questionSetRepo: createFakeSetRepo(),
    });
    const option = { key: 'A', text: '选项', correct: true };
    const other = { key: 'B', text: '另一个', correct: false };

    expect(() =>
      service.createQuestion({
        ...choiceInput(),
        payload: { options: [option, { ...other, text: ' ' }] },
      })
    ).toThrow('内容不能为空');
    expect(() =>
      service.createQuestion({
        ...choiceInput(),
        payload: { options: [option, { ...other, key: 'A' }] },
      })
    ).toThrow('重复');
  });

  it('判断题保存布尔答案并拒绝非布尔值', () => {
    const questionRepo = createFakeQuestionRepo();
    const service = new QuestionBankService({
      questionRepo,
      questionSetRepo: createFakeSetRepo(),
    });
    const input: QuestionCreateInput = {
      ...choiceInput(),
      type: 'true_false',
      payload: { answerBool: false },
    };

    service.createQuestion(input);
    expect(questionRepo.createQuestion).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'true_false', payload: { answerBool: false } })
    );
    expect(() =>
      service.createQuestion({ ...input, payload: { answerBool: 'yes' as never } })
    ).toThrow('判断题答案无效');
  });

  it('填空题答案与题干占位数量不一致时拒绝，合法时保存', () => {
    const questionRepo = createFakeQuestionRepo();
    const service = new QuestionBankService({
      questionRepo,
      questionSetRepo: createFakeSetRepo(),
    });
    const base = {
      ...choiceInput(),
      type: 'fill_blank' as const,
      payload: { blanks: ['偏差降低', '方差升高'] },
    };

    expect(() =>
      service.createQuestion({ ...base, stem: '模型复杂度提高时，偏差通常{{1}}。' })
    ).toThrow('空位数量与答案数量不一致');
    expect(() => service.createQuestion({ ...base, payload: { blanks: [' ', '升高'] } })).toThrow(
      '答案不能为空'
    );
    service.createQuestion({
      ...base,
      stem: '模型复杂度提高时，偏差通常{{1}}，方差通常{{2}}。',
    });
    expect(questionRepo.createQuestion).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'fill_blank',
        payload: { blanks: ['偏差降低', '方差升高'] },
      })
    );
  });

  it('简答题参考答案不能为空', () => {
    const service = new QuestionBankService({
      questionRepo: createFakeQuestionRepo(),
      questionSetRepo: createFakeSetRepo(),
    });
    const input: QuestionCreateInput = {
      ...choiceInput(),
      type: 'short_answer',
      payload: { referenceAnswer: '  ' },
    };

    expect(() => service.createQuestion(input)).toThrow('简答题参考答案不能为空');
  });
});

describe('QuestionBankService 星标与删除', () => {
  const question: QuestionEntity = createQuestion({
    ...choiceInput(),
    id: 'question-1',
    type: 'single_choice',
    payload: choiceInput().payload,
    explanation: '',
    difficulty: null,
    starred: false,
    tags: ['模型评估'],
    sources: [],
    createdAt: NOW,
    updatedAt: NOW,
  });

  it('切换星标只更新星标与更新时间，状态相同时不写库', () => {
    const updated = { ...question, starred: true, updatedAt: NOW + 50 };
    const questionRepo = createFakeQuestionRepo({
      findQuestionById: vi.fn(() => question),
      updateQuestionStarred: vi.fn(() => updated),
    });
    const service = new QuestionBankService({
      questionRepo,
      questionSetRepo: createFakeSetRepo(),
      now: () => NOW + 50,
    });

    expect(service.setQuestionStarred(question.id, true)).toEqual(updated);
    expect(questionRepo.updateQuestionStarred).toHaveBeenCalledWith(question.id, true, NOW + 50);
    expect(service.setQuestionStarred(question.id, false)).toEqual(question);
    expect(questionRepo.updateQuestionStarred).toHaveBeenCalledTimes(1);
  });

  it('星标请求无效或题目不存在时拒绝', () => {
    const questionRepo = createFakeQuestionRepo();
    const service = new QuestionBankService({
      questionRepo,
      questionSetRepo: createFakeSetRepo(),
    });

    expect(() => service.setQuestionStarred(question.id, 'yes' as never)).toThrow('星标状态无效');
    expect(() => service.setQuestionStarred(question.id, true)).toThrow('题目不存在');
    expect(questionRepo.updateQuestionStarred).not.toHaveBeenCalled();
  });

  it('删除存在的题目，题目不存在时拒绝', () => {
    const questionRepo = createFakeQuestionRepo({
      deleteQuestion: vi.fn(id => id === question.id),
    });
    const service = new QuestionBankService({
      questionRepo,
      questionSetRepo: createFakeSetRepo(),
    });

    expect(() => service.deleteQuestion(question.id)).not.toThrow();
    expect(questionRepo.deleteQuestion).toHaveBeenCalledWith(question.id);
    expect(() => service.deleteQuestion('missing')).toThrow('题目不存在');
  });
});
