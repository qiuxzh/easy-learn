import { describe, expect, it } from 'vitest';
import type { ResourceBrief } from '@main/service/library/library-service';
import { buildResourceBindingMessage } from '../context/resource-binding';

function fileBrief(overrides: Partial<ResourceBrief> = {}): ResourceBrief {
  return {
    id: 'file-1',
    name: '高等数学.pdf',
    kind: 'file',
    format: 'pdf',
    path: '教材/数学/高等数学.pdf',
    ...overrides,
  };
}

function folderBrief(overrides: Partial<ResourceBrief> = {}): ResourceBrief {
  return {
    id: 'folder-1',
    name: '笔记',
    kind: 'folder',
    format: null,
    path: '笔记',
    children: [
      { id: 'c1', name: '线性代数.md', format: 'md' },
      { id: 'c2', name: '概率论.md', format: 'md' },
      { id: 'c3', name: '微积分.txt', format: 'txt' },
      { id: 'c4', name: '离散数学.md', format: 'md' },
    ],
    moreChildren: 6,
    ...overrides,
  };
}

describe('资料绑定上下文', () => {
  it('正文带 id、格式、路径，并引导模型用工具读取', () => {
    const message = buildResourceBindingMessage([fileBrief()]);
    expect(message?.role).toBe('context');
    expect(message?.name).toBe('resource-binding');
    expect(message?.content).toContain('id=file-1');
    expect(message?.content).toContain('格式=pdf');
    expect(message?.content).toContain('路径=教材/数学/高等数学.pdf');
    expect(message?.content).toContain('回答时优先基于这些资料');
  });

  it('文件夹正文只列第一层的前几条，超出部分只给数量', () => {
    const content = buildResourceBindingMessage([folderBrief()])?.content ?? '';
    expect(content).toContain('目录「笔记」');
    expect(content).toContain('线性代数.md、概率论.md、微积分.txt');
    expect(content).not.toContain('离散数学.md');
    expect(content).toContain('共 10 项');
  });

  it('details 保留完整结构，供界面渲染', () => {
    const details = buildResourceBindingMessage([fileBrief(), folderBrief()])?.details;
    expect(details?.kind).toBe('resource_binding');
    expect(details?.resources).toHaveLength(2);
    expect(details?.resources[1].children).toHaveLength(4);
    expect(details?.resources[1].moreChildren).toBe(6);
  });

  it('没有资料时不产出消息', () => {
    expect(buildResourceBindingMessage([])).toBeUndefined();
  });
});
