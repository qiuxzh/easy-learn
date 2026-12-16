import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react';
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  pointerWithin,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import {
  ArrowUpDown,
  Check,
  ChevronRight,
  ExternalLink,
  Eye,
  Filter,
  FolderInput,
  Layers,
  MoreHorizontal,
  PanelLeft,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  ScanText,
  Square,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { IconButton } from '@/components/ui/icon-button';
import { Input } from '@/components/ui/input';
import { SegmentedToggle } from '@/components/ui/segmented-toggle';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@/components/ui/context-menu';
import {
  LIBRARY_ROOT_KEY,
  useLibraryStore,
  type LibraryBatchOutcome,
} from '@/stores/library-store';
import { useTabsStore } from '@/stores/tabs-store';
import { useTaskStore } from '@/stores/task-store';
import { LibraryBreadcrumbDrop, LibraryDragItem } from '@/components/LibraryDragItem';
import { LibraryDetailDialog } from '@/components/LibraryDetailDialog';
import { LibraryToolbar } from '@/components/LibraryToolbar';
import { useTabActive } from '@/components/layout/TabActivityContext';
import { ResourceIcon } from '@/components/ResourceIcon';
import { FORMAT_LABEL, formatBytes, formatDate } from '@/utils/library-format';
import { matchesLibraryQuickFilter } from '@/utils/library-quick-filter';
import {
  collectOcrTasks,
  describeOcrTaskFailure,
  ocrStatusLabel,
  ocrStatusTone,
  resolveOcrProgress,
  resolveOcrStatus,
} from '@/utils/library-ocr';
import type { ResourceDTO, ResourceFormat, ResourceSort } from '@shared/types/library';
import type { TaskOpResult } from '@shared/types/task';

/** 工具栏排序项的展示名。 */
const SORT_LABEL: Record<ResourceSort, string> = {
  name: '名称',
  size: '大小',
  updatedAt: '修改时间',
};

/** 类型过滤选项；all 表示不过滤。 */
const FILTER_OPTIONS: Array<{ value: 'all' | ResourceFormat; label: string }> = [
  { value: 'all', label: '全部类型' },
  { value: 'pdf', label: 'PDF' },
  { value: 'epub', label: 'EPUB' },
  { value: 'md', label: 'MD' },
  { value: 'txt', label: 'TXT' },
];

/** 当前打开的对话框。 */
type ActiveDialog =
  | { kind: 'create' }
  | { kind: 'rename'; item: ResourceDTO }
  | { kind: 'move'; items: ResourceDTO[] }
  | null;

/** 一个可展开的目录选项节点。 */
function PickerFolder({
  folder,
  depth,
  value,
  onChange,
}: {
  folder: ResourceDTO;
  depth: number;
  value: string | null;
  onChange: (id: string | null) => void;
}) {
  const children = useLibraryStore(s => s.childrenCache[folder.id]);
  const loadChildren = useLibraryStore(s => s.loadChildren);
  const [open, setOpen] = useState(false);
  const subFolders = (children ?? []).filter(item => item.kind === 'folder');

  function toggle(): void {
    if (!open && !children) void loadChildren(folder.id);
    setOpen(value => !value);
  }

  return (
    <div>
      <PickerRow
        id={folder.id}
        name={folder.name}
        depth={depth}
        value={value}
        onChange={onChange}
        expanded={open}
        onToggle={toggle}
      />
      {open &&
        subFolders.map(child => (
          <PickerFolder
            key={child.id}
            folder={child}
            depth={depth + 1}
            value={value}
            onChange={onChange}
          />
        ))}
    </div>
  );
}

/** 目录选择的一行。 */
function PickerRow({
  id,
  name,
  depth,
  value,
  onChange,
  expanded,
  onToggle,
}: {
  id: string | null;
  name: string;
  depth: number;
  value: string | null;
  onChange: (id: string | null) => void;
  expanded?: boolean;
  onToggle?: () => void;
}) {
  return (
    <div className="flex h-8 items-center gap-1 rounded-md px-1 hover:bg-secondary">
      <button
        type="button"
        aria-label={expanded ? '收起目录' : '展开目录'}
        className={cn(
          'flex h-6 w-5 shrink-0 items-center justify-center text-muted-foreground',
          !onToggle && 'invisible'
        )}
        onClick={onToggle}
      >
        <ChevronRight className={cn('h-3.5 w-3.5 transition-transform', expanded && 'rotate-90')} />
      </button>
      <button
        type="button"
        className="flex min-w-0 flex-1 items-center gap-2 text-left text-sm"
        style={{ paddingLeft: depth * 10 }}
        onClick={() => onChange(id)}
      >
        {value === id ? (
          <Check className="h-3.5 w-3.5 shrink-0" />
        ) : (
          <span className="h-3.5 w-3.5 shrink-0" />
        )}
        <ResourceIcon kind="folder" size="sm" className="shrink-0" />
        <span className="truncate">{name}</span>
      </button>
    </div>
  );
}

/** 移动到对话框里的目录树。 */
function FolderPicker({
  value,
  onChange,
}: {
  value: string | null;
  onChange: (id: string | null) => void;
}) {
  const rootChildren = useLibraryStore(s => s.childrenCache[LIBRARY_ROOT_KEY]);
  const rootFolders = (rootChildren ?? []).filter(item => item.kind === 'folder');
  const loadChildren = useLibraryStore(s => s.loadChildren);

  useEffect(() => {
    void loadChildren(null);
  }, [loadChildren]);

  return (
    <div className="max-h-56 overflow-auto rounded-md border border-stroke-3 p-1">
      <PickerRow id={null} name="资料库" depth={0} value={value} onChange={onChange} />
      {rootFolders.map(folder => (
        <PickerFolder key={folder.id} folder={folder} depth={1} value={value} onChange={onChange} />
      ))}
    </div>
  );
}

/**
 * 资料库主区：工具栏、文件夹行、文件网格与详情视图，以及重命名/移动/删除对话框。
 */
export function LibraryBrowser({
  sidebarOpen,
  onToggleSidebar,
}: {
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
}) {
  const path = useLibraryStore(s => s.path);
  const items = useLibraryStore(s => s.items);
  const viewMode = useLibraryStore(s => s.viewMode);
  const sort = useLibraryStore(s => s.sort);
  const direction = useLibraryStore(s => s.direction);
  const formats = useLibraryStore(s => s.formats);
  const selectedIds = useLibraryStore(s => s.selectedIds);
  const quickFilter = useLibraryStore(s => s.quickFilter);
  const setQuickFilter = useLibraryStore(s => s.setQuickFilter);
  const loading = useLibraryStore(s => s.loading);
  const error = useLibraryStore(s => s.error);
  const importing = useLibraryStore(s => s.importing);

  const refresh = useLibraryStore(s => s.refresh);
  const openFolder = useLibraryStore(s => s.openFolder);
  const setSort = useLibraryStore(s => s.setSort);
  const setFormats = useLibraryStore(s => s.setFormats);
  const setViewMode = useLibraryStore(s => s.setViewMode);
  const select = useLibraryStore(s => s.select);
  const importFiles = useLibraryStore(s => s.importFiles);
  const createFolder = useLibraryStore(s => s.createFolder);
  const renameResource = useLibraryStore(s => s.renameResource);
  const moveResources = useLibraryStore(s => s.moveResources);
  const deleteResources = useLibraryStore(s => s.deleteResources);
  const setStarred = useLibraryStore(s => s.setStarred);
  const startOcr = useLibraryStore(s => s.startOcr);
  const loadResourceStates = useLibraryStore(s => s.loadResourceStates);
  const resourceStates = useLibraryStore(s => s.resourceStates);
  const tasks = useTaskStore(s => s.tasks);

  const ocrTasks = useMemo(() => collectOcrTasks(tasks), [tasks]);
  // 列表要显示分片数，所以 pdf 与 epub 都要读状态；识别状态仍只在 PDF 上展示。
  const stateIds = useMemo(
    () =>
      items
        .filter(item => item.kind === 'file' && (item.format === 'pdf' || item.format === 'epub'))
        .map(item => item.id),
    [items]
  );
  const [detailId, setDetailId] = useState<string | null>(null);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const selectionAnchorRef = useRef<string | null>(null);
  const dragGuardRef = useRef(false);
  const tabActive = useTabActive();
  const detailResource = useMemo(
    () => (detailId ? (items.find(item => item.id === detailId) ?? null) : null),
    [items, detailId]
  );
  const detailOcr = detailResource ? getOcrView(detailResource) : null;
  const singleDetailItem = useMemo(
    () =>
      selectedIds.length === 1
        ? (items.find(item => item.id === selectedIds[0] && item.kind === 'file') ?? null)
        : null,
    [items, selectedIds]
  );
  const multiSelectedItems = useMemo(
    () => (selectedIds.length > 1 ? items.filter(item => selectedIds.includes(item.id)) : []),
    [items, selectedIds]
  );

  useEffect(() => {
    if (stateIds.length > 0) void loadResourceStates(stateIds);
  }, [stateIds, loadResourceStates]);

  const previousOcrTaskIds = useRef<Set<string>>(new Set());
  useEffect(() => {
    const current = new Set(tasks.filter(task => task.taskType === 'ocr-pdf').map(task => task.id));
    const hasSettled = [...previousOcrTaskIds.current].some(id => !current.has(id));
    previousOcrTaskIds.current = current;
    if (hasSettled && stateIds.length > 0) void loadResourceStates(stateIds);
  }, [tasks, stateIds, loadResourceStates]);

  const [dialog, setDialog] = useState<ActiveDialog>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [deleteTargets, setDeleteTargets] = useState<ResourceDTO[]>([]);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [draggedItems, setDraggedItems] = useState<ResourceDTO[]>([]);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const activeMenuId =
    openMenuId &&
    (openMenuId === 'sort' ||
      openMenuId === 'filter' ||
      (openMenuId.startsWith('item:') &&
        items.some(item => item.id === openMenuId.slice('item:'.length))))
      ? openMenuId
      : null;
  const hasOpenOverlay =
    dialogOpen ||
    deleteOpen ||
    detailId !== null ||
    activeMenuId !== null ||
    draggedItems.length > 0;

  useEffect(() => {
    if (hasOpenOverlay) return;
    const release = (): void => {
      if (document.body.style.pointerEvents === 'none') document.body.style.pointerEvents = '';
    };
    release();
    if (!tabActive) return;
    const observer = new MutationObserver(release);
    observer.observe(document.body, { attributes: true, attributeFilter: ['style'] });
    const timer = window.setTimeout(release, 400);
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
    };
  }, [hasOpenOverlay, tabActive]);

  useEffect(
    () => () => {
      document.body.style.pointerEvents = '';
    },
    []
  );

  useEffect(() => {
    if (draggedItems.length === 0) return;

    function releaseStuckDrag(): void {
      window.setTimeout(() => {
        if (!dragGuardRef.current) return;
        dragGuardRef.current = false;
        document.body.style.pointerEvents = '';
        setDraggedItems([]);
      }, 300);
    }

    window.addEventListener('pointerup', releaseStuckDrag, true);
    window.addEventListener('mouseup', releaseStuckDrag, true);
    window.addEventListener('blur', releaseStuckDrag, true);
    return () => {
      window.removeEventListener('pointerup', releaseStuckDrag, true);
      window.removeEventListener('mouseup', releaseStuckDrag, true);
      window.removeEventListener('blur', releaseStuckDrag, true);
    };
  }, [draggedItems.length]);

  const [draftName, setDraftName] = useState('');
  const [moveTarget, setMoveTarget] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const activeFilter: 'all' | ResourceFormat = formats.at(0) ?? 'all';
  const breadcrumb = path;
  const visibleItems = useMemo(() => {
    if (quickFilter === 'all') return items;
    const filtered = items.filter(item => matchesLibraryQuickFilter(item, quickFilter));
    if (quickFilter === 'recent') {
      return filtered.sort((left, right) => (right.lastOpenedAt ?? 0) - (left.lastOpenedAt ?? 0));
    }
    return filtered;
  }, [items, quickFilter]);
  const quickFilterLabel =
    quickFilter === 'favorites' ? '收藏' : quickFilter === 'recent' ? '最近打开' : '资料库';

  useEffect(() => {
    if (selectedIds.length === 0) return;
    const visibleIds = new Set(visibleItems.map(item => item.id));
    const next = selectedIds.filter(id => visibleIds.has(id));
    if (next.length !== selectedIds.length) select(next);
  }, [selectedIds, select, visibleItems]);
  const deleteTitle =
    deleteTargets.length === 1
      ? `删除「${deleteTargets[0]?.name ?? ''}」？`
      : `删除 ${deleteTargets.length} 项？`;
  const hasDeleteFolder = deleteTargets.some(item => item.kind === 'folder');

  function handleMenuOpenChange(id: string, open: boolean): void {
    setOpenMenuId(current => (open ? id : current === id ? null : current));
  }

  function getActionItems(item: ResourceDTO): ResourceDTO[] {
    return selectedIds.includes(item.id)
      ? items.filter(candidate => selectedIds.includes(candidate.id))
      : [item];
  }

  function handleItemClick(item: ResourceDTO, event: ReactMouseEvent<HTMLElement>): void {
    if (dragGuardRef.current) return;
    if (event.shiftKey && selectionAnchorRef.current) {
      const anchorIndex = visibleItems.findIndex(
        candidate => candidate.id === selectionAnchorRef.current
      );
      const currentIndex = visibleItems.findIndex(candidate => candidate.id === item.id);
      if (anchorIndex >= 0 && currentIndex >= 0) {
        const [start, end] =
          anchorIndex <= currentIndex ? [anchorIndex, currentIndex] : [currentIndex, anchorIndex];
        select(visibleItems.slice(start, end + 1).map(candidate => candidate.id));
        return;
      }
    }

    if (event.metaKey || event.ctrlKey) {
      const next = selectedIds.includes(item.id)
        ? selectedIds.filter(id => id !== item.id)
        : [...selectedIds, item.id];
      select(next);
      selectionAnchorRef.current = item.id;
      return;
    }

    select([item.id]);
    selectionAnchorRef.current = item.id;
  }

  function openPreview(item: ResourceDTO): void {
    useTabsStore.getState().addTab('preview', { resourceId: item.id, title: item.name });
  }

  function openDetail(item: ResourceDTO): void {
    setOpenMenuId(null);
    select([item.id]);
    setDetailId(item.id);
  }

  function handleItemDoubleClick(item: ResourceDTO): void {
    setDetailId(null);

    if (item.kind === 'folder') {
      void openFolder(item.id);
      return;
    }

    openPreview(item);
  }

  function openRename(item: ResourceDTO): void {
    setOpenMenuId(null);
    setDraftName(item.name);
    setDialog({ kind: 'rename', item });
    setDialogOpen(true);
  }

  function openMove(item: ResourceDTO): void {
    setOpenMenuId(null);
    const targets = getActionItems(item);
    setMoveTarget(targets[0]?.parentId ?? null);
    setDialog({ kind: 'move', items: targets });
    setDialogOpen(true);
  }

  function openDelete(item: ResourceDTO): void {
    setOpenMenuId(null);
    const targets = getActionItems(item);
    select(targets.map(target => target.id));
    setDeleteTargets(targets);
    setDeleteOpen(true);
  }

  function openCreate(): void {
    setOpenMenuId(null);
    setDraftName('');
    setDialog({ kind: 'create' });
    setDialogOpen(true);
  }

  async function handleCreate(): Promise<void> {
    const name = draftName.trim();
    if (!name) return;
    setBusy(true);
    const message = await createFolder(name);
    setBusy(false);
    if (message) toast.error(message);
    else {
      toast.success('已新建文件夹');
      setDialogOpen(false);
    }
  }

  async function handleRename(): Promise<void> {
    if (!dialog || dialog.kind !== 'rename') return;
    const name = draftName.trim();
    if (!name) return;
    setBusy(true);
    const message = await renameResource(dialog.item.id, name);
    setBusy(false);
    if (message) toast.error(message);
    else {
      setDialogOpen(false);
    }
  }

  function notifyBatchOutcome(action: '移动' | '删除', outcome: LibraryBatchOutcome): void {
    if (outcome.error) {
      toast.error(outcome.error);
      return;
    }
    if (outcome.failed.length > 0) {
      const reasons = outcome.failed
        .slice(0, 2)
        .map(item => item.reason)
        .join('；');
      toast.error(
        `已${action} ${outcome.succeededCount} 项，${outcome.failed.length} 项失败${reasons ? `：${reasons}` : ''}`
      );
      return;
    }
    toast.success(
      outcome.succeededCount > 1 ? `已${action} ${outcome.succeededCount} 项` : `已${action}`
    );
  }

  async function handleMove(): Promise<void> {
    if (!dialog || dialog.kind !== 'move') return;
    setBusy(true);
    const outcome = await moveResources(
      dialog.items.map(item => item.id),
      moveTarget
    );
    setBusy(false);
    notifyBatchOutcome('移动', outcome);
    if (!outcome.error) setDialogOpen(false);
  }

  async function handleDelete(): Promise<void> {
    if (deleteTargets.length === 0) return;
    setBusy(true);
    const outcome = await deleteResources(deleteTargets.map(item => item.id));
    setBusy(false);
    notifyBatchOutcome('删除', outcome);
    if (!outcome.error) setDeleteOpen(false);
  }

  async function handleImport(): Promise<void> {
    const message = await importFiles();
    if (message) {
      toast.error(message);
      return;
    }
    const result = useLibraryStore.getState().lastImport;
    if (!result || result.canceled) return;
    if (result.imported.length > 0) toast.success(`已导入 ${result.imported.length} 个文件`);
    if (result.rejected.length > 0) toast.error(`${result.rejected.length} 个文件未导入`);
  }

  async function toggleStarred(item: ResourceDTO): Promise<void> {
    const message = await setStarred(item.id, !item.starred);
    if (message) toast.error(message);
  }

  function getOcrView(item: ResourceDTO) {
    if (item.kind !== 'file' || item.format !== 'pdf') return null;
    const task = ocrTasks.get(item.id);
    const state = resourceStates[item.id];
    const status = resolveOcrStatus(task, state);
    const progress = resolveOcrProgress(task, state?.ocr);
    return {
      task,
      state,
      status,
      progress,
      label: ocrStatusLabel(status, progress),
      tone: ocrStatusTone(status),
    };
  }

  useEffect(() => {
    function handleLibraryKey(event: KeyboardEvent): void {
      if (event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      const editing = target?.closest('input, textarea, select, [contenteditable="true"]');

      if (event.key === 'Escape' && !detailId) {
        useLibraryStore.getState().select([]);
        return;
      }

      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'a' && !editing) {
        if (dialogOpen || deleteOpen) return;
        event.preventDefault();
        useLibraryStore.getState().select(visibleItems.map(item => item.id));
        return;
      }

      if (event.key !== ' ') return;
      if (
        target?.closest(
          'input, textarea, select, button, a, [role="menuitem"], [contenteditable="true"]'
        )
      )
        return;
      if (dialogOpen || deleteOpen) return;
      if (detailId) {
        event.preventDefault();
        setDetailId(null);
        return;
      }
      if (selectedIds.length !== 1) return;
      const item = items.find(candidate => candidate.id === selectedIds[0]);
      if (!item || item.kind !== 'file') return;
      event.preventDefault();
      useLibraryStore.getState().select([item.id]);
      setDetailId(item.id);
    }

    window.addEventListener('keydown', handleLibraryKey, true);
    return () => window.removeEventListener('keydown', handleLibraryKey, true);
  }, [deleteOpen, dialogOpen, items, detailId, selectedIds, visibleItems]);

  function handleDragStart({ active }: DragStartEvent): void {
    const data = active.data.current as { item?: ResourceDTO } | undefined;
    const item = data?.item;
    if (!item) return;
    dragGuardRef.current = true;

    const targets = selectedIds.includes(item.id)
      ? items.filter(candidate => selectedIds.includes(candidate.id))
      : [item];
    if (!selectedIds.includes(item.id)) select([item.id]);
    setDraggedItems(targets);
  }

  function handleDragEnd({ over }: DragEndEvent): void {
    const targets = draggedItems;
    setDraggedItems([]);
    document.body.style.pointerEvents = '';
    window.setTimeout(() => {
      dragGuardRef.current = false;
    }, 100);
    if (!over || targets.length === 0) return;

    const overId = String(over.id);
    if (!overId.startsWith('folder:')) return;
    const parentId = overId === 'folder:root' ? null : overId.slice('folder:'.length);
    if (targets.every(item => item.parentId === parentId)) return;

    void moveResources(
      targets.map(item => item.id),
      parentId
    ).then(outcome => notifyBatchOutcome('移动', outcome));
  }

  async function handleOcrStart(item: ResourceDTO, restart = false): Promise<void> {
    try {
      await startOcr(item.id, restart);
      toast.success(restart ? '已重新开始识别' : '已开始识别');
    } catch (error) {
      toast.error(String(error));
    }
  }

  async function handleOcrTaskAction(
    item: ResourceDTO,
    action: 'pause' | 'resume' | 'cancel' | 'retry'
  ): Promise<void> {
    const task = getOcrView(item)?.task;
    if (!task) return;

    const result: TaskOpResult = await useTaskStore.getState()[action](task.id);
    if (result.ok) {
      const message =
        action === 'pause'
          ? '已暂停'
          : action === 'resume'
            ? '已继续'
            : action === 'cancel'
              ? '已取消识别'
              : '已重新排队';
      toast.success(message);
    } else {
      toast.error(describeOcrTaskFailure(result.reason));
    }
  }

  function renderMenuItems(item: ResourceDTO): ReactNode {
    const ocr = getOcrView(item);
    const targets = getActionItems(item);
    const multiple = targets.length > 1;
    return (
      <>
        {!multiple && (
          <ContextMenuItem onSelect={() => openDetail(item)}>
            <Eye className="h-4 w-4" />
            详情
          </ContextMenuItem>
        )}
        {!multiple && (
          <ContextMenuItem onSelect={() => openRename(item)}>
            <Pencil className="h-4 w-4" />
            重命名
          </ContextMenuItem>
        )}
        <ContextMenuItem onSelect={() => openMove(item)}>
          <FolderInput className="h-4 w-4" />
          {multiple ? `移动 ${targets.length} 项…` : '移动到…'}
        </ContextMenuItem>
        {!multiple && (
          <ContextMenuItem onSelect={() => void toggleStarred(item)}>
            <Star className="h-4 w-4" />
            {item.starred ? '取消收藏' : '收藏'}
          </ContextMenuItem>
        )}
        {!multiple && ocr && (
          <>
            {!ocr.task && (ocr.status === 'idle' || ocr.status === 'partial') && (
              <ContextMenuItem onSelect={() => void handleOcrStart(item)}>
                <ScanText className="h-4 w-4" />
                {ocr.status === 'idle' ? '识别文字' : '继续识别'}
              </ContextMenuItem>
            )}
            {ocr.task?.status === 'running' && (
              <>
                <ContextMenuItem onSelect={() => void handleOcrTaskAction(item, 'pause')}>
                  <Pause className="h-4 w-4" />
                  暂停识别
                </ContextMenuItem>
                <ContextMenuItem onSelect={() => void handleOcrTaskAction(item, 'cancel')}>
                  <Square className="h-4 w-4" />
                  取消识别
                </ContextMenuItem>
              </>
            )}
            {ocr.task?.status === 'paused' && (
              <>
                <ContextMenuItem onSelect={() => void handleOcrTaskAction(item, 'resume')}>
                  <Play className="h-4 w-4" />
                  继续识别
                </ContextMenuItem>
                <ContextMenuItem onSelect={() => void handleOcrTaskAction(item, 'cancel')}>
                  <Square className="h-4 w-4" />
                  取消识别
                </ContextMenuItem>
              </>
            )}
            {ocr.task?.status === 'queued' && (
              <ContextMenuItem onSelect={() => void handleOcrTaskAction(item, 'cancel')}>
                <Square className="h-4 w-4" />
                取消识别
              </ContextMenuItem>
            )}
            {ocr.task?.status === 'failed' && (
              <ContextMenuItem onSelect={() => void handleOcrTaskAction(item, 'retry')}>
                <RotateCcw className="h-4 w-4" />
                重试识别
              </ContextMenuItem>
            )}
          </>
        )}
        <ContextMenuSeparator />
        <ContextMenuItem className="text-destructive" onSelect={() => openDelete(item)}>
          <Trash2 className="h-4 w-4" />
          {multiple ? `删除 ${targets.length} 项` : '删除'}
        </ContextMenuItem>
      </>
    );
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={pointerWithin}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      onDragCancel={() => {
        dragGuardRef.current = false;
        document.body.style.pointerEvents = '';
        setDraggedItems([]);
      }}
    >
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
          navigation={
            <div className="flex min-w-0 items-center gap-1 text-sm">
              {breadcrumb.map((segment, index) => {
                const last = index === breadcrumb.length - 1;
                return (
                  <LibraryBreadcrumbDrop
                    key={segment.id ?? 'root'}
                    folderId={segment.id}
                    disabled={last}
                    className="flex min-w-0 items-center gap-1"
                  >
                    {index > 0 && (
                      <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    )}
                    {last ? (
                      <span className="truncate font-medium">{segment.name}</span>
                    ) : (
                      <button
                        type="button"
                        className="truncate text-muted-foreground hover:text-foreground"
                        onClick={() => void openFolder(segment.id)}
                      >
                        {segment.name}
                      </button>
                    )}
                  </LibraryBreadcrumbDrop>
                );
              })}
            </div>
          }
          actions={
            <>
              <div className="flex items-center gap-1">
                {quickFilter !== 'recent' && (
                  <DropdownMenu onOpenChange={open => handleMenuOpenChange('sort', open)}>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="sm">
                        <ArrowUpDown className="h-4 w-4" />
                        {SORT_LABEL[sort]}
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {(Object.keys(SORT_LABEL) as ResourceSort[]).map(key => (
                        <DropdownMenuItem key={key} onSelect={() => void setSort(key, direction)}>
                          {sort === key ? (
                            <Check className="h-4 w-4" />
                          ) : (
                            <span className="h-4 w-4" />
                          )}
                          {SORT_LABEL[key]}
                        </DropdownMenuItem>
                      ))}
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onSelect={() => void setSort(sort, 'asc')}>
                        {direction === 'asc' ? (
                          <Check className="h-4 w-4" />
                        ) : (
                          <span className="h-4 w-4" />
                        )}
                        升序
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => void setSort(sort, 'desc')}>
                        {direction === 'desc' ? (
                          <Check className="h-4 w-4" />
                        ) : (
                          <span className="h-4 w-4" />
                        )}
                        降序
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
                <DropdownMenu onOpenChange={open => handleMenuOpenChange('filter', open)}>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" size="sm">
                      <Filter className="h-4 w-4" />
                      {FILTER_OPTIONS.find(option => option.value === activeFilter)?.label}
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {FILTER_OPTIONS.map(option => (
                      <DropdownMenuItem
                        key={option.value}
                        onSelect={() =>
                          void setFormats(option.value === 'all' ? [] : [option.value])
                        }
                      >
                        {activeFilter === option.value ? (
                          <Check className="h-4 w-4" />
                        ) : (
                          <span className="h-4 w-4" />
                        )}
                        {option.label}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
              {quickFilter === 'all' && (
                <>
                  <span className="h-4 w-px bg-stroke-3" />
                  <Button variant="outline" size="sm" onClick={openCreate}>
                    <Plus className="h-4 w-4" />
                    新建文件夹
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void handleImport()}
                    disabled={importing}
                  >
                    <Upload className="h-4 w-4" />
                    导入
                  </Button>
                </>
              )}
            </>
          }
          trailing={
            <IconButton label="刷新" onClick={() => void refresh()} disabled={loading}>
              <RefreshCw className="h-4 w-4" />
            </IconButton>
          }
        />

        <div className="relative min-h-0 flex-1">
          <div className="relative h-full overflow-auto p-3">
            {loading ? (
              <div className="text-sm text-muted-foreground">正在加载…</div>
            ) : error ? (
              <div className="flex items-center gap-2 text-sm text-destructive">
                {error}
                <Button variant="ghost" size="sm" onClick={() => void refresh()}>
                  重试
                </Button>
              </div>
            ) : items.length === 0 && quickFilter === 'all' ? (
              <div className="flex h-full flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
                <span>这里还没有内容</span>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" onClick={() => void handleImport()}>
                    导入文件
                  </Button>
                  <Button variant="outline" size="sm" onClick={openCreate}>
                    新建文件夹
                  </Button>
                </div>
              </div>
            ) : visibleItems.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
                <span>
                  当前目录没有{quickFilter === 'recent' ? '最近打开条目' : quickFilterLabel}
                </span>
                <Button variant="ghost" size="sm" onClick={() => setQuickFilter('all')}>
                  清除筛选
                </Button>
              </div>
            ) : viewMode === 'grid' ? (
              <div className="flex flex-wrap gap-1">
                {visibleItems.map(item => {
                  const ocr = getOcrView(item);
                  const targets = getActionItems(item);
                  const multiple = targets.length > 1;
                  return (
                    <ContextMenu
                      key={item.id}
                      onOpenChange={open => handleMenuOpenChange(`item:${item.id}`, open)}
                    >
                      <ContextMenuTrigger asChild>
                        <LibraryDragItem
                          item={item}
                          className="w-24 shrink-0 select-none"
                          onContextMenu={() => {
                            if (!selectedIds.includes(item.id)) select([item.id]);
                          }}
                        >
                          <div
                            role="button"
                            tabIndex={0}
                            className={cn(
                              'group relative flex h-28 w-full flex-col items-center justify-center gap-0.5 rounded-md p-1 select-none hover:bg-secondary focus:outline-none focus-visible:outline-none',
                              selectedIds.includes(item.id) && 'bg-secondary'
                            )}
                            onClick={event => handleItemClick(item, event)}
                            onDoubleClick={() => handleItemDoubleClick(item)}
                            onKeyDown={event => {
                              if (event.key === 'Enter') {
                                event.preventDefault();
                                handleItemDoubleClick(item);
                              }
                            }}
                          >
                            <div className="relative">
                              <ResourceIcon kind={item.kind} format={item.format} />
                              {item.starred && (
                                <span
                                  role="img"
                                  aria-label="已收藏"
                                  title="已收藏"
                                  className="absolute -right-2 -bottom-1 inline-flex"
                                >
                                  <Star className="h-3 w-3 fill-current text-warn-ink" />
                                </span>
                              )}
                            </div>
                            <span
                              className="line-clamp-2 w-full text-center text-xs leading-4"
                              title={item.name}
                            >
                              {item.name}
                            </span>
                            <div className="absolute top-1 left-1 flex items-center gap-0.5">
                              {ocr && (
                                <span
                                  role="img"
                                  aria-label={`OCR：${ocr.label}`}
                                  title={`OCR：${ocr.label}`}
                                  className={cn(
                                    'inline-flex',
                                    ocr.status === 'failed'
                                      ? 'text-destructive'
                                      : ocr.status === 'running' || ocr.status === 'queued'
                                        ? 'text-primary'
                                        : ocr.status === 'partial' || ocr.status === 'paused'
                                          ? 'text-warn-ink'
                                          : ocr.status === 'completed'
                                            ? 'text-success-ink'
                                            : 'text-muted-foreground'
                                  )}
                                >
                                  <ScanText className="h-3 w-3" />
                                </span>
                              )}
                              {resourceStates[item.id] && (
                                <span
                                  role="img"
                                  aria-label={
                                    resourceStates[item.id].embedding.stale
                                      ? '向量化：已过期'
                                      : resourceStates[item.id].embedding.vectorCount > 0
                                        ? `向量化：${resourceStates[item.id].embedding.vectorCount} 个`
                                        : '向量化：未生成'
                                  }
                                  title={
                                    resourceStates[item.id].embedding.stale
                                      ? '向量化：已过期'
                                      : resourceStates[item.id].embedding.vectorCount > 0
                                        ? `向量化：${resourceStates[item.id].embedding.vectorCount} 个`
                                        : '向量化：未生成'
                                  }
                                  className={cn(
                                    'inline-flex',
                                    resourceStates[item.id].embedding.stale
                                      ? 'text-warn-ink'
                                      : resourceStates[item.id].embedding.vectorCount > 0
                                        ? 'text-success-ink'
                                        : 'text-muted-foreground'
                                  )}
                                >
                                  <Layers className="h-3 w-3" />
                                </span>
                              )}
                            </div>

                            <DropdownMenu
                              onOpenChange={open => handleMenuOpenChange(`item:${item.id}`, open)}
                            >
                              <DropdownMenuTrigger asChild>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  icon
                                  aria-label="更多"
                                  className="absolute right-0.5 top-0.5 opacity-0 group-hover:opacity-100"
                                  onClick={event => event.stopPropagation()}
                                >
                                  <MoreHorizontal className="h-4 w-4" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                {!multiple && item.kind === 'file' && (
                                  <DropdownMenuItem onSelect={() => openPreview(item)}>
                                    <ExternalLink className="h-4 w-4" />
                                    打开
                                  </DropdownMenuItem>
                                )}
                                {!multiple && (
                                  <DropdownMenuItem onSelect={() => openDetail(item)}>
                                    <Eye className="h-4 w-4" />
                                    详情
                                  </DropdownMenuItem>
                                )}
                                {!multiple && (
                                  <DropdownMenuItem onSelect={() => openRename(item)}>
                                    <Pencil className="h-4 w-4" />
                                    重命名
                                  </DropdownMenuItem>
                                )}
                                <DropdownMenuItem onSelect={() => openMove(item)}>
                                  <FolderInput className="h-4 w-4" />
                                  {multiple ? `移动 ${targets.length} 项…` : '移动到…'}
                                </DropdownMenuItem>
                                {!multiple && (
                                  <DropdownMenuItem onSelect={() => void toggleStarred(item)}>
                                    <Star className="h-4 w-4" />
                                    {item.starred ? '取消收藏' : '收藏'}
                                  </DropdownMenuItem>
                                )}
                                <DropdownMenuSeparator />
                                <DropdownMenuItem
                                  className="text-destructive"
                                  onSelect={() => openDelete(item)}
                                >
                                  <Trash2 className="h-4 w-4" />
                                  {multiple ? `删除 ${targets.length} 项` : '删除'}
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </div>
                        </LibraryDragItem>
                      </ContextMenuTrigger>
                      <ContextMenuContent>{renderMenuItems(item)}</ContextMenuContent>
                    </ContextMenu>
                  );
                })}
              </div>
            ) : (
              <div className="min-w-[560px] text-sm">
                <div className="grid h-7 grid-cols-[minmax(220px,320px)_64px_80px_96px_132px] items-center border-b border-stroke-3 px-2 text-xs text-muted-foreground">
                  <span className="font-medium">名称</span>
                  <span className="font-medium">类型</span>
                  <span className="font-medium">大小</span>
                  <span className="font-medium">修改时间</span>
                  <span className="font-medium">处理状态</span>
                </div>
                {visibleItems.map(item => {
                  const ocr = getOcrView(item);
                  return (
                    <ContextMenu
                      key={item.id}
                      onOpenChange={open => handleMenuOpenChange(`item:${item.id}`, open)}
                    >
                      <ContextMenuTrigger asChild>
                        <LibraryDragItem
                          item={item}
                          className="block"
                          onContextMenu={() => {
                            if (!selectedIds.includes(item.id)) select([item.id]);
                          }}
                        >
                          <div
                            role="button"
                            tabIndex={0}
                            className={cn(
                              'grid h-8 w-full cursor-default grid-cols-[minmax(220px,320px)_64px_80px_96px_132px] items-center border-b border-stroke-3 px-2 select-none hover:bg-secondary focus:outline-none focus-visible:outline-none',
                              selectedIds.includes(item.id) && 'bg-secondary'
                            )}
                            onClick={event => handleItemClick(item, event)}
                            onDoubleClick={() => handleItemDoubleClick(item)}
                            onKeyDown={event => {
                              if (event.key === 'Enter') {
                                event.preventDefault();
                                handleItemDoubleClick(item);
                              }
                            }}
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              {item.kind === 'folder' ? (
                                <ResourceIcon kind="folder" size="sm" />
                              ) : (
                                <ResourceIcon kind="file" format={item.format} size="sm" />
                              )}
                              <span className="truncate">{item.name}</span>
                              {item.starred && (
                                <Star
                                  className="h-3 w-3 shrink-0 fill-current text-warn-ink"
                                  aria-label="已收藏"
                                />
                              )}
                            </div>
                            <span className="text-muted-foreground">
                              {item.kind === 'folder'
                                ? '文件夹'
                                : item.format
                                  ? FORMAT_LABEL[item.format]
                                  : '—'}
                            </span>
                            <span className="text-muted-foreground">
                              {item.kind === 'folder' ? '—' : formatBytes(item.sizeBytes)}
                            </span>
                            <span className="text-muted-foreground">
                              {formatDate(item.updatedAt)}
                            </span>
                            <div>
                              {ocr ? (
                                <div className="flex items-center gap-2">
                                  <Badge variant="outline" tone={ocr.tone}>
                                    {ocr.label}
                                  </Badge>
                                  {ocr.progress && ocr.status === 'running' && (
                                    <span
                                      className="h-1 w-8 overflow-hidden rounded-full bg-muted"
                                      aria-hidden
                                    >
                                      <span
                                        className="block h-full rounded-full bg-primary"
                                        style={{
                                          width: `${Math.round(ocr.progress.ratio * 100)}%`,
                                        }}
                                      />
                                    </span>
                                  )}
                                </div>
                              ) : (
                                <span className="text-muted-foreground">—</span>
                              )}
                            </div>
                          </div>
                        </LibraryDragItem>
                      </ContextMenuTrigger>
                      <ContextMenuContent>{renderMenuItems(item)}</ContextMenuContent>
                    </ContextMenu>
                  );
                })}
              </div>
            )}
          </div>

          <LibraryDetailDialog
            resource={detailResource}
            pathLabel={path.map(segment => segment.name).join(' / ') || '资料库'}
            ocrLabel={detailOcr?.label}
            ocrTone={detailOcr?.tone}
            onClose={() => setDetailId(null)}
            onOpen={item => {
              if (item.kind === 'folder') void openFolder(item.id);
              else openPreview(item);
            }}
            onToggleStar={item => void toggleStarred(item)}
          />
        </div>

        <footer className="flex h-9 shrink-0 items-center gap-2 border-t border-stroke-3 px-3 text-xs text-muted-foreground">
          <span>
            <span className="font-medium text-foreground">{visibleItems.length}</span> 项
          </span>
          <span>·</span>
          <span>{quickFilter === 'all' ? '资料库' : quickFilterLabel}</span>
          <span>·</span>
          <span>
            已选 <span className="font-medium text-foreground">{selectedIds.length}</span> 项
          </span>
          {multiSelectedItems.length > 1 && (
            <div className="flex items-center gap-1">
              <Button variant="outline" size="sm" onClick={() => openMove(multiSelectedItems[0])}>
                <FolderInput className="h-4 w-4" />
                移动
              </Button>
              <Button
                variant="outline"
                tone="danger"
                size="sm"
                onClick={() => openDelete(multiSelectedItems[0])}
              >
                <Trash2 className="h-4 w-4" />
                删除
              </Button>
            </div>
          )}
          <div className="ml-auto flex items-center gap-2">
            {singleDetailItem && (
              <Button
                variant="quiet"
                size="sm"
                title="查看详情（Space）"
                aria-keyshortcuts="Space"
                onClick={() => setDetailId(singleDetailItem.id)}
              >
                详情
                <kbd className="rounded-sm border border-stroke-3 bg-background px-1 text-[10px] leading-4 text-muted-foreground">
                  Space
                </kbd>
              </Button>
            )}
            <SegmentedToggle
              value={viewMode}
              options={[
                { value: 'grid', label: '网格' },
                { value: 'detail', label: '列表' },
              ]}
              onChange={setViewMode}
            />
          </div>
        </footer>

        <Dialog open={dialogOpen && dialog?.kind === 'create'} onOpenChange={setDialogOpen}>
          <DialogContent onCloseAutoFocus={event => event.preventDefault()}>
            <DialogHeader>
              <DialogTitle>新建文件夹</DialogTitle>
            </DialogHeader>
            <Input
              autoFocus
              value={draftName}
              placeholder="文件夹名称"
              onChange={event => setDraftName(event.target.value)}
              onKeyDown={event => {
                if (event.key === 'Enter') void handleCreate();
              }}
            />
            <DialogFooter>
              <Button variant="outline" size="sm" onClick={() => setDialogOpen(false)}>
                取消
              </Button>
              <Button variant="solid" size="sm" disabled={busy} onClick={() => void handleCreate()}>
                创建
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Dialog open={dialogOpen && dialog?.kind === 'rename'} onOpenChange={setDialogOpen}>
          <DialogContent onCloseAutoFocus={event => event.preventDefault()}>
            <DialogHeader>
              <DialogTitle>重命名</DialogTitle>
            </DialogHeader>
            <Input
              autoFocus
              value={draftName}
              onChange={event => setDraftName(event.target.value)}
              onKeyDown={event => {
                if (event.key === 'Enter') void handleRename();
              }}
            />
            <DialogFooter>
              <Button variant="outline" size="sm" onClick={() => setDialogOpen(false)}>
                取消
              </Button>
              <Button variant="solid" size="sm" disabled={busy} onClick={() => void handleRename()}>
                保存
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Dialog open={dialogOpen && dialog?.kind === 'move'} onOpenChange={setDialogOpen}>
          <DialogContent onCloseAutoFocus={event => event.preventDefault()}>
            <DialogHeader>
              <DialogTitle>
                {dialog?.kind === 'move' && dialog.items.length > 1
                  ? `移动 ${dialog.items.length} 项`
                  : '移动到'}
              </DialogTitle>
            </DialogHeader>
            <FolderPicker value={moveTarget} onChange={setMoveTarget} />
            <DialogFooter>
              <Button variant="outline" size="sm" onClick={() => setDialogOpen(false)}>
                取消
              </Button>
              <Button variant="solid" size="sm" disabled={busy} onClick={() => void handleMove()}>
                移动
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
          <AlertDialogContent onCloseAutoFocus={event => event.preventDefault()}>
            <AlertDialogHeader>
              <AlertDialogTitle>{deleteTitle}</AlertDialogTitle>
              <AlertDialogDescription>
                {hasDeleteFolder ? '文件夹将连同其中的内容一起删除。' : '删除后不可恢复。'}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>取消</AlertDialogCancel>
              <AlertDialogAction onClick={() => void handleDelete()} disabled={busy}>
                {deleteTargets.length > 1 ? `删除 ${deleteTargets.length} 项` : '删除'}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </section>

      <DragOverlay dropAnimation={null}>
        {draggedItems.length > 0 && (
          <div className="flex items-center gap-2 rounded-md border border-stroke-3 bg-card px-2 py-1 text-xs shadow-panel">
            <ResourceIcon kind={draggedItems[0].kind} format={draggedItems[0].format} size="sm" />
            <span>移动 {draggedItems.length} 项</span>
          </div>
        )}
      </DragOverlay>
    </DndContext>
  );
}
