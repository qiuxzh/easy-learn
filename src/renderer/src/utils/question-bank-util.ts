import type {
  QuestionDifficultyDto,
  QuestionDto,
  QuestionTypeDto,
} from '@shared/api/question-bank-api';

/** 题库网格和题单共用的筛选条件。`tag` 为空表示不限标签。 */
export interface QuestionFilters {
  search: string;
  type: QuestionTypeDto | 'all';
  tag: string | null;
  difficulty: QuestionDifficultyDto | 'all';
  starredOnly: boolean;
}

/** 空筛选条件；每次重置时复制这个对象。 */
export const EMPTY_QUESTION_FILTERS: QuestionFilters = {
  search: '',
  type: 'all',
  tag: null,
  difficulty: 'all',
  starredOnly: false,
};

/** 题型选项及中文名称。 */
export const QUESTION_TYPE_OPTIONS: { value: QuestionTypeDto; label: string }[] = [
  { value: 'single_choice', label: '单选' },
  { value: 'multiple_choice', label: '多选' },
  { value: 'true_false', label: '判断' },
  { value: 'fill_blank', label: '填空' },
  { value: 'short_answer', label: '简答' },
];

export const QUESTION_TYPE_LABELS = Object.fromEntries(
  QUESTION_TYPE_OPTIONS.map(option => [option.value, option.label])
) as Record<QuestionTypeDto, string>;

/** 难度选项及中文名称，包含未标注。 */
export const DIFFICULTY_OPTIONS: { value: QuestionDifficultyDto; label: string }[] = [
  { value: 'easy', label: '简单' },
  { value: 'fairly_easy', label: '较易' },
  { value: 'medium', label: '中等' },
  { value: 'fairly_hard', label: '较难' },
  { value: 'hard', label: '困难' },
];

export const DIFFICULTY_LABELS = Object.fromEntries(
  DIFFICULTY_OPTIONS.map(option => [option.value, option.label])
) as Record<QuestionDifficultyDto, string>;

/** 标签树节点；父节点可能只是从后代标签名推导出的汇总节点。 */
export interface QuestionTagTreeNode {
  name: string;
  label: string;
  count: number;
  children: QuestionTagTreeNode[];
}

/** 标签路径的末级名称。 */
export function tagLabel(name: string): string {
  return name.split('::').filter(Boolean).pop() ?? name;
}

/**
 * 从题目集内题目构建标签树。
 *
 * 每个父节点的 count 是带该前缀的题目去重数量，不是子节点计数之和；同一道题同时带父子标签只计一次。
 */
export function buildTagTree(questions: QuestionDto[]): QuestionTagTreeNode[] {
  const questionsByPath = new Map<string, Set<string>>();
  for (const question of questions) {
    for (const rawTag of question.tags) {
      const segments = rawTag
        .split('::')
        .map(segment => segment.trim())
        .filter(Boolean);
      let path = '';
      for (const segment of segments) {
        path = path ? `${path}::${segment}` : segment;
        const ids = questionsByPath.get(path) ?? new Set<string>();
        ids.add(question.id);
        questionsByPath.set(path, ids);
      }
    }
  }

  const nodes = new Map<string, QuestionTagTreeNode>();
  for (const [name, ids] of questionsByPath) {
    nodes.set(name, { name, label: tagLabel(name), count: ids.size, children: [] });
  }

  const roots: QuestionTagTreeNode[] = [];
  for (const node of nodes.values()) {
    const separator = node.name.lastIndexOf('::');
    if (separator === -1) {
      roots.push(node);
      continue;
    }
    const parent = nodes.get(node.name.slice(0, separator));
    if (parent) parent.children.push(node);
    else roots.push(node);
  }

  const sortNodes = (list: QuestionTagTreeNode[]): void => {
    list.sort((left, right) => right.count - left.count || left.label.localeCompare(right.label, 'zh'));
    for (const node of list) sortNodes(node.children);
  };
  sortNodes(roots);
  return roots;
}

/** 一道题是否带某个标签或其后代标签。 */
export function questionHasTag(question: QuestionDto, tag: string): boolean {
  return question.tags.some(item => item === tag || item.startsWith(`${tag}::`));
}

function questionSearchText(question: QuestionDto): string {
  switch (question.type) {
    case 'single_choice':
    case 'multiple_choice':
      return question.payload.options.map(option => `${option.key} ${option.text}`).join(' ');
    case 'true_false':
      return question.payload.answerBool ? '正确' : '错误';
    case 'fill_blank':
      return question.payload.blanks.join(' ');
    case 'short_answer':
      return question.payload.referenceAnswer;
  }
}

/** 按当前筛选条件过滤题目；搜索范围包含题干、答案数据、解析、标签和来源。 */
export function filterQuestions(questions: QuestionDto[], filters: QuestionFilters): QuestionDto[] {
  const query = filters.search.trim().toLowerCase();
  return questions.filter(question => {
    if (filters.type !== 'all' && question.type !== filters.type) return false;
    if (filters.difficulty !== 'all' && question.difficulty !== filters.difficulty) return false;
    if (filters.starredOnly && !question.starred) return false;
    if (filters.tag && !questionHasTag(question, filters.tag)) return false;
    if (!query) return true;
    const haystack = [
      question.stem,
      question.explanation,
      questionSearchText(question),
      question.tags.join(' '),
      question.sources.map(source => `${source.resourceId} ${source.locator ?? ''}`).join(' '),
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(query);
  });
}

/** 是否设置了任意筛选条件。 */
export function hasActiveFilters(filters: QuestionFilters): boolean {
  return Boolean(
    filters.search.trim() ||
      filters.type !== 'all' ||
      filters.difficulty !== 'all' ||
      filters.starredOnly ||
      filters.tag
  );
}

/** 将逗号分隔的标签输入拆成完整路径列表；后端仍会负责层级规范化。 */
export function parseTagInput(value: string): string[] {
  return value
    .split(/[,，]/)
    .map(part => part.trim())
    .filter(Boolean);
}

/** 来源资料在当前可用名称表中的名称；资料不可用时使用明确的失效文案。 */
export function sourceName(resourceId: string, names: Record<string, string>): string {
  return names[resourceId] ?? '来源资料';
}

/** 从 Markdown 题干提取卡片预览用的单行文本。 */
export function previewText(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, ' [代码] ')
    .replace(/[#>*_`~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 题干展示：填空题的 `{{n}}` 占位符显示为空白横线。 */
export function displayStem(question: QuestionDto): string {
  if (question.type !== 'fill_blank') return question.stem;
  return question.stem.replace(/\{\{\d+\}\}/g, '＿＿＿＿');
}
