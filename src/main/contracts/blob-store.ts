/** 按内容哈希存取原始字节的文件存储端口。 */
export interface BlobStore {
  /**
   * 按 SHA-256 保存字节；同哈希文件已存在时保持原文件。
   *
   * @param sha256 十六进制小写 SHA-256
   * @throws 哈希格式无效或文件写入失败时抛出
   */
  write(sha256: string, bytes: Uint8Array): void;

  /**
   * 读取指定哈希的原始字节。
   *
   * @throws 哈希格式无效或文件不存在时抛出
   */
  read(sha256: string): Buffer;

  /** 删除指定哈希的文件；不存在的文件忽略，删除失败只记录日志。 */
  remove(sha256s: readonly string[]): void;
}
