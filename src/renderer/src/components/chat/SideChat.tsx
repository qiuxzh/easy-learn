import { memo } from 'react';
import { MessageSquarePlus } from 'lucide-react';
import { IconButton } from '@/components/ui/icon-button';
import { InputBar } from '@/components/chat/InputBar';
import { ChatMessages } from '@/components/chat/ChatMessages';
import { useChat } from '@/hooks/use-chat';

/**
 * 侧栏形态的对话：闪卡 AI 助手使用。
 * 顶栏只保留开启新会话；历史弹层已移除。
 * 整页形态见 pages/ChatPage 的 ChatPage。
 */
export const SideChat = memo(function SideChat() {
  const chat = useChat();

  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 items-center gap-2 px-3 py-2">
        <IconButton label="开启新会话" className="ml-auto" onClick={chat.startNewSession}>
          <MessageSquarePlus />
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
