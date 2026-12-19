import path from 'node:path';

/** 各类文件选择框上次选中的目录，仅保留在进程内。 */
const lastDirs = new Map<string, string>();

/**
 * 取某个文件选择框上次使用的目录，供 `defaultPath` 传入。
 *
 * @param key 选择器种类
 * @returns 上次选中的目录；从未成功选择过时为 undefined
 */
export function getDialogDefaultPath(key: string): string | undefined {
  return lastDirs.get(key);
}

/**
 * 记住某个文件选择框最后一次选中文件所在的目录。
 *
 * @param key 选择器种类
 * @param filePath 用户选中的文件路径
 */
export function rememberDialogDirectory(key: string, filePath: string): void {
  lastDirs.set(key, path.dirname(filePath));
}
