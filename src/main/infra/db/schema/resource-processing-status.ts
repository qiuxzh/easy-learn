import { integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import type { ProcessingStage, ProductState } from '@shared/types/processing-status';
import { resourceTable } from './resource';

/** 资料处理状态的持久化投影；每个资源、每个阶段一行。 */
export const resourceProcessingStatusTable = sqliteTable(
  'resource_processing_status',
  {
    resourceId: text('resource_id')
      .notNull()
      .references(() => resourceTable.id, { onDelete: 'cascade' }),
    stage: text().$type<ProcessingStage>().notNull(),
    productState: text('product_state').$type<ProductState>().notNull(),
    completedAt: integer('completed_at'),
    modelFingerprint: text('model_fingerprint'),
    updatedAt: integer('updated_at').notNull(),
  },
  table => [primaryKey({ columns: [table.resourceId, table.stage] })]
);

export type ResourceProcessingStatusRow = typeof resourceProcessingStatusTable.$inferSelect;
export type InsertResourceProcessingStatusRow = typeof resourceProcessingStatusTable.$inferInsert;

export const resourceProcessingStatusSQL = `
CREATE TABLE IF NOT EXISTS resource_processing_status (
  resource_id       TEXT    NOT NULL REFERENCES resource(id) ON DELETE CASCADE,
  stage             TEXT    NOT NULL,
  product_state     TEXT    NOT NULL,
  completed_at      INTEGER,
  model_fingerprint TEXT,
  updated_at        INTEGER NOT NULL,
  PRIMARY KEY (resource_id, stage)
);
`;
