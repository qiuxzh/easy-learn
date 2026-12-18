import type { ResourceFormat } from '@shared/types/library';
import type {
  ProcessingAttemptAction,
  ProcessingCapabilities,
  ProcessingStage,
  ResourceProcessingStatusView,
} from '@shared/types/processing-status';
import {
  describeProcessingBlockedReason,
  resolveEmbeddingProgress,
  resolveOcrProgress,
  resolveProcessingDisplay,
  type ProcessingDisplayTone,
  type ProcessingProgress,
} from './library-processing-status';

/** 阶段展示顺序与文案。 */
export interface ProcessingStageMeta {
  stage: ProcessingStage;
  label: string;
  summary: string;
  doneLabel: string;
  types: readonly ResourceFormat[];
}

export const PROCESSING_STAGE_ORDER: readonly ProcessingStage[] = ['ocr', 'chunk', 'embedding'];

export const PROCESSING_STAGE_META: Record<ProcessingStage, ProcessingStageMeta> = {
  ocr: {
    stage: 'ocr',
    label: '文字识别',
    summary: '识别 PDF 文字，可选',
    doneLabel: '已识别',
    types: ['pdf'],
  },
  chunk: {
    stage: 'chunk',
    label: '正文分片',
    summary: '把正文切成检索分片，必需',
    doneLabel: '已完成',
    types: ['pdf', 'epub'],
  },
  embedding: {
    stage: 'embedding',
    label: '向量化',
    summary: '为分片生成向量，可选',
    doneLabel: '已生成',
    types: ['pdf', 'epub'],
  },
};

export type ProcessingGroupKey = 'running' | 'error' | 'pending' | 'stale' | 'done';

const GROUP_ORDER: readonly ProcessingGroupKey[] = ['running', 'error', 'pending', 'stale', 'done'];

export function processingGroupsFor(stage: ProcessingStage): readonly ProcessingGroupKey[] {
  return GROUP_ORDER.filter(group => {
    if (group === 'running' || group === 'error') return stage !== 'chunk';
    if (group === 'stale') return stage !== 'ocr';
    return true;
  });
}

export function processingGroupLabel(stage: ProcessingStage, group: ProcessingGroupKey): string {
  switch (group) {
    case 'running':
      return '进行中';
    case 'error':
      return '失败';
    case 'pending':
      return stage === 'ocr' ? '未识别' : stage === 'chunk' ? '未分片' : '未生成';
    case 'stale':
      return '已过期';
    case 'done':
      return '已完成';
  }
}

/** 当前资料在指定阶段的显示分组；不适用该阶段时返回 null。 */
export function processingGroupKey(
  view: ResourceProcessingStatusView,
  stage: ProcessingStage
): ProcessingGroupKey | null {
  const display = resolveProcessingDisplay(view)[stage];
  if (!display) return null;
  switch (display.code) {
    case 'queued':
    case 'running':
    case 'paused':
      return 'running';
    case 'failed':
      return 'error';
    case 'unrecognized':
    case 'suggested':
    case 'unchunked':
    case 'not_generated':
      return 'pending';
    case 'expired':
      return 'stale';
    case 'recognized':
    case 'complete':
      return 'done';
  }
}

export interface ProcessingStageCell {
  group: ProcessingGroupKey;
  code: string;
  label: string;
  tone: ProcessingDisplayTone;
  progress: ProcessingProgress | null;
  showProgress: boolean;
}

/** 把后端状态与附加事实推导为列表中的阶段单元格。 */
export function describeStageCell(
  view: ResourceProcessingStatusView,
  stage: ProcessingStage
): ProcessingStageCell | null {
  const group = processingGroupKey(view, stage);
  if (!group) return null;
  const display = resolveProcessingDisplay(view)[stage];
  if (!display) return null;

  let label = display.label;
  let progress: ProcessingProgress | null = null;
  let showProgress = false;

  if (stage === 'ocr' && view.ocr) {
    const attempt = view.ocr.attempt;
    if (attempt?.status === 'running' || attempt?.status === 'paused') {
      progress = resolveOcrProgress(view.ocr);
      showProgress = progress !== null;
      if (progress) label += ` ${progress.finished}/${progress.total} 页`;
    }
  } else if (stage === 'embedding' && view.embedding) {
    const attempt = view.embedding.attempt;
    if (attempt?.status === 'running' || attempt?.status === 'paused') {
      progress = resolveEmbeddingProgress(view.embedding);
      showProgress = progress !== null;
      if (progress) label += ` ${progress.finished}/${progress.total}`;
    }
  }

  return { group, code: display.code, label, tone: display.tone, progress, showProgress };
}

/** 按阶段筛出适用资料并按名称排序。 */
export function listStageViews(
  views: readonly ResourceProcessingStatusView[],
  stage: ProcessingStage
): ResourceProcessingStatusView[] {
  return views
    .filter(view => view[stage] !== null)
    .slice()
    .sort(
      (left, right) =>
        left.name.localeCompare(right.name, 'zh-CN') ||
        left.resourceId.localeCompare(right.resourceId)
    );
}

/** 未识别里建议识别项排在前面。 */
function orderPendingRows(
  rows: readonly ResourceProcessingStatusView[],
  stage: ProcessingStage
): ResourceProcessingStatusView[] {
  if (stage !== 'ocr') return [...rows];
  return [...rows].sort((left, right) => {
    const leftHint = left.hasTextLayer === false ? 0 : 1;
    const rightHint = right.hasTextLayer === false ? 0 : 1;
    return leftHint - rightHint;
  });
}

export interface ProcessingBlockedGroup {
  key: string;
  label: string;
  rows: ResourceProcessingStatusView[];
}

/** 前置未满足的行按原因聚合成可折叠的展示组；它不参与状态筛选和计数。 */
export function buildProcessingBlockedGroups(
  rows: readonly ResourceProcessingStatusView[],
  stage: ProcessingStage
): ProcessingBlockedGroup[] {
  if (stage === 'ocr') return [];
  const byLabel = new Map<string, ResourceProcessingStatusView[]>();
  for (const row of rows) {
    if (processingGroupKey(row, stage) !== null) continue;
    const label = describeProcessingBlockedReason(row, stage);
    if (!label) continue;
    const group = byLabel.get(label);
    if (group) group.push(row);
    else byLabel.set(label, [row]);
  }
  return [...byLabel].map(([label, groupRows]) => ({ key: label, label, rows: groupRows }));
}

export interface ProcessingGroupData {
  key: ProcessingGroupKey;
  label: string;
  rows: ResourceProcessingStatusView[];
}

export function buildProcessingGroups(
  rows: readonly ResourceProcessingStatusView[],
  stage: ProcessingStage
): ProcessingGroupData[] {
  return processingGroupsFor(stage)
    .map(group => {
      const matched = rows.filter(row => processingGroupKey(row, stage) === group);
      return {
        key: group,
        label: processingGroupLabel(stage, group),
        rows: group === 'pending' ? orderPendingRows(matched, stage) : matched,
      };
    })
    .filter(group => group.rows.length > 0);
}

export interface ProcessingGroupSubLabel {
  key: 'queued' | 'paused' | 'suggested';
  label: string;
}

/** 分组头的补充计数；只统计传入的行（用于筛选后的可见计数）。 */
export function processingGroupSubLabels(
  rows: readonly ResourceProcessingStatusView[],
  stage: ProcessingStage,
  group: ProcessingGroupKey
): ProcessingGroupSubLabel[] {
  const result: ProcessingGroupSubLabel[] = [];
  if (group === 'running') {
    const queued = rows.filter(row => row[stage]?.attempt?.status === 'queued').length;
    const paused = rows.filter(row => row[stage]?.attempt?.status === 'paused').length;
    if (queued > 0) result.push({ key: 'queued', label: `含排队中 ${queued}` });
    if (paused > 0) result.push({ key: 'paused', label: `含已暂停 ${paused}` });
  } else if (group === 'pending' && stage === 'ocr') {
    const suggested = rows.filter(
      row => resolveProcessingDisplay(row).ocr?.code === 'suggested'
    ).length;
    if (suggested > 0) result.push({ key: 'suggested', label: `含建议识别 ${suggested}` });
  }
  return result;
}

export interface ProcessingStatusFilter {
  type: 'all' | ResourceFormat;
  query: string;
  status: 'all' | ProcessingGroupKey;
}

export interface ProcessingStatusFilterOption {
  key: 'all' | ProcessingGroupKey;
  label: string;
  count: number;
}

export function statusFilterOptions(
  rows: readonly ResourceProcessingStatusView[],
  stage: ProcessingStage
): ProcessingStatusFilterOption[] {
  const options: ProcessingStatusFilterOption[] = [
    { key: 'all', label: '全部', count: rows.length },
  ];
  for (const group of processingGroupsFor(stage)) {
    const count = rows.filter(row => processingGroupKey(row, stage) === group).length;
    options.push({ key: group, label: processingGroupLabel(stage, group), count });
  }
  return options;
}

export function filterStageRows(
  rows: readonly ResourceProcessingStatusView[],
  stage: ProcessingStage,
  filter: ProcessingStatusFilter
): ResourceProcessingStatusView[] {
  const query = filter.query.trim().toLocaleLowerCase();
  return rows.filter(row => {
    if (filter.type !== 'all' && row.format !== filter.type) return false;
    if (query && !row.name.toLocaleLowerCase().includes(query)) return false;
    if (filter.status !== 'all' && processingGroupKey(row, stage) !== filter.status) return false;
    return true;
  });
}

export type ProcessingCapabilityKey = 'ocr' | 'embedding';

export type ProcessingCommand =
  | { type: 'attempt'; stage: 'ocr' | 'embedding'; action: ProcessingAttemptAction }
  | { type: 'startOcr'; restart: boolean }
  | { type: 'startEmbedding'; force: boolean }
  | { type: 'chunk' };

export interface ProcessingActionConfirm {
  title: string;
  description: string;
}

export interface ProcessingAction {
  key: string;
  label: string;
  variant: 'primary' | 'default' | 'danger';
  command: ProcessingCommand;
  capability?: ProcessingCapabilityKey;
  confirm?: ProcessingActionConfirm;
}

const CONFIRM_OCR_RESTART: ProcessingActionConfirm = {
  title: '重新识别',
  description: '现有识别页会被清空，然后从头重新识别；全部识别完成后会重新切分正文。',
};
const CONFIRM_CHUNK_RESTART: ProcessingActionConfirm = {
  title: '重新切分',
  description: '现有分片会被整体替换；分片只用于检索，不影响原文。',
};
const CONFIRM_EMBEDDING_RESTART: ProcessingActionConfirm = {
  title: '重新向量化',
  description: '现有向量会被重新计算；分片不会改变。',
};

/** 当前行可执行的上下文操作；详情、打开由组件统一追加。 */
export function getRowActions(
  view: ResourceProcessingStatusView,
  stage: ProcessingStage
): ProcessingAction[] {
  const status = view[stage];
  if (!status) return [];
  if (resolveProcessingDisplay(view)[stage] === null) return [];
  const actions: ProcessingAction[] = [];
  const attempt = status.attempt;

  const pause = (targetStage: 'ocr' | 'embedding'): ProcessingAction => ({
    key: `${targetStage}:pause`,
    label: '暂停',
    variant: 'primary',
    command: { type: 'attempt', stage: targetStage, action: 'pause' },
  });
  const resume = (targetStage: 'ocr' | 'embedding'): ProcessingAction => ({
    key: `${targetStage}:resume`,
    label: '继续',
    variant: 'primary',
    command: { type: 'attempt', stage: targetStage, action: 'resume' },
  });
  const cancel = (targetStage: 'ocr' | 'embedding'): ProcessingAction => ({
    key: `${targetStage}:cancel`,
    label: '取消',
    variant: 'danger',
    command: { type: 'attempt', stage: targetStage, action: 'cancel' },
  });

  if (stage === 'ocr') {
    if (attempt?.status === 'running' || attempt?.status === 'queued') {
      actions.push(pause('ocr'), cancel('ocr'));
    } else if (attempt?.status === 'paused') {
      actions.push(resume('ocr'), cancel('ocr'));
    } else if (attempt?.status === 'failed') {
      actions.push(
        {
          key: 'ocr:retry',
          label: '重试识别',
          variant: 'primary',
          command: { type: 'attempt', stage: 'ocr', action: 'retry' },
          capability: 'ocr',
        },
        {
          key: 'ocr:restart',
          label: '重新识别',
          variant: 'default',
          command: { type: 'startOcr', restart: true },
          capability: 'ocr',
          confirm: CONFIRM_OCR_RESTART,
        }
      );
    } else if (status.productState === 'none') {
      actions.push({
        key: 'ocr:start',
        label: view.ocr && view.ocr.donePages > 0 ? '继续识别' : '开始识别',
        variant: 'primary',
        command: { type: 'startOcr', restart: false },
        capability: 'ocr',
      });
    } else {
      actions.push({
        key: 'ocr:restart',
        label: '重新识别',
        variant: 'default',
        command: { type: 'startOcr', restart: true },
        capability: 'ocr',
        confirm: CONFIRM_OCR_RESTART,
      });
    }
    return actions;
  }

  if (stage === 'chunk') {
    if (status.productState === 'complete') {
      actions.push({
        key: 'chunk:restart',
        label: '重新切分',
        variant: 'default',
        command: { type: 'chunk' },
        confirm: CONFIRM_CHUNK_RESTART,
      });
    } else {
      actions.push({
        key: 'chunk:start',
        label: '切分正文',
        variant: 'primary',
        command: { type: 'chunk' },
      });
    }
    return actions;
  }

  if (attempt?.status === 'running' || attempt?.status === 'queued') {
    actions.push(pause('embedding'), cancel('embedding'));
  } else if (attempt?.status === 'paused') {
    actions.push(resume('embedding'), cancel('embedding'));
  } else if (attempt?.status === 'failed') {
    actions.push(
      {
        key: 'embedding:retry',
        label: '重试向量化',
        variant: 'primary',
        command: { type: 'attempt', stage: 'embedding', action: 'retry' },
        capability: 'embedding',
      },
      {
        key: 'embedding:restart',
        label: '重新向量化',
        variant: 'default',
        command: { type: 'startEmbedding', force: true },
        capability: 'embedding',
        confirm: CONFIRM_EMBEDDING_RESTART,
      }
    );
  } else if (status.productState === 'none') {
    actions.push({
      key: 'embedding:start',
      label: '生成向量',
      variant: 'primary',
      command: { type: 'startEmbedding', force: false },
      capability: 'embedding',
    });
  } else {
    actions.push({
      key: 'embedding:restart',
      label: '重新向量化',
      variant: 'default',
      command: { type: 'startEmbedding', force: true },
      capability: 'embedding',
      confirm: CONFIRM_EMBEDDING_RESTART,
    });
  }
  return actions;
}

export function isActionCapabilityAvailable(
  action: Pick<ProcessingAction, 'capability'>,
  capabilities: ProcessingCapabilities
): boolean {
  if (!action.capability) return true;
  return action.capability === 'ocr' ? capabilities.ocrAvailable : capabilities.embeddingAvailable;
}

export interface ProcessingQuickAction {
  key: string;
  label: string;
  command: ProcessingCommand;
  targets: ResourceProcessingStatusView[];
  capability?: ProcessingCapabilityKey;
  confirm?: ProcessingActionConfirm;
}

/** 工具栏的整阶段批量操作，按当前阶段全部适用资料计算。 */
export function getStageQuickActions(
  rows: readonly ResourceProcessingStatusView[],
  stage: ProcessingStage
): ProcessingQuickAction[] {
  const actions: ProcessingQuickAction[] = [];
  if (stage === 'ocr' || stage === 'embedding') {
    const active = rows.filter(row => {
      const status = row[stage];
      return status?.attempt?.status === 'running' || status?.attempt?.status === 'queued';
    });
    if (active.length > 0) {
      actions.push({
        key: 'quick:pause',
        label: '一键暂停',
        command: { type: 'attempt', stage, action: 'pause' },
        targets: active,
      });
    }
    const failed = rows.filter(row => row[stage]?.attempt?.status === 'failed');
    if (failed.length > 0) {
      actions.push({
        key: 'quick:retry',
        label: '重试失败项',
        command: { type: 'attempt', stage, action: 'retry' },
        targets: failed,
        capability: stage,
      });
    }
    return actions;
  }

  const chunkTargets = rows.filter(row => {
    const group = processingGroupKey(row, stage);
    return group === 'pending' || group === 'stale';
  });
  if (chunkTargets.length > 0) {
    const hasStale = chunkTargets.some(row => processingGroupKey(row, stage) === 'stale');
    actions.push({
      key: 'quick:chunk',
      label: '一键切分',
      command: { type: 'chunk' },
      targets: chunkTargets,
      ...(hasStale
        ? {
            confirm: {
              title: '切分正文',
              description:
                '未分片项会开始切分；已过期项会被重新切分，现有分片整体替换，只用于检索，不影响原文。',
            },
          }
        : {}),
    });
  }
  return actions;
}

export interface ProcessingGroupBatchAction {
  key: string;
  label: string;
  action: ProcessingAction;
  targets: ResourceProcessingStatusView[];
}

/** 选中某组内若干行后出现的批量操作；按可执行动作聚合目标。 */
export function getGroupBatchActions(
  selectedRows: readonly ResourceProcessingStatusView[],
  stage: ProcessingStage,
  group: ProcessingGroupKey
): ProcessingGroupBatchAction[] {
  const byKey = new Map<string, ProcessingGroupBatchAction>();
  for (const row of selectedRows) {
    if (processingGroupKey(row, stage) !== group) continue;
    const actions = getRowActions(row, stage);
    const wanted = actions.filter(action => {
      if (group === 'error') return action.key.endsWith(':retry');
      if (group === 'pending') return action.key.endsWith(':start') || action.key === 'chunk:start';
      if (group === 'stale' || group === 'done')
        return action.key.endsWith(':restart') || action.key === 'chunk:restart';
      return (
        action.key.endsWith(':pause') ||
        action.key.endsWith(':resume') ||
        action.key.endsWith(':cancel')
      );
    });
    for (const action of wanted) {
      const existing = byKey.get(action.key);
      if (existing) existing.targets.push(row);
      else {
        byKey.set(action.key, {
          key: action.key,
          label: batchActionLabel(action, group),
          action,
          targets: [row],
        });
      }
    }
  }
  return [...byKey.values()];
}

function batchActionLabel(action: ProcessingAction, group: ProcessingGroupKey): string {
  if (group === 'running') {
    if (action.command.type === 'attempt') {
      if (action.command.action === 'pause') return '暂停选中';
      if (action.command.action === 'resume') return '继续选中';
      return '取消选中';
    }
  }
  if (group === 'error') return '重试选中';
  return action.label;
}

/** 执行一条命令并返回成功提示；调用方统一处理拒绝与异常。 */
export function processingCommandSuccessText(
  command: ProcessingCommand,
  chunkCount?: number
): string {
  switch (command.type) {
    case 'attempt':
      if (command.action === 'pause') return '已暂停';
      if (command.action === 'resume') return '已继续';
      if (command.action === 'cancel') return '已取消';
      return '已重新排队';
    case 'startOcr':
      return command.restart ? '已重新开始识别' : '已开始识别';
    case 'startEmbedding':
      return command.force ? '已开始重新向量化' : '已开始生成向量';
    case 'chunk':
      return chunkCount === undefined ? '已完成切分' : `已切分 ${chunkCount} 个分片`;
  }
}
