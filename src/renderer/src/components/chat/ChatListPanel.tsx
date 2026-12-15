import { useState } from 'react';
import { GitBranch, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { BranchSummary, ChatSummary } from '@shared/types/chat/summary';
import { ChatSummaryList } from './ChatSummaryList';

interface ChatListPanelProps {
  chats: ChatSummary[];
  activeChatId: string | null;
  activeBranchId: string | null;
  /** 附加在面板根节点的 class；高度由外部容器决定 */
  className?: string;
  /** 分支 Tab 的“新建空白分支”按钮；只有 ChatPage 左侧栏传 */
  onCreateEmptyBranch?: () => void | Promise<unknown>;
  onSelectChat: (chatId: string) => void | Promise<unknown>;
  onSelectBranch: (branchId: string, chatId: string) => void | Promise<unknown>;
  onOpenBranchFloat?: (branch: BranchSummary) => void;
  onOpenBranchSide?: (branch: BranchSummary) => void;
  onForkLatestBranch?: (branch: BranchSummary) => void | Promise<unknown>;
  onRenameChat: (chatId: string, title: string) => void | Promise<unknown>;
  onDeleteChat: (chatId: string) => void | Promise<unknown>;
  onRenameBranch: (branchId: string, title: string) => void | Promise<unknown>;
  onDeleteBranch: (branchId: string) => void | Promise<unknown>;
}

type ChatListTab = 'chat' | 'branch';

interface ListTabProps {
  active: boolean;
  label: string;
  count?: number;
  onClick: () => void;
}

/** 下划线 Tab：和消息列表的语境一致，不再是设置项式的分段控件。 */
function ListTab({ active, label, count, onClick }: ListTabProps) {
  return (
    <button
      type="button"
      aria-pressed={active}
      className={cn(
        'relative inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-none border-0 bg-transparent px-0.5 text-xs font-medium transition-colors select-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-none',
        active ? 'font-semibold text-foreground' : 'text-muted-foreground hover:text-foreground'
      )}
      onClick={onClick}
    >
      {label}
      {count !== undefined && (
        <span
          className={cn(
            'text-[10px] leading-4',
            active ? 'text-ink-secondary' : 'text-ink-caption'
          )}
        >
          {count}
        </span>
      )}
      {active && (
        <span className="absolute right-0 -bottom-px left-0 h-0.5 rounded-full bg-primary" />
      )}
    </button>
  );
}

/**
 * 消息列表：对话 / 分支两个 Tab。
 *
 * 对话平铺 chat；分支只显示当前对话的持久分支。
 * 阅读器历史弹层与 ChatPage 左侧栏共用；闪卡历史弹层已移除。
 */
export function ChatListPanel({
  chats,
  activeChatId,
  activeBranchId,
  className,
  onCreateEmptyBranch,
  onSelectChat,
  onSelectBranch,
  onOpenBranchFloat,
  onOpenBranchSide,
  onForkLatestBranch,
  onRenameChat,
  onDeleteChat,
  onRenameBranch,
  onDeleteBranch,
}: ChatListPanelProps) {
  const [tab, setTab] = useState<ChatListTab>('chat');
  const [creatingEmptyBranch, setCreatingEmptyBranch] = useState(false);
  const activeChat = chats.find(chat => chat.id === activeChatId) ?? null;

  const handleCreateEmptyBranch = async () => {
    if (!onCreateEmptyBranch || creatingEmptyBranch) return;
    setCreatingEmptyBranch(true);
    try {
      await onCreateEmptyBranch();
    } finally {
      setCreatingEmptyBranch(false);
    }
  };

  return (
    <div className={cn('flex min-h-0 flex-1 flex-col', className)}>
      <div className="mx-2 mt-1 flex h-9 shrink-0 items-end gap-4 border-b border-stroke-2 px-0.5">
        <ListTab
          active={tab === 'chat'}
          label="对话"
          count={chats.length}
          onClick={() => setTab('chat')}
        />
        <ListTab active={tab === 'branch'} label="分支" onClick={() => setTab('branch')} />
      </div>

      {tab === 'chat' ? (
        <ChatSummaryList
          tab="chat"
          chats={chats}
          activeChatId={activeChatId}
          activeBranchId={activeBranchId}
          onSelectChat={onSelectChat}
          onSelectBranch={onSelectBranch}
          onOpenBranchFloat={onOpenBranchFloat}
          onOpenBranchSide={onOpenBranchSide}
          onForkLatestBranch={onForkLatestBranch}
          onRenameChat={onRenameChat}
          onDeleteChat={onDeleteChat}
          onRenameBranch={onRenameBranch}
          onDeleteBranch={onDeleteBranch}
        />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="shrink-0 border-b border-stroke-2 px-3 pt-2 pb-2">
            <div className="text-[10px] leading-3.5 tracking-[0.03em] text-ink-caption">
              当前对话
            </div>
            <div
              className={cn(
                'mt-0.5 truncate text-[13px] leading-[18px]',
                activeChat ? 'font-semibold text-foreground' : 'font-medium text-ink-tertiary'
              )}
            >
              {activeChat?.title || '未选择'}
            </div>
          </div>

          {onCreateEmptyBranch && (
            <div className="shrink-0 px-2 pt-2 pb-2">
              <Button
                type="button"
                variant="outline"
                size="md"
                className="w-full justify-start gap-1.5"
                disabled={!activeChat || creatingEmptyBranch}
                onClick={() => void handleCreateEmptyBranch()}
              >
                <Plus />
                新建空白分支
              </Button>
            </div>
          )}

          {!activeChat ? (
            <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 px-4 text-center text-xs text-muted-foreground">
              <GitBranch className="size-8 opacity-40" />
              先选择一个对话，再查看分支
            </div>
          ) : (
            <ChatSummaryList
              tab="branch"
              chats={chats}
              activeChatId={activeChatId}
              activeBranchId={activeBranchId}
              onSelectChat={onSelectChat}
              onSelectBranch={onSelectBranch}
              onOpenBranchFloat={onOpenBranchFloat}
              onOpenBranchSide={onOpenBranchSide}
              onForkLatestBranch={onForkLatestBranch}
              onRenameChat={onRenameChat}
              onDeleteChat={onDeleteChat}
              onRenameBranch={onRenameBranch}
              onDeleteBranch={onDeleteBranch}
            />
          )}
        </div>
      )}
    </div>
  );
}
