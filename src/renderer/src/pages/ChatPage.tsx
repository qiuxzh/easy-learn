import { memo, useState } from 'react';
import { ChevronsDown, ChevronsUp, MessageSquarePlus, PanelLeft, PanelRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { IconButton } from '@/components/ui/icon-button';
import { InputBar } from '@/components/chat/InputBar';
import { ChatMessages } from '@/components/chat/ChatMessages';
import { ChatSummaryList } from '@/components/chat/ChatSummaryList';
import { ResizeHandle } from '@/components/layout/ResizeHandle';
import { TempSideChat } from '@/components/chat/TempSideChat';
import { useChat } from '@/hooks/use-chat';
import { usePanelWidth } from '@/hooks/use-panel-width';
import { useChatHistory } from '@/hooks/use-chat-history';

/** 左侧会话栏的宽度区间：比这更窄放不下标题，更宽会挤掉正文列 */
const SIDEBAR = { defaultWidth: 224, min: 200, max: 400 };
/** 右侧临时会话的宽度区间：比会话栏宽一些，够读一两段回答 */
const TEMP_SIDE_CHAT = { defaultWidth: 360, min: 280, max: 800 };

/**
 * 对话 Tab：左侧会话栏 + 右侧对话列，临时会话按需从右侧弹出。
 * 两侧默认都收起，把宽度留给对话本体。
 * 侧栏、侧会话的分隔条与会话头只服务这一页，所以留在同一个文件里；
 * 面板形态（闪卡助手）见 components/chat/SideChat 的 SideChat。
 */
export const ChatPage = memo(function ChatPage() {
  const chat = useChat();
  const history = useChatHistory(chat);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [branchesCollapsed, setBranchesCollapsed] = useState(false);
  const [tempSideChatOpen, setTempSideChatOpen] = useState(false);
  // 存储键带版本号：默认宽度变了，不能让人被旧值钉在 256 上
  const sidebarWidth = usePanelWidth({
    ...SIDEBAR,
    storageKey: 'chat-sidebar-width-v2',
    edge: 'start',
  });
  const tempSideChatWidth = usePanelWidth({
    ...TEMP_SIDE_CHAT,
    storageKey: 'chat-temp-side-chat-width',
    edge: 'end',
  });

  // 当前对话标题：首条消息前对话还没落库，回退成「新对话」
  const activeChat = history.chats.find(item => item.id === chat.activeChatId);
  const title = activeChat?.title ?? '新对话';
  const canCollapseBranches = (activeChat?.branches.length ?? 0) > 1;

  return (
    <div className="flex h-full min-h-0">
      {sidebarOpen && (
        <>
          <aside
            style={{ width: sidebarWidth.width }}
            className="flex shrink-0 flex-col bg-secondary"
          >
            {/* 新对话与分支折叠控制并排，列表行不再为箭头预留左侧缩进 */}
            <div className="flex shrink-0 items-center gap-1 p-2">
              <Button
                variant="ghost"
                size="md"
                className="min-w-0 flex-1 justify-start gap-2 rounded-sm px-2 text-sm"
                onClick={chat.startNewSession}
              >
                <MessageSquarePlus />
                新对话
              </Button>
              {canCollapseBranches && (
                <IconButton
                  label={branchesCollapsed ? '展开全部分支' : '折叠全部分支'}
                  onClick={() => setBranchesCollapsed(value => !value)}
                >
                  {branchesCollapsed ? <ChevronsDown /> : <ChevronsUp />}
                </IconButton>
              )}
            </div>
            <ChatSummaryList
              variant="sidebar"
              chats={history.chats}
              activeChatId={chat.activeChatId}
              activeBranchId={chat.activeSessionId}
              branchesVisible={!branchesCollapsed}
              onSelectChat={history.selectChat}
              onSelectBranch={history.selectBranch}
              onRenameChat={history.renameChat}
              onDeleteChat={history.deleteChat}
              onRenameBranch={history.renameBranch}
              onDeleteBranch={history.deleteBranch}
            />
          </aside>
          <ResizeHandle label="调整会话栏宽度" onResize={sidebarWidth.resize} />
        </>
      )}

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="flex h-9 shrink-0 items-center gap-2 border-b border-stroke-3 px-2">
          <IconButton
            pressed={sidebarOpen}
            label={sidebarOpen ? '收起会话列表' : '展开会话列表'}
            onClick={() => setSidebarOpen(value => !value)}
          >
            <PanelLeft />
          </IconButton>
          <span className="min-w-0 truncate text-body font-semibold">{title}</span>
          <IconButton
            className="ml-auto"
            pressed={tempSideChatOpen}
            label={tempSideChatOpen ? '关闭临时会话' : '打开临时会话'}
            onClick={() => setTempSideChatOpen(value => !value)}
          >
            <PanelRight />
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

      {tempSideChatOpen && (
        <>
          <ResizeHandle label="调整临时会话宽度" onResize={tempSideChatWidth.resize} />
          <div
            style={{ width: tempSideChatWidth.width }}
            className="flex shrink-0 flex-col bg-background"
          >
            <TempSideChat onClose={() => setTempSideChatOpen(false)} />
          </div>
        </>
      )}
    </div>
  );
});
