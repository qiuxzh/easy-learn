import fs from 'node:fs';
import { dialog } from 'electron';
import mime from 'mime-types';
import { IMAGE_EXTENSIONS } from '@shared/utils/file-util';
import { getDialogDefaultPath, rememberDialogDirectory } from './dialog-default-path';

/**
 * 弹文件框选多个资料文件。
 *
 * @returns 用户选择的绝对路径列表；取消选择时返回 null
 */
export async function pickLibraryFiles(): Promise<string[] | null> {
  const result = await dialog.showOpenDialog({
    title: '导入资料',
    defaultPath: getDialogDefaultPath('library'),
    properties: ['openFile', 'multiSelections'],
    filters: [
      { name: '资料', extensions: ['pdf', 'epub', 'md', 'txt'] },
      { name: 'PDF 文件', extensions: ['pdf'] },
      { name: 'EPUB 文件', extensions: ['epub'] },
      { name: 'Markdown 文件', extensions: ['md'] },
      { name: '文本文件', extensions: ['txt'] },
      { name: '所有文件', extensions: ['*'] },
    ],
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  rememberDialogDirectory('library', result.filePaths[0]);
  return result.filePaths;
}

/**
 * 弹文件框选多张图片，读成字节。
 *
 * @returns 每张图片的字节与声明的 MIME；取消选择时返回 null
 */
export async function pickImages(): Promise<{ bytes: Uint8Array; mimeType: string }[] | null> {
  const result = await dialog.showOpenDialog({
    title: '选择图片',
    defaultPath: getDialogDefaultPath('image'),
    properties: ['openFile', 'multiSelections'],
    filters: [
      { name: '图片', extensions: IMAGE_EXTENSIONS },
      { name: '所有文件', extensions: ['*'] },
    ],
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  rememberDialogDirectory('image', result.filePaths[0]);

  return result.filePaths.map(filePath => ({
    bytes: fs.readFileSync(filePath),
    mimeType: mime.lookup(filePath) || '',
  }));
}
