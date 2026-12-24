import { asc, count, eq } from 'drizzle-orm';
import type { CreateQuestionSetInput, QuestionSetRepo } from '@main/contracts/question-bank-repo';
import type { DbHandle } from '@main/infra/db/connection';
import { questionSetTable, questionTable } from '@main/infra/db/schema';

/**
 * 创建题目集仓储。
 *
 * @param handle 已打开的数据库连接，由装配根传入
 */
export function createQuestionSetRepo(handle: DbHandle): QuestionSetRepo {
  return {
    findQuestionSetSummaries: () =>
      handle.db
        .select({
          id: questionSetTable.id,
          name: questionSetTable.name,
          description: questionSetTable.description,
          color: questionSetTable.color,
          createdAt: questionSetTable.createdAt,
          updatedAt: questionSetTable.updatedAt,
          questionCount: count(questionTable.id),
        })
        .from(questionSetTable)
        .leftJoin(questionTable, eq(questionTable.setId, questionSetTable.id))
        .groupBy(
          questionSetTable.id,
          questionSetTable.name,
          questionSetTable.description,
          questionSetTable.color,
          questionSetTable.createdAt,
          questionSetTable.updatedAt
        )
        .orderBy(asc(questionSetTable.createdAt), asc(questionSetTable.id))
        .all(),

    findQuestionSetById: id =>
      handle.db.select().from(questionSetTable).where(eq(questionSetTable.id, id)).get(),

    createQuestionSet: (input: CreateQuestionSetInput) =>
      handle.db
        .insert(questionSetTable)
        .values({
          name: input.name,
          description: input.description,
          color: input.color,
          createdAt: input.now,
          updatedAt: input.now,
        })
        .returning()
        .get(),

    updateQuestionSet: input =>
      handle.db
        .update(questionSetTable)
        .set({ name: input.name, description: input.description, updatedAt: input.now })
        .where(eq(questionSetTable.id, input.id))
        .returning()
        .get(),

    deleteQuestionSet: id =>
      handle.db.delete(questionSetTable).where(eq(questionSetTable.id, id)).run().changes > 0,
  };
}
