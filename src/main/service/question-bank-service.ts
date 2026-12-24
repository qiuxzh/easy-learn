import { DomainError } from '@main/domain-error';
import type {
  QuestionCreateInput,
  QuestionEntity,
  QuestionGraph,
  QuestionRelationSaveInput,
  QuestionSetCreateInput,
  QuestionSetEntity,
  QuestionSetSummary,
  QuestionSimilaritySummary,
  QuestionSetUpdateInput,
  QuestionTagCount,
  QuestionUpdateInput,
} from '@main/contracts/question-bank';
import type {
  QuestionRelationRepo,
  QuestionRepo,
  QuestionSetRepo,
} from '@main/contracts/question-bank-repo';
import {
  normalizeQuestionContent,
  normalizeSimilarityReason,
  normalizeSimilarityScore,
} from './question-bank/utils/normalize';
import { calculateTagSimilarity } from './question-bank/utils/question-bank-similarity';

/** 创建题库服务所需的依赖。 */
export interface QuestionBankServiceDeps {
  questionRepo: QuestionRepo;
  questionSetRepo: QuestionSetRepo;
  questionRelationRepo: QuestionRelationRepo;
  now?: () => number;
}

/**
 * 题库用例服务：题目集和题目的创建、编辑、查询以及标签引用查询。
 *
 * 领域错误抛 `DomainError`，由 IPC 层转换成面向用户的失败结果；服务不依赖 Electron 或数据库实现。
 */
export class QuestionBankService {
  private readonly questionRepo: QuestionRepo;
  private readonly questionSetRepo: QuestionSetRepo;
  private readonly questionRelationRepo: QuestionRelationRepo;
  private readonly now: () => number;

  constructor(deps: QuestionBankServiceDeps) {
    this.questionRepo = deps.questionRepo;
    this.questionSetRepo = deps.questionSetRepo;
    this.questionRelationRepo = deps.questionRelationRepo;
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
   * 修改题目集的名称和描述。
   *
   * @throws DomainError 题目集不存在或名称去除空白后为空
   */
  updateQuestionSet(input: QuestionSetUpdateInput): QuestionSetEntity {
    const existing = this.questionSetRepo.findQuestionSetById(input.id);
    if (!existing) throw new DomainError('题目集不存在。');
    const name = input.name.trim();
    if (!name) throw new DomainError('题目集名称不能为空。');
    const description =
      input.description === undefined ? existing.description : input.description.trim();
    const updated = this.questionSetRepo.updateQuestionSet({
      id: existing.id,
      name,
      description,
      now: this.now(),
    });
    if (!updated) throw new DomainError('题目集不存在。');
    return updated;
  }

  /**
   * 删除空题目集；题目集非空时拒绝，避免连带丢失题目。
   *
   * @throws DomainError 题目集不存在，或题目集内仍有题目
   */
  deleteQuestionSet(id: string): void {
    if (!this.questionSetRepo.findQuestionSetById(id)) {
      throw new DomainError('题目集不存在。');
    }
    if (this.questionRepo.findQuestionsBySetId(id).length > 0) {
      throw new DomainError('题目集内还有题目，请先清空题目。');
    }
    if (!this.questionSetRepo.deleteQuestionSet(id)) {
      throw new DomainError('题目集不存在。');
    }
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
    const content = normalizeQuestionContent(input);
    const now = this.now();
    return this.questionRepo.createQuestion({
      ...content,
      setId: input.setId,
      createdAt: now,
      updatedAt: now,
    });
  }

  /**
   * 更新题目内容。
   *
   * @throws DomainError 题目不存在、试图更改所属题目集或题目数据不符合题型约束
   */
  updateQuestion(input: QuestionUpdateInput): QuestionEntity {
    const existing = this.questionRepo.findQuestionById(input.id);
    if (!existing) throw new DomainError('题目不存在。');
    if (input.setId !== existing.setId) {
      throw new DomainError('编辑题目时不能更改所属题目集。');
    }
    const content = normalizeQuestionContent(input);
    const updated = this.questionRepo.updateQuestion({
      ...content,
      id: existing.id,
      updatedAt: this.now(),
    });
    if (!updated) throw new DomainError('题目不存在。');
    return updated;
  }

  /**
   * 查询一道题的手动相似题和标签类似候选。
   *
   * @throws DomainError 题目不存在
   */
  getSimilarQuestions(questionId: string): QuestionSimilaritySummary {
    const question = this.questionRepo.findQuestionById(questionId);
    if (!question) throw new DomainError('题目不存在。');
    const questions = this.questionRepo.findQuestionsBySetId(question.setId);
    const order = new Map(questions.map((item, index) => [item.id, index]));
    const manual = this.questionRelationRepo
      .findRelationsByQuestionId(questionId)
      .map(relation => ({
        relation,
        relatedQuestionId:
          relation.questionIdA === questionId ? relation.questionIdB : relation.questionIdA,
      }))
      .filter(({ relatedQuestionId }) => order.has(relatedQuestionId))
      .sort((left, right) => {
        const scoreDiff = right.relation.similarityScore - left.relation.similarityScore;
        if (scoreDiff !== 0) return scoreDiff;
        return (order.get(left.relatedQuestionId) ?? 0) - (order.get(right.relatedQuestionId) ?? 0);
      })
      .map(({ relation, relatedQuestionId }) => ({
        questionId: relatedQuestionId,
        reason: relation.reason,
        similarityScore: relation.similarityScore,
      }));
    return {
      manual,
      tagSimilar: calculateTagSimilarity(questionId, questions),
    };
  }

  /**
   * 查询题目集图谱：全部题目为节点，手动相似关系为边。
   *
   * 每次调用都从题目和关系表实时生成；孤立题目同样保留为节点。
   *
   * @throws DomainError 题目集不存在
   */
  getQuestionGraph(setId: string): QuestionGraph {
    if (!this.questionSetRepo.findQuestionSetById(setId)) {
      throw new DomainError('题目集不存在。');
    }
    const questions = this.questionRepo.findQuestionsBySetId(setId);
    const questionIds = new Set(questions.map(question => question.id));
    const nodes = questions.map(question => ({
      id: question.id,
      stem: question.stem,
      type: question.type,
      difficulty: question.difficulty,
      tags: question.tags,
      starred: question.starred,
    }));
    const edges = this.questionRelationRepo
      .findRelationsByQuestionIds(questions.map(question => question.id))
      .filter(
        relation => questionIds.has(relation.questionIdA) && questionIds.has(relation.questionIdB)
      )
      .map(relation => ({
        sourceId: relation.questionIdA,
        targetId: relation.questionIdB,
        reason: relation.reason,
        similarityScore: relation.similarityScore,
      }))
      .sort(
        (left, right) =>
          left.sourceId.localeCompare(right.sourceId) || left.targetId.localeCompare(right.targetId)
      );
    return { nodes, edges };
  }

  /**
   * 新建或更新一道手动相似题。
   *
   * @throws DomainError 题目不存在、两题不在同一题目集、评分无效或原因超过长度限制
   */
  saveSimilarQuestion(input: QuestionRelationSaveInput): void {
    const question = this.questionRepo.findQuestionById(input.questionId);
    if (!question) throw new DomainError('题目不存在。');
    if (input.relatedQuestionId === input.questionId) {
      throw new DomainError('不能把题目标记为与自身相似。');
    }
    const relatedQuestion = this.questionRepo.findQuestionById(input.relatedQuestionId);
    if (!relatedQuestion) throw new DomainError('相关题目不存在。');
    if (relatedQuestion.setId !== question.setId) {
      throw new DomainError('只能标记当前题目集内的题目。');
    }
    const reason = normalizeSimilarityReason(input.reason);
    const similarityScore = normalizeSimilarityScore(input.similarityScore);
    this.questionRelationRepo.upsertRelation({
      questionId: input.questionId,
      relatedQuestionId: input.relatedQuestionId,
      reason,
      similarityScore,
      now: this.now(),
    });
  }

  /**
   * 解除一对题的手动相似关系。
   *
   * @throws DomainError 相似关系不存在
   */
  deleteSimilarQuestion(questionId: string, relatedQuestionId: string): void {
    if (!this.questionRelationRepo.deleteRelation(questionId, relatedQuestionId)) {
      throw new DomainError('相似关系不存在。');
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
