import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, MessageSquarePlus, PanelLeft, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { IconButton } from '@/components/ui/icon-button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { InputBar } from '@/components/chat/InputBar';
import { ChatMessages } from '@/components/chat/ChatMessages';
import { ChatListPanel } from '@/components/chat/ChatListPanel';
import { FloatingChatWindow } from '@/components/chat/FloatingChatWindow';
import { TempChatPanel } from '@/components/chat/TempChatPanel';
import { TempChatMenu } from '@/components/chat/TempChatMenu';
import { ResizeHandle } from '@/components/layout/ResizeHandle';
import { useTabActive } from '@/components/layout/TabActivityContext';
import { useChat } from '@/hooks/use-chat';
import { useFloatingChats } from '@/hooks/use-floating-chats';
import { usePanelWidth } from '@/hooks/use-panel-width';
import { useChatHistory } from '@/hooks/use-chat-history';
import type { BranchSummary } from '@shared/types/chat/summary';
import { latestForkRunId } from '@/utils/chat-view-util';

/** 左侧会话栏的宽度区间：比这更窄放不下标题，更宽会挤掉正文列 */
const SIDEBAR = { defaultWidth: 224, min: 200, max: 400 };
/** 右侧临时分支的宽度区间：比会话栏宽一些，够读一两段回答 */
const TEMP_SIDE_CHAT = { defaultWidth: 360, min: 280, max: 800 };

/** 聊天页右侧同时只开一个分支视图：接续当前分支、从空白开始或持久分支。 */
type SideChat =
  | { mode: 'branch'; branchId: string; temporary: boolean; title: string }
  | { mode: 'empty' };

/**
 * 对话 Tab：左侧会话栏 + 右侧对话列，临时分支从右侧弹出。
 *
 * 左侧栏分「对话 / 分支」两个 Tab：对话平铺 chat，分支显示当前 chat 的持久分支。
 * 右侧同时只留一个视图：接续当前分支、从空白开始或持久分支；临时分支关闭时删除。
 */
export const ChatPage = memo(function ChatPage() {
  const chat = useChat();
  const history = useChatHistory(chat);
  const isActiveTab = useTabActive();
  const floatingChats = useFloatingChats();
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sideChat, setSideChat] = useState<SideChat | null>(null);
  const [tempMenuOpen, setTempMenuOpen] = useState(false);
  /** 正在创建接续分支；期间锁住临时聊入口，避免双击建出两条临时分支 */
  const [creatingBranch, setCreatingBranch] = useState(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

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
  const forkRunId = latestForkRunId(chat.traces);

  const closeSideChat = useCallback(() => {
    setSideChat(null);
  }, []);

  const openBranchSideChat = useCallback(async () => {
    if (creatingBranch) return;
    if (!forkRunId) return;

    setCreatingBranch(true);
    try {
      const branch = await window.api.createTempBranch({
        sourceBranchId: chat.activeSessionId,
        forkRunId,
      });
      if (!mountedRef.current) {
        void window.api.deleteBranch({ branchId: branch.id });
        return;
      }
      setSideChat({
        mode: 'branch',
        branchId: branch.id,
        temporary: true,
        title: '接续当前分支',
      });
    } catch {
      toast.error('打开临时聊失败，请重试');
    } finally {
      setCreatingBranch(false);
    }
  }, [chat.activeSessionId, creatingBranch, forkRunId]);

  const openEmptySideChat = useCallback(() => {
    if (creatingBranch || !chat.activeChatId) return;
    setSideChat(prev => (prev?.mode === 'empty' ? prev : { mode: 'empty' }));
  }, [chat.activeChatId, creatingBranch]);

  /** 在侧栏查看一条已有持久分支；关闭侧栏不删除分支。 */
  const openPersistentBranchSide = useCallback((branch: BranchSummary) => {
    setSideChat(prev =>
      prev?.mode === 'branch' && prev.branchId === branch.id && !prev.temporary
        ? null
        : {
            mode: 'branch',
            branchId: branch.id,
            temporary: false,
            title: branch.title,
          }
    );
  }, []);

  return (
    <div className="flex h-full min-h-0 gap-1 bg-accent p-1">
      {sidebarOpen && (
        <div className="relative flex min-h-0 shrink-0" style={{ width: sidebarWidth.width }}>
          <aside className="flex min-h-0 w-full flex-col overflow-hidden rounded-md bg-background shadow-panel">
            {/* 新对话是全局入口；下面的消息列表自己带「对话 / 分支」Tab */}
            <div className="flex shrink-0 items-center gap-1 px-2 pt-2 pb-0.5">
              <Button
                variant="ghost"
                size="md"
                className="min-w-0 flex-1 justify-start gap-2 rounded-sm px-2 text-[13px]"
                onClick={chat.startNewSession}
              >
                <MessageSquarePlus />
                新对话
              </Button>
            </div>
            <ChatListPanel
              className="bg-background"
              chats={history.chats}
              activeChatId={chat.activeChatId}
              activeBranchId={chat.activeSessionId}
              onCreateEmptyBranch={history.createEmptyBranch}
              onSelectChat={history.selectChat}
              onSelectBranch={history.selectBranch}
              onRenameChat={history.renameChat}
              onDeleteChat={history.deleteChat}
              onRenameBranch={history.renameBranch}
              onDeleteBranch={history.deleteBranch}
              onOpenBranchFloat={branch =>
                floatingChats.openExistingBranch(branch.id, branch.chatId, branch.title)
              }
              onOpenBranchSide={openPersistentBranchSide}
              onForkLatestBranch={branch => history.forkLatestBranch(branch.id)}
            />
          </aside>
          <div className="absolute -right-0.5 top-0 z-30 flex h-full">
            <ResizeHandle label="调整会话栏宽度" onResize={sidebarWidth.resize} hideLine />
          </div>
        </div>
      )}

      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-md bg-background shadow-panel">
        <div className="flex h-9 shrink-0 items-center gap-2 border-b border-stroke-3 px-2">
          <IconButton
            pressed={sidebarOpen}
            label={sidebarOpen ? '收起会话列表' : '展开会话列表'}
            onClick={() => setSidebarOpen(value => !value)}
          >
            <PanelLeft />
          </IconButton>
          <span className="min-w-0 truncate text-[13px] font-semibold">{title}</span>
          {!chat.activeChatId && (
            <span className="shrink-0 rounded-sm border border-stroke-3 px-1 py-px text-[9px] leading-tight text-ink-caption">
              草稿
            </span>
          )}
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
                continueDisabled={creatingBranch || chat.isLoadingSession || !forkRunId}
                emptyDisabled={creatingBranch || !chat.activeChatId}
                onContinueSide={() => {
                  setTempMenuOpen(false);
                  void openBranchSideChat();
                }}
                onContinueFloat={() => {
                  setTempMenuOpen(false);
                  if (forkRunId) {
                    void floatingChats.openBranch(chat.activeSessionId, forkRunId);
                  }
                }}
                onEmptySide={() => {
                  setTempMenuOpen(false);
                  openEmptySideChat();
                }}
                onEmptyFloat={() => {
                  setTempMenuOpen(false);
                  if (chat.activeChatId) floatingChats.openEmpty(chat.activeChatId);
                }}
              />
            </PopoverContent>
          </Popover>
        </div>

        <ChatMessages chat={chat} />
        <div className="mx-auto w-full max-w-3xl shrink-0 px-4 pb-3">
          <InputBar
            size="lg"
            status={chat.chatStatus}
            onSend={chat.sendMessage}
            onStop={chat.abortStream}
          />
        </div>
      </div>

      {sideChat && (
        <div className="relative flex min-h-0 shrink-0" style={{ width: tempSideChatWidth.width }}>
          <div className="flex min-h-0 w-full flex-col overflow-hidden rounded-md bg-background shadow-panel">
            <TempChatPanel
              key={sideChat.mode === 'branch' ? sideChat.branchId : 'empty'}
              title={sideChat.mode === 'branch' ? sideChat.title : '从空白开始'}
              initialBranchId={sideChat.mode === 'branch' ? sideChat.branchId : undefined}
              ephemeral={sideChat.mode === 'branch' ? sideChat.temporary : true}
              chatId={chat.activeChatId}
              onClose={closeSideChat}
              onLoadError={closeSideChat}
              onOpenEmptyFloat={() => floatingChats.openEmpty(chat.activeChatId)}
            />
          </div>
          <div className="absolute -left-0.5 top-0 z-30 flex h-full">
            <ResizeHandle label="调整临时聊宽度" onResize={tempSideChatWidth.resize} hideLine />
          </div>
        </div>
      )}

      {floatingChats.floats.map(spec => (
        <FloatingChatWindow
          key={spec.id}
          spec={spec}
          open={isActiveTab}
          storagePrefix="chat"
          onClose={() => floatingChats.close(spec.id)}
        />
      ))}
    </div>
  );
});
