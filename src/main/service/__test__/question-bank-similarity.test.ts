import { describe, expect, it } from 'vitest';
import {
  TAG_SIMILAR_LIMIT,
  calculateTagSimilarity,
  type TagSimilarityQuestion,
} from '../question-bank/utils/question-bank-similarity';

describe('calculateTagSimilarity 标签相似度', () => {
  it('按前缀节点权重和加权 Jaccard 计算，并跳过零分候选', () => {
    const questions: TagSimilarityQuestion[] = [
      { id: 'A', tags: ['模型评估::过拟合'] },
      { id: 'B', tags: ['模型评估::过拟合'] },
      { id: 'C', tags: ['模型评估::正则化'] },
      { id: 'D', tags: ['数据采集::抽样'] },
    ];

    const candidates = calculateTagSimilarity('A', questions);

    expect(candidates).toHaveLength(2);
    expect(candidates[0].questionId).toBe('B');
    expect(candidates[0].score).toBeCloseTo(1, 10);
    expect(candidates[1].questionId).toBe('C');
    expect(candidates[1].score).toBeCloseTo(0.2383, 3);
    expect(candidates.some(candidate => candidate.questionId === 'D')).toBe(false);
  });

  it('重复标签只保留一次前缀节点，共同前缀也参与相似度', () => {
    const questions: TagSimilarityQuestion[] = [
      { id: 'leaf', tags: ['模型评估::过拟合', '模型评估', '模型评估::过拟合'] },
      { id: 'same', tags: ['模型评估', '模型评估::过拟合'] },
      { id: 'parent', tags: ['模型评估'] },
    ];

    const candidates = calculateTagSimilarity('leaf', questions);

    expect(candidates.find(candidate => candidate.questionId === 'same')?.score).toBeCloseTo(1, 10);
    expect(candidates.find(candidate => candidate.questionId === 'parent')?.score).toBeCloseTo(
      0.4307,
      3
    );
  });

  it('候选按分数降序、同分按题目顺序排列', () => {
    const questions: TagSimilarityQuestion[] = [
      { id: 'current', tags: ['基础'] },
      { id: 'first', tags: ['基础'] },
      { id: 'second', tags: ['基础'] },
      { id: 'other', tags: ['另一个'] },
      { id: 'third', tags: ['基础'] },
    ];

    expect(
      calculateTagSimilarity('current', questions).map(candidate => candidate.questionId)
    ).toEqual(['first', 'second', 'third']);
  });

  it('最多返回 20 个标签候选，已手动标记的题不在计算层被排除', () => {
    const questions: TagSimilarityQuestion[] = [
      { id: 'current', tags: ['基础'] },
      ...Array.from({ length: 25 }, (_, index) => ({
        id: `question-${index + 1}`,
        tags: ['基础'],
      })),
    ];

    const candidates = calculateTagSimilarity('current', questions);

    expect(candidates).toHaveLength(TAG_SIMILAR_LIMIT);
    expect(candidates[0].questionId).toBe('question-1');
    expect(candidates[19].questionId).toBe('question-20');
    expect(candidates.some(candidate => candidate.questionId === 'question-21')).toBe(false);
  });

  it('无标签或没有正分候选时返回空列表', () => {
    const untagged: TagSimilarityQuestion[] = [
      { id: 'current', tags: [] },
      { id: 'other', tags: ['基础'] },
    ];
    const unrelated: TagSimilarityQuestion[] = [
      { id: 'current', tags: ['模型评估'] },
      { id: 'other', tags: ['数据采集'] },
    ];

    expect(calculateTagSimilarity('current', untagged)).toEqual([]);
    expect(calculateTagSimilarity('current', unrelated)).toEqual([]);
    expect(calculateTagSimilarity('missing', unrelated)).toEqual([]);
  });
});
