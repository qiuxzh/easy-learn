import { eq, inArray } from 'drizzle-orm';
import { attachmentTable, blobTable } from '@main/infra/db/schema';
import type { AttachmentEntity, AttachmentRecord } from '@main/contracts/attachment';
import type { AttachmentRepo } from '@main/contracts/attachment-repo';
import type { DbHandle } from '@main/infra/db/connection';

/**
 * 创建附件仓储。
 *
 * 文件由附件服务在数据库记录之前写入；删除时先提交记录变更，再由附件服务删除返回的 blob 文件。
 *
 * @param handle 已打开的数据库连接，由装配根传入
 */
export function createAttachmentRepo(handle: DbHandle): AttachmentRepo {
  const toAttachment = (row: typeof attachmentTable.$inferSelect): AttachmentEntity => ({
    id: row.id,
    blobSha256: row.blobSha256,
    type: row.type,
    mimeType: row.mimeType,
    createdAt: row.createdAt,
  });

  return {
    insertWithBlob: ({ blob, attachment }) =>
      handle.transaction(() => {
        handle.db.insert(blobTable).values(blob).onConflictDoNothing().run();
        const rows = handle.db.insert(attachmentTable).values(attachment).returning().all();
        return toAttachment(rows[0]);
      }),

    insertAttachment: input => {
      const rows = handle.db.insert(attachmentTable).values(input).returning().all();
      return toAttachment(rows[0]);
    },

    findById: id => {
      const row = handle.db
        .select({
          id: attachmentTable.id,
          blobSha256: attachmentTable.blobSha256,
          type: attachmentTable.type,
          mimeType: attachmentTable.mimeType,
          createdAt: attachmentTable.createdAt,
          size: blobTable.size,
        })
        .from(attachmentTable)
        .innerJoin(blobTable, eq(attachmentTable.blobSha256, blobTable.sha256))
        .where(eq(attachmentTable.id, id))
        .get();
      return row ? ({ ...row } satisfies AttachmentRecord) : undefined;
    },

    deleteByIds: ids => {
      if (handle.sqlite.inTransaction) {
        // 如果其在事务里被调用，回滚时资料是无法回滚的。
        // 防止潜在问题，强制调用方把删除附件写到事务外以明确这不可回滚
        throw new Error('附件删除不能加入调用方的事务');
      }
      const uniqueIds = [...new Set(ids)];
      if (uniqueIds.length === 0) return [];

      return handle.transaction(() => {
        const rows = handle.db
          .select({ blobSha256: attachmentTable.blobSha256 })
          .from(attachmentTable)
          .where(inArray(attachmentTable.id, uniqueIds))
          .all();
        if (rows.length === 0) return [];

        handle.db.delete(attachmentTable).where(inArray(attachmentTable.id, uniqueIds)).run();

        const affected = [...new Set(rows.map(row => row.blobSha256))];
        const remaining = handle.db
          .select({ blobSha256: attachmentTable.blobSha256 })
          .from(attachmentTable)
          .where(inArray(attachmentTable.blobSha256, affected))
          .all();
        const referenced = new Set(remaining.map(row => row.blobSha256));
        const orphans = affected.filter(sha256 => !referenced.has(sha256));

        if (orphans.length > 0) {
          handle.db.delete(blobTable).where(inArray(blobTable.sha256, orphans)).run();
        }
        return orphans;
      });
    },
  };
}
