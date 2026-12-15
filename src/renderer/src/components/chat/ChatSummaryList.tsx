import { useMemo, useState } from 'react';
import {
  ExternalLink,
  GitBranch,
  Loader2,
  MessageCircle,
  MoreHorizontal,
  PanelRight,
  Pencil,
  Trash2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { ScrollBar } from '@/components/ui/scroll-area';
import {
  Root as ScrollAreaRoot,
  Viewport as ScrollAreaViewport,
} from '@radix-ui/react-scroll-area';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { useChatStore } from '@/stores/chat-store';
import type { BranchSummary, ChatSummary, RunStatus } from '@shared/types/chat/summary';
import { formatTime } from '@shared/utils/time-util';
import { aggregateRunStatus } from '@/utils/run-status';

interface ChatSummaryListProps {
  chats: ChatSummary[];
  /** 当前激活的 chat；null 表示尚未落库的新会话 */
  activeChatId: string | null;
  /** 当前激活的 branch；null 表示新会话 */
  activeBranchId: string | null;
  /** chat 平铺对话；branch 平铺当前对话的持久分支 */
  tab: 'chat' | 'branch';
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

/** 时间分组键：只保留 chat 列表需要的粗粒度。 */
type GroupKey = 'today' | 'yesterday' | 'thisWeek' | 'thisMonth' | 'older';

const GROUP_LABELS: Record<GroupKey, string> = {
  today: '今天',
  yesterday: '昨天',
  thisWeek: '一周内',
  thisMonth: '一个月内',
  older: '更早',
};

const GROUP_ORDER: GroupKey[] = ['today', 'yesterday', 'thisWeek', 'thisMonth', 'older'];

function getGroupKey(updatedAt: number, now: Date): GroupKey {
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const oneDay = 24 * 60 * 60 * 1000;

  if (updatedAt >= startOfToday) return 'today';
  if (updatedAt >= startOfToday - oneDay) return 'yesterday';
  if (updatedAt >= startOfToday - 7 * oneDay) return 'thisWeek';
  if (updatedAt >= startOfToday - 30 * oneDay) return 'thisMonth';
  return 'older';
}

/** 运行中统一用转圈图标，不再用“运行中”文字。 */
function RunningSpinner() {
  return (
    <Loader2 className="size-3 shrink-0 animate-spin text-primary" role="img" aria-label="运行中" />
  );
}

function ChatRunStatus({ status }: { status: RunStatus }) {
  if (status === 'running') return <RunningSpinner />;
  if (status === 'pending') {
    return <span className="size-1.5 shrink-0 rounded-full bg-ink-tertiary" title="待处理" />;
  }
  return null;
}

/** 分支左侧的状态点：表示当前或普通分支；运行中由外层替换成转圈。 */
function BranchDot({ active }: { active: boolean }) {
  return (
    <span className={cn('size-1.5 shrink-0 rounded-full', active ? 'bg-primary' : 'bg-stroke-4')} />
  );
}

/** 分支列表的空状态。 */
function BranchEmptyState({ text }: { text: string }) {
  return (
    <div className="flex flex-col items-center justify-center px-4 py-12 text-muted-foreground">
      <GitBranch className="mb-2 size-8 opacity-40" />
      <div className="text-sm">{text}</div>
    </div>
  );
}

interface BranchRowItemProps {
  chat: ChatSummary;
  branch: BranchSummary;
  activeBranchId: string | null;
  branchRunStatus: Record<string, RunStatus>;
  onSelectBranch: (branchId: string, chatId: string) => void | Promise<unknown>;
  onOpenFloat?: (branch: BranchSummary) => void;
  onOpenSide?: (branch: BranchSummary) => void;
  onForkLatest?: (branch: BranchSummary) => void | Promise<unknown>;
  onRename: (branch: BranchSummary) => void;
  onDelete: (branchId: string) => void;
}

/** 平铺分支行：不缩进、不画树连接线，选中用 hover-fill-strong 底 + inset ring。 */
function BranchRowItem({
  chat,
  branch,
  activeBranchId,
  branchRunStatus,
  onSelectBranch,
  onOpenFloat,
  onOpenSide,
  onForkLatest,
  onRename,
  onDelete,
}: BranchRowItemProps) {
  const isActiveBranch = branch.id === activeBranchId;
  const branchStatus = branchRunStatus[branch.id] ?? branch.runStatus;
  // 根分支默认和对话同名；此时显示 main。
  const label = branch.title === chat.title ? 'main' : branch.title;

  return (
    <div
      role="button"
      tabIndex={0}
      title={branch.title}
      className={cn(
        'group relative flex min-h-11 cursor-pointer items-center gap-2 rounded-sm px-2 py-1 text-[13px] transition-colors select-none',
        isActiveBranch
          ? 'bg-hover-fill-strong text-foreground ring-1 ring-inset ring-stroke-3'
          : 'text-ink-secondary hover:bg-hover-fill hover:text-foreground'
      )}
      onClick={event => {
        event.stopPropagation();
        void onSelectBranch(branch.id, chat.id);
      }}
      onKeyDown={event => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          void onSelectBranch(branch.id, chat.id);
        }
      }}
    >
      <span className="flex size-3 shrink-0 items-center justify-center">
        {branchStatus === 'running' ? <RunningSpinner /> : <BranchDot active={isActiveBranch} />}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-px pr-8">
        <span
          className={cn('truncate font-medium leading-[18px]', isActiveBranch && 'font-semibold')}
        >
          {label || '未命名分支'}
        </span>
        <span className="text-[11px] leading-[15px] text-ink-tertiary">
          {formatTime(branch.updatedAt)}
        </span>
      </span>
      <span className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-1 transition-opacity group-hover:opacity-0">
        {branchStatus === 'pending' ? (
          <span className="size-1.5 rounded-full bg-ink-tertiary" title="待处理" />
        ) : null}
        {isActiveBranch && <span className="text-[10px] font-medium text-primary">当前</span>}
      </span>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="xs"
            icon
            className="absolute right-1 top-1/2 size-6 -translate-y-1/2 opacity-0 pointer-events-none transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 focus-visible:pointer-events-auto focus-visible:opacity-100"
            onClick={event => event.stopPropagation()}
          >
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {onForkLatest && (
            <DropdownMenuItem
              onClick={event => {
                event.stopPropagation();
                void onForkLatest(branch);
              }}
            >
              <GitBranch />
              从这里新建分支
            </DropdownMenuItem>
          )}
          {onOpenSide && (
            <DropdownMenuItem
              disabled={isActiveBranch}
              onClick={event => {
                event.stopPropagation();
                onOpenSide(branch);
              }}
            >
              <PanelRight />
              在侧栏打开
            </DropdownMenuItem>
          )}
          {onOpenFloat && (
            <DropdownMenuItem
              onClick={event => {
                event.stopPropagation();
                onOpenFloat(branch);
              }}
            >
              <ExternalLink />
              在浮窗打开
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            onClick={event => {
              event.stopPropagation();
              onRename(branch);
            }}
          >
            <Pencil />
            重命名分支
          </DropdownMenuItem>
          <DropdownMenuItem
            className="text-destructive focus:text-destructive"
            onClick={event => {
              event.stopPropagation();
              onDelete(branch.id);
            }}
          >
            <Trash2 />
            删除分支
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

/** 未保存的新对话在列表顶部的草稿行；首条消息落库后由真实 chat 行替代。 */
function DraftRow() {
  return (
    <div className="mt-2 flex min-h-11 cursor-default select-none items-start gap-2 rounded-sm bg-hover-fill-strong px-2 py-1 text-foreground ring-1 ring-inset ring-stroke-3">
      <span className="flex min-w-0 flex-1 flex-col gap-px pr-4">
        <span className="truncate text-[13px] leading-[18px] font-semibold">新对话</span>
        <span className="flex items-center gap-1.5 text-[11px] leading-[15px] text-ink-tertiary">
          <span className="rounded-sm border border-stroke-2 px-1 py-px text-[10px] leading-3.5 text-ink-caption">
            草稿
          </span>
          <span className="text-ink-caption">·</span>
          <span>尚未保存</span>
        </span>
      </span>
    </div>
  );
}

/** 消息列表 Tab 的内容：对话平铺 chat，分支平铺当前对话的持久分支。 */
export function ChatSummaryList({
  chats,
  activeChatId,
  activeBranchId,
  tab,
  onSelectChat,
  onSelectBranch,
  onOpenBranchFloat,
  onOpenBranchSide,
  onForkLatestBranch,
  onRenameChat,
  onDeleteChat,
  onRenameBranch,
  onDeleteBranch,
}: ChatSummaryListProps) {
  const [renameTarget, setRenameTarget] = useState<
    | { kind: 'chat'; id: string; title: string }
    | { kind: 'branch'; id: string; title: string }
    | null
  >(null);
  const [renamePending, setRenamePending] = useState(false);
  const activeChat = chats.find(chat => chat.id === activeChatId) ?? null;
  /** 分支运行态由 sessionStore 投影；列表只读，不写状态。 */
  const branchRunStatus = useChatStore(state => state.branchRunStatus);

  const grouped = useMemo(() => {
    const now = new Date();
    const map = new Map<GroupKey, ChatSummary[]>();
    GROUP_ORDER.forEach(key => map.set(key, []));
    for (const chat of chats) {
      map.get(getGroupKey(chat.updatedAt, now))?.push(chat);
    }
    return GROUP_ORDER.map(key => ({ key, items: map.get(key) ?? [] })).filter(
      group => group.items.length > 0
    );
  }, [chats]);

  const handleRenameConfirm = async (title: string) => {
    if (!renameTarget) return;
    setRenamePending(true);
    try {
      if (renameTarget.kind === 'chat') {
        await onRenameChat(renameTarget.id, title);
      } else {
        await onRenameBranch(renameTarget.id, title);
      }
      setRenameTarget(null);
    } catch {
      /* 保持弹窗打开，让用户重试 */
    } finally {
      setRenamePending(false);
    }
  };

  const requestBranchRename = (branch: BranchSummary) => {
    setRenameTarget({ kind: 'branch', id: branch.id, title: branch.title });
  };

  const renameDialog = renameTarget ? (
    <RenameDialog
      title={renameTarget.kind === 'chat' ? '重命名对话' : '重命名分支'}
      initialTitle={renameTarget.title}
      placeholder={renameTarget.kind === 'chat' ? '给这个对话起个名字' : '给这个分支起个名字'}
      pending={renamePending}
      onOpenChange={open => {
        if (!open && !renamePending) setRenameTarget(null);
      }}
      onConfirm={title => void handleRenameConfirm(title)}
    />
  ) : null;

  if (tab === 'branch') {
    return (
      <div className="chat-session-summary-list flex min-h-0 flex-1 flex-col">
        <ScrollAreaRoot className="relative min-h-0 w-full min-w-0 flex-1 overflow-hidden">
          <ScrollAreaViewport
            className="w-full rounded-[inherit]"
            style={{ height: '100%', overflowX: 'hidden', overflowY: 'auto' }}
          >
            {!activeChat ? (
              <BranchEmptyState text="先选择一个对话" />
            ) : activeChat.branches.length === 0 ? (
              <BranchEmptyState text="当前对话还没有分支" />
            ) : (
              <div className="w-full min-w-0 space-y-0.5 px-2 pb-3">
                {activeChat.branches.map(branch => (
                  <BranchRowItem
                    key={branch.id}
                    chat={activeChat}
                    branch={branch}
                    activeBranchId={activeBranchId}
                    branchRunStatus={branchRunStatus}
                    onSelectBranch={onSelectBranch}
                    onOpenFloat={onOpenBranchFloat}
                    onOpenSide={onOpenBranchSide}
                    onForkLatest={onForkLatestBranch}
                    onRename={requestBranchRename}
                    onDelete={branchId => void onDeleteBranch(branchId)}
                  />
                ))}
              </div>
            )}
          </ScrollAreaViewport>
          <ScrollBar />
        </ScrollAreaRoot>

        {renameDialog}
      </div>
    );
  }

  return (
    <div className="chat-session-summary-list flex min-h-0 flex-1 flex-col">
      <ScrollAreaRoot className="relative min-h-0 w-full min-w-0 flex-1 overflow-hidden">
        <ScrollAreaViewport
          className="w-full rounded-[inherit]"
          style={{ height: '100%', overflowX: 'hidden', overflowY: 'auto' }}
        >
          <div className="w-full min-w-0 px-2 pb-3">
            {activeChatId === null && <DraftRow />}
            {chats.length === 0 ? (
              activeChatId === null ? null : (
                <div className="flex flex-col items-center justify-center px-4 py-12 text-muted-foreground">
                  <MessageCircle className="mb-2 size-10 opacity-40" />
                  <div className="text-sm">暂无对话</div>
                </div>
              )
            ) : (
              grouped.map(group => (
                <div key={group.key}>
                  <div className="sticky top-0 z-10 bg-background px-2 pt-3.5 pb-1 text-[11px] leading-4 font-medium tracking-[0.04em] text-ink-tertiary">
                    {GROUP_LABELS[group.key]}
                  </div>
                  <div className="space-y-0.5">
                    {group.items.map(chat => {
                      const isActiveChat = chat.id === activeChatId;
                      const chatStatus =
                        chat.branches.length > 0
                          ? aggregateRunStatus(
                              chat.branches.map(
                                branch => branchRunStatus[branch.id] ?? branch.runStatus
                              )
                            )
                          : chat.runStatus;
                      return (
                        <div
                          key={chat.id}
                          role="button"
                          tabIndex={0}
                          title={chat.title}
                          className={cn(
                            'group relative flex min-h-11 cursor-pointer items-start gap-2 rounded-sm px-2 py-1 transition-colors select-none',
                            isActiveChat
                              ? 'bg-hover-fill-strong text-foreground ring-1 ring-inset ring-stroke-3'
                              : 'text-ink-secondary hover:bg-hover-fill hover:text-foreground'
                          )}
                          onClick={() => void onSelectChat(chat.id)}
                          onKeyDown={event => {
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault();
                              void onSelectChat(chat.id);
                            }
                          }}
                        >
                          <span className="flex min-w-0 flex-1 flex-col gap-px pr-4">
                            <span
                              className={cn(
                                'truncate text-[13px] leading-[18px] font-medium',
                                isActiveChat && 'font-semibold'
                              )}
                            >
                              {chat.title || '新对话'}
                            </span>
                            <span className="flex items-center gap-1.5 text-[11px] leading-[15px] text-ink-tertiary">
                              {chat.branches.length > 1 && (
                                <>
                                  <span className="text-[10px] leading-[15px] text-ink-caption">
                                    {chat.branches.length} 分支
                                  </span>
                                  <span className="text-ink-caption">·</span>
                                </>
                              )}
                              <span>{formatTime(chat.updatedAt)}</span>
                            </span>
                          </span>
                          <span className="absolute right-2 top-2 flex size-3 items-center justify-center transition-opacity group-hover:opacity-0">
                            <ChatRunStatus status={chatStatus} />
                          </span>

                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                variant="ghost"
                                size="xs"
                                icon
                                className="absolute right-1 top-1 size-6 opacity-0 pointer-events-none transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 focus-visible:pointer-events-auto focus-visible:opacity-100"
                                onClick={event => event.stopPropagation()}
                              >
                                <MoreHorizontal />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem
                                onClick={event => {
                                  event.stopPropagation();
                                  setRenameTarget({
                                    kind: 'chat',
                                    id: chat.id,
                                    title: chat.title,
                                  });
                                }}
                              >
                                <Pencil />
                                重命名对话
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                className="text-destructive focus:text-destructive"
                                onClick={event => {
                                  event.stopPropagation();
                                  void onDeleteChat(chat.id);
                                }}
                              >
                                <Trash2 />
                                删除对话
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </div>
        </ScrollAreaViewport>
        <ScrollBar />
      </ScrollAreaRoot>

      {renameDialog}
    </div>
  );
}

interface RenameDialogProps {
  title: string;
  initialTitle: string;
  placeholder: string;
  pending: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (title: string) => void;
}

/** chat / branch 共用的重命名弹窗。 */
function RenameDialog({
  title,
  initialTitle,
  placeholder,
  pending,
  onOpenChange,
  onConfirm,
}: RenameDialogProps) {
  const [value, setValue] = useState(initialTitle);
  const canSubmit = value.trim().length > 0 && !pending;

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>

        <Input
          autoFocus
          value={value}
          onChange={event => setValue(event.target.value)}
          onKeyDown={event => {
            if (event.key === 'Enter' && canSubmit) onConfirm(value.trim());
          }}
          placeholder={placeholder}
        />

        <DialogFooter>
          <Button onClick={() => canSubmit && onConfirm(value.trim())} disabled={!canSubmit}>
            {pending ? '保存中…' : '保存'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
