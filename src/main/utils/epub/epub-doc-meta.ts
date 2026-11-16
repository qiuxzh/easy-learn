import { EpubArchive } from './epub-parser';
import {
  DOC_META_SCHEMA_VERSION,
  EPUB_STRUCTURE_PARSER_VERSION,
  type EpubDocMeta,
} from '@shared/types/library';

/**
 * 导入时解析 EPUB 的结构元数据：原书目录树 + spine 阅读单元。
 *
 * 只使用资料库自己的 ZIP/XML 解析器，不再依赖 foliate / book-parser。
 *
 * @param filePath EPUB 的绝对路径
 * @returns 目录树与按 spine 顺序排列的阅读单元
 * @throws 文件读取失败、EPUB 损坏或没有可阅读 spine 时抛出
 */
export async function readEpubDocMeta(filePath: string): Promise<EpubDocMeta> {
  const archive = await EpubArchive.open(filePath);
  try {
    return {
      format: 'epub',
      schemaVersion: DOC_META_SCHEMA_VERSION,
      toc: archive.getToc(),
      sections: archive.getSections(),
      parserVersion: EPUB_STRUCTURE_PARSER_VERSION,
    };
  } finally {
    archive.dispose();
  }
}
