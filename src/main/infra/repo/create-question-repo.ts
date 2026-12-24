import { asc, count, eq, inArray } from 'drizzle-orm';
import { v4 as uuidv4 } from 'uuid';
import type {
  ChoiceQuestionPayload,
  FillBlankQuestionPayload,
  QuestionEntity,
  QuestionSource,
  QuestionTagCount,
  QuestionUpdateWrite,
  QuestionWrite,
  ShortAnswerQuestionPayload,
  TrueFalseQuestionPayload,
} from '@main/contracts/question-bank';
import type { QuestionRepo } from '@main/contracts/question-bank-repo';
import type { DbHandle } from '@main/infra/db/connection';
import { questionTable, questionTagTable, type QuestionRow } from '@main/infra/db/schema';

function parseJson<T>(value: string, fallback: T): T {
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

function toQuestionEntity(row: QuestionRow, tags: string[]): QuestionEntity {
  const common = {
    id: row.id,
    setId: row.setId,
    stem: row.stem,
    explanation: row.explanation,
    difficulty: row.difficulty,
    starred: row.starred,
    tags,
    sources: parseJson<QuestionSource[]>(row.sources, []),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };

  switch (row.type) {
    case 'single_choice':
    case 'multiple_choice':
      return {
        ...common,
        type: row.type,
        payload: parseJson<ChoiceQuestionPayload>(row.payload, { options: [] }),
      };
    case 'true_false':
      return {
        ...common,
        type: row.type,
        payload: parseJson<TrueFalseQuestionPayload>(row.payload, { answerBool: true }),
      };
    case 'fill_blank':
      return {
        ...common,
        type: row.type,
        payload: parseJson<FillBlankQuestionPayload>(row.payload, { blanks: [] }),
      };
    case 'short_answer':
      return {
        ...common,
        type: row.type,
        payload: parseJson<ShortAnswerQuestionPayload>(row.payload, { referenceAnswer: '' }),
      };
  }
}

/**
 * 创建题目仓储。
 *
 * 题目标签直接写入 `question_tags`；标签名没有独立定义表，最后一条引用消失后标签名自然消失。
 *
 * @param handle 已打开的数据库连接，由装配根传入
 */
export function createQuestionRepo(handle: DbHandle): QuestionRepo {
  const tagsForQuestions = (questionIds: string[]): Map<string, string[]> => {
    const result = new Map<string, string[]>();
    if (questionIds.length === 0) return result;

    const links = handle.db
      .select({ questionId: questionTagTable.questionId, tagName: questionTagTable.tagName })
      .from(questionTagTable)
      .where(inArray(questionTagTable.questionId, questionIds))
      .orderBy(asc(questionTagTable.tagName))
      .all();

    for (const link of links) {
      const tags = result.get(link.questionId) ?? [];
      tags.push(link.tagName);
      result.set(link.questionId, tags);
    }
    return result;
  };

  return {
    findQuestionById: id => {
      const row = handle.db.select().from(questionTable).where(eq(questionTable.id, id)).get();
      if (!row) return undefined;
      return toQuestionEntity(row, tagsForQuestions([id]).get(id) ?? []);
    },

    findQuestionsBySetId: setId => {
      const rows = handle.db
        .select()
        .from(questionTable)
        .where(eq(questionTable.setId, setId))
        .orderBy(asc(questionTable.createdAt), asc(questionTable.id))
        .all();
      const tagsByQuestion = tagsForQuestions(rows.map(row => row.id));
      return rows.map(row => toQuestionEntity(row, tagsByQuestion.get(row.id) ?? []));
    },

    findTagCountsBySetId: (setId): QuestionTagCount[] =>
      handle.db
        .select({
          name: questionTagTable.tagName,
          count: count(questionTagTable.questionId),
        })
        .from(questionTagTable)
        .innerJoin(questionTable, eq(questionTagTable.questionId, questionTable.id))
        .where(eq(questionTable.setId, setId))
        .groupBy(questionTagTable.tagName)
        .orderBy(asc(questionTagTable.tagName))
        .all(),

    createQuestion: (input: QuestionWrite) => {
      const now = input.updatedAt;
      const id = input.id ?? uuidv4();
      const tags = [...new Set(input.tags)].sort();

      return handle.transaction(() => {
        const row = handle.db
          .insert(questionTable)
          .values({
            id,
            setId: input.setId,
            type: input.type,
            stem: input.stem,
            payload: JSON.stringify(input.payload),
            explanation: input.explanation,
            difficulty: input.difficulty,
            starred: input.starred,
            sources: JSON.stringify(input.sources),
            createdAt: input.createdAt ?? now,
            updatedAt: now,
          })
          .returning()
          .get();

        if (tags.length > 0) {
          handle.db
            .insert(questionTagTable)
            .values(tags.map(tagName => ({ questionId: id, tagName })))
            .run();
        }

        return toQuestionEntity(row, tags);
      });
    },

    updateQuestion: (input: QuestionUpdateWrite) => {
      const tags = [...new Set(input.tags)].sort();
      return handle.transaction(() => {
        const row = handle.db
          .update(questionTable)
          .set({
            type: input.type,
            stem: input.stem,
            payload: JSON.stringify(input.payload),
            explanation: input.explanation,
            difficulty: input.difficulty,
            starred: input.starred,
            sources: JSON.stringify(input.sources),
            updatedAt: input.updatedAt,
          })
          .where(eq(questionTable.id, input.id))
          .returning()
          .get();
        if (!row) return undefined;

        handle.db.delete(questionTagTable).where(eq(questionTagTable.questionId, input.id)).run();
        if (tags.length > 0) {
          handle.db
            .insert(questionTagTable)
            .values(tags.map(tagName => ({ questionId: input.id, tagName })))
            .run();
        }
        return toQuestionEntity(row, tags);
      });
    },

    updateQuestionStarred: (id, starred, updatedAt) => {
      const row = handle.db
        .update(questionTable)
        .set({ starred, updatedAt })
        .where(eq(questionTable.id, id))
        .returning()
        .get();
      if (!row) return undefined;
      return toQuestionEntity(row, tagsForQuestions([id]).get(id) ?? []);
    },

    deleteQuestion: id =>
      handle.db.delete(questionTable).where(eq(questionTable.id, id)).run().changes > 0,
  };
}
