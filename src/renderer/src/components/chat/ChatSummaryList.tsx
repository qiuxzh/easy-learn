import { useMemo, useState } from 'react';
import { Loader2, MessageCircle, MoreHorizontal, Pencil, Trash2 } from 'lucide-react';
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
  /** 是否显示分支树；由侧栏顶部的折叠控制统一控制。 */
  branchesVisible?: boolean;
  variant?: 'sidebar' | 'popover';
  onSelectChat: (chatId: string) => void | Promise<unknown>;
  onSelectBranch: (branchId: string, chatId: string) => void | Promise<unknown>;
  onRenameChat: (chatId: string, title: string) => void | Promise<unknown>;
  onDeleteChat: (chatId: string) => void | Promise<unknown>;
  onRenameBranch: (branchId: string, title: string) => void | Promise<unknown>;
  onDeleteBranch: (branchId: string) => void | Promise<unknown>;
}

interface BranchRow {
  branch: BranchSummary;
  depth: number;
}

/** 时间分组键：和旧会话列表保持一致，但只保留 chat 需要的粗粒度。 */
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

/** 把分支按 parentBranchId 排成树；父分支不在当前 chat 的分支视为根。 */
function flattenBranches(branches: BranchSummary[]): BranchRow[] {
  const ids = new Set(branches.map(branch => branch.id));
  const children = new Map<string | null, BranchSummary[]>();
  for (const branch of branches) {
    const parent =
      branch.parentBranchId && ids.has(branch.parentBranchId) ? branch.parentBranchId : null;
    const list = children.get(parent) ?? [];
    list.push(branch);
    children.set(parent, list);
  }

  const rows: BranchRow[] = [];
  const visit = (parent: string | null, depth: number) => {
    for (const branch of children.get(parent) ?? []) {
      rows.push({ branch, depth });
      visit(branch.id, depth + 1);
    }
  };
  visit(null, 0);
  return rows;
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

/** 分支左侧的状态点：只表达“是否当前”，运行态由右侧转圈图标承担。 */
function BranchDot({ active }: { active: boolean }) {
  return (
    <span className={cn('size-1.5 shrink-0 rounded-full', active ? 'bg-primary' : 'bg-stroke-4')} />
  );
}

/** 对话列表：按时间分组；当前 chat 下展开分支树。 */
export function ChatSummaryList({
  chats,
  activeChatId,
  activeBranchId,
  branchesVisible = true,
  variant = 'popover',
  onSelectChat,
  onSelectBranch,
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
  const isSidebar = variant === 'sidebar';
  /** 分支运行态由 sessionStore 投影；chat 列表只读，不写状态。 */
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

  const branchRowsByChat = useMemo(
    () => new Map(chats.map(chat => [chat.id, flattenBranches(chat.branches)])),
    [chats]
  );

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

  return (
    <div className={cn('chat-session-summary-list', isSidebar && 'flex min-h-0 flex-1 flex-col')}>
      <ScrollAreaRoot
        className={cn(
          'relative w-full min-w-0 overflow-hidden',
          isSidebar ? 'min-h-0 flex-1' : 'max-h-[60vh]'
        )}
      >
        <ScrollAreaViewport
          className="w-full rounded-[inherit]"
          style={
            isSidebar
              ? { height: '100%', overflowX: 'hidden', overflowY: 'auto' }
              : { maxHeight: '60vh', overflowX: 'hidden', overflowY: 'auto' }
          }
        >
          {chats.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-4 py-12 text-muted-foreground">
              <MessageCircle className="mb-2 size-10 opacity-40" />
              <div className="text-sm">暂无对话</div>
            </div>
          ) : (
            <div className="w-full min-w-0 px-2 pb-3">
              {grouped.map(group => (
                <div key={group.key}>
                  <div className="px-2 pt-4 pb-1.5 text-xs font-medium tracking-wide text-ink-tertiary uppercase">
                    {GROUP_LABELS[group.key]}
                  </div>
                  <div className="space-y-0.5">
                    {group.items.map(chat => {
                      const isActiveChat = chat.id === activeChatId;
                      const branchRows = branchRowsByChat.get(chat.id) ?? [];
                      const chatStatus =
                        chat.branches.length > 0
                          ? aggregateRunStatus(
                              chat.branches.map(
                                branch => branchRunStatus[branch.id] ?? branch.runStatus
                              )
                            )
                          : chat.runStatus;
                      return (
                        <div key={chat.id}>
                          <div
                            role="button"
                            tabIndex={0}
                            title={chat.title}
                            className={cn(
                              'group relative flex h-8 items-center gap-1.5 rounded-sm px-2 transition-colors',
                              isActiveChat
                                ? 'bg-accent text-foreground'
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
                            {isActiveChat && (
                              <span className="absolute top-1/2 left-0 h-4 w-0.5 -translate-y-1/2 rounded-full bg-primary" />
                            )}
                            <span className="min-w-0 flex-1 truncate text-sm font-medium">
                              {chat.title || '新对话'}
                            </span>
                            <ChatRunStatus status={chatStatus} />
                            <span className="shrink-0 text-[11px] text-ink-caption tabular-nums transition-opacity group-hover:opacity-0">
                              {formatTime(chat.updatedAt)}
                            </span>

                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  icon
                                  className="absolute right-1 top-1/2 -translate-y-1/2 opacity-0 pointer-events-none transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 focus-visible:pointer-events-auto focus-visible:opacity-100"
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

                          {isActiveChat && branchesVisible && branchRows.length > 1 && (
                            <div className="mt-0.5 mb-1 ml-[18px] border-l border-stroke-2 pl-3">
                              {branchRows.map(({ branch, depth }) => {
                                const isActiveBranch = branch.id === activeBranchId;
                                const branchStatus = branchRunStatus[branch.id] ?? branch.runStatus;
                                // 根分支默认和对话同名；此时显示 main，和分支草图一致。
                                const label = branch.title === chat.title ? 'main' : branch.title;
                                return (
                                  <div
                                    key={branch.id}
                                    role="button"
                                    tabIndex={0}
                                    title={branch.title}
                                    style={{ marginLeft: `${depth * 10}px` }}
                                    className={cn(
                                      'group relative flex min-h-7 items-center gap-2 rounded-sm pr-1 pl-2 text-body transition-colors',
                                      isActiveBranch
                                        ? 'bg-background text-foreground'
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
                                    <span className="absolute top-1/2 -left-3 h-px w-2 bg-stroke-2" />
                                    {isActiveBranch && (
                                      <span className="absolute top-1/2 left-0 h-3.5 w-0.5 -translate-y-1/2 rounded-full bg-primary" />
                                    )}
                                    <BranchDot active={isActiveBranch} />
                                    <span className="min-w-0 flex-1 truncate font-medium">
                                      {label || '未命名分支'}
                                    </span>
                                    {branchStatus === 'running' ? (
                                      <span className="shrink-0 transition-opacity group-hover:opacity-0">
                                        <RunningSpinner />
                                      </span>
                                    ) : branchStatus === 'pending' ? (
                                      <span className="shrink-0 text-[11px] text-ink-caption transition-opacity group-hover:opacity-0">
                                        待处理
                                      </span>
                                    ) : null}
                                    {isActiveBranch && (
                                      <span className="shrink-0 text-[11px] text-primary transition-opacity group-hover:opacity-0">
                                        当前
                                      </span>
                                    )}

                                    <DropdownMenu>
                                      <DropdownMenuTrigger asChild>
                                        <Button
                                          variant="ghost"
                                          size="sm"
                                          icon
                                          className="absolute right-1 top-1/2 -translate-y-1/2 opacity-0 pointer-events-none transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 focus-visible:pointer-events-auto focus-visible:opacity-100"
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
                                              kind: 'branch',
                                              id: branch.id,
                                              title: branch.title,
                                            });
                                          }}
                                        >
                                          <Pencil />
                                          重命名分支
                                        </DropdownMenuItem>
                                        <DropdownMenuItem
                                          className="text-destructive focus:text-destructive"
                                          onClick={event => {
                                            event.stopPropagation();
                                            void onDeleteBranch(branch.id);
                                          }}
                                        >
                                          <Trash2 />
                                          删除分支
                                        </DropdownMenuItem>
                                      </DropdownMenuContent>
                                    </DropdownMenu>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </ScrollAreaViewport>
        <ScrollBar />
      </ScrollAreaRoot>

      {renameTarget && (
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
      )}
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
