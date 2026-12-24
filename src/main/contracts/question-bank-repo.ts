import type {
  QuestionEntity,
  QuestionRelationEntity,
  QuestionSetEntity,
  QuestionSetSummary,
  QuestionTagCount,
  QuestionUpdateWrite,
  QuestionWrite,
} from './question-bank';

/** 写入手动相似题的持久化输入。 */
export interface QuestionRelationUpsertInput {
  questionId: string;
  relatedQuestionId: string;
  reason: string | null;
  similarityScore: number;
  now: number;
}

/** 新建题目集的持久化输入。 */
export interface CreateQuestionSetInput {
  name: string;
  description: string;
  color: string;
  now: number;
}

/** 更新题目集的持久化输入。 */
export interface UpdateQuestionSetInput {
  id: string;
  name: string;
  description: string;
  now: number;
}

/** 题目集的持久化接口；题量由查询实时聚合。 */
export interface QuestionSetRepo {
  /** 查询全部题目集及各自题量，按创建时间升序。 */
  findQuestionSetSummaries(): QuestionSetSummary[];
  /** 按 id 查询题目集，不存在时返回 undefined。 */
  findQuestionSetById(id: string): QuestionSetEntity | undefined;
  /** 新建题目集，返回落库后的记录。 */
  createQuestionSet(input: CreateQuestionSetInput): QuestionSetEntity;
  /** 更新题目集名称和描述；不存在时返回 undefined。 */
  updateQuestionSet(input: UpdateQuestionSetInput): QuestionSetEntity | undefined;
  /** 删除题目集；不存在时返回 false。题目集非空时由服务层和数据库约束阻止删除。 */
  deleteQuestionSet(id: string): boolean;
}

/**
 * 题目的持久化接口。
 *
 * 题目标签名直接保存在 `question_tags`，没有独立的标签定义表；移除或删除题目只影响引用，
 * 某标签最后一条引用消失后该名称也就不再存在。
 */
export interface QuestionRepo {
  /** 按 id 查询题目及其标签；不存在时返回 undefined。 */
  findQuestionById(id: string): QuestionEntity | undefined;
  /** 查询题目集内全部题目及其标签，按创建时间升序。 */
  findQuestionsBySetId(setId: string): QuestionEntity[];
  /** 查询题目集内标签引用数量，只包含至少被一道题引用的标签。 */
  findTagCountsBySetId(setId: string): QuestionTagCount[];
  /** 新建题目及其标签引用；题目行与引用关系在同一事务内写入。 */
  createQuestion(input: QuestionWrite): QuestionEntity;
  /** 更新题目内容并替换标签引用；题目不存在时返回 undefined。 */
  updateQuestion(input: QuestionUpdateWrite): QuestionEntity | undefined;
  /** 切换题目的星标并返回更新后的题目；题目不存在时返回 undefined。 */
  updateQuestionStarred(
    id: string,
    starred: boolean,
    updatedAt: number
  ): QuestionEntity | undefined;
  /** 删除题目；外键级联清理它的标签引用。题目不存在时返回 false。 */
  deleteQuestion(id: string): boolean;
}

/** 手动相似题关系的持久化接口。 */
export interface QuestionRelationRepo {
  /** 查询一对题的相似关系；两个题目 id 的顺序不限。 */
  findRelation(questionId: string, relatedQuestionId: string): QuestionRelationEntity | undefined;
  /** 查询某道题参与的全部相似关系。 */
  findRelationsByQuestionId(questionId: string): QuestionRelationEntity[];
  /** 查询两端都在给定题目集合内的全部相似关系。 */
  findRelationsByQuestionIds(questionIds: string[]): QuestionRelationEntity[];
  /** 新建或更新一对题的相似关系；同一对题只保留一行。 */
  upsertRelation(input: QuestionRelationUpsertInput): QuestionRelationEntity;
  /** 删除一对题的相似关系；关系不存在时返回 false。 */
  deleteRelation(questionId: string, relatedQuestionId: string): boolean;
}
