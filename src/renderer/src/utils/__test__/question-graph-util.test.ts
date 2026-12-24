import { describe, expect, it } from 'vitest';
import type { QuestionGraphEdgeDto, QuestionGraphNodeDto } from '@shared/api/question-bank-api';
import {
  QUESTION_GRAPH_LABEL_COLLISION_HEIGHT,
  QUESTION_GRAPH_NODE_HEIGHT,
  QUESTION_GRAPH_NODE_WIDTH,
  layoutQuestionGraph,
  placeQuestionGraphLabels,
  questionGraphEdgeId,
  questionGraphEdgeLabelText,
  questionGraphEdgeWidth,
  questionGraphLabelWidth,
} from '../question-graph-util';

function node(id: string): QuestionGraphNodeDto {
  return {
    id,
    stem: `题目 ${id}`,
    type: 'single_choice',
    difficulty: null,
    tags: [],
    starred: false,
  };
}

describe('题目图谱布局工具', () => {
  it('为全部题目生成坐标，孤立题目也保留', () => {
    const nodes = [node('q1'), node('q2'), node('isolated')];
    const edges: QuestionGraphEdgeDto[] = [
      { sourceId: 'q1', targetId: 'q2', reason: '相关', similarityScore: 6 },
    ];

    const positioned = layoutQuestionGraph(nodes, edges);

    expect(positioned.map(item => item.id)).toEqual(['q1', 'q2', 'isolated']);
    for (const item of positioned) {
      expect(Number.isFinite(item.position.x)).toBe(true);
      expect(Number.isFinite(item.position.y)).toBe(true);
    }
    expect(positioned[0].position).not.toEqual(positioned[1].position);
  });

  it('边宽随手动相似度提高，并限制在 1 到 10 分对应的范围内', () => {
    expect(questionGraphEdgeWidth(1)).toBeCloseTo(2, 10);
    expect(questionGraphEdgeWidth(10)).toBeCloseTo(8, 10);
    expect(questionGraphEdgeWidth(8)).toBeGreaterThan(questionGraphEdgeWidth(4));
    expect(questionGraphEdgeWidth(-10)).toBeCloseTo(2, 10);
    expect(questionGraphEdgeWidth(100)).toBeCloseTo(8, 10);
  });

  it('关系标签避开全部节点卡片和其他关系标签，且只为选中题目的边生成', () => {
    const nodes = [
      { id: 'selected', x: 0, y: 0 },
      { id: 'mid', x: 180, y: 0 },
      { id: 'a', x: 430, y: 0 },
      { id: 'b', x: 420, y: 100 },
      { id: 'c', x: 420, y: -100 },
    ];
    const edges: QuestionGraphEdgeDto[] = [
      { sourceId: 'selected', targetId: 'a', reason: '同一章节', similarityScore: 8 },
      { sourceId: 'selected', targetId: 'b', reason: '相关', similarityScore: 6 },
      { sourceId: 'selected', targetId: 'c', reason: '相关', similarityScore: 4 },
      { sourceId: 'a', targetId: 'b', reason: '无关', similarityScore: 5 },
    ];
    const placements = placeQuestionGraphLabels(nodes, edges, 'selected');
    const selectedEdges = edges.filter(edge => edge.sourceId === 'selected');

    expect(Object.keys(placements).sort()).toEqual(selectedEdges.map(questionGraphEdgeId).sort());

    const labelRects = selectedEdges.map(edge => {
      const placement = placements[questionGraphEdgeId(edge)]!;
      const text = questionGraphEdgeLabelText(edge)!;
      const width = questionGraphLabelWidth(text);
      return {
        left: placement.x - width / 2,
        right: placement.x + width / 2,
        top: placement.y - QUESTION_GRAPH_LABEL_COLLISION_HEIGHT / 2,
        bottom: placement.y + QUESTION_GRAPH_LABEL_COLLISION_HEIGHT / 2,
      };
    });
    const nodeRects = nodes.map(node => ({
      left: node.x,
      right: node.x + QUESTION_GRAPH_NODE_WIDTH,
      top: node.y,
      bottom: node.y + QUESTION_GRAPH_NODE_HEIGHT,
    }));
    const overlaps = (
      left: { left: number; right: number; top: number; bottom: number },
      right: { left: number; right: number; top: number; bottom: number }
    ) =>
      left.left < right.right &&
      left.right > right.left &&
      left.top < right.bottom &&
      left.bottom > right.top;

    for (const labelRect of labelRects) {
      expect(nodeRects.some(nodeRect => overlaps(labelRect, nodeRect))).toBe(false);
    }
    for (let left = 0; left < labelRects.length; left += 1) {
      for (let right = left + 1; right < labelRects.length; right += 1) {
        expect(overlaps(labelRects[left], labelRects[right])).toBe(false);
      }
    }
    expect(placeQuestionGraphLabels(nodes, edges, null)).toEqual({});
  });
});
