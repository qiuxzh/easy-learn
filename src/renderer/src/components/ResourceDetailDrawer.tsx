import { useEffect, useState, type ReactNode } from 'react';
import {
  Check,
  Layers,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  ScanText,
  Sparkles,
  TriangleAlert,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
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
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { IconButton } from '@/components/ui/icon-button';
import { cn } from '@/lib/utils';
import { useProcessingStatusStore } from '@/stores/processing-status-store';
import {
  isChunkExpired,
  isEmbeddingExpired,
  resolveEmbeddingProgress,
  resolveOcrProgress,
  resolveProcessingDisplay,
  describeTaskOpFailure,
  type ProcessingDisplayTone,
} from '@/utils/library-processing-status';
import { FORMAT_LABEL, formatBytes, formatDate } from '@/utils/library-format';
import type { ResourceDTO } from '@shared/types/library';
import type { TaskOpResult } from '@shared/types/task';

/** 失败原因展示：剥掉 Electron IPC 的包装与 Error 前缀。 */
function readReason(message: string): string {
  return message.replace(/^Error invoking remote method '[^']*':\s*/, '').replace(/^Error:\s*/, '');
}

/** 待确认的破坏性操作。 */
type PendingConfirm = 'restart' | 'rechunk';

/** 处理链上一步的状态：决定卡片描边、图标底色与徽标语义色。 */
type StepTone = 'done' | 'running' | 'warn' | 'failed' | 'waiting' | 'soon';

const STEP_CARD_CLASS: Record<StepTone, string> = {
  done: 'border-success-border bg-card',
  running: 'border-info-border bg-card',
  warn: 'border-warn-border bg-warn-surface',
  failed: 'border-danger-border bg-card',
  waiting: 'border-stroke-3 bg-card',
  soon: 'border-dashed border-stroke-3 bg-transparent',
};

const STEP_ICON_CLASS: Record<StepTone, string> = {
  done: 'border-success-border bg-success-surface text-success-ink',
  running: 'border-info-border bg-info-surface text-info-ink',
  warn: 'border-warn-border bg-card text-warn-ink',
  failed: 'border-danger-border bg-danger-surface text-danger-ink',
  waiting: 'border-stroke-3 bg-card text-muted-foreground',
  soon: 'border-stroke-3 bg-transparent text-muted-foreground',
};

const STEP_TONE_BY_DISPLAY: Record<ProcessingDisplayTone, StepTone> = {
  default: 'waiting',
  info: 'running',
  warn: 'warn',
  success: 'done',
  danger: 'failed',
};

/** 步骤图标：完成打勾，失败与待处理用感叹号，进行中转圈，其余显示步骤序号。 */
function StepIcon({ tone, index }: { tone: StepTone; index: number }) {
  if (tone === 'done') return <Check className="size-3" strokeWidth={3} />;
  if (tone === 'failed') return <TriangleAlert className="size-3" />;
  if (tone === 'running') return <Loader2 className="size-3 animate-spin" />;
  if (tone === 'warn') return <span className="text-[10px] leading-none font-medium">!</span>;
  return <span className="text-[10px] leading-none font-medium">{index}</span>;
}

/**
 * 正文处理链条上的一步：一张按状态上色的卡片。
 *
 * 卡片左侧是状态图标，右侧第一行是名称、可选/自动标签与状态徽标，其余内容由调用方给出。
 * 卡片之间留 8px 间隙，靠描边与浅色底把「这一步要不要管」讲清楚。
 */
function PipelineStep({
  tone,
  index,
  title,
  tag,
  badge,
  children,
}: {
  tone: StepTone;
  index: number;
  title: string;
  tag?: string;
  badge?: ReactNode;
  children: ReactNode;
}) {
  return (
    <li className={cn('flex gap-2.5 rounded-lg border p-2.5', STEP_CARD_CLASS[tone])}>
      <span
        className={cn(
          'mt-px flex size-5 shrink-0 items-center justify-center rounded-full border',
          STEP_ICON_CLASS[tone]
        )}
      >
        <StepIcon tone={tone} index={index} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="text-xs font-medium">{title}</span>
          {tag ? (
            <span className="rounded-sm border border-stroke-3 px-1 text-[10px] leading-4 text-muted-foreground">
              {tag}
            </span>
          ) : null}
          <span className="min-w-0 flex-1" />
          {badge}
        </div>
        {children}
      </div>
    </li>
  );
}

/**
 * 资料详情栏：属性、OCR 状态与操作。
 *
 * 处理状态与操作都通过资料处理状态中心。
 */
export function ResourceDetailDrawer({
  resource,
  onClose,
  inline = false,
  hideMeta = false,
  loadStateOnMount = true,
}: {
  resource: ResourceDTO;
  onClose: () => void;
  /** 作为弹窗内容内嵌时去掉固定侧栏与滚动容器。 */
  inline?: boolean;
  /** 内嵌时隐藏与弹窗头部重复的格式、大小等元数据。 */
  hideMeta?: boolean;
  /** 调用方已经加载过资源状态时传 false，避免重复请求。 */
  loadStateOnMount?: boolean;
}) {
  const processing = useProcessingStatusStore(state => state.statuses[resource.id]);
  const stateLoading = useProcessingStatusStore(state => state.loading[resource.id] ?? false);
  const stateError = useProcessingStatusStore(state => state.errors[resource.id] ?? null);
  const ocrState = processing?.ocr ?? null;
  const chunkState = processing?.chunk ?? null;
  const embedding = processing?.embedding ?? null;
  const ocrAttempt = ocrState?.attempt ?? null;
  const embeddingAttempt = embedding?.attempt ?? null;
  const display = processing ? resolveProcessingDisplay(processing) : null;

  const loadResourceState = useProcessingStatusStore(state => state.loadOne);
  const chunkResource = useProcessingStatusStore(state => state.chunk);
  const startOcr = useProcessingStatusStore(state => state.startOcr);
  const embedResource = useProcessingStatusStore(state => state.startEmbedding);
  const actAttempt = useProcessingStatusStore(state => state.actAttempt);

  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<PendingConfirm | null>(null);
  const [chunkError, setChunkError] = useState<string | null>(null);

  const isPdf = resource.kind === 'file' && resource.format === 'pdf';
  const isChunkable =
    resource.kind === 'file' && (resource.format === 'pdf' || resource.format === 'epub');
  const chunkCount = chunkState?.chunkCount ?? 0;
  const chunkedAt = chunkState?.chunkedAt ?? null;
  const ocrDisplay = display?.ocr ?? null;
  const ocrCode = ocrDisplay?.code ?? 'unrecognized';
  const progress = ocrState ? resolveOcrProgress(ocrState) : null;
  const ocrLabel = ocrDisplay?.label ?? '未识别';
  const percent = progress ? Math.round(progress.ratio * 100) : 0;
  const pageLine = progress ? `${progress.finished} / ${progress.total} 页` : '—';

  const hasTextLayer = processing?.hasTextLayer === true;
  const ocrActive =
    ocrAttempt?.status === 'queued' ||
    ocrAttempt?.status === 'running' ||
    ocrAttempt?.status === 'paused';
  const ocrDone = hasTextLayer || ocrCode === 'recognized';
  const ocrTone: StepTone = ocrDone
    ? 'done'
    : ocrCode === 'failed'
      ? 'failed'
      : ocrCode === 'queued' || ocrCode === 'running'
        ? 'running'
        : 'warn';
  const ocrBadgeTone = ocrDone ? 'success' : (ocrDisplay?.tone ?? 'default');
  /** 识别步骤的说明行：任务状态优先，其次看有没有文本层。 */
  function describeOcr(): string {
    if (ocrCode === 'failed')
      return `原因：${ocrAttempt?.error?.message ?? '没有拿到具体原因，可以重试。'}`;
    if (ocrCode === 'recognized') return '识别完成。';
    if (
      !ocrAttempt &&
      ocrState &&
      ocrState.pageCount !== null &&
      ocrState.donePages > 0 &&
      ocrState.donePages < ocrState.pageCount
    )
      return '识别已中断，已完成的页会保留；继续识别会从剩下的页开始。';
    if (ocrActive) return '已识别的页会保留；关闭右侧栏不会中断任务。';
    if (hasTextLayer) return '该 PDF 有文本层，无需识别；仍可重新识别。';
    return '识别完成后会自动切分正文。';
  }

  const chunkStale = processing ? isChunkExpired(processing) : false;
  const chunkTone: StepTone = chunkError
    ? 'failed'
    : chunkStale
      ? 'warn'
      : chunkCount > 0
        ? 'done'
        : chunkState === null ||
            stateLoading ||
            ocrActive ||
            (isPdf && !ocrDone) ||
            (isPdf && ocrCode === 'failed')
          ? 'waiting'
          : 'warn';
  const chunkBadge = chunkError ? (
    <Badge variant="outline" tone="danger">
      失败
    </Badge>
  ) : chunkState ? (
    chunkStale ? (
      <Badge variant="outline" tone="warn">
        已过期
      </Badge>
    ) : chunkCount > 0 ? (
      <Badge variant="outline" tone="success">
        {chunkCount} 个
      </Badge>
    ) : (
      <Badge variant="outline">暂无</Badge>
    )
  ) : null;
  /** 分片步骤的说明行：先看是否过期，再看有没有切出正文。 */
  function describeChunk(): string {
    if (stateLoading && !chunkState) return '正在读取分片状态…';
    if (chunkError) return '切分没有完成，可以重试。';
    if (chunkStale) {
      return ocrActive
        ? '识别还在进行，结束后会自动重新切分。'
        : '识别结果已更新，当前分片来自旧正文，建议重新切分。';
    }
    if (isPdf && !hasTextLayer && !ocrDone) return '识别出正文后才能切分，供 AI 检索。';
    if (chunkedAt !== null) {
      return chunkCount === 0
        ? '没有切出正文，可以先做文字识别。'
        : `最近一次切分：${formatDate(chunkedAt)}`;
    }
    if (isPdf && ocrCode === 'failed') return '识别失败，分片已清空；重新识别完成后会重新切分。';
    return '还没有切出正文，可以现在就切分。';
  }

  const embeddingDisplay = display?.embedding ?? null;
  const embeddingActive =
    embeddingAttempt?.status === 'queued' ||
    embeddingAttempt?.status === 'running' ||
    embeddingAttempt?.status === 'paused';
  const embeddingFailed = embeddingAttempt?.status === 'failed';
  const modelLabel = embedding?.modelLabel ?? null;
  const vectorCount = embedding?.vectorCount ?? 0;
  const embeddedAt = embedding?.completedAt ?? null;
  const embeddingStale = processing ? isEmbeddingExpired(processing) : false;
  /** 换过模型后旧模型留下的向量：当前模型用不了，但界面不能当成「从没做过」。 */
  const previousModel = embedding?.previousModel ?? null;
  const embeddingPartial = vectorCount > 0 && vectorCount < chunkCount;
  const embeddingTone: StepTone = embeddingDisplay
    ? STEP_TONE_BY_DISPLAY[embeddingDisplay.tone]
    : 'waiting';

  const embeddingProgress = embedding ? resolveEmbeddingProgress(embedding) : null;
  const embeddingPercent = embeddingProgress
    ? Math.min(Math.round(embeddingProgress.ratio * 100), 100)
    : 0;

  /** 向量化徽标直接使用状态中心派生的显示状态。 */
  function renderEmbeddingBadge(): ReactNode {
    if (!embeddingDisplay) return null;
    return (
      <Badge variant="outline" tone={embeddingDisplay.tone}>
        {embeddingDisplay.label}
      </Badge>
    );
  }

  /** 向量化按钮文案：失败先重试，其余按还差多少分片决定。 */
  function embeddingActionLabel(): string {
    if (embeddingFailed) return '重试';
    if (vectorCount === 0) return previousModel === null ? '生成向量' : '重新生成';
    if (vectorCount < chunkCount) return '继续生成';
    return '重新生成';
  }

  /** 向量化说明行：先说卡在哪，再说下一步。 */
  function describeEmbedding(): string {
    if (embeddingActive) return '分片按批提交；关闭右侧栏不会中断任务。';
    if (embeddingFailed) return '生成没有完成，可以重试；已写入的向量会保留。';
    if (!modelLabel) return '还没有可用的向量模型，先到设置页配置并选择。';
    if (chunkStale) return '分片来自旧正文，先重新切分再来生成向量。';
    if (previousModel) {
      return `这些向量是 ${previousModel.label} 生成的，当前模型无法使用，需要使用当前模型重新生成。重新生成会覆盖旧的模型生成的。`;
    }
    if (embeddingStale) return '分片已经重切，现有向量来自旧正文，建议重新生成。';
    if (embeddingPartial)
      return `还有 ${chunkCount - vectorCount} 个分片没有向量化，可以继续生成。`;
    if (vectorCount > 0) {
      return embeddedAt === null ? '向量已生成。' : `最近一次生成：${formatDate(embeddedAt)}`;
    }
    if (chunkCount === 0) return '先切出正文分片，再来生成向量。';
    return `按分片生成向量，供 AI 语义检索（${modelLabel}）。`;
  }

  useEffect(() => {
    if (!loadStateOnMount) return;
    void loadResourceState(resource.id);
  }, [loadStateOnMount, resource.id, loadResourceState]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  async function runTask(operation: () => Promise<TaskOpResult>, success: string): Promise<void> {
    setBusy(true);
    try {
      const result = await operation();
      if (result.ok) toast.success(success);
      else toast.error(describeTaskOpFailure(result.reason));
    } catch (error) {
      toast.error(String(error));
    } finally {
      setBusy(false);
    }
  }

  async function handleStart(restart: boolean): Promise<void> {
    setBusy(true);
    try {
      await startOcr(resource.id, restart);
      toast.success(restart ? '已重新开始识别' : '已开始识别');
    } catch (error) {
      toast.error(String(error));
    } finally {
      setBusy(false);
    }
  }

  async function handleChunk(): Promise<void> {
    setBusy(true);
    setChunkError(null);
    try {
      const state = await chunkResource(resource.id);
      toast.success(`已切分 ${state.chunkCount} 个分片`);
    } catch (error) {
      setChunkError(String(error));
      toast.error(String(error));
    } finally {
      setBusy(false);
    }
  }

  async function handleEmbed(force = false): Promise<void> {
    setBusy(true);
    try {
      await embedResource(resource.id, force);
      toast.success('已开始生成向量');
    } catch (error) {
      toast.error(String(error));
    } finally {
      setBusy(false);
    }
  }

  function handleConfirm(): void {
    const action = confirm;
    setConfirm(null);
    if (action === 'rechunk') void handleChunk();
    else void handleStart(true);
  }

  function renderActions() {
    if (!isPdf) return null;

    if (!ocrAttempt) {
      return (
        <div className="flex flex-wrap gap-2">
          {ocrCode !== 'recognized' && ocrState && ocrState.donePages > 0 && (
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => void handleStart(false)}
            >
              <Play />
              继续识别
            </Button>
          )}
          {ocrState?.donePages ? (
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => setConfirm('restart')}
            >
              <RotateCcw />
              重新识别
            </Button>
          ) : (
            <Button
              variant="outline"
              size="sm"
              disabled={busy || stateLoading}
              onClick={() => void handleStart(false)}
            >
              <ScanText />
              开始识别
            </Button>
          )}
        </div>
      );
    }

    if (ocrAttempt.status === 'running') {
      return (
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => void runTask(() => actAttempt(resource.id, 'ocr', 'pause'), '已暂停')}
          >
            <Pause />
            暂停
          </Button>
          <Button
            variant="outline"
            size="sm"
            tone="danger"
            disabled={busy}
            onClick={() =>
              void runTask(() => actAttempt(resource.id, 'ocr', 'cancel'), '已取消识别')
            }
          >
            <X />
            取消
          </Button>
        </div>
      );
    }

    if (ocrAttempt.status === 'paused') {
      return (
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => void runTask(() => actAttempt(resource.id, 'ocr', 'resume'), '已继续')}
          >
            <Play />
            继续
          </Button>
          <Button
            variant="outline"
            size="sm"
            tone="danger"
            disabled={busy}
            onClick={() =>
              void runTask(() => actAttempt(resource.id, 'ocr', 'cancel'), '已取消识别')
            }
          >
            <X />
            取消
          </Button>
        </div>
      );
    }

    if (ocrAttempt.status === 'queued') {
      return (
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            tone="danger"
            disabled={busy}
            onClick={() =>
              void runTask(() => actAttempt(resource.id, 'ocr', 'cancel'), '已取消识别')
            }
          >
            <X />
            取消
          </Button>
        </div>
      );
    }

    return (
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => void runTask(() => actAttempt(resource.id, 'ocr', 'retry'), '已重新排队')}
        >
          <RotateCcw />
          重试
        </Button>
        <Button variant="outline" size="sm" disabled={busy} onClick={() => setConfirm('restart')}>
          <RotateCcw />
          重新识别
        </Button>
      </div>
    );
  }

  const Root = inline ? 'div' : 'aside';

  return (
    <Root
      className={
        inline
          ? 'flex flex-col'
          : 'absolute inset-y-0 right-0 z-20 flex w-80 flex-col border-l border-stroke-3 bg-card shadow-panel'
      }
    >
      {!inline && (
        <div className="flex h-9 shrink-0 items-center gap-2 border-b border-stroke-3 px-3">
          <span className="min-w-0 flex-1 truncate text-sm font-medium">{resource.name}</span>
          <IconButton label="关闭" onClick={onClose}>
            <X />
          </IconButton>
        </div>
      )}

      <div className={inline ? 'flex min-h-0 flex-col p-0' : 'min-h-0 flex-1 overflow-y-auto p-3'}>
        {!hideMeta && (
          <dl className="grid grid-cols-[56px_1fr] gap-x-2 gap-y-1.5 text-xs">
            <dt className="text-muted-foreground">格式</dt>
            <dd>{resource.format ? FORMAT_LABEL[resource.format] : '—'}</dd>
            <dt className="text-muted-foreground">大小</dt>
            <dd>{formatBytes(resource.sizeBytes)}</dd>
            <dt className="text-muted-foreground">导入时间</dt>
            <dd>{formatDate(resource.createdAt)}</dd>
            <dt className="text-muted-foreground">页数</dt>
            <dd>{ocrState?.pageCount ?? '—'}</dd>
          </dl>
        )}

        {(isPdf || isChunkable) && (
          <div className="mt-4 border-t border-stroke-3 pt-3">
            <span className="text-xs font-medium">正文处理</span>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">
              让 AI 检索到正文，回答才有原文依据。
            </p>

            <ol className="mt-3 space-y-2">
              {isPdf && (
                <PipelineStep
                  tone={ocrTone}
                  index={1}
                  title="文字识别"
                  tag="可选"
                  badge={
                    <Badge variant="outline" tone={ocrBadgeTone}>
                      {ocrLabel}
                    </Badge>
                  }
                >
                  {processing?.hasTextLayer === false &&
                    ocrCode !== 'recognized' &&
                    ocrCode !== 'failed' && (
                      <div className="mt-1.5 flex gap-1.5 text-xs leading-5 text-warn-ink">
                        <TriangleAlert className="mt-0.5 size-3 shrink-0" />
                        <span>没有检测到文本层，建议识别，否则影响资料检索质量</span>
                      </div>
                    )}

                  <p
                    className={cn(
                      'mt-1.5 text-xs leading-5',
                      ocrCode === 'failed' ? 'text-danger-ink' : 'text-muted-foreground'
                    )}
                  >
                    {describeOcr()}
                  </p>

                  {progress && ocrCode !== 'recognized' && ocrCode !== 'failed' && (
                    <>
                      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-secondary">
                        <div
                          className="h-full rounded-full bg-primary transition-[width]"
                          style={{ width: `${percent}%` }}
                        />
                      </div>
                      <div className="mt-1 flex justify-between text-xs text-muted-foreground">
                        <span>{pageLine}</span>
                        <span>{percent}%</span>
                      </div>
                    </>
                  )}

                  {stateLoading && !ocrState && (
                    <p className="mt-1.5 text-xs text-muted-foreground">正在读取状态…</p>
                  )}
                  {stateError && <p className="mt-1.5 text-xs text-destructive">{stateError}</p>}

                  <div className="mt-2">{renderActions()}</div>
                </PipelineStep>
              )}

              {isChunkable && (
                <PipelineStep
                  tone={chunkTone}
                  index={2}
                  title="正文分片"
                  tag="自动"
                  badge={chunkBadge}
                >
                  <p className="mt-1.5 text-xs leading-5 text-muted-foreground">
                    {describeChunk()}
                  </p>
                  {chunkError && (
                    <p className="mt-1.5 text-xs leading-5 text-danger-ink">
                      原因：{readReason(chunkError)}
                    </p>
                  )}
                  <div className="mt-2">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busy || stateLoading || (isPdf && !ocrDone)}
                      onClick={() =>
                        chunkedAt === null ? void handleChunk() : setConfirm('rechunk')
                      }
                    >
                      <Layers />
                      {chunkedAt === null ? '立即切分' : '重新切分'}
                    </Button>
                  </div>
                </PipelineStep>
              )}

              <PipelineStep
                tone={embeddingTone}
                index={3}
                title="向量化"
                tag="可选"
                badge={renderEmbeddingBadge()}
              >
                <p className="mt-1.5 text-xs leading-5 text-muted-foreground">
                  {describeEmbedding()}
                </p>

                {embeddingActive && embeddingProgress && embeddingProgress.total > 0 && (
                  <>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-secondary">
                      <div
                        className="h-full rounded-full bg-primary transition-[width]"
                        style={{ width: `${embeddingPercent}%` }}
                      />
                    </div>
                    <div className="mt-1 flex justify-between text-xs text-muted-foreground">
                      <span>
                        {embeddingProgress.finished} / {embeddingProgress.total} 个分片
                      </span>
                      <span>{embeddingPercent}%</span>
                    </div>
                  </>
                )}

                {embeddingFailed && (
                  <p className="mt-1.5 text-xs leading-5 text-danger-ink">
                    原因：
                    {readReason(embeddingAttempt?.error?.message ?? '没有拿到具体原因，可以重试。')}
                  </p>
                )}

                {embeddingActive && (
                  <div className="mt-2">
                    <Button
                      variant="outline"
                      size="sm"
                      tone="danger"
                      disabled={busy}
                      onClick={() =>
                        void runTask(
                          () => actAttempt(resource.id, 'embedding', 'cancel'),
                          '已取消向量化'
                        )
                      }
                    >
                      <X />
                      取消
                    </Button>
                  </div>
                )}

                {!embeddingActive && (
                  <div className="mt-2">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={
                        busy ||
                        stateLoading ||
                        ocrActive ||
                        chunkStale ||
                        chunkCount === 0 ||
                        modelLabel === null
                      }
                      onClick={() =>
                        embeddingFailed
                          ? void runTask(
                              () => actAttempt(resource.id, 'embedding', 'retry'),
                              '已重新排队'
                            )
                          : void handleEmbed(vectorCount >= chunkCount)
                      }
                    >
                      <Sparkles />
                      {embeddingActionLabel()}
                    </Button>
                  </div>
                )}
              </PipelineStep>
            </ol>
          </div>
        )}
      </div>

      <AlertDialog
        open={confirm !== null}
        onOpenChange={open => {
          if (!open) setConfirm(null);
        }}
      >
        <AlertDialogContent onCloseAutoFocus={event => event.preventDefault()}>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirm === 'rechunk' ? '重新切分这个文件？' : '重新识别这个文件？'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirm === 'rechunk'
                ? '现有分片会被整体替换；分片只用于检索，不影响原文。'
                : '已识别的页块和分片会被清空，然后从头重新识别。'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction onClick={handleConfirm}>确定</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Root>
  );
}
