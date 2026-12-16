/**
 * 变更文档的文件名门禁：`docs/changes` 和 `docs/changes/archive` 下的变更文档必须以有效日期开头。
 *
 * 只检查文件名，不检查文档内容；隐藏文件（例如目录占位用的 .gitkeep）跳过。
 */
import fs from 'node:fs';
import path from 'node:path';

export interface ChangeNamingSpecOptions {
  /** 仓库根；测试用 fixture 注入。 */
  root?: string;
}

export interface ChangeNamingSpecResult {
  title: string;
  /** 为空表示通过。 */
  errors: string[];
  /** 通过时展示的检查数量。 */
  summary: string;
}

const CHANGE_DIRECTORIES = ['docs/changes', 'docs/changes/archive'];
const CHANGE_NAME = /^(\d{4})-(\d{2})-(\d{2})-(.+)\.md$/;

/** 判断 YYYY-MM-DD 是否为真实存在的公历日期。 */
function isValidDate(year: number, month: number, day: number): boolean {
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

/** 返回某个变更目录下的非隐藏文件；archive 目录本身不算文件。 */
function listVisibleFiles(root: string, relativeDir: string): string[] {
  const absoluteDir = path.join(root, relativeDir);
  if (!fs.existsSync(absoluteDir)) return [];
  return fs
    .readdirSync(absoluteDir, { withFileTypes: true })
    .filter(entry => entry.isFile() && !entry.name.startsWith('.'))
    .map(entry => path.join(absoluteDir, entry.name));
}

/**
 * 执行变更文档命名门禁。
 *
 * @param options 仓库根；省略时使用当前工作目录
 * @returns 错误列表与通过时的检查摘要
 */
export function runArchitectureSpec(options: ChangeNamingSpecOptions = {}): ChangeNamingSpecResult {
  const root = options.root ?? process.cwd();
  const errors: string[] = [];
  let checked = 0;

  for (const relativeDir of CHANGE_DIRECTORIES) {
    for (const file of listVisibleFiles(root, relativeDir)) {
      checked += 1;
      const relative = path.relative(root, file).replace(/\\/g, '/');
      const match = CHANGE_NAME.exec(path.basename(file));
      if (!match) {
        errors.push(`${relative} 必须以 YYYY-MM-DD-<主题>.md 命名`);
        continue;
      }
      const [, year, month, day, topic] = match;
      if (!isValidDate(Number(year), Number(month), Number(day))) {
        errors.push(`${relative} 的日期不是有效日期`);
      }
      if (topic.trim().length === 0) {
        errors.push(`${relative} 缺少主题`);
      }
    }
  }

  return {
    title: '变更文档命名门禁',
    errors,
    summary: `${CHANGE_DIRECTORIES.length} 个目录、${checked} 个变更文档`,
  };
}
