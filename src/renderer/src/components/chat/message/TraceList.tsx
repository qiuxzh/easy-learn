import { memo, useCallback, useEffect, useRef, useState, type ComponentType } from 'react';
import { cn } from '@/lib/utils';
import { useForkBranch } from '@/hooks/use-fork-branch';
import type { ChatTrace, UIMessage, UIMessageUser } from '@/types/chat-view';
import { measureElement as readMeasuredSize, useVirtualizer } from '@tanstack/react-virtual';
import { useTabActive } from '@/components/layout/TabActivityContext';
import { UserMessage } from '../UserMessage';
import type { ChatStatus } from './utils';
import { ContextMessage } from './ContextMessage';
import { TraceItem } from './TraceItem';
import { TraceNotice } from './TraceNotice';

/** 距离底部多少像素以内仍视为"在底部"（用于流式输出自动跟随） */
const SCROLL_THRESHOLD = 80;

export type TraceListProps = {
  /** 按 run 分组的 trace 列表 */
  traces: ChatTrace[];
  /** 首条 trace 之前没有 run 归属的节点 */
  preamble: UIMessage[];
  /** 当前 chat 状态 */
  status: ChatStatus;
  /** 根容器附加 class */
  className?: string;
  /** 是否启用用户消息图片的点击全屏预览 */
  enableImagePreview?: boolean;
  /** 当前分支 id；提供后启用从某轮分支 */
  branchId?: string;
  /** 分支创建成功后的回调 */
  onForked?: (branchId: string, chatId: string) => void;
  /** 可替换的子组件插槽 */
  slots?: {
    UserMessage?: ComponentType<{
      message: UIMessageUser;
      className?: string;
      enableImagePreview?: boolean;
    }>;
  };
  classNames?: {
    userMessage?: string;
  };
};

function Preamble({ items }: { items: UIMessage[] }) {
  if (items.length === 0) return null;

  return (
    <div className="mx-auto max-w-3xl px-4 pt-3">
      <div className="flex flex-col gap-2">
        {items.map(item => {
          if (item.kind === 'notice') return <TraceNotice key={item.id} notice={item} />;
          if (item.kind === 'context') return <ContextMessage key={item.id} message={item} />;
          return null;
        })}
      </div>
    </div>
  );
}

/** 消息列表：基于 @tanstack/react-virtual 的虚拟滚动，每个 trace 一行。 */
export const TraceList = memo(function TraceList({
  traces,
  preamble,
  status,
  className,
  enableImagePreview = true,
  branchId,
  onForked,
  slots,
  classNames,
}: TraceListProps) {
  const { requestFork, forkDialog } = useForkBranch({ branchId, onForked });
  const viewportRef = useRef<HTMLDivElement>(null);
  const shouldAutoScrollRef = useRef(true);
  const tabActive = useTabActive();

  const [activeCopyId, setActiveCopyId] = useState<string | null>(null);
  const [rawTraceIds, setRawTraceIds] = useState<Set<string>>(() => new Set());
  const [processOpen, setProcessOpen] = useState<Record<string, boolean>>({});

  const toggleRaw = useCallback((traceId: string) => {
    setRawTraceIds(prev => {
      const next = new Set(prev);
      if (next.has(traceId)) next.delete(traceId);
      else next.add(traceId);
      return next;
    });
  }, []);

  const toggleProcess = useCallback((traceId: string, open: boolean) => {
    setProcessOpen(prev => ({ ...prev, [traceId]: open }));
  }, []);

  const markCopied = useCallback((id: string) => {
    setActiveCopyId(id);
  }, []);

  useEffect(() => {
    const handlePointerDown = () => setActiveCopyId(null);
    window.addEventListener('pointerdown', handlePointerDown);
    return () => window.removeEventListener('pointerdown', handlePointerDown);
  }, []);

  const hasPreamble = preamble.length > 0;
  const rowCount = traces.length + (hasPreamble ? 1 : 0);
  const isStreaming = status === 'streaming' || status === 'submitted';
  const lastTrace = traces[traces.length - 1];
  const CustomUserMessage = slots?.UserMessage;

  const virtualizer = useVirtualizer({
    count: rowCount,
    getScrollElement: () => viewportRef.current,
    estimateSize: () => 160,
    overscan: 3,
    getItemKey: index => {
      if (hasPreamble && index === 0) return 'preamble';
      const trace = traces[hasPreamble ? index - 1 : index];
      return trace?.id ?? `trace-${index}`;
    },
    /**
     * 隐藏的 Tab 里祖先没有布局盒，ResizeObserver 会把每一行报成 0；0 只说明这一行不在场，不是它的高度。
     * 把 0 写进尺寸缓存会让总高度塌成 0，浏览器随即把 scrollTop 夹到 0，切回来就停在顶部。
     */
    measureElement: (element, entry, instance) => {
      const size = readMeasuredSize(element, entry, instance);
      if (size > 0) return size;
      const index = instance.indexFromElement(element);
      return (
        instance.itemSizeCache.get(instance.options.getItemKey(index)) ??
        instance.options.estimateSize(index)
      );
    },
  });

  const handleViewportScroll = useCallback(() => {
    const el = viewportRef.current;
    if (!el) return;
    shouldAutoScrollRef.current =
      el.scrollHeight - el.scrollTop - el.clientHeight < SCROLL_THRESHOLD;
  }, []);

  const scrollToEnd = useCallback(() => {
    if (rowCount === 0) return;
    virtualizer.scrollToIndex(rowCount - 1, { align: 'end' });
  }, [rowCount, virtualizer]);

  const initialScrolledRef = useRef(false);
  useEffect(() => {
    if (!tabActive || initialScrolledRef.current || rowCount === 0) return;
    initialScrolledRef.current = true;
    shouldAutoScrollRef.current = true;
    scrollToEnd();
  }, [tabActive, rowCount, scrollToEnd]);

  // 新 user 消息强制跟随；assistant 流式更新只在贴底时跟随
  const lastNode = lastTrace
    ? lastTrace.items.length > 0
      ? lastTrace.items[lastTrace.items.length - 1]
      : lastTrace.user
    : undefined;
  const lastNodeId = lastNode?.id;

  useEffect(() => {
    if (!tabActive || !lastNodeId) return;
    if (lastNode?.kind === 'user') {
      shouldAutoScrollRef.current = true;
      scrollToEnd();
      return;
    }
    if (shouldAutoScrollRef.current) scrollToEnd();
  }, [lastNodeId, lastNode?.kind, scrollToEnd, tabActive]);

  return (
    <>
      <div
        ref={viewportRef}
        onScroll={handleViewportScroll}
        className={cn(
          'chat-message-list chat-message-viewport flex-1 min-h-0 min-w-0 overflow-y-auto',
          className
        )}
      >
        <div
          style={{
            height: `${virtualizer.getTotalSize()}px`,
            position: 'relative',
            width: '100%',
          }}
        >
          {virtualizer.getVirtualItems().map(virtualRow => {
            const traceIndex = hasPreamble ? virtualRow.index - 1 : virtualRow.index;
            const trace = traces[traceIndex];
            const isPreamble = hasPreamble && virtualRow.index === 0;
            if (!isPreamble && !trace) return null;

            return (
              <div
                key={virtualRow.key}
                ref={virtualizer.measureElement}
                data-index={virtualRow.index}
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  width: '100%',
                  transform: `translateY(${virtualRow.start}px)`,
                }}
              >
                {isPreamble ? (
                  <Preamble items={preamble} />
                ) : (
                  <TraceItem
                    trace={trace}
                    isLastTrace={traceIndex === traces.length - 1}
                    isStreaming={isStreaming}
                    activeCopyId={activeCopyId}
                    isRaw={rawTraceIds.has(trace.id)}
                    processOpen={processOpen[trace.id] ?? trace.status !== 'completed'}
                    onToggleProcess={toggleProcess}
                    onCopy={markCopied}
                    onToggleRaw={toggleRaw}
                    onFork={branchId === undefined ? undefined : requestFork}
                    UserMessageComponent={CustomUserMessage ?? UserMessage}
                    enableImagePreview={enableImagePreview}
                    userClassName={classNames?.userMessage}
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>

      {forkDialog}
    </>
  );
});
