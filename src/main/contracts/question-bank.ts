/** 题目的五种结构。每种题型在 `payload` 中保存自己的答题数据。 */
export type QuestionType =
  | 'single_choice'
  | 'multiple_choice'
  | 'true_false'
  | 'fill_blank'
  | 'short_answer';

/** 题目难度的五档；未标注时在实体上为 null。 */
export type QuestionDifficulty = 'easy' | 'fairly_easy' | 'medium' | 'fairly_hard' | 'hard';

/** 选择题选项；`correct` 决定该选项是否属于正确答案。 */
export interface ChoiceQuestionOption {
  key: string;
  text: string;
  correct: boolean;
}

/** 选择题（单选、多选共用）的答题数据。 */
export interface ChoiceQuestionPayload {
  options: ChoiceQuestionOption[];
}

/** 判断题的答题数据。 */
export interface TrueFalseQuestionPayload {
  answerBool: boolean;
}

/** 填空题的答题数据；数组下标与题干里的 `{{1}}`、`{{2}}` 对应。 */
export interface FillBlankQuestionPayload {
  blanks: string[];
}

/** 简答题的答题数据。 */
export interface ShortAnswerQuestionPayload {
  referenceAnswer: string;
}

/** 按题型区分的 `questions.payload` 反序列化结果。 */
export type QuestionPayload =
  | ChoiceQuestionPayload
  | TrueFalseQuestionPayload
  | FillBlankQuestionPayload
  | ShortAnswerQuestionPayload;

/** 题目引用的来源位置；资源失效后仍保留题目和这份来源快照。 */
export interface QuestionSource {
  resourceId: string;
  locator?: string;
}

interface QuestionBase {
  id: string;
  setId: string;
  stem: string;
  explanation: string;
  difficulty: QuestionDifficulty | null;
  starred: boolean;
  tags: string[];
  sources: QuestionSource[];
  createdAt: number;
  updatedAt: number;
}

interface ChoiceQuestionEntity extends QuestionBase {
  type: 'single_choice' | 'multiple_choice';
  payload: ChoiceQuestionPayload;
}

interface TrueFalseQuestionEntity extends QuestionBase {
  type: 'true_false';
  payload: TrueFalseQuestionPayload;
}

interface FillBlankQuestionEntity extends QuestionBase {
  type: 'fill_blank';
  payload: FillBlankQuestionPayload;
}

interface ShortAnswerQuestionEntity extends QuestionBase {
  type: 'short_answer';
  payload: ShortAnswerQuestionPayload;
}

/** 一道题；`type` 决定 `payload` 的结构。 */
export type QuestionEntity =
  | ChoiceQuestionEntity
  | TrueFalseQuestionEntity
  | FillBlankQuestionEntity
  | ShortAnswerQuestionEntity;

interface QuestionWriteBase {
  id?: string;
  setId: string;
  stem: string;
  explanation: string;
  difficulty: QuestionDifficulty | null;
  starred: boolean;
  tags: string[];
  sources: QuestionSource[];
  createdAt?: number;
  updatedAt: number;
}

/** 新建题目时写入仓储的完整数据；`id` 省略时由仓储生成。 */
export type QuestionWrite = QuestionWriteBase &
  (
    | { type: 'single_choice' | 'multiple_choice'; payload: ChoiceQuestionPayload }
    | { type: 'true_false'; payload: TrueFalseQuestionPayload }
    | { type: 'fill_blank'; payload: FillBlankQuestionPayload }
    | { type: 'short_answer'; payload: ShortAnswerQuestionPayload }
  );

interface QuestionCreateBase {
  setId: string;
  stem: string;
  explanation?: string;
  difficulty?: QuestionDifficulty | null;
  starred?: boolean;
  tags?: string[];
  sources?: QuestionSource[];
}

/** 服务层新建题目的输入；省略的可选字段由服务补齐默认值。 */
export type QuestionCreateInput = QuestionCreateBase &
  (
    | { type: 'single_choice' | 'multiple_choice'; payload: ChoiceQuestionPayload }
    | { type: 'true_false'; payload: TrueFalseQuestionPayload }
    | { type: 'fill_blank'; payload: FillBlankQuestionPayload }
    | { type: 'short_answer'; payload: ShortAnswerQuestionPayload }
  );

/** 更新题目的输入；`setId` 必须与题目当前题目集一致。 */
export type QuestionUpdateInput = QuestionCreateInput & { id: string };

/** 更新题目时写入仓储的完整字段；题目集归属与创建时间由仓储保留。 */
interface QuestionUpdateBase {
  id: string;
  stem: string;
  explanation: string;
  difficulty: QuestionDifficulty | null;
  starred: boolean;
  tags: string[];
  sources: QuestionSource[];
  updatedAt: number;
}

/** 更新题目的持久化输入；`type` 决定 `payload` 的结构。 */
export type QuestionUpdateWrite = QuestionUpdateBase &
  (
    | { type: 'single_choice' | 'multiple_choice'; payload: ChoiceQuestionPayload }
    | { type: 'true_false'; payload: TrueFalseQuestionPayload }
    | { type: 'fill_blank'; payload: FillBlankQuestionPayload }
    | { type: 'short_answer'; payload: ShortAnswerQuestionPayload }
  );

/** 新建题目集的输入；描述和颜色可省略。 */
export interface QuestionSetCreateInput {
  name: string;
  description?: string;
  color?: string;
}

/** 更新题目集的输入；描述省略时保持原值。 */
export interface QuestionSetUpdateInput {
  id: string;
  name: string;
  description?: string;
}

/** 题目集记录。 */
export interface QuestionSetEntity {
  id: string;
  name: string;
  description: string;
  color: string;
  createdAt: number;
  updatedAt: number;
}

/** 题目集及其题量；题量由 `questions.set_id` 实时聚合，不单独存字段。 */
export interface QuestionSetSummary extends QuestionSetEntity {
  questionCount: number;
}

/** 标签及其在某个题目集内的题目数量；父子层级由标签名中的 `::` 推导。 */
export interface QuestionTagCount {
  name: string;
  count: number;
}

/** 手动标记的相似题关系；两个题目 id 已按字典序归一。 */
export interface QuestionRelationEntity {
  questionIdA: string;
  questionIdB: string;
  reason: string | null;
  similarityScore: number;
  createdAt: number;
  updatedAt: number;
}

/** 当前题的一道手动相似题。 */
export interface QuestionSimilarityRelation {
  questionId: string;
  reason: string | null;
  similarityScore: number;
}

/** 当前题的一道标签相似候选；score 越大越相似。 */
export interface TagSimilarQuestion {
  questionId: string;
  score: number;
}

/** 保存一道手动相似题的输入。 */
export interface QuestionRelationSaveInput {
  questionId: string;
  relatedQuestionId: string;
  reason: string | null;
  similarityScore: number;
}

/** 一道题的相似题结果：手动标记和标签类似。 */
export interface QuestionSimilaritySummary {
  manual: QuestionSimilarityRelation[];
  tagSimilar: TagSimilarQuestion[];
}

/** 题目图谱中的一个题目节点。 */
export interface QuestionGraphNode {
  id: string;
  stem: string;
  type: QuestionType;
  difficulty: QuestionDifficulty | null;
  tags: string[];
  starred: boolean;
}

/** 题目图谱中的一条手动相似关系；方向无关。 */
export interface QuestionGraphEdge {
  sourceId: string;
  targetId: string;
  reason: string | null;
  similarityScore: number;
}

/** 当前题目集的实时图谱；节点为全部题目，边为手动相似关系。 */
export interface QuestionGraph {
  nodes: QuestionGraphNode[];
  edges: QuestionGraphEdge[];
}
