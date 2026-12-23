import { integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { v4 as uuidv4 } from 'uuid';
import type { QuestionDifficulty, QuestionType } from '@main/contracts/question-bank';

/** 题目集表；题量不落字段，由 `questions.set_id` 聚合得到。 */
export const questionSetTable = sqliteTable('question_sets', {
  id: text()
    .primaryKey()
    .$defaultFn(() => uuidv4()),
  name: text().notNull(),
  description: text().notNull().default(''),
  color: text().notNull().default('blue'),
  createdAt: integer('created_at')
    .notNull()
    .$defaultFn(() => Date.now()),
  updatedAt: integer('updated_at')
    .notNull()
    .$defaultFn(() => Date.now()),
});

export type QuestionSetRow = typeof questionSetTable.$inferSelect;
export type InsertQuestionSetRow = typeof questionSetTable.$inferInsert;

export const questionSetSQL = `
CREATE TABLE IF NOT EXISTS question_sets (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  color       TEXT NOT NULL DEFAULT 'blue',
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);
`;

/**
 * 题目表。
 *
 * `set_id` 非空保证题目必有题目集；`payload` 与 `sources` 保存 JSON 文本。
 * 题目标签不在本表内，而由 `question_tags` 保存标签名引用。
 */
export const questionTable = sqliteTable('questions', {
  id: text()
    .primaryKey()
    .$defaultFn(() => uuidv4()),
  setId: text('set_id')
    .notNull()
    .references(() => questionSetTable.id, { onDelete: 'restrict' }),
  type: text().$type<QuestionType>().notNull(),
  stem: text().notNull(),
  payload: text().notNull(),
  explanation: text().notNull().default(''),
  difficulty: text().$type<QuestionDifficulty>(),
  starred: integer('starred', { mode: 'boolean' }).notNull().default(false),
  sources: text().notNull().default('[]'),
  createdAt: integer('created_at')
    .notNull()
    .$defaultFn(() => Date.now()),
  updatedAt: integer('updated_at')
    .notNull()
    .$defaultFn(() => Date.now()),
});

export type QuestionRow = typeof questionTable.$inferSelect;
export type InsertQuestionRow = typeof questionTable.$inferInsert;

export const questionSQL = `
CREATE TABLE IF NOT EXISTS questions (
  id          TEXT PRIMARY KEY,
  set_id      TEXT NOT NULL REFERENCES question_sets(id) ON DELETE RESTRICT,
  type        TEXT NOT NULL,
  stem        TEXT NOT NULL,
  payload     TEXT NOT NULL,
  explanation TEXT NOT NULL DEFAULT '',
  difficulty  TEXT,
  starred     INTEGER NOT NULL DEFAULT 0,
  sources     TEXT NOT NULL DEFAULT '[]',
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);
`;

export const questionSetIdIndexSQL = `
CREATE INDEX IF NOT EXISTS questions_set_id_idx ON questions(set_id);
`;

/**
 * 题目标签引用；标签名直接存在这里，不另建标签字典表。
 *
 * 某标签名是否还存在完全由引用决定：删题目或移除题目标签只删引用，最后一条引用被删后
 * 标签名自然消失。层级由 `tag_name` 中的 `::` 推导，不存父子关系。
 */
export const questionTagTable = sqliteTable(
  'question_tags',
  {
    questionId: text('question_id')
      .notNull()
      .references(() => questionTable.id, { onDelete: 'cascade' }),
    tagName: text('tag_name').notNull(),
  },
  table => [primaryKey({ columns: [table.questionId, table.tagName] })]
);

export type QuestionTagRow = typeof questionTagTable.$inferSelect;
export type InsertQuestionTagRow = typeof questionTagTable.$inferInsert;

export const questionTagSQL = `
CREATE TABLE IF NOT EXISTS question_tags (
  question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  tag_name    TEXT NOT NULL,
  PRIMARY KEY (question_id, tag_name)
);
`;

export const questionTagNameIndexSQL = `
CREATE INDEX IF NOT EXISTS question_tags_tag_name_idx ON question_tags(tag_name, question_id);
`;

/**
 * 手动的相似题关系；一对题只存一行，写入前把两个题目 id 排序成 a < b。
 *
 * 标签相似候选每次实时计算，不写入本表；删除题目时外键级联清理关系。
 */
export const questionRelationTable = sqliteTable(
  'question_relations',
  {
    questionIdA: text('question_id_a')
      .notNull()
      .references(() => questionTable.id, { onDelete: 'cascade' }),
    questionIdB: text('question_id_b')
      .notNull()
      .references(() => questionTable.id, { onDelete: 'cascade' }),
    reason: text(),
    similarityScore: integer('similarity_score').notNull().default(5),
    createdAt: integer('created_at')
      .notNull()
      .$defaultFn(() => Date.now()),
    updatedAt: integer('updated_at')
      .notNull()
      .$defaultFn(() => Date.now()),
  },
  table => [primaryKey({ columns: [table.questionIdA, table.questionIdB] })]
);

export type QuestionRelationRow = typeof questionRelationTable.$inferSelect;
export type InsertQuestionRelationRow = typeof questionRelationTable.$inferInsert;

export const questionRelationSQL = `
CREATE TABLE IF NOT EXISTS question_relations (
  question_id_a    TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  question_id_b    TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  reason           TEXT,
  similarity_score INTEGER NOT NULL DEFAULT 5 CHECK (similarity_score BETWEEN 1 AND 10),
  created_at       INTEGER NOT NULL,
  updated_at       INTEGER NOT NULL,
  PRIMARY KEY (question_id_a, question_id_b),
  CHECK (question_id_a < question_id_b)
);
`;

export const questionRelationQuestionBIndexSQL = `
CREATE INDEX IF NOT EXISTS question_relations_question_b_idx
  ON question_relations(question_id_b);
`;
