import {
  forceCenter,
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type SimulationLinkDatum,
  type SimulationNodeDatum,
} from 'd3-force';
import type { QuestionGraphEdgeDto, QuestionGraphNodeDto } from '@shared/api/question-bank-api';

export const QUESTION_GRAPH_NODE_WIDTH = 176;
export const QUESTION_GRAPH_NODE_HEIGHT = 74;
export const QUESTION_GRAPH_LABEL_MAX_WIDTH = 176;
export const QUESTION_GRAPH_LABEL_COLLISION_HEIGHT = 24;

const LAYOUT_WIDTH = 1180;
const LAYOUT_HEIGHT = 760;
const LAYOUT_TICKS = 260;
const LABEL_NODE_GAP = 8;
const LABEL_LABEL_GAP = 4;
const LABEL_WIDTH_SAFETY = 4;

interface GraphSimulationNode extends SimulationNodeDatum {
  id: string;
  x: number;
  y: number;
}

type GraphSimulationLink = SimulationLinkDatum<GraphSimulationNode>;

/** 图谱节点在画布上的初始位置。 */
export interface PositionedQuestionGraphNode extends QuestionGraphNodeDto {
  position: { x: number; y: number };
}

/** 手动相似度 1～10 映射到 React Flow 的边宽。 */
export function questionGraphEdgeWidth(similarityScore: number): number {
  const clamped = Math.min(10, Math.max(1, similarityScore));
  return 2 + ((clamped - 1) / 9) * 6;
}

/** 图谱中一条手动关系的唯一 id。 */
export function questionGraphEdgeId(edge: QuestionGraphEdgeDto): string {
  return `${edge.sourceId}:${edge.targetId}`;
}

/** 选中题目时显示的关系文字；没有记录原因时不显示文字标签。 */
export function questionGraphEdgeLabelText(edge: QuestionGraphEdgeDto): string | undefined {
  return edge.reason ? `${edge.reason} · ${edge.similarityScore}` : undefined;
}

/** 估算边标签宽度，包含内边距和安全余量；用于避让计算，不依赖 DOM 测量。 */
export function questionGraphLabelWidth(label: string): number {
  let textWidth = 0;
  for (const character of label) {
    textWidth += (character.codePointAt(0) ?? 0) > 0xff ? 12.5 : 8;
  }
  return Math.min(QUESTION_GRAPH_LABEL_MAX_WIDTH + LABEL_WIDTH_SAFETY, Math.ceil(textWidth) + 18);
}

export interface QuestionGraphPlacementNode {
  id: string;
  x: number;
  y: number;
}

export interface QuestionGraphLabelPosition {
  x: number;
  y: number;
}

interface GraphRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

interface PendingGraphLabel {
  edge: QuestionGraphEdgeDto;
  width: number;
  startX: number;
  startY: number;
  dx: number;
  dy: number;
  length: number;
}

function nodeRect(node: QuestionGraphPlacementNode): GraphRect {
  return {
    left: node.x,
    right: node.x + QUESTION_GRAPH_NODE_WIDTH,
    top: node.y,
    bottom: node.y + QUESTION_GRAPH_NODE_HEIGHT,
  };
}

function labelRect(x: number, y: number, width: number, height: number): GraphRect {
  return {
    left: x - width / 2,
    right: x + width / 2,
    top: y - height / 2,
    bottom: y + height / 2,
  };
}

function inflateRect(rect: GraphRect, gap: number): GraphRect {
  return {
    left: rect.left - gap,
    right: rect.right + gap,
    top: rect.top - gap,
    bottom: rect.bottom + gap,
  };
}

function overlapArea(left: GraphRect, right: GraphRect): number {
  const width = Math.min(left.right, right.right) - Math.max(left.left, right.left);
  const height = Math.min(left.bottom, right.bottom) - Math.max(left.top, right.top);
  return width > 0 && height > 0 ? width * height : 0;
}

/**
 * 计算选中题目相关边的标签位置。
 *
 * 标签以边中点为优先位置，沿边线和边线法向搜索空位，避开全部节点卡片与已放置标签。
 * 返回的是 React Flow 画布坐标系中的标签中心；极密集时退回到重叠面积最小的位置。
 */
export function placeQuestionGraphLabels(
  nodes: QuestionGraphPlacementNode[],
  edges: QuestionGraphEdgeDto[],
  selectedId: string | null
): Record<string, QuestionGraphLabelPosition> {
  if (!selectedId) return {};
  const nodeById = new Map(nodes.map(node => [node.id, node]));
  const selectedNode = nodeById.get(selectedId);
  if (!selectedNode) return {};

  const nodeObstacles = nodes.map(node => inflateRect(nodeRect(node), LABEL_NODE_GAP));
  const selectedCenter = {
    x: selectedNode.x + QUESTION_GRAPH_NODE_WIDTH / 2,
    y: selectedNode.y + QUESTION_GRAPH_NODE_HEIGHT / 2,
  };
  const pendingLabels: PendingGraphLabel[] = [];

  for (const edge of edges) {
    if (edge.sourceId !== selectedId && edge.targetId !== selectedId) continue;
    const label = questionGraphEdgeLabelText(edge);
    if (!label) continue;
    const relatedId = edge.sourceId === selectedId ? edge.targetId : edge.sourceId;
    const relatedNode = nodeById.get(relatedId);
    if (!relatedNode) continue;
    const relatedCenter = {
      x: relatedNode.x + QUESTION_GRAPH_NODE_WIDTH / 2,
      y: relatedNode.y + QUESTION_GRAPH_NODE_HEIGHT / 2,
    };
    const dx = relatedCenter.x - selectedCenter.x;
    const dy = relatedCenter.y - selectedCenter.y;
    const length = Math.hypot(dx, dy);
    if (length === 0) continue;
    pendingLabels.push({
      edge,
      width: questionGraphLabelWidth(label),
      startX: selectedCenter.x,
      startY: selectedCenter.y,
      dx,
      dy,
      length,
    });
  }

  pendingLabels.sort((left, right) => left.length - right.length);

  const fractions = [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74, 0.18, 0.82, 0.1, 0.9];
  const offsets = [0, 18, -18, 34, -34, 52, -52, 72, -72, 94, -94, 118, -118, 144, -144];
  const placedRects: GraphRect[] = [];
  const placements: Record<string, QuestionGraphLabelPosition> = {};

  for (const item of pendingLabels) {
    const unitX = item.dx / item.length;
    const unitY = item.dy / item.length;
    const normalX = -unitY;
    const normalY = unitX;
    let best: QuestionGraphLabelPosition | null = null;
    let bestCost = Number.POSITIVE_INFINITY;
    let fallback: QuestionGraphLabelPosition | null = null;
    let fallbackPenalty = Number.POSITIVE_INFINITY;

    for (const fraction of fractions) {
      for (const offset of offsets) {
        const x = item.startX + item.dx * fraction + normalX * offset;
        const y = item.startY + item.dy * fraction + normalY * offset;
        const rect = labelRect(x, y, item.width, QUESTION_GRAPH_LABEL_COLLISION_HEIGHT);
        let penalty = 0;
        for (const obstacle of nodeObstacles) {
          penalty += overlapArea(rect, obstacle);
        }
        for (const placed of placedRects) {
          penalty += overlapArea(rect, inflateRect(placed, LABEL_LABEL_GAP));
        }
        if (penalty > 0) {
          if (penalty < fallbackPenalty) {
            fallbackPenalty = penalty;
            fallback = { x, y };
          }
          continue;
        }
        const cost = Math.abs(offset) + Math.abs(fraction - 0.5) * item.length * 0.35;
        if (cost < bestCost) {
          bestCost = cost;
          best = { x, y };
        }
      }
    }

    const chosen = best ?? fallback;
    if (!chosen) continue;
    placements[questionGraphEdgeId(item.edge)] = chosen;
    placedRects.push(
      labelRect(chosen.x, chosen.y, item.width, QUESTION_GRAPH_LABEL_COLLISION_HEIGHT)
    );
  }

  return placements;
}

/**
 * 用 d3-force 计算节点坐标；只影响画布位置，不保存布局结果。
 *
 * 输入顺序即题目列表顺序，返回顺序保持一致，供节点题号使用。
 */
export function layoutQuestionGraph(
  nodes: QuestionGraphNodeDto[],
  edges: QuestionGraphEdgeDto[]
): PositionedQuestionGraphNode[] {
  if (nodes.length === 0) return [];
  const centerX = LAYOUT_WIDTH / 2;
  const centerY = LAYOUT_HEIGHT / 2;
  const radius = nodes.length === 1 ? 0 : Math.min(300, 80 + nodes.length * 22);
  const simulationNodes: GraphSimulationNode[] = nodes.map((node, index) => {
    const angle = (index / nodes.length) * Math.PI * 2;
    return {
      id: node.id,
      x: centerX + Math.cos(angle) * radius,
      y: centerY + Math.sin(angle) * radius,
    };
  });
  const simulationLinks: GraphSimulationLink[] = edges.map(edge => ({
    source: edge.sourceId,
    target: edge.targetId,
  }));
  const collisionRadius =
    Math.hypot(QUESTION_GRAPH_NODE_WIDTH / 2, QUESTION_GRAPH_NODE_HEIGHT / 2) + 6;

  const simulation = forceSimulation<GraphSimulationNode, GraphSimulationLink>(simulationNodes)
    .force(
      'link',
      forceLink<GraphSimulationNode, GraphSimulationLink>(simulationLinks)
        .id(node => node.id)
        .distance(QUESTION_GRAPH_NODE_WIDTH * 1.45)
        .strength(0.14)
    )
    .force('charge', forceManyBody<GraphSimulationNode>().strength(-600))
    .force('collide', forceCollide<GraphSimulationNode>(collisionRadius).strength(1).iterations(2))
    .force('center', forceCenter<GraphSimulationNode>(centerX, centerY))
    .force('x', forceX<GraphSimulationNode>(centerX).strength(0.04))
    .force('y', forceY<GraphSimulationNode>(centerY).strength(0.04))
    .stop();

  for (let tick = 0; tick < LAYOUT_TICKS; tick += 1) simulation.tick();

  return nodes.map((node, index) => {
    const simulationNode = simulationNodes[index];
    return {
      ...node,
      position: {
        x: (simulationNode.x ?? centerX) - QUESTION_GRAPH_NODE_WIDTH / 2,
        y: (simulationNode.y ?? centerY) - QUESTION_GRAPH_NODE_HEIGHT / 2,
      },
    };
  });
}
