import { useEffect, useState, type ReactNode } from 'react';
import { Collapsible } from '@base-ui/react/collapsible';
import { ChevronRight } from 'lucide-react';
import type { ChatTrace } from '@/types/chat-view';
import { formatSeconds, formatTraceDuration } from '@/utils/chat-view-util';
import { cn } from '@/lib/utils';
import { TextShimmer } from '../TextShimmer';

/** 运行中的 trace 每秒刷新一次已用时；其他状态不启动计时器。 */
function useRunningElapsed(trace: ChatTrace): string | undefined {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (trace.status !== 'running') return;

    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [trace.id, trace.status]);

  if (trace.status !== 'running') return undefined;

  const startedAt = trace.startedAt ?? trace.user?.timestamp;
  if (startedAt === undefined) return undefined;
  return formatSeconds(Math.max(0, now - startedAt));
}

function processLabel(trace: ChatTrace, elapsed: string | undefined): string {
  if (trace.status === 'running') {
    return elapsed ? `（执行中，已用时 ${elapsed}）` : '（执行中）';
  }
  if (trace.status === 'aborted' || trace.status === 'error' || trace.status === 'interrupted') {
    return '已停止';
  }

  const duration = formatTraceDuration(trace);
  return duration ? `已完成，用时 ${duration}` : '已完成';
}

function TraceHeaderContent({
  trace,
  collapsible,
  open,
}: {
  trace: ChatTrace;
  collapsible: boolean;
  open: boolean;
}) {
  const elapsed = useRunningElapsed(trace);
  const label = processLabel(trace, elapsed);

  return (
    <>
      {trace.status === 'running' ? (
        <TextShimmer as="span" duration={1.2} className="inline-flex items-center leading-none">
          {label}
        </TextShimmer>
      ) : (
        <span className="font-[400]">{label}</span>
      )}
      {collapsible && (
        <ChevronRight
          className={cn(
            'size-3 text-ink-tertiary transition-transform duration-150 ease-out',
            open && 'rotate-90'
          )}
        />
      )}
    </>
  );
}

/**
 * trace 状态行：始终渲染；只有存在过程节点时才可折叠。
 * 运行中显示已用时，完成后显示总用时；中止 / 失败 / 上次中断统一显示"已停止"。
 */
export function TraceProcess({
  trace,
  open,
  hasProcess,
  onOpenChange,
  children,
}: {
  trace: ChatTrace;
  open: boolean;
  /** 是否存在可折叠的过程节点；false 时只渲染状态行 */
  hasProcess: boolean;
  onOpenChange: (open: boolean) => void;
  children?: ReactNode;
}) {
  if (!hasProcess) {
    return (
      <div className="flex h-8 w-full items-center gap-2 border-b border-stroke-3 px-1 text-body-lg text-muted-foreground">
        <TraceHeaderContent trace={trace} collapsible={false} open={false} />
      </div>
    );
  }

  return (
    <Collapsible.Root
      open={open}
      onOpenChange={onOpenChange}
      className="group/process flex w-full flex-col gap-2"
    >
      <Collapsible.Trigger
        className={cn(
          'flex h-8 w-full cursor-pointer select-none items-center gap-2 border-b border-stroke-3 px-1 text-body-lg text-muted-foreground',
          'transition-colors hover:text-ink-secondary'
        )}
      >
        <TraceHeaderContent trace={trace} collapsible open={open} />
      </Collapsible.Trigger>
      <Collapsible.Panel
        className={cn(
          'overflow-hidden',
          'h-[var(--collapsible-panel-height)] transition-[height] duration-150 ease-out',
          'data-ending-style:h-0 data-starting-style:h-0'
        )}
      >
        <div className="flex min-w-0 flex-col gap-3">{children}</div>
      </Collapsible.Panel>
    </Collapsible.Root>
  );
}
