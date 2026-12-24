import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { QuestionWrite } from '@main/contracts/question-bank';
import { openDatabase, type DbHandle } from '@main/infra/db/connection';
import { createQuestionRelationRepo } from '../create-question-relation-repo';
import { createQuestionRepo } from '../create-question-repo';
import { createQuestionSetRepo } from '../create-question-set-repo';

// better-sqlite3 按 Electron ABI 构建，普通 Node 进程加载不了原生绑定；这组用例需在 Electron 的 Node 模式运行。
const describeWithSqlite = process.versions.electron ? describe : describe.skip;

function baseQuestion(setId: string): QuestionWrite {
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
    explanation: '线性回归需要标签。',
    difficulty: 'easy',
    starred: false,
    tags: [],
    sources: [],
    createdAt: 100,
    updatedAt: 100,
  };
}

describeWithSqlite('题库仓储', () => {
  let handle: DbHandle;

  beforeEach(() => {
    handle = openDatabase(':memory:', { withVector: false });
  });

  afterEach(() => {
    handle.sqlite.close();
  });

  function setup() {
    const setRepo = createQuestionSetRepo(handle);
    const questionRepo = createQuestionRepo(handle);
    const set = setRepo.createQuestionSet({
      name: '机器学习基础',
      description: '模型评估',
      color: 'blue',
      now: 1000,
    });
    return { setRepo, questionRepo, set };
  }

  it('题目集按创建时间返回，题量由题目归属实时统计', () => {
    const { setRepo, questionRepo, set } = setup();
    const empty = setRepo.createQuestionSet({
      name: '概率论',
      description: '',
      color: 'amber',
      now: 2000,
    });

    questionRepo.createQuestion({ ...baseQuestion(set.id), createdAt: 3000, updatedAt: 3000 });
    questionRepo.createQuestion({
      ...baseQuestion(set.id),
      stem: '第二题',
      createdAt: 4000,
      updatedAt: 4000,
    });

    expect(setRepo.findQuestionSetSummaries()).toEqual([
      { ...set, questionCount: 2 },
      { ...empty, questionCount: 0 },
    ]);
    expect(setRepo.findQuestionSetById(empty.id)).toEqual(empty);
    expect(setRepo.findQuestionSetById('missing')).toBeUndefined();
  });

  it('题目及其答题数据、标签、来源可以完整读回', () => {
    const { set, questionRepo } = setup();
    const created = questionRepo.createQuestion({
      ...baseQuestion(set.id),
      type: 'multiple_choice',
      payload: {
        options: [
          { key: 'A', text: 'Bagging', correct: true },
          { key: 'B', text: '线性回归', correct: false },
          { key: 'C', text: 'Boosting', correct: true },
        ],
      },
      explanation: 'Bagging 和 Boosting 属于集成学习。',
      difficulty: 'fairly_hard',
      starred: true,
      tags: ['模型评估::过拟合', '模型评估', '模型评估::过拟合'],
      sources: [{ resourceId: 'res-ml', locator: '第 3 章' }],
      createdAt: 1200,
      updatedAt: 1300,
    });

    expect(created.id).toBeTruthy();
    expect(created).toEqual({
      ...baseQuestion(set.id),
      id: created.id,
      type: 'multiple_choice',
      payload: {
        options: [
          { key: 'A', text: 'Bagging', correct: true },
          { key: 'B', text: '线性回归', correct: false },
          { key: 'C', text: 'Boosting', correct: true },
        ],
      },
      explanation: 'Bagging 和 Boosting 属于集成学习。',
      difficulty: 'fairly_hard',
      starred: true,
      tags: ['模型评估', '模型评估::过拟合'],
      sources: [{ resourceId: 'res-ml', locator: '第 3 章' }],
      createdAt: 1200,
      updatedAt: 1300,
    });
    expect(questionRepo.findQuestionById(created.id)).toEqual(created);
    expect(questionRepo.findQuestionById('missing')).toBeUndefined();
  });

  it('其它题型的 payload 按各自结构往返', () => {
    const { set, questionRepo } = setup();
    const questions = [
      questionRepo.createQuestion({
        ...baseQuestion(set.id),
        type: 'true_false',
        payload: { answerBool: false },
        tags: ['判断'],
        createdAt: 110,
      }),
      questionRepo.createQuestion({
        ...baseQuestion(set.id),
        type: 'fill_blank',
        payload: { blanks: ['降低', '升高'] },
        tags: ['填空'],
        createdAt: 120,
      }),
      questionRepo.createQuestion({
        ...baseQuestion(set.id),
        type: 'short_answer',
        payload: { referenceAnswer: '参考答案' },
        tags: ['简答'],
        createdAt: 130,
      }),
    ];

    expect(questionRepo.findQuestionsBySetId(set.id)).toEqual(questions);
    expect(questions.map(question => question.type)).toEqual([
      'true_false',
      'fill_blank',
      'short_answer',
    ]);
  });

  it('题目集内题目按创建时间升序，不混入其它题目集', () => {
    const { setRepo, questionRepo, set } = setup();
    const other = setRepo.createQuestionSet({
      name: '另一个题目集',
      description: '',
      color: 'green',
      now: 2000,
    });
    const later = questionRepo.createQuestion({
      ...baseQuestion(set.id),
      stem: '后录题',
      createdAt: 500,
      updatedAt: 500,
    });
    const earlier = questionRepo.createQuestion({
      ...baseQuestion(set.id),
      stem: '先录题',
      createdAt: 200,
      updatedAt: 200,
    });
    questionRepo.createQuestion({ ...baseQuestion(other.id), createdAt: 100, updatedAt: 100 });

    expect(questionRepo.findQuestionsBySetId(set.id).map(question => question.id)).toEqual([
      earlier.id,
      later.id,
    ]);
    expect(questionRepo.findQuestionsBySetId(other.id)).toHaveLength(1);
  });

  it('新建题目时直接写入标签引用，没有独立标签字典表，并按当前题目集统计', () => {
    const { setRepo, questionRepo, set } = setup();
    const other = setRepo.createQuestionSet({
      name: '另一集',
      description: '',
      color: 'amber',
      now: 2000,
    });
    questionRepo.createQuestion({
      ...baseQuestion(set.id),
      tags: ['模型评估', '模型评估::过拟合'],
    });
    questionRepo.createQuestion({
      ...baseQuestion(set.id),
      stem: '第二题',
      tags: ['模型评估', '模型基础'],
    });
    questionRepo.createQuestion({
      ...baseQuestion(other.id),
      tags: ['模型评估'],
    });

    expect(questionRepo.findTagCountsBySetId(set.id)).toEqual([
      { name: '模型基础', count: 1 },
      { name: '模型评估', count: 2 },
      { name: '模型评估::过拟合', count: 1 },
    ]);
    expect(questionRepo.findTagCountsBySetId(other.id)).toEqual([{ name: '模型评估', count: 1 }]);

    const tags = handle.sqlite
      .prepare('SELECT DISTINCT tag_name AS name FROM question_tags ORDER BY tag_name')
      .all() as {
      name: string;
    }[];
    expect(tags.map(tag => tag.name)).toEqual(['模型基础', '模型评估', '模型评估::过拟合']);
    expect(
      handle.sqlite
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'tags'")
        .all()
    ).toEqual([]);
  });

  it('删除题目只清理它的标签引用，最后一条引用删除后标签名自然消失', () => {
    const { questionRepo, set } = setup();
    const tag = '学习方法::间隔重复';
    const first = questionRepo.createQuestion({ ...baseQuestion(set.id), tags: [tag] });
    const second = questionRepo.createQuestion({
      ...baseQuestion(set.id),
      stem: '共享标签的题',
      tags: [tag],
    });

    handle.sqlite.prepare('DELETE FROM questions WHERE id = ?').run(first.id);
    expect(questionRepo.findQuestionById(second.id)?.tags).toEqual([tag]);
    expect(questionRepo.findTagCountsBySetId(set.id)).toEqual([{ name: tag, count: 1 }]);

    handle.sqlite.prepare('DELETE FROM questions WHERE id = ?').run(second.id);
    expect(handle.sqlite.prepare('SELECT COUNT(*) AS count FROM question_tags').get()).toEqual({
      count: 0,
    });
    expect(questionRepo.findTagCountsBySetId(set.id)).toEqual([]);
  });

  it('有题目的题目集受外键保护，清空题目后才允许删除', () => {
    const { questionRepo, set } = setup();
    const question = questionRepo.createQuestion(baseQuestion(set.id));

    expect(() =>
      handle.sqlite.prepare('DELETE FROM question_sets WHERE id = ?').run(set.id)
    ).toThrow(/FOREIGN KEY/);
    handle.sqlite.prepare('DELETE FROM questions WHERE id = ?').run(question.id);
    expect(() =>
      handle.sqlite.prepare('DELETE FROM question_sets WHERE id = ?').run(set.id)
    ).not.toThrow();
  });

  it('切换星标保留内容与标签，缺失题目返回 undefined', () => {
    const { questionRepo, set } = setup();
    const created = questionRepo.createQuestion({
      ...baseQuestion(set.id),
      starred: false,
      tags: ['模型评估'],
    });

    const updated = questionRepo.updateQuestionStarred(created.id, true, 5000);
    expect(updated).toEqual({ ...created, starred: true, updatedAt: 5000 });
    expect(questionRepo.findQuestionById(created.id)).toEqual(updated);
    expect(questionRepo.updateQuestionStarred('missing', true, 6000)).toBeUndefined();
  });

  it('删除题目时级联清理标签引用，重复删除返回 false', () => {
    const { questionRepo, set } = setup();
    const tag = '模型评估::过拟合';
    const first = questionRepo.createQuestion({ ...baseQuestion(set.id), tags: [tag] });
    const second = questionRepo.createQuestion({
      ...baseQuestion(set.id),
      stem: '另一道带相同标签的题',
      tags: [tag],
    });

    expect(questionRepo.deleteQuestion(first.id)).toBe(true);
    expect(questionRepo.findQuestionById(first.id)).toBeUndefined();
    expect(questionRepo.findTagCountsBySetId(set.id)).toEqual([{ name: tag, count: 1 }]);
    expect(questionRepo.findQuestionById(second.id)?.tags).toEqual([tag]);

    expect(questionRepo.deleteQuestion(second.id)).toBe(true);
    expect(questionRepo.deleteQuestion(second.id)).toBe(false);
    expect(questionRepo.findTagCountsBySetId(set.id)).toEqual([]);
    expect(handle.sqlite.prepare('SELECT COUNT(*) AS count FROM question_tags').get()).toEqual({
      count: 0,
    });
  });

  it('相似关系同一对题只存一行，写入时归一题目对并保留创建时间', () => {
    const { questionRepo, set } = setup();
    const relationRepo = createQuestionRelationRepo(handle);
    const first = questionRepo.createQuestion({
      ...baseQuestion(set.id),
      createdAt: 3000,
      updatedAt: 3000,
    });
    const second = questionRepo.createQuestion({
      ...baseQuestion(set.id),
      stem: '第二题',
      createdAt: 4000,
      updatedAt: 4000,
    });
    const [questionIdA, questionIdB] =
      first.id < second.id ? [first.id, second.id] : [second.id, first.id];

    const created = relationRepo.upsertRelation({
      questionId: second.id,
      relatedQuestionId: first.id,
      reason: '相关',
      similarityScore: 5,
      now: 5000,
    });

    expect(created).toEqual({
      questionIdA,
      questionIdB,
      reason: '相关',
      similarityScore: 5,
      createdAt: 5000,
      updatedAt: 5000,
    });
    expect(relationRepo.findRelation(first.id, second.id)).toEqual(created);
    expect(relationRepo.findRelation(second.id, first.id)).toEqual(created);
    expect(relationRepo.findRelationsByQuestionId(first.id)).toEqual([created]);
    expect(relationRepo.findRelationsByQuestionId(second.id)).toEqual([created]);

    const updated = relationRepo.upsertRelation({
      questionId: first.id,
      relatedQuestionId: second.id,
      reason: '解法类似',
      similarityScore: 8,
      now: 6000,
    });
    expect(updated).toEqual({
      ...created,
      reason: '解法类似',
      similarityScore: 8,
      updatedAt: 6000,
    });
    expect(handle.sqlite.prepare('SELECT COUNT(*) AS count FROM question_relations').get()).toEqual(
      { count: 1 }
    );
  });

  it('按题目集合查询关系时只返回两端都在集合内的记录', () => {
    const { questionRepo, set, setRepo } = setup();
    const relationRepo = createQuestionRelationRepo(handle);
    const otherSet = setRepo.createQuestionSet({
      name: '概率论',
      description: '',
      color: 'amber',
      now: 2000,
    });
    const first = questionRepo.createQuestion({ ...baseQuestion(set.id) });
    const second = questionRepo.createQuestion({
      ...baseQuestion(set.id),
      stem: '第二题',
    });
    const outside = questionRepo.createQuestion({ ...baseQuestion(otherSet.id) });
    relationRepo.upsertRelation({
      questionId: first.id,
      relatedQuestionId: second.id,
      reason: '相关',
      similarityScore: 5,
      now: 5000,
    });
    relationRepo.upsertRelation({
      questionId: first.id,
      relatedQuestionId: outside.id,
      reason: '相关',
      similarityScore: 8,
      now: 5000,
    });

    const [questionIdA, questionIdB] =
      first.id < second.id ? [first.id, second.id] : [second.id, first.id];
    expect(relationRepo.findRelationsByQuestionIds([first.id, second.id])).toEqual([
      expect.objectContaining({ questionIdA, questionIdB }),
    ]);
    expect(relationRepo.findRelationsByQuestionIds([first.id, outside.id])).toHaveLength(1);
    expect(relationRepo.findRelationsByQuestionIds([])).toEqual([]);
  });

  it('删除相似关系返回是否存在，删除题目时级联清理关系', () => {
    const { questionRepo, set } = setup();
    const relationRepo = createQuestionRelationRepo(handle);
    const first = questionRepo.createQuestion({ ...baseQuestion(set.id) });
    const second = questionRepo.createQuestion({
      ...baseQuestion(set.id),
      stem: '第二题',
    });
    relationRepo.upsertRelation({
      questionId: first.id,
      relatedQuestionId: second.id,
      reason: '相同题型',
      similarityScore: 6,
      now: 5000,
    });

    expect(relationRepo.deleteRelation(second.id, first.id)).toBe(true);
    expect(relationRepo.deleteRelation(second.id, first.id)).toBe(false);
    relationRepo.upsertRelation({
      questionId: first.id,
      relatedQuestionId: second.id,
      reason: '相同题型',
      similarityScore: 6,
      now: 6000,
    });
    questionRepo.deleteQuestion(first.id);
    expect(relationRepo.findRelationsByQuestionId(second.id)).toEqual([]);
    expect(handle.sqlite.prepare('SELECT COUNT(*) AS count FROM question_relations').get()).toEqual(
      { count: 0 }
    );
  });

  it('更新题目集名称和描述，保留颜色与创建时间；不存在时返回 undefined', () => {
    const { setRepo, set } = setup();

    const updated = setRepo.updateQuestionSet({
      id: set.id,
      name: '概率论',
      description: '期末梳理',
      now: 2000,
    });

    expect(updated).toEqual({
      ...set,
      name: '概率论',
      description: '期末梳理',
      updatedAt: 2000,
    });
    expect(
      setRepo.updateQuestionSet({
        id: 'missing',
        name: '不存在',
        description: '',
        now: 2000,
      })
    ).toBeUndefined();
  });

  it('更新题目内容并替换标签引用，题目集归属和创建时间保持不变', () => {
    const { questionRepo, set } = setup();
    const created = questionRepo.createQuestion({
      ...baseQuestion(set.id),
      tags: ['旧标签'],
      createdAt: 1000,
      updatedAt: 1000,
    });

    const updated = questionRepo.updateQuestion({
      id: created.id,
      type: 'true_false',
      stem: '更新后的题干',
      payload: { answerBool: false },
      explanation: '更新后的解析',
      difficulty: 'hard',
      starred: true,
      tags: ['新标签', '新标签::子'],
      sources: [{ resourceId: 'res-ml', locator: '第 2 章' }],
      updatedAt: 2000,
    });

    expect(updated).toEqual({
      ...created,
      type: 'true_false',
      stem: '更新后的题干',
      payload: { answerBool: false },
      explanation: '更新后的解析',
      difficulty: 'hard',
      starred: true,
      tags: ['新标签', '新标签::子'],
      sources: [{ resourceId: 'res-ml', locator: '第 2 章' }],
      createdAt: 1000,
      updatedAt: 2000,
    });
    expect(questionRepo.findQuestionById(created.id)).toEqual(updated);
    expect(questionRepo.findTagCountsBySetId(set.id)).toEqual([
      { name: '新标签', count: 1 },
      { name: '新标签::子', count: 1 },
    ]);
    expect(
      questionRepo.updateQuestion({
        id: 'missing',
        type: 'true_false',
        stem: '不存在的题目',
        payload: { answerBool: false },
        explanation: '',
        difficulty: null,
        starred: false,
        tags: [],
        sources: [],
        updatedAt: 3000,
      })
    ).toBeUndefined();
  });

  it('删除空题目集，不存在时返回 false', () => {
    const { setRepo, set } = setup();

    expect(setRepo.deleteQuestionSet(set.id)).toBe(true);
    expect(setRepo.findQuestionSetById(set.id)).toBeUndefined();
    expect(setRepo.deleteQuestionSet(set.id)).toBe(false);
  });
});
