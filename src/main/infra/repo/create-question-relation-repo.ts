import { and, eq, inArray, or } from 'drizzle-orm';
import type {
  QuestionRelationRepo,
  QuestionRelationUpsertInput,
} from '@main/contracts/question-bank-repo';
import type { QuestionRelationEntity } from '@main/contracts/question-bank';
import type { DbHandle } from '@main/infra/db/connection';
import { questionRelationTable, type QuestionRelationRow } from '@main/infra/db/schema';

function normalizePair(questionId: string, relatedQuestionId: string): [string, string] {
  return questionId < relatedQuestionId
    ? [questionId, relatedQuestionId]
    : [relatedQuestionId, questionId];
}

function toEntity(row: QuestionRelationRow): QuestionRelationEntity {
  return {
    questionIdA: row.questionIdA,
    questionIdB: row.questionIdB,
    reason: row.reason,
    similarityScore: row.similarityScore,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/**
 * 创建手动相似题关系仓储。
 *
 * 题目对在仓储入口归一为 `questionIdA < questionIdB`，同一对题由主键保证只有一行。
 *
 * @param handle 已打开的数据库连接，由装配根传入
 */
export function createQuestionRelationRepo(handle: DbHandle): QuestionRelationRepo {
  const findRelation = (
    questionId: string,
    relatedQuestionId: string
  ): QuestionRelationEntity | undefined => {
    const [questionIdA, questionIdB] = normalizePair(questionId, relatedQuestionId);
    const row = handle.db
      .select()
      .from(questionRelationTable)
      .where(
        and(
          eq(questionRelationTable.questionIdA, questionIdA),
          eq(questionRelationTable.questionIdB, questionIdB)
        )
      )
      .get();
    return row ? toEntity(row) : undefined;
  };

  return {
    findRelation,

    findRelationsByQuestionId: questionId =>
      handle.db
        .select()
        .from(questionRelationTable)
        .where(
          or(
            eq(questionRelationTable.questionIdA, questionId),
            eq(questionRelationTable.questionIdB, questionId)
          )
        )
        .all()
        .map(toEntity),

    findRelationsByQuestionIds: questionIds => {
      if (questionIds.length === 0) return [];
      return handle.db
        .select()
        .from(questionRelationTable)
        .where(
          and(
            inArray(questionRelationTable.questionIdA, questionIds),
            inArray(questionRelationTable.questionIdB, questionIds)
          )
        )
        .all()
        .map(toEntity);
    },

    upsertRelation: (input: QuestionRelationUpsertInput) => {
      const [questionIdA, questionIdB] = normalizePair(input.questionId, input.relatedQuestionId);
      handle.db
        .insert(questionRelationTable)
        .values({
          questionIdA,
          questionIdB,
          reason: input.reason,
          similarityScore: input.similarityScore,
          createdAt: input.now,
          updatedAt: input.now,
        })
        .onConflictDoUpdate({
          target: [questionRelationTable.questionIdA, questionRelationTable.questionIdB],
          set: {
            reason: input.reason,
            similarityScore: input.similarityScore,
            updatedAt: input.now,
          },
        })
        .run();
      const saved = findRelation(questionIdA, questionIdB);
      if (!saved) throw new Error('相似关系写入后无法读取');
      return saved;
    },

    deleteRelation: (questionId, relatedQuestionId) => {
      const [questionIdA, questionIdB] = normalizePair(questionId, relatedQuestionId);
      return (
        handle.db
          .delete(questionRelationTable)
          .where(
            and(
              eq(questionRelationTable.questionIdA, questionIdA),
              eq(questionRelationTable.questionIdB, questionIdB)
            )
          )
          .run().changes > 0
      );
    },
  };
}
