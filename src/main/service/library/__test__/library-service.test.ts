import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ResourceChunkDraft } from '@main/contracts/resource-ocr';
import type { TransactionRunner } from '@main/contracts/transaction';
import type { LibraryFileStore } from '../library-storage';
import { LibraryService, type LibraryServiceDeps } from '../library-service';
import {
  PDF_DOC_META,
  createEntities,
  createOcrRepo,
  createRepo,
  makeEpub,
} from './resource-fixtures';

/** 列表与打开资料的用例不碰分片，只补类型所需的空实现。 */
function createChunkDeps(): Pick<LibraryServiceDeps, 'chunkRepo' | 'pageRepo'> {
  return {
    chunkRepo: {
      statByResource: () => ({ chunkCount: 0, chunkedAt: null }),
      deleteForResource: () => undefined,
      listByResourceId: () => [],
      replaceForResource: () => 0,
    },
    pageRepo: {
      listPageNumbers: () => [],
      listPages: () => [],
      countPages: () => 0,
      latestUpdatedAt: () => null,
      deletePages: () => undefined,
      insertMany: () => undefined,
    },
  };
}

function createService(): LibraryService {
  const entities = createEntities();
  const docMeta = new Map<string, string>([['pdf1', PDF_DOC_META]]);
  const repo = createRepo(entities, docMeta);
  const storage = {
    importFile: () => {
      throw new Error('not used');
    },
    resolveBlob: () => null,
    removeBlobs: () => undefined,
  } as LibraryFileStore;
  const transaction: TransactionRunner = fn => fn();

  return new LibraryService({ resourceRepo: repo, storage, transaction, ...createChunkDeps() });
}

describe('LibraryService 资料列表', () => {
  it('浏览顶层：文件夹在前，带路径、子项数和已缓存的 PDF 页数', () => {
    const service = createService();
    const result = service.listResources({});

    expect(result.map(item => item.id)).toEqual(['f1', 'txt1', 'epub1']);

    const folder = result[0];
    expect(folder.kind).toBe('folder');
    expect(folder.path).toBe('线性代数');
    expect(folder.childrenCount).toBe(2);

    const pdf = service.listResources({ folderId: 'f1' }).find(item => item.id === 'pdf1');
    expect(pdf).toMatchObject({
      format: 'pdf',
      path: '线性代数/讲义.pdf',
      pageCount: 120,
      sectionCount: null,
    });
  });

  it('按名称搜索时限定在指定文件夹的子树内', () => {
    const service = createService();

    const all = service.listResources({ query: ['笔记'] });
    expect(all.map(item => item.id)).toEqual(['md1']);
    expect(all[0].path).toBe('线性代数/第一章/笔记.md');
    expect(all[0].starred).toBe(true);

    const scoped = service.listResources({ folderId: 'f2', query: ['笔记'] });
    expect(scoped.map(item => item.id)).toEqual(['md1']);

    const outside = service.listResources({ folderId: 'f1', query: ['说明'] });
    expect(outside).toEqual([]);
  });

  it('多个关键词取并集，同一关键词重复时结果不重复', () => {
    const service = createService();

    const either = service.listResources({ query: ['笔记', '说明'] });
    expect(either.map(item => item.id).sort()).toEqual(['md1', 'txt1']);

    const repeated = service.listResources({ query: ['笔记', '笔记'] });
    expect(repeated.map(item => item.id)).toEqual(['md1']);
  });

  it('指定 format 时只返回文件，不返回文件夹', () => {
    const service = createService();
    const result = service.listResources({ folderId: 'f1', format: 'pdf' });

    expect(result.map(item => item.id)).toEqual(['pdf1']);
    expect(result.every(item => item.kind === 'file')).toBe(true);
  });

  it('递归按深度优先展开，返回全部匹配', () => {
    const service = createService();
    const result = service.listResources({ recursive: true });

    expect(result.map(item => item.id)).toEqual(['f1', 'f2', 'md1', 'pdf1', 'txt1', 'epub1']);
  });

  it('folderId 指向文件或不存在时抛出', () => {
    const service = createService();

    expect(() => service.listResources({ folderId: 'md1' })).toThrow('该 id 不是文件夹');
    expect(() => service.listResources({ folderId: 'missing' })).toThrow('文件夹不存在');
  });
});

describe('LibraryService 打开资料', () => {
  it('EPUB 缺少结构数据时在打开阶段补齐并回写', async () => {
    const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'library-service-epub-'));
    const filePath = path.join(rootDir, 'epub-1.epub');
    fs.writeFileSync(filePath, await makeEpub());

    try {
      const docMeta = new Map<string, string>();
      const repo = createRepo(createEntities(), docMeta);
      const storage = {
        importFile: () => {
          throw new Error('not used');
        },
        resolveBlob: () => filePath,
        removeBlobs: () => undefined,
      } as LibraryFileStore;
      const transaction: TransactionRunner = fn => fn();
      const service = new LibraryService({
        resourceRepo: repo,
        storage,
        transaction,
        ...createChunkDeps(),
      });

      const detail = await service.getResource('epub1');
      if (detail.docMeta?.format !== 'epub') throw new Error('缺少 EPUB 结构数据');

      expect(detail.docMeta.toc?.map(item => item.title)).toEqual(['第一章 起点', '第二章 继续']);
      expect(docMeta.has('epub1')).toBe(true);
    } finally {
      fs.rmSync(rootDir, { recursive: true, force: true });
    }
  });
});

describe('LibraryService 正文分片', () => {
  it('EPUB 按 spine 切分，定位串落到字符级', async () => {
    const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'library-service-chunk-'));
    const filePath = path.join(rootDir, 'epub-1.epub');
    fs.writeFileSync(filePath, await makeEpub());

    try {
      const drafts: ResourceChunkDraft[] = [];
      const invalidated: string[] = [];
      const service = new LibraryService({
        resourceRepo: createRepo(createEntities(), new Map()),
        storage: {
          importFile: () => {
            throw new Error('not used');
          },
          resolveBlob: () => filePath,
          removeBlobs: () => undefined,
        } as LibraryFileStore,
        transaction: fn => fn(),
        chunkRepo: {
          statByResource: () => ({
            chunkCount: drafts.length,
            chunkedAt: drafts.length > 0 ? 7 : null,
          }),
          deleteForResource: () => {
            drafts.length = 0;
          },
          listByResourceId: () => [],
          replaceForResource: (_resourceId, next) => {
            drafts.length = 0;
            drafts.push(...next);
            return next.length;
          },
        },
        pageRepo: createOcrRepo(),
        onChunksReplaced: id => invalidated.push(id),
      });

      const state = await service.chunkResource('epub1');

      expect(state).toEqual({ chunkCount: 2, chunkedAt: 7, stale: false });
      expect(invalidated).toEqual(['epub1']);
      expect(drafts[0].text).toContain('第一章');
      expect(drafts[0].locator).toMatch(/^epubtxt:0:\d+(\.\d+)*@\d+$/);
    } finally {
      fs.rmSync(rootDir, { recursive: true, force: true });
    }
  });

  it('识别页比分片新时标记为过期', () => {
    const service = new LibraryService({
      resourceRepo: createRepo(createEntities(), new Map()),
      storage: {
        importFile: () => {
          throw new Error('not used');
        },
        resolveBlob: () => null,
        removeBlobs: () => undefined,
      } as LibraryFileStore,
      transaction: fn => fn(),
      chunkRepo: {
        statByResource: () => ({ chunkCount: 2, chunkedAt: 7 }),
        deleteForResource: () => undefined,
        listByResourceId: () => [],
        replaceForResource: () => 0,
      },
      pageRepo: { ...createOcrRepo(), latestUpdatedAt: () => 8 },
    });

    expect(service.getChunkState('epub1')).toEqual({
      chunkCount: 2,
      chunkedAt: 7,
      stale: true,
    });
  });

  it('扫描件的识别页被清空后分片算过期，有文本层的不算', () => {
    const createScannedService = (hasTextLayer: boolean): LibraryService =>
      new LibraryService({
        resourceRepo: createRepo(
          createEntities(),
          new Map([
            [
              'pdf1',
              JSON.stringify({
                format: 'pdf',
                schemaVersion: 1,
                pageCount: 120,
                hasTextLayer,
                toc: null,
                pageLabels: null,
              }),
            ],
          ])
        ),
        storage: {
          importFile: () => {
            throw new Error('not used');
          },
          resolveBlob: () => null,
          removeBlobs: () => undefined,
        } as LibraryFileStore,
        transaction: fn => fn(),
        chunkRepo: {
          statByResource: () => ({ chunkCount: 2, chunkedAt: 7 }),
          deleteForResource: () => undefined,
          listByResourceId: () => [],
          replaceForResource: () => 0,
        },
        pageRepo: { ...createOcrRepo(), latestUpdatedAt: () => null },
      });

    expect(createScannedService(false).getChunkState('pdf1')).toEqual({
      chunkCount: 2,
      chunkedAt: 7,
      stale: true,
    });
    expect(createScannedService(true).getChunkState('pdf1')).toEqual({
      chunkCount: 2,
      chunkedAt: 7,
      stale: false,
    });
  });

  it('Markdown 不在分片范围内', async () => {
    const service = createService();

    await expect(service.chunkResource('md1')).rejects.toThrow('该格式暂不支持正文分片');
  });
});
