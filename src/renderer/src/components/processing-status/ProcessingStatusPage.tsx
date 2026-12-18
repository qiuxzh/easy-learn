import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Clock,
  Layers,
  PanelLeft,
  Pause,
  RefreshCw,
  ScanText,
  Search,
  Share2,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { IconButton } from '@/components/ui/icon-button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { LibraryToolbar } from '@/components/LibraryToolbar';
import { LibraryDetailDialog } from '@/components/LibraryDetailDialog';
import { ResourceIcon } from '@/components/ResourceIcon';
import { SettingsDialog, type SettingsSection } from '@/pages/Settings';
import { useConfigStore } from '@/stores/config-store';
import { useLibraryStore } from '@/stores/library-store';
import { useProcessingStatusStore } from '@/stores/processing-status-store';
import { useTabsStore } from '@/stores/tabs-store';
import { cn } from '@/lib/utils';
import {
  describeProcessingBlockedReason,
  describeTaskOpFailure,
  resolveProcessingDisplay,
} from '@/utils/library-processing-status';
import { FORMAT_LABEL } from '@/utils/library-format';
import {
  PROCESSING_STAGE_META,
  PROCESSING_STAGE_ORDER,
  buildProcessingBlockedGroups,
  buildProcessingGroups,
  describeStageCell,
  filterStageRows,
  getGroupBatchActions,
  getRowActions,
  getStageQuickActions,
  isActionCapabilityAvailable,
  listStageViews,
  processingCommandSuccessText,
  processingGroupKey,
  processingGroupSubLabels,
  statusFilterOptions,
  type ProcessingAction,
  type ProcessingActionConfirm,
  type ProcessingGroupKey,
  type ProcessingStageCell,
  type ProcessingStatusFilter,
} from '@/utils/processing-status-view';
import type {
  ProcessingCapabilities,
  ProcessingStage,
  ResourceProcessingStatusView,
} from '@shared/types/processing-status';
import type { ResourceChunkStateDTO, ResourceDTO, ResourceFormat } from '@shared/types/library';

const STAGE_ICONS: Record<ProcessingStage, LucideIcon> = {
  ocr: ScanText,
  chunk: Layers,
  embedding: Share2,
};

const GROUP_ICONS: Record<ProcessingGroupKey, LucideIcon> = {
  running: RefreshCw,
  error: CircleAlert,
  pending: Clock,
  stale: TriangleAlert,
  done: CircleCheck,
};

const STAGE_FILTERS: Record<ProcessingStage, ProcessingStatusFilter> = {
  ocr: { type: 'all', query: '', status: 'all' },
  chunk: { type: 'all', query: '', status: 'all' },
  embedding: { type: 'all', query: '', status: 'all' },
};

const EMPTY_SELECTION: Record<ProcessingStage, string[]> = {
  ocr: [],
  chunk: [],
  embedding: [],
};

interface PendingConfirm {
  title: string;
  description: string;
  targets: Array<{ resourceId: string; command: ProcessingAction['command'] }>;
}

interface CommandResult {
  ok: boolean;
  message?: string;
  chunkCount?: number;
}

function readReason(error: unknown): string {
  return String(error)
    .replace(/^Error invoking remote method '[^']*':\s*/, '')
    .replace(/^Error:\s*/, '');
}

function capabilityOf(
  action: Pick<ProcessingAction, 'capability'>,
  capabilities: ProcessingCapabilities
): boolean {
  return isActionCapabilityAvailable(action, capabilities);
}

/** 资料处理状态页：以状态中心为唯一状态源，列表与操作都从这里读取。 */
export function ProcessingStatusPage({
  sidebarOpen,
  onToggleSidebar,
}: {
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
}) {
  const statuses = useProcessingStatusStore(state => state.statuses);
  const capabilities = useProcessingStatusStore(state => state.capabilities);
  const loadingAll = useProcessingStatusStore(state => state.loadingAll);
  const listError = useProcessingStatusStore(state => state.listError);
  const loadAll = useProcessingStatusStore(state => state.loadAll);
  const loadCapabilities = useProcessingStatusStore(state => state.loadCapabilities);
  const configurationRevision = useConfigStore(state => state.revision);

  const [stage, setStage] = useState<ProcessingStage>('ocr');
  const [filters, setFilters] =
    useState<Record<ProcessingStage, ProcessingStatusFilter>>(STAGE_FILTERS);
  const [selection, setSelection] = useState<Record<ProcessingStage, string[]>>(EMPTY_SELECTION);
  /** 无筛选时用户手动展开的分组；默认全部折叠。 */
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  /** 筛选态下默认展开命中组；这里只记录用户临时折叠的覆盖项。 */
  const [filterCollapsed, setFilterCollapsed] = useState<Record<string, boolean>>({});
  const [busyIds, setBusyIds] = useState<ReadonlySet<string>>(new Set());
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);
  const [detailResource, setDetailResource] = useState<ResourceDTO | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<SettingsSection>('models');

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    void loadCapabilities();
  }, [loadCapabilities, configurationRevision]);

  const allViews = useMemo(() => Object.values(statuses), [statuses]);
  const stageRows = useMemo(() => listStageViews(allViews, stage), [allViews, stage]);
  const filter = filters[stage];
  const hasActiveFilter =
    filter.type !== 'all' || filter.query.trim() !== '' || filter.status !== 'all';
  const filteredRows = useMemo(
    () => filterStageRows(stageRows, stage, filter),
    [stageRows, stage, filter]
  );
  const groups = useMemo(() => buildProcessingGroups(filteredRows, stage), [filteredRows, stage]);
  const statusOptions = useMemo(() => statusFilterOptions(stageRows, stage), [stageRows, stage]);
  const quickActions = useMemo(() => getStageQuickActions(stageRows, stage), [stageRows, stage]);
  const meta = PROCESSING_STAGE_META[stage];
  const hiddenCount = allViews.length - stageRows.length;
  const blockedGroups = useMemo(
    () => buildProcessingBlockedGroups(filteredRows, stage),
    [filteredRows, stage]
  );

  const selected = useMemo(() => new Set(selection[stage]), [selection, stage]);

  function updateFilter(patch: Partial<ProcessingStatusFilter>): void {
    setFilterCollapsed({});
    setFilters(previous => ({ ...previous, [stage]: { ...previous[stage], ...patch } }));
  }

  function toggleRow(resourceId: string): void {
    setSelection(previous => {
      const next = new Set(previous[stage]);
      if (next.has(resourceId)) next.delete(resourceId);
      else next.add(resourceId);
      return { ...previous, [stage]: [...next] };
    });
  }

  function isGroupExpanded(key: string): boolean {
    return hasActiveFilter ? filterCollapsed[key] !== true : expandedGroups[key] === true;
  }

  function toggleGroupKey(key: string): void {
    if (hasActiveFilter) {
      setFilterCollapsed(previous => ({ ...previous, [key]: !previous[key] }));
    } else {
      setExpandedGroups(previous => ({ ...previous, [key]: !previous[key] }));
    }
  }

  function toggleGroup(group: ProcessingGroupKey): void {
    toggleGroupKey(stage + ':' + group);
  }

  function openSettings(section: 'ocr' | 'models'): void {
    setSettingsSection(section);
    setSettingsOpen(true);
  }

  async function executeCommand(
    resourceId: string,
    command: ProcessingAction['command']
  ): Promise<CommandResult> {
    const store = useProcessingStatusStore.getState();
    try {
      if (command.type === 'attempt') {
        const result = await store.actAttempt(resourceId, command.stage, command.action);
        if (!result.ok) {
          return { ok: false, message: describeTaskOpFailure(result.reason) };
        }
        return { ok: true };
      }
      if (command.type === 'startOcr') {
        await store.startOcr(resourceId, command.restart);
        return { ok: true };
      }
      if (command.type === 'startEmbedding') {
        await store.startEmbedding(resourceId, command.force);
        return { ok: true };
      }
      const state: ResourceChunkStateDTO = await store.chunk(resourceId);
      return { ok: true, chunkCount: state.chunkCount };
    } catch (error) {
      return { ok: false, message: readReason(error) };
    }
  }

  function batchSuccessMessage(
    command: ProcessingAction['command'],
    count: number,
    chunkCount?: number
  ): string {
    if (count === 1) return processingCommandSuccessText(command, chunkCount);
    if (command.type === 'attempt') {
      if (command.action === 'pause') return `已暂停 ${count} 项`;
      if (command.action === 'resume') return `已继续 ${count} 项`;
      if (command.action === 'cancel') return `已取消 ${count} 项`;
      return `已重新排队 ${count} 项`;
    }
    if (command.type === 'startOcr') {
      return command.restart ? `已重新识别 ${count} 项` : `已开始识别 ${count} 项`;
    }
    if (command.type === 'startEmbedding') {
      return command.force ? `已重新向量化 ${count} 项` : `已生成向量 ${count} 项`;
    }
    return `已切分 ${count} 项`;
  }

  function markBusy(ids: readonly string[], busy: boolean): void {
    setBusyIds(previous => {
      const next = new Set(previous);
      for (const id of ids) {
        if (busy) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }

  async function runCommands(
    targets: ReadonlyArray<{ resourceId: string; command: ProcessingAction['command'] }>
  ): Promise<void> {
    if (targets.length === 0) return;
    const ids = [...new Set(targets.map(target => target.resourceId))];
    markBusy(ids, true);
    const succeeded: string[] = [];
    let firstError: string | null = null;
    let lastChunkCount: number | undefined;
    try {
      for (const target of targets) {
        const result = await executeCommand(target.resourceId, target.command);
        if (result.ok) {
          succeeded.push(target.resourceId);
          if (result.chunkCount !== undefined) lastChunkCount = result.chunkCount;
        } else if (firstError === null) {
          firstError = result.message ?? '操作失败';
        }
      }
    } finally {
      markBusy(ids, false);
    }

    if (succeeded.length > 0) {
      toast.success(batchSuccessMessage(targets[0]!.command, succeeded.length, lastChunkCount));
      const doneIds = new Set(succeeded);
      setSelection(previous => ({
        ...previous,
        [stage]: previous[stage].filter(id => !doneIds.has(id)),
      }));
    }
    if (firstError !== null) toast.error(firstError);
  }

  function requestTargets(
    targets: ReadonlyArray<{ resourceId: string; command: ProcessingAction['command'] }>,
    verify?: ProcessingActionConfirm
  ): void {
    if (targets.length === 0) return;
    if (verify) {
      setPendingConfirm({
        title: verify.title,
        description: verify.description,
        targets: [...targets],
      });
      return;
    }
    void runCommands(targets);
  }

  function requestRowAction(view: { resourceId: string }, action: ProcessingAction): void {
    if (busyIds.has(view.resourceId)) return;
    requestTargets([{ resourceId: view.resourceId, command: action.command }], action.confirm);
  }

  function openPreview(view: { resourceId: string; name: string }): void {
    useTabsStore.getState().addTab('preview', {
      resourceId: view.resourceId,
      title: view.name,
    });
  }

  async function openDetail(view: { resourceId: string }): Promise<void> {
    if (busyIds.has(view.resourceId)) return;
    try {
      const detail = await window.api.library.getResource(view.resourceId);
      setDetailResource(detail.resource);
    } catch (error) {
      toast.error(readReason(error));
    }
  }

  async function toggleDetailStar(resource: ResourceDTO): Promise<void> {
    const message = await useLibraryStore.getState().setStarred(resource.id, !resource.starred);
    if (message) {
      toast.error(message);
      return;
    }
    setDetailResource(previous =>
      previous && previous.id === resource.id
        ? { ...previous, starred: !resource.starred }
        : previous
    );
  }

  const detailView = detailResource ? statuses[detailResource.id] : undefined;
  const detailOcr = detailView ? resolveProcessingDisplay(detailView).ocr : null;
  const detailFolderPath = detailResource
    ? (allViews.find(view => view.resourceId === detailResource.id)?.folderPath ?? '资料库')
    : '资料库';

  const warnings: Array<{ key: string; title: string; detail: string; section: 'ocr' | 'models' }> =
    [];
  if (!capabilities.ocrAvailable) {
    warnings.push({
      key: 'ocr',
      title: '文字识别模型未配置',
      detail: '暂时无法开始新的识别；已有识别结果不受影响',
      section: 'ocr',
    });
  }
  if (!capabilities.embeddingAvailable) {
    warnings.push({
      key: 'embedding',
      title: '向量化模型未配置',
      detail: '暂时无法生成新向量；已有向量不受影响',
      section: 'models',
    });
  }

  function quickIcon(key: string): ReactNode {
    if (key === 'quick:pause') return <Pause className="size-4" />;
    if (key === 'quick:retry') return <RefreshCw className="size-4" />;
    return <Layers className="size-4" />;
  }

  function renderRowActions(view: (typeof stageRows)[number], busy: boolean): ReactNode {
    const actions = getRowActions(view, stage);
    return (
      <>
        {actions.map(action => {
          const allowed = capabilityOf(action, capabilities);
          return (
            <Button
              key={action.key}
              variant="outline"
              tone={action.variant === 'danger' ? 'danger' : 'default'}
              size="xs"
              disabled={busy || !allowed}
              title={!allowed ? '模型未配置，暂时不能执行该操作' : undefined}
              onClick={() => requestRowAction(view, action)}
            >
              {action.label}
            </Button>
          );
        })}
        <Button variant="quiet" size="xs" disabled={busy} onClick={() => void openDetail(view)}>
          详情
        </Button>
        <Button variant="quiet" size="xs" disabled={busy} onClick={() => openPreview(view)}>
          打开
        </Button>
      </>
    );
  }

  function renderStatusRow(
    view: ResourceProcessingStatusView,
    cell: ProcessingStageCell | null
  ): ReactNode {
    const busy = busyIds.has(view.resourceId);
    const isSelected = cell !== null && selected.has(view.resourceId);
    const progressPercent = cell?.progress
      ? Math.min(Math.round(cell.progress.ratio * 100), 100)
      : 0;
    const blockedReason =
      cell === null && stage !== 'ocr' ? describeProcessingBlockedReason(view, stage) : null;

    return (
      <div
        key={view.resourceId}
        className={cn(
          'grid grid-cols-[20px_minmax(220px,1fr)_170px_280px] items-center gap-2.5 border-b border-stroke-1 px-3 py-2.5',
          isSelected ? 'bg-accent' : 'hover:bg-hover-fill'
        )}
      >
        {cell ? (
          <Checkbox
            checked={isSelected}
            onCheckedChange={() => toggleRow(view.resourceId)}
            aria-label={`选择${view.name}`}
          />
        ) : (
          <span aria-hidden className="size-4" />
        )}
        <div className="flex min-w-0 items-center gap-2">
          <ResourceIcon kind="file" format={view.format} size="sm" />
          <div className="min-w-0">
            <div className="truncate text-sm font-medium text-foreground" title={view.name}>
              {view.name}
            </div>
            <div className="truncate text-xs text-muted-foreground" title={view.folderPath}>
              {view.folderPath}
            </div>
          </div>
        </div>
        <div className="flex min-w-0 flex-col items-start gap-1">
          {cell ? (
            <Badge variant="outline" tone={cell.tone}>
              {cell.label}
            </Badge>
          ) : (
            <span
              className="text-sm leading-5 text-muted-foreground"
              title={blockedReason ?? undefined}
            >
              —
            </span>
          )}
          {cell?.showProgress && cell.progress && (
            <div className="h-1 w-full max-w-32 overflow-hidden rounded-full bg-secondary">
              <div
                className="h-full rounded-full bg-info-ink"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          )}
        </div>
        <div className="flex flex-nowrap items-center justify-end gap-1 whitespace-nowrap">
          {renderRowActions(view, busy)}
        </div>
      </div>
    );
  }

  function renderQuickActions(): ReactNode {
    if (quickActions.length === 0) return null;
    return (
      <div className="ml-auto flex shrink-0 flex-wrap items-center justify-end gap-2">
        {quickActions.map(quick => {
          const allowed = capabilityOf({ capability: quick.capability }, capabilities);
          const busy = quick.targets.some(view => busyIds.has(view.resourceId));
          return (
            <Button
              key={quick.key}
              variant="outline"
              size="sm"
              disabled={!allowed || busy || anyBusy}
              title={
                !allowed
                  ? '模型未配置，暂时不能执行'
                  : quick.targets.length > 0
                    ? `${quick.label} ${quick.targets.length} 项`
                    : undefined
              }
              onClick={() =>
                requestTargets(
                  quick.targets.map(view => ({
                    resourceId: view.resourceId,
                    command: quick.command,
                  })),
                  quick.confirm
                )
              }
            >
              {quickIcon(quick.key)}
              {quick.label} {quick.targets.length}
            </Button>
          );
        })}
      </div>
    );
  }

  const anyBusy = busyIds.size > 0;

  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-md bg-background shadow-panel">
      <LibraryToolbar
        leading={
          <IconButton
            pressed={sidebarOpen}
            label={sidebarOpen ? '收起侧栏' : '展开侧栏'}
            onClick={onToggleSidebar}
          >
            <PanelLeft />
          </IconButton>
        }
        navigation={<span className="truncate text-sm font-medium">处理状态</span>}
        trailing={
          <Button
            variant="outline"
            size="sm"
            disabled={loadingAll}
            onClick={() => {
              void loadAll();
              void loadCapabilities();
            }}
          >
            <RefreshCw className="size-4" />
            刷新
          </Button>
        }
      />

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="flex items-stretch gap-1 px-4 pt-3">
          {PROCESSING_STAGE_ORDER.map((current, index) => {
            const stageMeta = PROCESSING_STAGE_META[current];
            const Icon = STAGE_ICONS[current];
            const rows = listStageViews(allViews, current);
            const done = rows.filter(row => processingGroupKey(row, current) === 'done').length;
            const active = current === stage;
            return (
              <Fragment key={current}>
                {index > 0 && (
                  <ChevronRight
                    className="size-4 shrink-0 self-center text-muted-foreground"
                    aria-hidden
                  />
                )}
                <button
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={cn(
                    'flex h-14 min-w-0 flex-1 items-center gap-2.5 rounded-md border px-3 text-left transition-colors',
                    active
                      ? 'border-primary-border bg-background text-foreground shadow-panel'
                      : 'border-stroke-3 bg-surface-1 text-muted-foreground hover:bg-accent'
                  )}
                  onClick={() => setStage(current)}
                >
                  <span
                    className={cn(
                      'flex size-8 shrink-0 items-center justify-center rounded-sm border',
                      active
                        ? 'border-primary-border bg-primary text-primary-foreground'
                        : 'border-stroke-3 bg-background text-muted-foreground'
                    )}
                  >
                    <Icon className="size-4" />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="flex min-w-0 items-center gap-1">
                      <span
                        aria-hidden
                        className={cn(
                          'flex size-4 shrink-0 items-center justify-center rounded-full border text-xs leading-none',
                          active ? 'border-primary-border' : 'border-stroke-3'
                        )}
                      >
                        {index + 1}
                      </span>
                      <span className="truncate text-sm font-semibold">{stageMeta.label}</span>
                    </span>
                    <span className="truncate text-xs text-muted-foreground">
                      {stageMeta.summary}
                    </span>
                  </span>
                  <span className="shrink-0 text-sm font-semibold tabular-nums">
                    {done} / {rows.length}
                  </span>
                </button>
              </Fragment>
            );
          })}
        </div>

        {warnings.map(warning => (
          <div
            key={warning.key}
            className="mx-4 mt-2.5 flex min-h-8 items-center gap-2 rounded-md border border-warn-border bg-warn-surface px-2.5 text-xs text-warn-ink"
          >
            <TriangleAlert className="size-4 shrink-0" />
            <span className="min-w-0">
              <b className="font-semibold">{warning.title}</b> · {warning.detail}
            </span>
            <Button
              variant="ghost"
              size="xs"
              className="ml-auto shrink-0"
              onClick={() => openSettings(warning.section)}
            >
              去设置
            </Button>
          </div>
        ))}

        <div className="mt-3 border-b border-stroke-3 px-4 pb-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="shrink-0 text-xs text-muted-foreground">文件</span>
            <Select
              value={filter.type}
              onValueChange={value => updateFilter({ type: value as 'all' | ResourceFormat })}
            >
              <SelectTrigger className="h-7 w-24 text-xs" aria-label="按文件类型筛选">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">全部类型</SelectItem>
                {meta.types.map(type => (
                  <SelectItem key={type} value={type}>
                    {FORMAT_LABEL[type]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <div className="relative w-48">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                type="search"
                value={filter.query}
                onChange={event => updateFilter({ query: event.target.value })}
                placeholder="搜索文件名"
                aria-label="搜索文件名"
                className="h-7 pl-8 text-xs"
              />
            </div>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-1">
            <span className="mr-1 shrink-0 text-xs text-muted-foreground">状态</span>
            {statusOptions.map(option => (
              <Button
                key={option.key}
                variant="ghost"
                size="sm"
                pressed={filter.status === option.key}
                onClick={() => updateFilter({ status: option.key })}
              >
                {option.label} <span className="opacity-60">{option.count}</span>
              </Button>
            ))}
            {renderQuickActions()}
          </div>
        </div>

        {loadingAll && allViews.length === 0 ? (
          <div className="px-4 py-10 text-center text-sm text-muted-foreground">
            正在读取处理状态…
          </div>
        ) : listError && allViews.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 px-4 py-10 text-sm text-destructive">
            <span>读取处理状态失败：{readReason(listError)}</span>
            <Button variant="outline" size="sm" onClick={() => void loadAll()}>
              重试
            </Button>
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="px-4 py-10 text-center text-sm text-muted-foreground">
            {stageRows.length === 0 ? '暂时没有适用资料' : '没有符合筛选条件的资料'}
          </div>
        ) : (
          <div className="mt-2 pb-2">
            {groups.map(group => {
              const groupKey = stage + ':' + group.key;
              const expanded = isGroupExpanded(groupKey);
              const GroupIcon = GROUP_ICONS[group.key];
              const headerTone =
                group.key === 'running'
                  ? 'bg-info-surface/70'
                  : group.key === 'error'
                    ? 'bg-danger-surface/55'
                    : group.key === 'stale'
                      ? 'bg-warn-surface'
                      : group.key === 'done'
                        ? 'bg-success-surface'
                        : 'bg-warn-surface/50';
              const iconTone =
                group.key === 'running'
                  ? 'text-info-ink'
                  : group.key === 'error'
                    ? 'text-danger-ink'
                    : group.key === 'stale'
                      ? 'text-warn-ink'
                      : group.key === 'done'
                        ? 'text-success-ink'
                        : 'text-warn-ink';
              const subLabels = processingGroupSubLabels(group.rows, stage, group.key);
              const groupSelectedRows = group.rows.filter(row => selected.has(row.resourceId));
              const batchActions = getGroupBatchActions(groupSelectedRows, stage, group.key);
              return (
                <div key={group.key} className="mx-4 mt-1 first:mt-0">
                  <div
                    className={cn(
                      'flex h-10 items-center gap-1.5 rounded-md px-2 text-xs',
                      headerTone
                    )}
                  >
                    <Button
                      variant="ghost"
                      size="xs"
                      icon
                      aria-label={expanded ? `折叠${group.label}` : `展开${group.label}`}
                      aria-expanded={expanded}
                      onClick={() => toggleGroup(group.key)}
                    >
                      <ChevronRight
                        className={cn(
                          'size-3.5 text-muted-foreground transition-transform',
                          expanded && 'rotate-90'
                        )}
                      />
                    </Button>
                    <GroupIcon className={cn('size-4 shrink-0', iconTone)} aria-hidden />
                    <span className="font-medium text-foreground">{group.label}</span>
                    <span className="tabular-nums text-muted-foreground">{group.rows.length}</span>
                    {subLabels.map(sub => (
                      <span key={sub.key} className="text-muted-foreground">
                        {sub.label}
                      </span>
                    ))}
                    <span className="flex-1" />
                    {batchActions.map(batch => {
                      const allowed = capabilityOf(batch.action, capabilities);
                      const busy = batch.targets.some(row => busyIds.has(row.resourceId));
                      const danger = batch.action.variant === 'danger';
                      const primary = batch.action.variant === 'primary';
                      return (
                        <Button
                          key={batch.key}
                          variant={primary ? 'solid' : 'outline'}
                          tone={danger ? 'danger' : 'default'}
                          size="xs"
                          disabled={!allowed || busy || anyBusy}
                          title={
                            !allowed
                              ? '模型未配置，暂时不能执行该操作'
                              : expanded
                                ? undefined
                                : batch.label
                          }
                          onClick={() =>
                            requestTargets(
                              batch.targets.map(row => ({
                                resourceId: row.resourceId,
                                command: batch.action.command,
                              })),
                              batch.action.confirm
                            )
                          }
                        >
                          {batch.label} {batch.targets.length}
                        </Button>
                      );
                    })}
                  </div>

                  {expanded &&
                    group.rows.map(view => renderStatusRow(view, describeStageCell(view, stage)))}
                </div>
              );
            })}

            {filter.status === 'all' &&
              blockedGroups.map(group => {
                const key = stage + ':blocked:' + group.key;
                const expanded = isGroupExpanded(key);
                return (
                  <div key={key} className="mx-4 mt-1 first:mt-0">
                    <div className="flex h-10 items-center gap-1.5 rounded-md bg-warn-surface/50 px-2 text-xs">
                      <Button
                        variant="ghost"
                        size="xs"
                        icon
                        aria-label={expanded ? `折叠${group.label}` : `展开${group.label}`}
                        aria-expanded={expanded}
                        onClick={() => toggleGroupKey(key)}
                      >
                        <ChevronRight
                          className={cn(
                            'size-3.5 text-muted-foreground transition-transform',
                            expanded && 'rotate-90'
                          )}
                        />
                      </Button>
                      <Clock className="size-4 shrink-0 text-warn-ink" aria-hidden />
                      <span className="font-medium text-foreground">{group.label}</span>
                      <span className="tabular-nums text-muted-foreground">
                        {group.rows.length}
                      </span>
                      <span className="flex-1" />
                    </div>
                    {expanded && group.rows.map(view => renderStatusRow(view, null))}
                  </div>
                );
              })}
          </div>
        )}
      </div>

      <footer className="flex h-9 shrink-0 items-center justify-end border-t border-stroke-3 px-3 text-xs text-muted-foreground">
        <span>
          {hiddenCount > 0 ? `已隐藏 ${hiddenCount} 个不适用资料` : '全部资料均适用当前阶段'}
        </span>
      </footer>

      {detailResource && (
        <LibraryDetailDialog
          resource={detailResource}
          pathLabel={detailFolderPath}
          ocrLabel={detailOcr?.label}
          ocrTone={detailOcr?.tone}
          onClose={() => setDetailResource(null)}
          onOpen={resource => {
            openPreview({ resourceId: resource.id, name: resource.name });
            setDetailResource(null);
          }}
          onToggleStar={resource => void toggleDetailStar(resource)}
        />
      )}

      <AlertDialog
        open={pendingConfirm !== null}
        onOpenChange={open => {
          if (!open) setPendingConfirm(null);
        }}
      >
        <AlertDialogContent onCloseAutoFocus={event => event.preventDefault()}>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pendingConfirm
                ? `${pendingConfirm.title} ${pendingConfirm.targets.length} 项？`
                : ''}
            </AlertDialogTitle>
            <AlertDialogDescription>{pendingConfirm?.description}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              disabled={anyBusy}
              onClick={() => {
                if (!pendingConfirm) return;
                const { targets } = pendingConfirm;
                setPendingConfirm(null);
                void runCommands(targets);
              }}
            >
              确认
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {settingsOpen && (
        <SettingsDialog open onOpenChange={setSettingsOpen} initialSection={settingsSection} />
      )}
    </section>
  );
}
