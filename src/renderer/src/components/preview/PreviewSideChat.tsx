import { memo, useState } from 'react';
import { ChevronDown, Clock, MessageSquarePlus, Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { IconButton } from '@/components/ui/icon-button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { ChatMessages } from '@/components/chat/ChatMessages';
import { InputBar } from '@/components/chat/InputBar';
import { ChatListPanel } from '@/components/chat/ChatListPanel';
import { TempChatMenu } from '@/components/chat/TempChatMenu';
import { useChat, type ChatController } from '@/hooks/use-chat';
import { useChatHistory } from '@/hooks/use-chat-history';
import { latestForkRunId } from '@/utils/chat-view-util';

/**
 * 预览页右栏的对话。
 *
 * 会话由它自己持有：预览页只负责「开 / 关」这一栏，不关心会话切换。
 * 会话列表挪到头部的时间图标里——它和阅读是两件事，不该占着一整栏。
 * 历史弹层与 ChatPage 共用「对话 / 分支」Tab 列表；不复用 chat/SideChat 的顶栏布局。
 */
export const PreviewSideChat = memo(function PreviewSideChat({
  onClose,
  onOpenBranchFloat,
  onOpenExistingBranchFloat,
  onOpenEmptyFloat,
}: {
  onClose: () => void;
  onOpenBranchFloat: (sourceBranchId: string, forkRunId: string) => void;
  onOpenExistingBranchFloat: (branchId: string, chatId: string | null, title: string) => void;
  onOpenEmptyFloat: (chatId?: string | null) => void;
}) {
  const chat = useChat({});
  const [historyOpen, setHistoryOpen] = useState(false);
  const [tempMenuOpen, setTempMenuOpen] = useState(false);
  const forkRunId = latestForkRunId(chat.traces);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-10 shrink-0 items-center gap-1 pl-1.5 pr-1">
        <Popover open={historyOpen} onOpenChange={setHistoryOpen}>
          <PopoverTrigger asChild>
            {/* IconButton 自带 Tooltip，放进 asChild 触发器会让弹层打不开，这里用 Button */}
            <Button variant="ghost" size="sm" icon aria-label="会话历史" title="会话历史">
              <Clock />
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" side="bottom" className="w-[360px] p-0">
            <HistoryPanel
              chat={chat}
              onClose={() => setHistoryOpen(false)}
              onOpenBranchFloat={onOpenExistingBranchFloat}
            />
          </PopoverContent>
        </Popover>

        <span className="text-sm font-semibold">对话</span>

        <Popover open={tempMenuOpen} onOpenChange={setTempMenuOpen}>
          <PopoverTrigger asChild>
            <Button className="ml-auto h-7 gap-1 px-2 text-[11px]" variant="outline" size="sm">
              <Plus />
              临时聊
              <ChevronDown />
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-[350px] p-0">
            <TempChatMenu
              continueDisabled={!forkRunId || chat.isLoadingSession}
              emptyDisabled={!chat.activeChatId}
              onContinueFloat={() => {
                setTempMenuOpen(false);
                if (forkRunId) onOpenBranchFloat(chat.activeSessionId, forkRunId);
              }}
              onEmptyFloat={() => {
                setTempMenuOpen(false);
                if (chat.activeChatId) onOpenEmptyFloat(chat.activeChatId);
              }}
            />
          </PopoverContent>
        </Popover>
        <IconButton
          label="开启新会话"
          onClick={() => {
            setHistoryOpen(false);
            chat.startNewSession();
          }}
        >
          <MessageSquarePlus />
        </IconButton>
        <IconButton label="收起对话" onClick={onClose}>
          <X />
        </IconButton>
      </div>

      <ChatMessages chat={chat} />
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

/** 历史弹层内容：只有打开时才挂载 */
function HistoryPanel({
  chat,
  onClose,
  onOpenBranchFloat,
}: {
  chat: ChatController;
  onClose: () => void;
  onOpenBranchFloat: (branchId: string, chatId: string | null, title: string) => void;
}) {
  const history = useChatHistory(chat);

  return (
    <div className="flex h-[460px] flex-col overflow-hidden rounded-[inherit] bg-background">
      <ChatListPanel
        className="bg-background"
        chats={history.chats}
        activeChatId={chat.activeChatId}
        activeBranchId={chat.activeSessionId}
        onOpenBranchFloat={branch => onOpenBranchFloat(branch.id, branch.chatId, branch.title)}
        onForkLatestBranch={branch => history.forkLatestBranch(branch.id)}
        onSelectChat={async chatId => {
          if (await history.selectChat(chatId)) onClose();
        }}
        onSelectBranch={async (branchId, chatId) => {
          if (await history.selectBranch(branchId, chatId)) onClose();
        }}
        onRenameChat={history.renameChat}
        onDeleteChat={history.deleteChat}
        onRenameBranch={history.renameBranch}
        onDeleteBranch={history.deleteBranch}
      />
    </div>
  );
}
