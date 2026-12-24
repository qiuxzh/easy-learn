/** 附件引用的 blob 及其不可变元数据。 */
export interface BlobEntity {
  /** 文件字节的 SHA-256，十六进制小写。 */
  sha256: string;
  /** 文件字节数。 */
  size: number;
  /** 创建时间，Unix 毫秒。 */
  createdAt: number;
}

/** 附件登记：对外使用的标识、类型与所引用的 blob。 */
export interface AttachmentEntity {
  id: string;
  /** 指向 blob 的 SHA-256。 */
  blobSha256: string;
  /** 附件种类，由保存方提供。 */
  type: string;
  /** MIME 类型，由保存方提供。 */
  mimeType: string;
  /** 创建时间，Unix 毫秒。 */
  createdAt: number;
}

/** 一条附件及其 blob 的字节数。 */
export interface AttachmentRecord extends AttachmentEntity {
  size: number;
}

/** 不包含 blob 寻址信息的附件元数据。 */
export type AttachmentView = Omit<AttachmentRecord, 'blobSha256'>;

/** 一次读取得到的附件内容与元数据。 */
export interface AttachmentContent extends AttachmentView {
  bytes: Buffer;
}

/** 新增附件时提供的字段；时间和标识由仓储生成。 */
export type AttachmentInsert = Omit<AttachmentEntity, 'id' | 'createdAt'> &
  Partial<Pick<AttachmentEntity, 'id' | 'createdAt'>>;

/** 新增 blob 时提供的字段；创建时间省略时由仓储填入当前时间。 */
export type BlobInsert = Omit<BlobEntity, 'createdAt'> & Partial<Pick<BlobEntity, 'createdAt'>>;
