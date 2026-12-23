/** 标签类似最多返回的候选数量。 */
export const TAG_SIMILAR_LIMIT = 20;

/** 计算标签相似度所需的最小题目数据。 */
export interface TagSimilarityQuestion {
  id: string;
  tags: string[];
}

/** 标签类似候选；score 越大越相似。 */
export interface TagSimilarityCandidate {
  questionId: string;
  score: number;
}

function toPrefixNodes(tags: string[]): Set<string> {
  const nodes = new Set<string>();
  for (const raw of tags) {
    const segments = String(raw ?? '')
      .split('::')
      .map(segment => segment.trim().normalize('NFC'))
      .filter(Boolean);
    let path = '';
    for (const segment of segments) {
      path = path ? `${path}::${segment}` : segment;
      nodes.add(path);
    }
  }
  return nodes;
}

/**
 * 在当前题目集内按标签计算相似题。
 *
 * 标签展开成所有前缀节点，节点权重为 `ln(1 + N / df)`；两道题共享节点权重之和除以
 * 两边所有节点权重之和得到相似度。只返回正分候选，按分数降序取前 20；同分保持传入顺序。
 *
 * @param questions 当前题目集内的全部题目，顺序作为同分时的稳定顺序
 * @param currentQuestionId 当前题 id
 * @param limit 最多返回的候选数量
 */
export function calculateTagSimilarity(
  currentQuestionId: string,
  questions: readonly TagSimilarityQuestion[],
  limit = TAG_SIMILAR_LIMIT
): TagSimilarityCandidate[] {
  if (questions.length === 0 || limit <= 0) return [];

  const nodesByQuestion = new Map<string, Set<string>>();
  const nodeCounts = new Map<string, number>();
  for (const question of questions) {
    const nodes = toPrefixNodes(question.tags);
    nodesByQuestion.set(question.id, nodes);
    for (const node of nodes) {
      nodeCounts.set(node, (nodeCounts.get(node) ?? 0) + 1);
    }
  }

  const currentNodes = nodesByQuestion.get(currentQuestionId);
  if (!currentNodes || currentNodes.size === 0) return [];

  const weight = (node: string): number =>
    Math.log(1 + questions.length / (nodeCounts.get(node) ?? 0));

  const candidates = questions.flatMap((question, order) => {
    if (question.id === currentQuestionId) return [];
    const otherNodes = nodesByQuestion.get(question.id);
    if (!otherNodes || otherNodes.size === 0) return [];

    let shared = 0;
    let total = 0;
    for (const node of currentNodes) {
      const nodeWeight = weight(node);
      total += nodeWeight;
      if (otherNodes.has(node)) shared += nodeWeight;
    }
    for (const node of otherNodes) {
      if (!currentNodes.has(node)) total += weight(node);
    }
    if (shared === 0) return [];
    return [{ questionId: question.id, score: shared / total, order }];
  });

  candidates.sort((left, right) => right.score - left.score || left.order - right.order);
  return candidates
    .slice(0, limit)
    .map(candidate => ({ questionId: candidate.questionId, score: candidate.score }));
}
