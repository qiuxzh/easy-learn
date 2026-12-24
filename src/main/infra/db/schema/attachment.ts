import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { v4 as uuidv4 } from 'uuid';

/** 按内容哈希唯一保存的不可变字节。 */
export const blobTable = sqliteTable('blob', {
  sha256: text().primaryKey(),
  size: integer().notNull(),
  createdAt: integer('created_at')
    .notNull()
    .$defaultFn(() => Date.now()),
});

/**
 * 附件登记：标识一份具有类型和 MIME 的附件，并引用保存其字节的 blob。
 *
 * 多次登记可以引用同一个 blob；类型与 MIME 属于登记而不是字节。
 */
export const attachmentTable = sqliteTable('attachment', {
  id: text()
    .primaryKey()
    .$defaultFn(() => uuidv4()),
  blobSha256: text('blob_sha256')
    .notNull()
    .references(() => blobTable.sha256, { onDelete: 'restrict' }),
  type: text().notNull(),
  mimeType: text('mime_type').notNull(),
  createdAt: integer('created_at')
    .notNull()
    .$defaultFn(() => Date.now()),
});

export type BlobRow = typeof blobTable.$inferSelect;
export type InsertBlobRow = typeof blobTable.$inferInsert;
export type AttachmentRow = typeof attachmentTable.$inferSelect;
export type InsertAttachmentRow = typeof attachmentTable.$inferInsert;

export const blobSQL = `
CREATE TABLE IF NOT EXISTS blob (
  sha256     TEXT PRIMARY KEY,
  size       INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
`;

export const attachmentSQL = `
CREATE TABLE IF NOT EXISTS attachment (
  id          TEXT PRIMARY KEY,
  blob_sha256 TEXT NOT NULL REFERENCES blob(sha256) ON DELETE RESTRICT,
  type        TEXT NOT NULL,
  mime_type   TEXT NOT NULL,
  created_at  INTEGER NOT NULL
);
`;

export const attachmentBlobIndexSQL = `
CREATE INDEX IF NOT EXISTS attachment_blob_sha256_idx ON attachment(blob_sha256);
`;
