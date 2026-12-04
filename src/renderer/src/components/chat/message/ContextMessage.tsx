import { memo, type ReactNode } from 'react';
import { Layers, Paperclip } from 'lucide-react';
import type { UIMessageContext } from '@/types/chat-view';
import { getTextOfParts } from '@/utils/chat-view-util';
import { ScrollArea } from '@/components/ui/scroll-area';
import { ToolRowBase } from '../tools/ToolRowBase';

/** 上下文类型的展示表：标题与图标；未登记的类型退回 name。 */
const CONTEXT_PRESENTATION: Record<string, { label: string; icon: ReactNode }> = {
  'resource-binding': { label: '已关联资料', icon: <Paperclip className="size-3" /> },
};

/** 折叠时的摘要：绑定资料列出名字，其余用正文首行。 */
function summarize(message: UIMessageContext, text: string): string {
  if (message.details?.kind === 'resource_binding') {
    const names = message.details.resources.map(resource => resource.name);
    if (names.length === 0) return '';
    const head = names.slice(0, 2).join('、');
    return names.length > 2 ? `${head} 等 ${names.length} 项` : head;
  }
  return text.split('\n')[0] ?? '';
}

/**
 * 调用方注入的上下文：默认收起的一行，与工具行同一套观感。
 * 展开后是完整正文（限高滚动），不截断内容。
 */
export const ContextMessage = memo(function ContextMessage({
  message,
}: {
  message: UIMessageContext;
}) {
  const text = getTextOfParts(message.parts);
  if (!text) return null;

  const presentation = CONTEXT_PRESENTATION[message.name];

  return (
    <ToolRowBase
      icon={presentation?.icon ?? <Layers className="size-3" />}
      completeLabel={presentation?.label ?? message.name}
      isAnimating={false}
      detail={summarize(message, text)}
      expandable
    >
      <div className="overflow-hidden rounded-md border border-stroke-3 bg-surface-2">
        <div className="px-2.5 py-1.5">
          <ScrollArea className="chat-context-scroll">
            <p className="text-sm leading-relaxed whitespace-pre-wrap wrap-break-word text-ink-secondary">
              {text}
            </p>
          </ScrollArea>
        </div>
      </div>
    </ToolRowBase>
  );
});
