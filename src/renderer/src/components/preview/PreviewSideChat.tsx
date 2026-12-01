import { memo, useState } from 'react';
import { Clock, MessageSquarePlus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { IconButton } from '@/components/ui/icon-button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { ChatMessages } from '@/components/chat/ChatMessages';
import { InputBar } from '@/components/chat/InputBar';
import { ChatSummaryList } from '@/components/chat/ChatSummaryList';
import { useChat, type ChatController } from '@/hooks/use-chat';
import { useChatHistory } from '@/hooks/use-chat-history';

/**
 * 预览页右栏的对话。
 *
 * 会话由它自己持有：预览页只负责「开 / 关」这一栏，不关心会话切换。
 * 会话列表挪到头部的时间图标里——它和阅读是两件事，不该占着一整栏。
 * 不复用 chat/SideChat：那一份额外带会话顶栏，和这里的头部布局合不来。
 */
export const PreviewSideChat = memo(function PreviewSideChat({ onClose }: { onClose: () => void }) {
  const chat = useChat({});
  const [historyOpen, setHistoryOpen] = useState(false);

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
          <PopoverContent align="start" side="bottom" className="w-80 p-0">
            <HistoryPanel chat={chat} onClose={() => setHistoryOpen(false)} />
          </PopoverContent>
        </Popover>

        <span className="text-sm font-semibold">对话</span>

        <IconButton
          label="开启新会话"
          className="ml-auto"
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
function HistoryPanel({ chat, onClose }: { chat: ChatController; onClose: () => void }) {
  const history = useChatHistory(chat);

  return (
    <div>
      <div className="border-b border-stroke-3 px-4 py-3">
        <h3 className="text-sm font-semibold">对话历史</h3>
      </div>
      <ChatSummaryList
        variant="popover"
        chats={history.chats}
        activeChatId={chat.activeChatId}
        activeBranchId={chat.activeSessionId}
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
