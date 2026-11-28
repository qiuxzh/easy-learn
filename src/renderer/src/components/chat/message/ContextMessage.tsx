import { memo } from 'react';
import type { UIMessageContext } from '@/types/chat-view';
import { getTextOfParts } from '@/utils/chat-view-util';

/** 调用方注入的上下文：只读展示，不当作普通用户消息。 */
export const ContextMessage = memo(function ContextMessage({
  message,
}: {
  message: UIMessageContext;
}) {
  const text = getTextOfParts(message.parts);
  if (!text) return null;

  return (
    <div className="rounded-lg border border-stroke-2 bg-surface-2 px-3 py-2 text-sm">
      <div className="mb-1 text-xs font-medium text-ink-tertiary">上下文</div>
      <p className="whitespace-pre-wrap wrap-break-word text-ink-secondary">{text}</p>
    </div>
  );
});
