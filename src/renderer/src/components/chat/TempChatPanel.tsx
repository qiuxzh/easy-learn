import { memo, useEffect } from 'react';
import { ExternalLink, X } from 'lucide-react';
import { IconButton } from '@/components/ui/icon-button';
import { InputBar } from '@/components/chat/InputBar';
import { ChatMessages } from '@/components/chat/ChatMessages';
import { useTabActive } from '@/components/layout/TabActivityContext';
import { useChat } from '@/hooks/use-chat';

interface TempChatPanelProps {
  title: string;
  /** 预创建的分支；从空白开始时为空 */
  initialBranchId?: string;
  /** 临时分支：关闭时由 useChat 删除；普通分支浮窗传 false */
  ephemeral?: boolean;
  /** 临时分支所属的对话；从空白开始时必须传 */
  chatId?: string | null;
  /** 请求关闭；临时分支随后由 useChat 清理 */
  onClose: () => void;
  /** 初始分支加载失败时直接关闭 */
  onLoadError?: () => void;
  /** 从空白开始并打开浮窗 */
  onOpenEmptyFloat?: () => void;
  /** 是否渲染面板自带的标题栏；放进浮窗时由 FloatingPanel 提供窗框 */
  showHeader?: boolean;
}

/**
 * 对话面板：侧聊与浮窗共用，可承载临时分支或已有正常分支。
 *
 * 关闭只卸载界面；临时分支由 useChat 删除，普通分支保留。
 */
export const TempChatPanel = memo(function TempChatPanel({
  title,
  initialBranchId,
  ephemeral = true,
  chatId,
  onClose,
  onLoadError,
  onOpenEmptyFloat,
  showHeader = true,
}: TempChatPanelProps) {
  const chat = useChat({ ephemeral, chatId, initialBranchId, onLoadError });
  const isActiveTab = useTabActive();
  const closeLabel = ephemeral ? '关闭临时聊' : '关闭分支';

  // Esc 关闭，但输入框里按 Esc 只是放弃输入，不能顺手销毁整个会话
  useEffect(() => {
    if (!isActiveTab) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // 浮层（全屏预览、对话框）已在 document 捕获阶段关闭自己并 preventDefault，事件仍会冒泡到这里
      if (event.defaultPrevented) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (target?.closest('input, textarea, [contenteditable="true"]')) return;
      onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isActiveTab, onClose]);

  return (
    <div className="flex h-full flex-col">
      {showHeader && (
        <div className="flex h-9 shrink-0 items-center gap-2 border-b border-stroke-3 px-2">
          <span className="min-w-0 flex-1 truncate text-body font-semibold">{title}</span>
          {onOpenEmptyFloat && (
            <IconButton label="从空白打开浮窗" onClick={() => onOpenEmptyFloat()}>
              <ExternalLink />
            </IconButton>
          )}
          <IconButton label={closeLabel} onClick={onClose}>
            <X />
          </IconButton>
        </div>
      )}

      <ChatMessages chat={chat} variant="general" forkable={false} />
      <div className="mx-auto w-full max-w-3xl shrink-0 px-4">
        <InputBar
          size="lg"
          status={chat.chatStatus}
          onSend={chat.sendMessage}
          onStop={chat.abortStream}
        />
      </div>
    </div>
  );
});
