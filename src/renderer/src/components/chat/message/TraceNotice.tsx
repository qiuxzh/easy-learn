import { memo } from 'react';
import { Lightbulb, Minimize2, TriangleAlert } from 'lucide-react';
import type { UIMessageNotice } from '@/types/chat-view';
import { SpiralLoader } from '../SpiralLoader';
import { ToolRowBase } from '../tools/ToolRowBase';

/** 过程提示：压缩 / 思考级别变更。统一走贯穿整行的行内提示，不带气泡。 */
export const TraceNotice = memo(function TraceNotice({ notice }: { notice: UIMessageNotice }) {
  if (notice.notice.type === 'thinking_change') {
    return (
      <ToolRowBase
        icon={<Lightbulb className="size-3" />}
        completeLabel={`思考级别：${notice.notice.thinkingLevel}`}
        isAnimating={false}
      />
    );
  }

  if (notice.notice.state === 'error') {
    return (
      <div className="flex max-w-full items-center gap-2 rounded-md border border-danger-border bg-danger-surface px-2.5 py-1.5 text-body text-destructive">
        <TriangleAlert className="size-3 shrink-0" />
        <span className="shrink-0">上下文压缩失败</span>
        {notice.notice.errorText && (
          <span className="min-w-0 truncate opacity-70">{notice.notice.errorText}</span>
        )}
      </div>
    );
  }

  const isStreaming = notice.notice.state === 'streaming';

  return (
    <ToolRowBase
      icon={isStreaming ? <SpiralLoader size={12} /> : <Minimize2 className="size-3" />}
      shimmerLabel="正在压缩上下文"
      completeLabel="上下文已压缩"
      isAnimating={isStreaming}
    />
  );
});
