/** 题目的五种结构。 */
export type QuestionTypeDto =
  | 'single_choice'
  | 'multiple_choice'
  | 'true_false'
  | 'fill_blank'
  | 'short_answer';

/** 题目难度的五档；未标注时为空。 */
export type QuestionDifficultyDto = 'easy' | 'fairly_easy' | 'medium' | 'fairly_hard' | 'hard';

/** 选择题选项。 */
export interface QuestionChoiceOptionDto {
  key: string;
  text: string;
  correct: boolean;
}

export interface QuestionChoicePayloadDto {
  options: QuestionChoiceOptionDto[];
}

export interface QuestionTrueFalsePayloadDto {
  answerBool: boolean;
}

export interface QuestionFillBlankPayloadDto {
  blanks: string[];
}

export interface QuestionShortAnswerPayloadDto {
  referenceAnswer: string;
}

export type QuestionPayloadDto =
  | QuestionChoicePayloadDto
  | QuestionTrueFalsePayloadDto
  | QuestionFillBlankPayloadDto
  | QuestionShortAnswerPayloadDto;

/** 题目引用的来源位置。 */
export interface QuestionSourceDto {
  resourceId: string;
  locator?: string;
}

interface QuestionDtoBase {
  id: string;
  setId: string;
  stem: string;
  explanation: string;
  difficulty: QuestionDifficultyDto | null;
  starred: boolean;
  tags: string[];
  sources: QuestionSourceDto[];
  createdAt: number;
  updatedAt: number;
}

/** 一道题的完整内容；`type` 决定 `payload` 的结构。 */
export type QuestionDto = QuestionDtoBase &
  (
    | { type: 'single_choice' | 'multiple_choice'; payload: QuestionChoicePayloadDto }
    | { type: 'true_false'; payload: QuestionTrueFalsePayloadDto }
    | { type: 'fill_blank'; payload: QuestionFillBlankPayloadDto }
    | { type: 'short_answer'; payload: QuestionShortAnswerPayloadDto }
  );

/** 题目集记录。 */
export interface QuestionSetDto {
  id: string;
  name: string;
  description: string;
  color: string;
  createdAt: number;
  updatedAt: number;
}

/** 题目集及其实时题量。 */
export interface QuestionSetSummaryDto extends QuestionSetDto {
  questionCount: number;
}

/** 题目集内某个标签的引用数量。 */
export interface QuestionTagCountDto {
  name: string;
  count: number;
}

/** 新建题目集请求。 */
export interface CreateQuestionSetRequest {
  name: string;
  description?: string;
  color?: string;
}

/** 更新题目集请求；描述省略时保持原值。 */
export interface UpdateQuestionSetRequest {
  id: string;
  name: string;
  description?: string;
}

/** 删除题目集请求。 */
export interface DeleteQuestionSetRequest {
  id: string;
}

/** 切换星标的请求。 */
export interface SetQuestionStarredRequest {
  id: string;
  starred: boolean;
}

/** 删除题目的请求。 */
export interface DeleteQuestionRequest {
  id: string;
}

interface QuestionCreateBase {
  setId: string;
  stem: string;
  explanation?: string;
  difficulty?: QuestionDifficultyDto | null;
  starred?: boolean;
  tags?: string[];
  sources?: QuestionSourceDto[];
}

/** 新建题目请求；`payload` 与 `type` 对应。 */
export type CreateQuestionRequest = QuestionCreateBase &
  (
    | { type: 'single_choice' | 'multiple_choice'; payload: QuestionChoicePayloadDto }
    | { type: 'true_false'; payload: QuestionTrueFalsePayloadDto }
    | { type: 'fill_blank'; payload: QuestionFillBlankPayloadDto }
    | { type: 'short_answer'; payload: QuestionShortAnswerPayloadDto }
  );

/** 更新题目请求；`setId` 必须与题目当前题目集一致。 */
export type UpdateQuestionRequest = CreateQuestionRequest & { id: string };

/** 题目集列表响应。 */
export interface QuestionSetListResult {
  success: boolean;
  sets?: QuestionSetSummaryDto[];
  error?: string;
}

/** 单个题目集响应。 */
export interface QuestionSetResult {
  success: boolean;
  set?: QuestionSetDto;
  error?: string;
}

/** 删除题目集响应。 */
export interface QuestionSetDeleteResult {
  success: boolean;
  error?: string;
}

/** 题目列表响应。 */
export interface QuestionListResult {
  success: boolean;
  questions?: QuestionDto[];
  error?: string;
}

/** 单题响应。 */
export interface QuestionResult {
  success: boolean;
  question?: QuestionDto;
  error?: string;
}

/** 删除题目响应。 */
export interface QuestionDeleteResult {
  success: boolean;
  error?: string;
}

/** 题目集标签列表响应。 */
export interface QuestionTagListResult {
  success: boolean;
  tags?: QuestionTagCountDto[];
  error?: string;
}

/** 当前题的一道手动相似题。 */
export interface SimilarQuestionRelationDto {
  questionId: string;
  reason: string | null;
  similarityScore: number;
}

/** 当前题的一道标签类似候选；score 越大越相似。 */
export interface SimilarQuestionTagCandidateDto {
  questionId: string;
  score: number;
}

/** 相似题列表响应。 */
export interface SimilarQuestionsResult {
  success: boolean;
  manual?: SimilarQuestionRelationDto[];
  tagSimilar?: SimilarQuestionTagCandidateDto[];
  error?: string;
}

/** 保存手动相似题的请求。 */
export interface SaveSimilarQuestionRequest {
  questionId: string;
  relatedQuestionId: string;
  reason: string | null;
  similarityScore: number;
}

/** 删除手动相似题的请求。 */
export interface DeleteSimilarQuestionRequest {
  questionId: string;
  relatedQuestionId: string;
}

/** 相似题变更的响应。 */
export interface SimilarQuestionMutationResult {
  success: boolean;
  error?: string;
}

/** 题目图谱中的一个题目节点。 */
export interface QuestionGraphNodeDto {
  id: string;
  stem: string;
  type: QuestionTypeDto;
  difficulty: QuestionDifficultyDto | null;
  tags: string[];
  starred: boolean;
}

/** 题目图谱中的一条手动相似关系；方向无关。 */
export interface QuestionGraphEdgeDto {
  sourceId: string;
  targetId: string;
  reason: string | null;
  similarityScore: number;
}

/** 当前题目集的实时图谱；节点为全部题目，边为手动相似关系。 */
export interface QuestionGraphDto {
  nodes: QuestionGraphNodeDto[];
  edges: QuestionGraphEdgeDto[];
}

/** 题目图谱响应。 */
export interface QuestionGraphResult {
  success: boolean;
  graph?: QuestionGraphDto;
  error?: string;
}
