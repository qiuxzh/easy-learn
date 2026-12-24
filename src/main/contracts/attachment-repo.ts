import type {
  AttachmentEntity,
  AttachmentInsert,
  AttachmentRecord,
  BlobInsert,
} from './attachment';

/**
 * 附件与 blob 的持久化入口。
 *
 * 两个表的写入与引用回收在仓储自己的事务里完成；文件的写入和删除由附件服务调用存储完成。
 */
export interface AttachmentRepo {
  /** 保证 blob 存在并登记一条新附件，二者在同一事务中写入。 */
  insertWithBlob(input: { blob: BlobInsert; attachment: AttachmentInsert }): AttachmentEntity;
  /** 新增一条引用已有 blob 的附件。 */
  insertAttachment(input: AttachmentInsert): AttachmentEntity;
  /** 查询附件及其 blob 元数据。 */
  findById(id: string): AttachmentRecord | undefined;
  /**
   * 删除若干附件，并在同一事务中删除失去全部引用的 blob 记录。
   *
   * @returns 需要从文件存储删除的 blob 哈希，每个哈希至多出现一次
   * @throws 调用方已处于数据库事务中时抛出，避免文件在事务提交前被回收
   */
  deleteByIds(ids: readonly string[]): string[];
}
