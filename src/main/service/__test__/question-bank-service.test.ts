import { describe, expect, it, vi } from 'vitest';
import type {
  QuestionCreateInput,
  QuestionEntity,
  QuestionRelationEntity,
  QuestionSetEntity,
  QuestionSetSummary,
  QuestionWrite,
} from '@main/contracts/question-bank';
import type {
  QuestionRelationRepo,
  QuestionRepo,
  QuestionSetRepo,
} from '@main/contracts/question-bank-repo';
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
    createQuestionSet: vi.fn(input =>
      createSet({ name: input.name, description: input.description })
    ),
    updateQuestionSet: vi.fn(() => undefined),
    deleteQuestionSet: vi.fn(() => false),
    ...overrides,
  } as QuestionSetRepo;
}

function createFakeRelationRepo(
  overrides: Partial<QuestionRelationRepo> = {}
): QuestionRelationRepo {
  return {
    findRelation: vi.fn(() => undefined),
    findRelationsByQuestionId: vi.fn(() => []),
    findRelationsByQuestionIds: vi.fn(() => []),
    upsertRelation: vi.fn(),
    deleteRelation: vi.fn(() => false),
    ...overrides,
  } as QuestionRelationRepo;
}

function createFakeQuestionRepo(overrides: Partial<QuestionRepo> = {}): QuestionRepo {
  return {
    findQuestionById: vi.fn(() => undefined),
    findQuestionsBySetId: vi.fn(() => []),
    findTagCountsBySetId: vi.fn(() => []),
    createQuestion: vi.fn(createQuestion),
    updateQuestion: vi.fn(() => undefined),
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
      questionRelationRepo: createFakeRelationRepo(),
      questionRepo: createFakeQuestionRepo(),
      questionSetRepo: createFakeSetRepo({ findQuestionSetSummaries: vi.fn(() => summaries) }),
    });

    expect(service.listQuestionSets()).toEqual(summaries);
  });

  it('新建题目集时去掉名称和描述空白，并补默认颜色与时间', () => {
    const setRepo = createFakeSetRepo({
      createQuestionSet: vi.fn(input =>
        createSet({
          name: input.name,
          description: input.description,
          color: input.color,
          createdAt: input.now,
          updatedAt: input.now,
        })
      ),
    });
    const service = new QuestionBankService({
      questionRelationRepo: createFakeRelationRepo(),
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
      questionRelationRepo: createFakeRelationRepo(),
      questionRepo: createFakeQuestionRepo(),
      questionSetRepo: setRepo,
    });

    expect(() => service.createQuestionSet({ name: '   ' })).toThrow('题目集名称不能为空');
    expect(setRepo.createQuestionSet).not.toHaveBeenCalled();
  });

  it('题目集不存在时拒绝查询题目、标签和新建题目', () => {
    const questionRepo = createFakeQuestionRepo();
    const service = new QuestionBankService({
      questionRelationRepo: createFakeRelationRepo(),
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
      questionRelationRepo: createFakeRelationRepo(),
      questionRepo: createFakeQuestionRepo(),
      questionSetRepo: createFakeSetRepo(),
    });
    const foundService = new QuestionBankService({
      questionRelationRepo: createFakeRelationRepo(),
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
      questionRelationRepo: createFakeRelationRepo(),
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
      questionRelationRepo: createFakeRelationRepo(),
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
      questionRelationRepo: createFakeRelationRepo(),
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
      questionRelationRepo: createFakeRelationRepo(),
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
      questionRelationRepo: createFakeRelationRepo(),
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
      questionRelationRepo: createFakeRelationRepo(),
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
      questionRelationRepo: createFakeRelationRepo(),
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
      questionRelationRepo: createFakeRelationRepo(),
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
      questionRelationRepo: createFakeRelationRepo(),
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
      questionRelationRepo: createFakeRelationRepo(),
      questionRepo,
      questionSetRepo: createFakeSetRepo(),
    });

    expect(() => service.deleteQuestion(question.id)).not.toThrow();
    expect(questionRepo.deleteQuestion).toHaveBeenCalledWith(question.id);
    expect(() => service.deleteQuestion('missing')).toThrow('题目不存在');
  });
});

describe('QuestionBankService 相似题', () => {
  function createSimilarityQuestions(): QuestionEntity[] {
    return [
      createQuestion({
        ...choiceInput(),
        id: 'q1',
        type: 'single_choice',
        payload: choiceInput().payload,
        explanation: '',
        difficulty: null,
        starred: false,
        tags: ['模型评估::过拟合'],
        sources: [],
        updatedAt: NOW,
      }),
      createQuestion({
        ...choiceInput(),
        id: 'q2',
        type: 'single_choice',
        payload: choiceInput().payload,
        explanation: '',
        difficulty: null,
        starred: false,
        tags: ['模型评估::过拟合'],
        sources: [],
        updatedAt: NOW,
      }),
      createQuestion({
        ...choiceInput(),
        id: 'q3',
        type: 'single_choice',
        payload: choiceInput().payload,
        explanation: '',
        difficulty: null,
        starred: false,
        tags: ['模型评估::正则化'],
        sources: [],
        updatedAt: NOW,
      }),
      createQuestion({
        ...choiceInput(),
        id: 'q4',
        type: 'single_choice',
        payload: choiceInput().payload,
        explanation: '',
        difficulty: null,
        starred: false,
        tags: ['模型评估::过拟合'],
        sources: [],
        updatedAt: NOW,
      }),
    ];
  }

  function relation(
    questionIdA: string,
    questionIdB: string,
    similarityScore: number,
    reason: string | null
  ): QuestionRelationEntity {
    return { questionIdA, questionIdB, reason, similarityScore, createdAt: NOW, updatedAt: NOW };
  }

  it('查询时手动题按评分降序、同分按题目顺序，标签候选不排除手动题', () => {
    const questions = createSimilarityQuestions();
    const relations = [
      relation('q1', 'q3', 7, '解法类似'),
      relation('q1', 'q2', 5, '相关'),
      relation('q1', 'q4', 5, null),
    ];
    const service = new QuestionBankService({
      questionRelationRepo: createFakeRelationRepo({
        findRelationsByQuestionId: vi.fn(() => relations),
      }),
      questionRepo: createFakeQuestionRepo({
        findQuestionById: vi.fn(id => questions.find(question => question.id === id)),
        findQuestionsBySetId: vi.fn(() => questions),
      }),
      questionSetRepo: createFakeSetRepo(),
    });

    const result = service.getSimilarQuestions('q1');

    expect(result.manual).toEqual([
      { questionId: 'q3', reason: '解法类似', similarityScore: 7 },
      { questionId: 'q2', reason: '相关', similarityScore: 5 },
      { questionId: 'q4', reason: null, similarityScore: 5 },
    ]);
    expect(result.tagSimilar.map(candidate => candidate.questionId)).toEqual(['q2', 'q4', 'q3']);
    expect(result.tagSimilar[0].score).toBeCloseTo(1, 10);
  });

  it('题目不存在时拒绝查询相似题', () => {
    const service = new QuestionBankService({
      questionRelationRepo: createFakeRelationRepo(),
      questionRepo: createFakeQuestionRepo(),
      questionSetRepo: createFakeSetRepo(),
    });

    expect(() => service.getSimilarQuestions('missing')).toThrow('题目不存在');
  });

  it('保存时规范化原因并写入评分和统一时间', () => {
    const questions = createSimilarityQuestions();
    const relationRepo = createFakeRelationRepo({ upsertRelation: vi.fn() });
    const service = new QuestionBankService({
      questionRelationRepo: relationRepo,
      questionRepo: createFakeQuestionRepo({
        findQuestionById: vi.fn(id => questions.find(question => question.id === id)),
      }),
      questionSetRepo: createFakeSetRepo(),
      now: () => NOW,
    });

    service.saveSimilarQuestion({
      questionId: 'q1',
      relatedQuestionId: 'q2',
      reason: '  解法类似  ',
      similarityScore: 8,
    });

    expect(relationRepo.upsertRelation).toHaveBeenCalledWith({
      questionId: 'q1',
      relatedQuestionId: 'q2',
      reason: '解法类似',
      similarityScore: 8,
      now: NOW,
    });
  });

  it('空原因保存为 null，评分与原因限制在服务层校验', () => {
    const questions = createSimilarityQuestions();
    const relationRepo = createFakeRelationRepo({ upsertRelation: vi.fn() });
    const service = new QuestionBankService({
      questionRelationRepo: relationRepo,
      questionRepo: createFakeQuestionRepo({
        findQuestionById: vi.fn(id => questions.find(question => question.id === id)),
      }),
      questionSetRepo: createFakeSetRepo(),
    });

    service.saveSimilarQuestion({
      questionId: 'q1',
      relatedQuestionId: 'q2',
      reason: '   ',
      similarityScore: 5,
    });
    expect(relationRepo.upsertRelation).toHaveBeenCalledWith(
      expect.objectContaining({ reason: null, similarityScore: 5 })
    );

    expect(() =>
      service.saveSimilarQuestion({
        questionId: 'q1',
        relatedQuestionId: 'q2',
        reason: '相关',
        similarityScore: 0,
      })
    ).toThrow('相似度评分必须是 1 到 10 的整数');
    expect(() =>
      service.saveSimilarQuestion({
        questionId: 'q1',
        relatedQuestionId: 'q2',
        reason: '相关',
        similarityScore: 11,
      })
    ).toThrow('相似度评分必须是 1 到 10 的整数');
    expect(() =>
      service.saveSimilarQuestion({
        questionId: 'q1',
        relatedQuestionId: 'q2',
        reason: '相关',
        similarityScore: 5.5,
      })
    ).toThrow('相似度评分必须是 1 到 10 的整数');
    expect(() =>
      service.saveSimilarQuestion({
        questionId: 'q1',
        relatedQuestionId: 'q2',
        reason: '一'.repeat(25),
        similarityScore: 5,
      })
    ).toThrow('相似原因最多 24 个字');
  });

  it('拒绝标记自身、题目不存在和跨题目集标记', () => {
    const questions = createSimilarityQuestions();
    const otherSetQuestion = { ...questions[0], id: 'other', setId: 'set-2' };
    const service = new QuestionBankService({
      questionRelationRepo: createFakeRelationRepo({ upsertRelation: vi.fn() }),
      questionRepo: createFakeQuestionRepo({
        findQuestionById: vi.fn(id => {
          if (id === 'other') return otherSetQuestion;
          return questions.find(question => question.id === id);
        }),
      }),
      questionSetRepo: createFakeSetRepo(),
    });

    expect(() =>
      service.saveSimilarQuestion({
        questionId: 'q1',
        relatedQuestionId: 'q1',
        reason: '相关',
        similarityScore: 5,
      })
    ).toThrow('不能把题目标记为与自身相似');
    expect(() =>
      service.saveSimilarQuestion({
        questionId: 'missing',
        relatedQuestionId: 'q2',
        reason: '相关',
        similarityScore: 5,
      })
    ).toThrow('题目不存在');
    expect(() =>
      service.saveSimilarQuestion({
        questionId: 'q1',
        relatedQuestionId: 'missing',
        reason: '相关',
        similarityScore: 5,
      })
    ).toThrow('相关题目不存在');
    expect(() =>
      service.saveSimilarQuestion({
        questionId: 'q1',
        relatedQuestionId: 'other',
        reason: '相关',
        similarityScore: 5,
      })
    ).toThrow('只能标记当前题目集内的题目');
  });

  it('解除关系成功，关系不存在时拒绝', () => {
    const relationRepo = createFakeRelationRepo({
      deleteRelation: vi.fn(
        (questionId, relatedQuestionId) => questionId === 'q1' && relatedQuestionId === 'q2'
      ),
    });
    const service = new QuestionBankService({
      questionRelationRepo: relationRepo,
      questionRepo: createFakeQuestionRepo(),
      questionSetRepo: createFakeSetRepo(),
    });

    expect(() => service.deleteSimilarQuestion('q1', 'q2')).not.toThrow();
    expect(() => service.deleteSimilarQuestion('q1', 'q3')).toThrow('相似关系不存在');
    expect(relationRepo.deleteRelation).toHaveBeenCalledWith('q1', 'q2');
  });

  it('图谱包含题目集内全部题目，只保留两端都在题目集内的手动关系', () => {
    const questions = createSimilarityQuestions();
    const relationRepo = createFakeRelationRepo({
      findRelationsByQuestionIds: vi.fn(() => [
        relation('q1', 'q2', 7, '相关'),
        relation('q1', 'q4', 5, '相同题型'),
        relation('q1', 'other', 9, '跨集关系'),
      ]),
    });
    const service = new QuestionBankService({
      questionRelationRepo: relationRepo,
      questionRepo: createFakeQuestionRepo({
        findQuestionsBySetId: vi.fn(() => questions),
      }),
      questionSetRepo: createFakeSetRepo(),
    });

    const graph = service.getQuestionGraph('set-1');

    expect(relationRepo.findRelationsByQuestionIds).toHaveBeenCalledWith(['q1', 'q2', 'q3', 'q4']);
    expect(graph.nodes.map(node => node.id)).toEqual(['q1', 'q2', 'q3', 'q4']);
    expect(graph.nodes[0]).toEqual({
      id: 'q1',
      stem: questions[0].stem,
      type: questions[0].type,
      difficulty: questions[0].difficulty,
      tags: questions[0].tags,
      starred: questions[0].starred,
    });
    expect(graph.edges).toEqual([
      { sourceId: 'q1', targetId: 'q2', reason: '相关', similarityScore: 7 },
      { sourceId: 'q1', targetId: 'q4', reason: '相同题型', similarityScore: 5 },
    ]);
  });

  it('题目集不存在时拒绝查询图谱', () => {
    const service = new QuestionBankService({
      questionRelationRepo: createFakeRelationRepo(),
      questionRepo: createFakeQuestionRepo(),
      questionSetRepo: createFakeSetRepo({ findQuestionSetById: vi.fn(() => undefined) }),
    });

    expect(() => service.getQuestionGraph('missing')).toThrow('题目集不存在');
  });
});

describe('QuestionBankService 编辑', () => {
  it('更新题目集时规范化名称和描述，描述省略时保持原值', () => {
    const existing = createSet();
    const setRepo = createFakeSetRepo({
      findQuestionSetById: vi.fn(id => (id === existing.id ? existing : undefined)),
      updateQuestionSet: vi.fn(input => ({
        ...existing,
        name: input.name,
        description: input.description,
        updatedAt: input.now,
      })),
    });
    const service = new QuestionBankService({
      questionRelationRepo: createFakeRelationRepo(),
      questionRepo: createFakeQuestionRepo(),
      questionSetRepo: setRepo,
      now: () => NOW + 100,
    });

    const updated = service.updateQuestionSet({ id: existing.id, name: '  概率论  ' });

    expect(setRepo.updateQuestionSet).toHaveBeenCalledWith({
      id: existing.id,
      name: '概率论',
      description: existing.description,
      now: NOW + 100,
    });
    expect(updated).toEqual({ ...existing, name: '概率论', updatedAt: NOW + 100 });
  });

  it('更新题目集时拒绝不存在的题目集和空名称', () => {
    const setRepo = createFakeSetRepo({
      findQuestionSetById: vi.fn(id => (id === 'set-1' ? createSet() : undefined)),
    });
    const service = new QuestionBankService({
      questionRelationRepo: createFakeRelationRepo(),
      questionRepo: createFakeQuestionRepo(),
      questionSetRepo: setRepo,
    });

    expect(() => service.updateQuestionSet({ id: 'missing', name: '新名称' })).toThrow(
      '题目集不存在'
    );
    expect(() => service.updateQuestionSet({ id: 'set-1', name: '   ' })).toThrow(
      '题目集名称不能为空'
    );
    expect(setRepo.updateQuestionSet).not.toHaveBeenCalled();
  });

  it('更新题目时沿用新建校验，写入完整字段并保留更新时间', () => {
    const existing = createQuestion({
      ...choiceInput(),
      id: 'q1',
      type: 'single_choice',
      payload: choiceInput().payload,
      explanation: '',
      difficulty: null,
      starred: false,
      tags: ['模型评估'],
      sources: [],
      updatedAt: NOW,
    });
    const questionRepo = createFakeQuestionRepo({
      findQuestionById: vi.fn(id => (id === existing.id ? existing : undefined)),
      updateQuestion: vi.fn(input => ({ ...existing, ...input })),
    });
    const service = new QuestionBankService({
      questionRelationRepo: createFakeRelationRepo(),
      questionRepo,
      questionSetRepo: createFakeSetRepo(),
      now: () => NOW + 50,
    });

    service.updateQuestion({
      ...choiceInput(),
      id: existing.id,
      stem: '  更新后的题干  ',
      explanation: '  补充解析  ',
      difficulty: 'easy',
      starred: true,
      tags: [' 模型评估 :: 过拟合 '],
      sources: [{ resourceId: ' res-ml ', locator: ' 第 2 章 ' }],
    });

    expect(questionRepo.updateQuestion).toHaveBeenCalledWith({
      id: existing.id,
      type: 'single_choice',
      stem: '更新后的题干',
      payload: choiceInput().payload,
      explanation: '补充解析',
      difficulty: 'easy',
      starred: true,
      tags: ['模型评估::过拟合'],
      sources: [{ resourceId: 'res-ml', locator: '第 2 章' }],
      updatedAt: NOW + 50,
    });
  });

  it('更新题目时拒绝不存在的题目、空题干和更改所属题目集', () => {
    const existing = createQuestion({
      ...choiceInput(),
      id: 'q1',
      type: 'single_choice',
      payload: choiceInput().payload,
      explanation: '',
      difficulty: null,
      starred: false,
      tags: [],
      sources: [],
      updatedAt: NOW,
    });
    const questionRepo = createFakeQuestionRepo({
      findQuestionById: vi.fn(id => (id === existing.id ? existing : undefined)),
      updateQuestion: vi.fn(() => undefined),
    });
    const service = new QuestionBankService({
      questionRelationRepo: createFakeRelationRepo(),
      questionRepo,
      questionSetRepo: createFakeSetRepo(),
    });

    expect(() => service.updateQuestion({ ...choiceInput(), id: 'missing' })).toThrow('题目不存在');
    expect(() => service.updateQuestion({ ...choiceInput(), id: existing.id, stem: ' ' })).toThrow(
      '题干不能为空'
    );
    expect(() => service.updateQuestion({ ...choiceInput('set-2'), id: existing.id })).toThrow(
      '编辑题目时不能更改所属题目集'
    );
    expect(questionRepo.updateQuestion).not.toHaveBeenCalled();
  });
});

describe('QuestionBankService 删除题目集', () => {
  it('删除空题目集', () => {
    const setRepo = createFakeSetRepo({
      findQuestionSetById: vi.fn(() => createSet()),
      deleteQuestionSet: vi.fn(() => true),
    });
    const service = new QuestionBankService({
      questionRelationRepo: createFakeRelationRepo(),
      questionRepo: createFakeQuestionRepo(),
      questionSetRepo: setRepo,
    });

    expect(() => service.deleteQuestionSet('set-1')).not.toThrow();
    expect(setRepo.deleteQuestionSet).toHaveBeenCalledWith('set-1');
  });

  it('题目集非空时拒绝删除，不调用仓储删除', () => {
    const question = createQuestion({
      ...choiceInput(),
      id: 'question-1',
      type: 'single_choice',
      payload: choiceInput().payload,
      explanation: '',
      difficulty: null,
      starred: false,
      tags: [],
      sources: [],
      updatedAt: NOW,
    });
    const setRepo = createFakeSetRepo({
      findQuestionSetById: vi.fn(() => createSet()),
      deleteQuestionSet: vi.fn(() => true),
    });
    const service = new QuestionBankService({
      questionRelationRepo: createFakeRelationRepo(),
      questionRepo: createFakeQuestionRepo({
        findQuestionsBySetId: vi.fn(() => [question]),
      }),
      questionSetRepo: setRepo,
    });

    expect(() => service.deleteQuestionSet('set-1')).toThrow('题目集内还有题目，请先清空题目');
    expect(setRepo.deleteQuestionSet).not.toHaveBeenCalled();
  });

  it('题目集不存在时拒绝删除', () => {
    const setRepo = createFakeSetRepo({
      findQuestionSetById: vi.fn(() => undefined),
    });
    const service = new QuestionBankService({
      questionRelationRepo: createFakeRelationRepo(),
      questionRepo: createFakeQuestionRepo(),
      questionSetRepo: setRepo,
    });

    expect(() => service.deleteQuestionSet('missing')).toThrow('题目集不存在');
    expect(setRepo.deleteQuestionSet).not.toHaveBeenCalled();
  });
});
