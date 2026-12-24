import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { DbHandle } from '@main/infra/db/connection';
import { openDatabase } from '@main/infra/db/connection';
import type { Paths } from '@main/paths';
import { createBlobStore } from '@main/infra/blob-store';
import { createAttachmentRepo } from '@main/infra/repo/create-attachment-repo';
import type { AttachmentRepo } from '@main/contracts/attachment-repo';
import { AttachmentService } from '../service/attachment/attachment-service';
import { ImageAttachmentAdapter } from '../service/image-attachment-adapter';

let rootDir: string;
let paths: Paths;
let handle: DbHandle;
let repo: AttachmentRepo;
let service: AttachmentService;

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function blobFiles(directory: string): string[] {
  if (!fs.existsSync(directory)) return [];
  return fs
    .readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => path.join(entry.parentPath, entry.name));
}

function count(table: 'blob' | 'attachment'): number {
  return (
    handle.sqlite.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as { count: number }
  ).count;
}

beforeEach(() => {
  rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'learn-attachment-service-test-'));
  paths = {
    dataDir: rootDir,
    attachmentDir: path.join(rootDir, 'attachment'),
    libraryDir: path.join(rootDir, 'library'),
    taskWorkDir: path.join(rootDir, 'task-work'),
    databasePath: path.join(rootDir, 'test.db'),
  };
  handle = openDatabase(':memory:', { withVector: false });
  repo = createAttachmentRepo(handle);
  service = new AttachmentService({
    attachmentRepo: repo,
    blobStore: createBlobStore(paths),
  });
});

afterEach(() => {
  handle.sqlite.close();
  fs.rmSync(rootDir, { recursive: true, force: true });
});

describe('AttachmentService', () => {
  it('相同字节每次登记新附件，但只保存一份 blob 和文件', () => {
    const bytes = Buffer.from('same image bytes');
    const digest = sha256(bytes);

    const first = service.store(bytes, 'image', 'image/png');
    const second = service.store(bytes, 'image', 'image/png');

    expect(first).not.toBe(second);
    expect(repo.findById(first)?.blobSha256).toBe(digest);
    expect(repo.findById(second)?.blobSha256).toBe(digest);
    expect(count('blob')).toBe(1);
    expect(count('attachment')).toBe(2);
    expect(blobFiles(path.join(paths.attachmentDir, 'blob'))).toHaveLength(1);

    const content = service.read(first);
    expect(content?.bytes.equals(bytes)).toBe(true);
    expect(content?.type).toBe('image');
    expect(content?.mimeType).toBe('image/png');
    expect(content?.size).toBe(bytes.byteLength);
    expect(service.getAttachment(first)).not.toHaveProperty('blobSha256');
    expect(service.getAttachment(first)).not.toHaveProperty('path');
  });

  it('相同字节按每次登记保留各自的类型与 MIME', () => {
    const bytes = Buffer.from('typed content');
    const imageId = service.store(bytes, 'image', 'image/png');
    const fileId = service.store(bytes, 'file', 'application/octet-stream');

    expect(imageId).not.toBe(fileId);
    expect(service.read(imageId)).toMatchObject({ type: 'image', mimeType: 'image/png' });
    expect(service.read(fileId)).toMatchObject({
      type: 'file',
      mimeType: 'application/octet-stream',
    });
    expect(count('blob')).toBe(1);
    expect(count('attachment')).toBe(2);
  });

  it('删除一个附件保留共享 blob，删除最后一个引用才删除文件和 blob 记录', async () => {
    const bytes = Buffer.from('shared bytes');
    const first = service.store(bytes, 'image', 'image/png');
    const second = service.store(bytes, 'image', 'image/png');
    const blobDirectory = path.join(paths.attachmentDir, 'blob');

    await service.deleteAttachments([first]);
    expect(service.read(first)).toBeUndefined();
    expect(service.read(second)?.bytes.equals(bytes)).toBe(true);
    expect(count('blob')).toBe(1);
    expect(blobFiles(blobDirectory)).toHaveLength(1);

    await service.deleteAttachments([second]);
    expect(service.read(second)).toBeUndefined();
    expect(count('blob')).toBe(0);
    expect(blobFiles(blobDirectory)).toHaveLength(0);
  });

  it('一次删除重复 ID 不会提前回收仍有引用的 blob', async () => {
    const bytes = Buffer.from('three references');
    const first = service.store(bytes, 'image', 'image/png');
    const second = service.store(bytes, 'image', 'image/png');
    const third = service.store(bytes, 'image', 'image/png');

    await service.deleteAttachments([first, first]);
    expect(service.read(second)).toBeDefined();
    expect(count('blob')).toBe(1);

    await service.deleteAttachments([second, third]);
    expect(count('attachment')).toBe(0);
    expect(count('blob')).toBe(0);
  });

  it('缺失附件的读取和删除均为空操作', async () => {
    expect(service.read('missing')).toBeUndefined();
    expect(service.getAttachment('missing')).toBeUndefined();
    expect(service.duplicateAttachment('missing')).toBeUndefined();
    await expect(service.deleteAttachments(['missing'])).resolves.toBeUndefined();
    expect(service.getAttachment('')).toBeUndefined();
    expect(service.read('')).toBeUndefined();
  });

  it('复制登记复用原 blob，任一登记删除不影响另一条', async () => {
    const bytes = Buffer.from('copy by reference');
    const source = service.store(bytes, 'image', 'image/png');
    const copy = service.duplicateAttachment(source);

    expect(copy).toBeDefined();
    expect(copy).not.toBe(source);
    expect(count('blob')).toBe(1);
    expect(count('attachment')).toBe(2);
    expect(service.read(copy as string)?.bytes.equals(bytes)).toBe(true);
    expect(service.read(copy as string)).toMatchObject({ type: 'image', mimeType: 'image/png' });

    await service.deleteAttachments([source]);
    expect(service.read(copy as string)?.bytes.equals(bytes)).toBe(true);
    expect(count('blob')).toBe(1);
  });

  it('拒绝空的附件类型或 MIME，且不留下记录或文件', () => {
    expect(() => service.store(Buffer.from('x'), ' ', 'image/png')).toThrow('附件类型不能为空');
    expect(() => service.store(Buffer.from('x'), 'image', '')).toThrow('MIME 类型不能为空');
    expect(count('blob')).toBe(0);
    expect(count('attachment')).toBe(0);
  });

  it('外部事务中拒绝删除附件，记录和文件保持可读', () => {
    const bytes = Buffer.from('transaction guarded');
    const id = service.store(bytes, 'image', 'image/png');

    expect(() => handle.transaction(() => repo.deleteByIds([id]))).toThrow(
      '附件删除不能加入调用方的事务'
    );
    expect(service.read(id)?.bytes.equals(bytes)).toBe(true);
    expect(count('blob')).toBe(1);
    expect(count('attachment')).toBe(1);
    expect(blobFiles(path.join(paths.attachmentDir, 'blob'))).toHaveLength(1);
  });

  it('连续存入相同内容只产生一个 blob 和一份文件', async () => {
    const bytes = Buffer.from('parallel stores');
    const ids = await Promise.all(
      Array.from({ length: 12 }, async () => service.store(bytes, 'image', 'image/png'))
    );

    expect(new Set(ids).size).toBe(ids.length);
    expect(count('blob')).toBe(1);
    expect(count('attachment')).toBe(ids.length);
    expect(blobFiles(path.join(paths.attachmentDir, 'blob'))).toHaveLength(1);
  });
});

describe('ImageAttachmentAdapter', () => {
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64'
  );

  function noisyBmp(width: number, height: number): Buffer {
    const rowSize = (width * 3 + 3) & ~3;
    const bytes = Buffer.alloc(54 + rowSize * height);
    bytes.write('BM', 0, 'ascii');
    bytes.writeUInt32LE(bytes.length, 2);
    bytes.writeUInt32LE(54, 10);
    bytes.writeUInt32LE(40, 14);
    bytes.writeInt32LE(width, 18);
    bytes.writeInt32LE(height, 22);
    bytes.writeUInt16LE(1, 26);
    bytes.writeUInt16LE(24, 28);
    let state = 0x9e3779b9;
    for (let offset = 54; offset < bytes.length; offset += 1) {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      bytes[offset] = state & 0xff;
    }
    return bytes;
  }

  it('原样登记与再次登记共享 blob，读取结果保持原字节和图片类型', async () => {
    const images = new ImageAttachmentAdapter(service);
    const stored = await images.storeImageOriginal(png);
    const copy = await images.copyAttachment(stored.attachmentId);

    expect(stored).toEqual({ type: 'image', attachmentId: expect.any(String) });
    expect(copy.attachmentId).not.toBe(stored.attachmentId);
    expect(count('blob')).toBe(1);
    expect(count('attachment')).toBe(2);
    expect(service.read(stored.attachmentId)).toMatchObject({
      type: 'image',
      mimeType: 'image/png',
      size: png.byteLength,
    });
    expect(service.read(stored.attachmentId)?.bytes.equals(png)).toBe(true);
    expect(service.read(copy.attachmentId)?.bytes.equals(png)).toBe(true);
    expect(images.readImageBase64(stored.attachmentId)).toEqual({
      data: png.toString('base64'),
      mimeType: 'image/png',
    });
  });

  it('图片类型以文件头为准，并拒绝非图片附件的图片读取', async () => {
    const images = new ImageAttachmentAdapter(service);
    const stored = await images.storeImageOriginal(png);
    expect(service.getAttachment(stored.attachmentId)?.mimeType).toBe('image/png');

    const fileId = service.store(Buffer.from('plain text'), 'file', 'text/plain');
    await expect(images.copyAttachment(fileId)).rejects.toThrow('附件不是图片');
    expect(() => images.readImageBase64(fileId)).toThrow('附件不是图片');
    expect(service.read(fileId)?.bytes.toString()).toBe('plain text');
  });

  it('超大图片为模型读取重新编码，新结果复用编码后的 blob', async () => {
    const images = new ImageAttachmentAdapter(service);
    const original = noisyBmp(1200, 1200);
    const source = await images.storeImageOriginal(original);

    const first = await images.copyAttachment(source.attachmentId);
    const second = await images.copyAttachment(source.attachmentId);
    const content = service.read(first.attachmentId);

    expect(content?.type).toBe('image');
    expect(content?.bytes.equals(original)).toBe(false);
    expect(Math.ceil((content?.bytes.length ?? 0) / 3) * 4).toBeLessThanOrEqual(4.5 * 1024 * 1024);
    expect(second.attachmentId).not.toBe(first.attachmentId);
    expect(service.read(second.attachmentId)?.bytes.equals(content?.bytes ?? Buffer.alloc(0))).toBe(
      true
    );
    expect(count('blob')).toBe(2);
    expect(count('attachment')).toBe(3);
  });
});
