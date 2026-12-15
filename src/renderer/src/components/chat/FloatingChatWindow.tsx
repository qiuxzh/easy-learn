import { memo, useMemo } from 'react';
import { FloatingPanel } from '@/components/FloatingPanel';
import { TempChatPanel } from '@/components/chat/TempChatPanel';
import type { FloatingChatSpec } from '@/hooks/use-floating-chats';

/** 一个浮动聊天窗：临时分支、已有持久分支或空白分支，窗框由 FloatingPanel 提供。 */
export const FloatingChatWindow = memo(function FloatingChatWindow({
  spec,
  open,
  onClose,
  storagePrefix,
}: {
  spec: FloatingChatSpec;
  /** 当前 Tab 是否可见；隐藏时只关窗，不卸载内部会话 */
  open: boolean;
  onClose: () => void;
  /** 位置缓存的页面前缀，避免聊天页与阅读器页共用同一个槽位 */
  storagePrefix: string;
}) {
  const title = spec.title || (spec.temporary ? '临时聊' : '分支');
  const defaultOffset = useMemo(() => ({ x: spec.slot * 24, y: spec.slot * 24 }), [spec.slot]);

  return (
    <FloatingPanel
      open={open}
      title={title}
      storageKey={`${storagePrefix}-float-${spec.slot}`}
      defaultOffset={defaultOffset}
      onClose={onClose}
    >
      <TempChatPanel
        title={title}
        showHeader={false}
        initialBranchId={spec.branchId}
        ephemeral={spec.temporary}
        chatId={spec.chatId}
        onClose={onClose}
        onLoadError={onClose}
      />
    </FloatingPanel>
  );
});
