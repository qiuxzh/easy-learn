import type {
  QuestionEntity,
  QuestionSetEntity,
  QuestionSetSummary,
  QuestionTagCount,
  QuestionWrite,
} from './question-bank';

/** 新建题目集的持久化输入。 */
export interface CreateQuestionSetInput {
  name: string;
  description: string;
  color: string;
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
  /** 切换题目的星标并返回更新后的题目；题目不存在时返回 undefined。 */
  updateQuestionStarred(
    id: string,
    starred: boolean,
    updatedAt: number
  ): QuestionEntity | undefined;
  /** 删除题目；外键级联清理它的标签引用。题目不存在时返回 false。 */
  deleteQuestion(id: string): boolean;
}
