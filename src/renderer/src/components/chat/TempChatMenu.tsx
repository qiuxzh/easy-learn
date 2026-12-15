import { ExternalLink, PanelRight } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface TempChatMenuProps {
  continueDisabled?: boolean;
  emptyDisabled?: boolean;
  onContinueSide?: () => void;
  onContinueFloat?: () => void;
  onEmptySide?: () => void;
  onEmptyFloat?: () => void;
}

/**
 * 临时聊菜单：先选起点，再选侧栏或浮窗。菜单不负责开关；调用方在动作后关闭。
 */
export function TempChatMenu({
  continueDisabled = false,
  emptyDisabled = false,
  onContinueSide,
  onContinueFloat,
  onEmptySide,
  onEmptyFloat,
}: TempChatMenuProps) {
  return (
    <div>
      <div className="flex items-center gap-1.5 px-2.5 pb-2 pt-2">
        <span className="text-xs font-semibold">临时聊</span>
        <Badge variant="outline" tone="warn" className="px-1.5 py-0 text-[9px] leading-4">
          关闭即删
        </Badge>
      </div>

      <TempChatRow
        title="接续当前分支"
        description="带上当前分支的对话上下文"
        disabled={continueDisabled}
        onSide={onContinueSide}
        onFloat={onContinueFloat}
      />
      <TempChatRow
        title="从空白开始"
        description="不带上下文，重新开一段"
        disabled={emptyDisabled}
        onSide={onEmptySide}
        onFloat={onEmptyFloat}
      />
    </div>
  );
}

function TempChatRow({
  title,
  description,
  disabled,
  onSide,
  onFloat,
}: {
  title: string;
  description: string;
  disabled: boolean;
  onSide?: () => void;
  onFloat?: () => void;
}) {
  return (
    <div
      className={cn(
        'flex items-center gap-2 border-t border-stroke-2 px-2.5 py-2.5',
        disabled && 'opacity-50'
      )}
      aria-disabled={disabled}
    >
      <div className="min-w-0 flex-1">
        <div className="text-[11.5px] font-medium text-foreground">{title}</div>
        <div className="mt-0.5 text-[9.5px] leading-[1.4] text-ink-caption">{description}</div>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {onSide && (
          <Button
            variant="outline"
            size="sm"
            className="h-7 gap-1 px-2 text-[10px]"
            disabled={disabled}
            onClick={onSide}
          >
            <PanelRight />
            侧栏
          </Button>
        )}
        {onFloat && (
          <Button
            variant="outline"
            size="sm"
            className="h-7 gap-1 px-2 text-[10px]"
            disabled={disabled}
            onClick={onFloat}
          >
            <ExternalLink />
            浮窗
          </Button>
        )}
      </div>
    </div>
  );
}
