import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { log } from '@main/logging';
import type { Paths } from '@main/paths';
import type { BlobStore } from '@main/contracts/blob-store';

const SHA256_PATTERN = /^[0-9a-f]{64}$/;

/**
 * 创建按内容哈希保存原始字节的存储。
 *
 * 文件先写入同目录的临时文件再原子改名，读取方不会看到未写完的文件。
 * 数据库记录决定哪些哈希有效，这里只负责按哈希读写。
 */
export function createBlobStore(paths: Paths): BlobStore {
  const blobsDir = path.join(paths.attachmentDir, 'blob');
  const resolve = (sha256: string): string => {
    if (!SHA256_PATTERN.test(sha256)) throw new Error(`无效的 blob 哈希: ${sha256}`);
    return path.join(blobsDir, sha256.slice(0, 2), sha256);
  };

  return {
    write: (sha256, bytes) => {
      const target = resolve(sha256);
      if (fs.existsSync(target)) return;

      fs.mkdirSync(path.dirname(target), { recursive: true });
      const temporary = path.join(path.dirname(target), `.${sha256}.${randomUUID()}.tmp`);
      try {
        fs.writeFileSync(temporary, bytes, { flag: 'wx' });
        fs.renameSync(temporary, target);
      } catch (error) {
        fs.rmSync(temporary, { force: true });
        if (!fs.existsSync(target)) throw error;
      }
    },

    read: sha256 => fs.readFileSync(resolve(sha256)),

    remove: sha256s => {
      for (const sha256 of new Set(sha256s)) {
        try {
          const target = resolve(sha256);
          fs.rmSync(target, { force: true });
        } catch (error) {
          log.error(`[BlobStore] blob 文件删除失败: ${sha256}`, error);
        }
      }
    },
  };
}
