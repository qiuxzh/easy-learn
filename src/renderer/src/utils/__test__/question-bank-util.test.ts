import { describe, expect, it } from 'vitest';
import type { QuestionDto } from '@shared/api/question-bank-api';
import {
  EMPTY_QUESTION_FILTERS,
  buildTagTree,
  displayStem,
  filterQuestions,
  parseTagInput,
  previewText,
  sourceName,
} from '../question-bank-util';

const base = {
  setId: 'set-1',
  explanation: '解析',
  difficulty: null,
  starred: false,
  tags: [],
  sources: [],
  createdAt: 1,
  updatedAt: 1,
} satisfies Omit<QuestionDto, 'id' | 'type' | 'stem' | 'payload'>;

function choice(id: string, overrides: Partial<QuestionDto> = {}): QuestionDto {
  return {
    ...base,
    id,
    type: 'single_choice',
    stem: '默认题干',
    payload: {
      options: [
        { key: 'A', text: '选项甲', correct: true },
        { key: 'B', text: '选项乙', correct: false },
      ],
    },
    ...overrides,
  } as QuestionDto;
}

describe('题库展示工具', () => {
  it('标签树按名称前缀生成父节点，父节点数量按题目去重而不是子节点数量相加', () => {
    const questions = [
      choice('q1', { tags: ['模型评估::过拟合', '模型评估::泛化能力'] }),
      choice('q2', { tags: ['模型评估', '模型评估::过拟合::验证'] }),
    ];

    const tree = buildTagTree(questions);
    expect(tree).toHaveLength(1);
    expect(tree[0]).toMatchObject({ name: '模型评估', label: '模型评估', count: 2 });
    const overfit = tree[0].children.find(node => node.name === '模型评估::过拟合');
    expect(overfit).toMatchObject({ label: '过拟合', count: 2 });
    expect(overfit?.children[0]).toMatchObject({
      name: '模型评估::过拟合::验证',
      label: '验证',
      count: 1,
    });
  });

  it('标签筛选命中父级和后代，但不命中同前缀的其它名字', () => {
    const questions = [
      choice('q1', { tags: ['模型评估::过拟合'] }),
      choice('q2', { tags: ['模型评估::泛化能力'] }),
      choice('q3', { tags: ['模型评估方法'] }),
    ];

    expect(
      filterQuestions(questions, { ...EMPTY_QUESTION_FILTERS, tag: '模型评估' }).map(q => q.id)
    ).toEqual(['q1', 'q2']);
    expect(
      filterQuestions(questions, { ...EMPTY_QUESTION_FILTERS, tag: '模型评估::过拟合' }).map(
        q => q.id
      )
    ).toEqual(['q1']);
  });

  it('搜索覆盖题干、选项、解析、标签和来源文本，并叠加题型、难度和星标条件', () => {
    const questions = [
      choice('q1', { stem: '支持向量机', difficulty: 'hard', starred: true }),
      choice('q2', { stem: '决策树', tags: ['树模型'], explanation: '信息增益' }),
    ];

    expect(
      filterQuestions(questions, { ...EMPTY_QUESTION_FILTERS, search: '选项甲' }).map(q => q.id)
    ).toEqual(['q1', 'q2']);
    expect(
      filterQuestions(questions, { ...EMPTY_QUESTION_FILTERS, search: '信息增益' }).map(q => q.id)
    ).toEqual(['q2']);
    expect(
      filterQuestions(questions, { ...EMPTY_QUESTION_FILTERS, difficulty: 'hard' }).map(q => q.id)
    ).toEqual(['q1']);
    expect(
      filterQuestions(questions, { ...EMPTY_QUESTION_FILTERS, starredOnly: true }).map(q => q.id)
    ).toEqual(['q1']);
    expect(
      filterQuestions(questions, { ...EMPTY_QUESTION_FILTERS, type: 'true_false' })
    ).toEqual([]);
  });

  it('填空题占位符显示为横线，卡片预览去掉常见 Markdown 标记', () => {
    const fill: QuestionDto = {
      ...base,
      id: 'q1',
      type: 'fill_blank',
      stem: '偏差通常{{1}}，方差通常{{2}}。',
      payload: { blanks: ['降低', '升高'] },
    };

    expect(displayStem(fill)).toBe('偏差通常＿＿＿＿，方差通常＿＿＿＿。');
    expect(displayStem(choice('q2', { stem: '**加粗** 文本' }))).toBe('**加粗** 文本');
    expect(previewText('## 标题\n\n**加粗** 文本 `代码`\n\n```js\nconst x = 1\n```')).toBe(
      '标题 加粗 文本 代码 [代码]'
    );
  });

  it('标签输入按中英文逗号拆分为完整路径，来源失效有回退文案', () => {
    expect(parseTagInput(' 模型评估::过拟合， 模型基础::正则化, ')).toEqual([
      '模型评估::过拟合',
      '模型基础::正则化',
    ]);
    expect(sourceName('res-1', { 'res-1': '机器学习.pdf' })).toBe('机器学习.pdf');
    expect(sourceName('missing', {})).toBe('来源资料');
  });
});
