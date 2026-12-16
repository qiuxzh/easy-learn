import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runArchitectureSpec } from '../change-naming.check';

const roots: string[] = [];

function makeFixture(files: Record<string, string>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'change-naming-'));
  roots.push(root);
  for (const [file, content] of Object.entries(files)) {
    const full = path.join(root, file);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
  }
  return root;
}

afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

describe('变更文档命名门禁', () => {
  it('接受进行中和归档文档的日期文件名', () => {
    const root = makeFixture({
      'docs/changes/2026-12-16-open-change.md': '# 变更',
      'docs/changes/archive/2026-12-16-done-change.md': '# 变更',
      'docs/changes/.gitkeep': '',
      'docs/changes/archive/.gitkeep': '',
    });

    const result = runArchitectureSpec({ root });

    expect(result.errors).toEqual([]);
    expect(result.summary).toContain('2 个变更文档');
  });

  it('拒绝没有日期前缀的文件', () => {
    const root = makeFixture({
      'docs/changes/change.md': '# 变更',
      'docs/changes/archive/2026-12-16-change.txt': 'note',
    });

    const result = runArchitectureSpec({ root });

    expect(result.errors).toHaveLength(2);
    expect(result.errors.every(error => error.includes('YYYY-MM-DD'))).toBe(true);
  });

  it('拒绝不存在的公历日期', () => {
    const root = makeFixture({
      'docs/changes/archive/2026-02-30-change.md': '# 变更',
    });

    const result = runArchitectureSpec({ root });

    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toContain('不是有效日期');
  });

  it('拒绝缺少主题的文件名', () => {
    const root = makeFixture({
      'docs/changes/2026-12-16-.md': '# 变更',
    });

    const result = runArchitectureSpec({ root });

    expect(result.errors).toHaveLength(1);
  });

  it('忽略隐藏文件', () => {
    const root = makeFixture({
      'docs/changes/.gitkeep': '',
      'docs/changes/archive/.keep': '',
    });

    expect(runArchitectureSpec({ root }).errors).toEqual([]);
  });
});
