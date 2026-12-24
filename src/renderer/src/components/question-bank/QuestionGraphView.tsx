import { useEffect, useMemo, useState } from 'react';
import {
  Background,
  BackgroundVariant,
  BaseEdge,
  Controls,
  EdgeLabelRenderer,
  getStraightPath,
  Handle,
  Position,
  ReactFlow,
  useNodesState,
  type Edge,
  type EdgeProps,
  type EdgeTypes,
  type Node,
  type NodeMouseHandler,
  type NodeProps,
  type NodeTypes,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import './QuestionGraphView.css';
import { ArrowLeft, Network, RefreshCw } from 'lucide-react';
import type {
  QuestionGraphDto,
  QuestionGraphEdgeDto,
  QuestionGraphNodeDto,
} from '@shared/api/question-bank-api';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { previewText, QUESTION_TYPE_LABELS } from '@/utils/question-bank-util';
import {
  layoutQuestionGraph,
  placeQuestionGraphLabels,
  questionGraphEdgeId,
  questionGraphEdgeLabelText,
  questionGraphEdgeWidth,
  type QuestionGraphLabelPosition,
} from '@/utils/question-graph-util';
import { QuestionDifficulty, QuestionTypeBadge } from './QuestionMeta';

type QuestionGraphFlowNodeData = {
  node: QuestionGraphNodeDto;
  label: string;
  selected: boolean;
};

type QuestionGraphFlowNode = Node<QuestionGraphFlowNodeData, 'question'>;

function QuestionGraphNodeCard({ data }: NodeProps<QuestionGraphFlowNode>) {
  return (
    <div
      className={cn(
        'relative flex h-[74px] w-44 flex-col gap-1 rounded-xl border border-stroke-3 bg-card px-3 py-2 text-left shadow-card transition-colors',
        data.selected ? 'border-info-border bg-info-surface' : 'hover:border-stroke-4'
      )}
    >
      <Handle
        type="source"
        id="graph-source"
        position={Position.Top}
        style={{ left: '50%', top: '50%', opacity: 0, pointerEvents: 'none' }}
      />
      <Handle
        type="target"
        id="graph-target"
        position={Position.Top}
        style={{ left: '50%', top: '50%', opacity: 0, pointerEvents: 'none' }}
      />
      <div className="flex items-center justify-between gap-2 text-xs leading-none">
        <span className="font-semibold tracking-wide text-ink-secondary">{data.label}</span>
        <span className="text-ink-tertiary">{QUESTION_TYPE_LABELS[data.node.type]}</span>
      </div>
      <p className="line-clamp-2 text-sm leading-5 font-medium text-foreground">
        {previewText(data.node.stem)}
      </p>
    </div>
  );
}

const GRAPH_NODE_TYPES = { question: QuestionGraphNodeCard } satisfies NodeTypes;

type QuestionGraphFlowEdgeData = {
  label?: string;
  labelPosition?: QuestionGraphLabelPosition;
};

type QuestionGraphFlowEdge = Edge<QuestionGraphFlowEdgeData, 'question'>;

function QuestionGraphEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  style,
  data,
}: EdgeProps<QuestionGraphFlowEdge>) {
  const [edgePath, defaultLabelX, defaultLabelY] = getStraightPath({
    sourceX,
    sourceY,
    targetX,
    targetY,
  });

  return (
    <>
      <BaseEdge id={id} path={edgePath} style={style} />
      {data?.label && (
        <EdgeLabelRenderer>
          <div
            className="pointer-events-none absolute max-w-44 truncate rounded-md border border-stroke-3 bg-card px-1.5 py-0.5 text-xs leading-4 font-medium text-foreground shadow-card"
            style={{
              transform: `translate(-50%, -50%) translate(${data.labelPosition?.x ?? defaultLabelX}px, ${data.labelPosition?.y ?? defaultLabelY}px)`,
            }}
            title={data.label}
          >
            {data.label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

const GRAPH_EDGE_TYPES = { question: QuestionGraphEdge } satisfies EdgeTypes;

function getRelatedQuestions(
  graph: QuestionGraphDto,
  selectedId: string | null
): Array<{ node: QuestionGraphNodeDto; edge: QuestionGraphEdgeDto }> {
  if (!selectedId) return [];
  const order = new Map(graph.nodes.map((node, index) => [node.id, index]));
  const nodeById = new Map(graph.nodes.map(node => [node.id, node]));
  return graph.edges
    .filter(edge => edge.sourceId === selectedId || edge.targetId === selectedId)
    .map(edge => {
      const relatedId = edge.sourceId === selectedId ? edge.targetId : edge.sourceId;
      return { node: nodeById.get(relatedId), edge };
    })
    .filter((item): item is { node: QuestionGraphNodeDto; edge: QuestionGraphEdgeDto } =>
      Boolean(item.node)
    )
    .sort((left, right) => {
      const scoreDiff = right.edge.similarityScore - left.edge.similarityScore;
      if (scoreDiff !== 0) return scoreDiff;
      return (order.get(left.node.id) ?? 0) - (order.get(right.node.id) ?? 0);
    });
}

interface QuestionGraphCanvasProps {
  graph: QuestionGraphDto;
  initialSelectedId: string | null;
  onOpenQuestion: (questionId: string) => void;
  onSelectedQuestionChange: (questionId: string | null) => void;
}

function QuestionGraphCanvas({
  graph,
  initialSelectedId,
  onOpenQuestion,
  onSelectedQuestionChange,
}: QuestionGraphCanvasProps) {
  const positionedNodes = useMemo(() => layoutQuestionGraph(graph.nodes, graph.edges), [graph]);
  const nodeOrder = useMemo(
    () => new Map(graph.nodes.map((node, index) => [node.id, index])),
    [graph.nodes]
  );
  const initialNodeId =
    initialSelectedId && graph.nodes.some(node => node.id === initialSelectedId)
      ? initialSelectedId
      : null;
  const [selectedId, setSelectedId] = useState<string | null>(initialNodeId);
  const [nodes, setNodes, onNodesChange] = useNodesState<QuestionGraphFlowNode>(
    positionedNodes.map((node, index) => ({
      id: node.id,
      type: 'question',
      position: node.position,
      data: {
        node,
        label: `Q${index + 1}`,
        selected: node.id === initialNodeId,
      },
    }))
  );
  const placementNodes = useMemo(
    () => nodes.map(node => ({ id: node.id, x: node.position.x, y: node.position.y })),
    [nodes]
  );
  const labelPlacements = useMemo(
    () => placeQuestionGraphLabels(placementNodes, graph.edges, selectedId),
    [placementNodes, graph.edges, selectedId]
  );

  function selectNode(questionId: string | null): void {
    setSelectedId(questionId);
    onSelectedQuestionChange(questionId);
    setNodes(current =>
      current.map(node => {
        if (node.data.selected === (node.id === questionId)) return node;
        return {
          ...node,
          data: { ...node.data, selected: node.id === questionId },
        };
      })
    );
  }

  const handleNodeClick: NodeMouseHandler<QuestionGraphFlowNode> = (_event, node) => {
    selectNode(node.id);
  };

  const flowEdges = useMemo<QuestionGraphFlowEdge[]>(
    () =>
      graph.edges.map(edge => {
        const connected = selectedId === edge.sourceId || selectedId === edge.targetId;
        const label = connected ? questionGraphEdgeLabelText(edge) : undefined;
        const edgeId = questionGraphEdgeId(edge);
        return {
          id: edgeId,
          source: edge.sourceId,
          target: edge.targetId,
          sourceHandle: 'graph-source',
          targetHandle: 'graph-target',
          type: 'question',
          style: {
            stroke: connected ? 'var(--color-info-ink)' : 'var(--graph-edge-neutral)',
            strokeWidth: questionGraphEdgeWidth(edge.similarityScore),
            opacity: selectedId ? (connected ? 1 : 0.45) : 1,
          },
          data: { label, labelPosition: label ? labelPlacements[edgeId] : undefined },
          selectable: false,
          focusable: false,
        };
      }),
    [graph.edges, labelPlacements, selectedId]
  );

  const selectedNode = graph.nodes.find(node => node.id === selectedId) ?? null;
  const relatedQuestions = getRelatedQuestions(graph, selectedNode?.id ?? null);

  return (
    <div className="flex min-h-0 flex-1">
      <div className="relative min-h-0 min-w-0 flex-1">
        <ReactFlow
          className="question-graph-flow"
          nodes={nodes}
          edges={flowEdges}
          nodeTypes={GRAPH_NODE_TYPES}
          edgeTypes={GRAPH_EDGE_TYPES}
          onNodesChange={onNodesChange}
          onNodeClick={handleNodeClick}
          onPaneClick={() => selectNode(null)}
          elementsSelectable={false}
          nodesConnectable={false}
          fitView
          fitViewOptions={{ padding: 0.22, maxZoom: 1.2 }}
          minZoom={0.2}
          maxZoom={1.8}
          style={{ width: '100%', height: '100%' }}
        >
          <Background
            variant={BackgroundVariant.Dots}
            gap={22}
            size={1}
            color="var(--color-stroke-2)"
          />
          <Controls showInteractive={false} position="bottom-left" />
        </ReactFlow>
      </div>

      <aside
        className="flex w-72 min-h-0 shrink-0 flex-col border-l border-stroke-2 bg-card"
        aria-label="图谱选中题目"
      >
        {selectedNode ? (
          <div className="flex min-h-0 flex-1 flex-col gap-4 p-4">
            <div>
              <div className="text-xs text-ink-tertiary">选中题目</div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold tracking-wide text-info-ink">
                  Q{(nodeOrder.get(selectedNode.id) ?? 0) + 1}
                </span>
                <QuestionTypeBadge type={selectedNode.type} />
                <QuestionDifficulty difficulty={selectedNode.difficulty} />
              </div>
              <h2 className="mt-2 line-clamp-4 text-base leading-6 font-semibold">
                {previewText(selectedNode.stem)}
              </h2>
              {selectedNode.tags.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-1">
                  {selectedNode.tags.slice(0, 4).map(tag => (
                    <span
                      key={tag}
                      className="max-w-full truncate rounded-sm bg-surface-2 px-1.5 py-0.5 text-xs text-ink-secondary"
                    >
                      #{tag}
                    </span>
                  ))}
                  {selectedNode.tags.length > 4 && (
                    <span className="text-xs text-ink-caption">
                      +{selectedNode.tags.length - 4}
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className="h-px shrink-0 bg-stroke-2" />

            <div className="flex min-h-0 flex-1 flex-col">
              <div className="mb-2 flex shrink-0 items-center justify-between gap-2">
                <h3 className="text-xs font-medium text-ink-secondary">相关题目</h3>
                <span className="inline-flex min-w-5 justify-center rounded-full bg-surface-2 px-1.5 text-xs text-ink-tertiary tabular-nums">
                  {relatedQuestions.length}
                </span>
              </div>
              {relatedQuestions.length === 0 ? (
                <p className="text-xs text-ink-tertiary">暂无手动关系</p>
              ) : (
                <div className="flex flex-col gap-1.5 overflow-y-auto pr-0.5">
                  {relatedQuestions.map(({ node, edge }) => (
                    <button
                      key={node.id}
                      type="button"
                      onClick={() => selectNode(node.id)}
                      className="flex w-full items-start gap-2 rounded-lg border border-transparent bg-surface-1 px-2.5 py-2 text-left transition-colors hover:border-stroke-3 hover:bg-surface-2"
                    >
                      <span className="shrink-0 text-xs font-semibold tracking-wide text-info-ink">
                        Q{(nodeOrder.get(node.id) ?? 0) + 1}
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-sm leading-5 font-medium">
                          {previewText(node.stem)}
                        </span>
                        <span className="mt-0.5 block text-xs text-ink-tertiary">
                          {edge.reason ?? '手动标记'} · 相似度 {edge.similarityScore}
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="shrink-0 border-t border-stroke-2 pt-3">
              <Button
                type="button"
                variant="outline"
                className="w-full"
                onClick={() => onOpenQuestion(selectedNode.id)}
              >
                打开题目详情
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 items-center justify-center p-6 text-center">
            <p className="text-sm text-ink-tertiary">点击题目查看相关关系</p>
          </div>
        )}
      </aside>
    </div>
  );
}

interface QuestionGraphViewProps {
  setId: string;
  setName: string;
  initialSelectedId: string | null;
  onBack: () => void;
  onOpenQuestion: (questionId: string) => void;
}

/** 当前题目集的知识图谱：由题目节点和手动相似关系实时生成。 */
export function QuestionGraphView({
  setId,
  setName,
  initialSelectedId,
  onBack,
  onOpenQuestion,
}: QuestionGraphViewProps) {
  const [graph, setGraph] = useState<QuestionGraphDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(initialSelectedId);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setLoading(true);
      setError(null);
      void window.api.questionBank
        .getQuestionGraph(setId)
        .then(result => {
          if (cancelled) return;
          if (!result.success || !result.graph) {
            setGraph(null);
            setError(result.error ?? '加载题目图谱失败');
            setLoading(false);
            return;
          }
          setGraph(result.graph);
          setLoading(false);
        })
        .catch(fetchError => {
          if (cancelled) return;
          setGraph(null);
          setError(fetchError instanceof Error ? fetchError.message : '加载题目图谱失败');
          setLoading(false);
        });
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [setId, reloadToken]);

  function refresh(): void {
    setLoading(true);
    setError(null);
    setReloadToken(previous => previous + 1);
  }

  const graphSelectedId = graph?.nodes.some(node => node.id === selectedId) ? selectedId : null;

  let content;

  if (loading) {
    content = (
      <div className="flex min-h-0 flex-1 items-center justify-center text-sm text-ink-tertiary">
        正在生成图谱…
      </div>
    );
  } else if (error) {
    content = (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-sm text-danger-ink">{error}</p>
        <Button type="button" variant="outline" size="sm" onClick={refresh}>
          <RefreshCw />
          重试
        </Button>
      </div>
    );
  } else if (!graph || graph.nodes.length === 0) {
    content = (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
        <span className="flex size-11 items-center justify-center rounded-full bg-primary-surface text-primary">
          <Network className="size-5" aria-hidden="true" />
        </span>
        <p className="text-sm text-ink-tertiary">这个题目集还没有题目</p>
        <Button type="button" variant="outline" size="sm" onClick={onBack}>
          返回题目列表
        </Button>
      </div>
    );
  } else {
    content = (
      <QuestionGraphCanvas
        key={`${setId}:${reloadToken}`}
        graph={graph}
        initialSelectedId={graphSelectedId}
        onOpenQuestion={onOpenQuestion}
        onSelectedQuestionChange={setSelectedId}
      />
    );
  }

  return (
    <section
      className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-xl border-stroke-3 bg-background shadow-card hairline"
      aria-label={`${setName} 的题目图谱`}
    >
      <header className="flex shrink-0 flex-wrap items-center gap-3 border-b border-stroke-2 px-5 py-3">
        <div className="min-w-0 flex-1 truncate text-xs text-ink-tertiary">
          <span className="text-ink-secondary">{setName}</span>
          {' / '}题目图谱
        </div>
        <Button type="button" variant="outline" size="sm" disabled={loading} onClick={refresh}>
          <RefreshCw className={cn(loading && 'animate-spin')} />
          刷新
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={onBack}>
          <ArrowLeft />
          返回
        </Button>
      </header>
      {content}
    </section>
  );
}
