import { cn } from '@/lib/utils';
import { ArrowUp } from 'lucide-react';

export type SendButtonProps = {
  state: 'idle' | 'typing' | 'streaming';
};

/**
 * 输入框右侧的发送 / 停止按钮：
 * - streaming：实心圆 + 停止方块，点击触发 onStop
 * - typing（有待发内容）：蓝色圆 + 上箭头
 * - idle（无内容）：灰色圆，禁用态
 */
export function SendButton({ state }: SendButtonProps) {
  const isStreaming = state === 'streaming';
  const isTyping = state === 'typing';

  if (isStreaming) {
    return (
      <div className="size-8 rounded-full bg-foreground flex items-center justify-center cursor-pointer">
        <span className="h-2.5 w-2.5 rounded-[2px] bg-background" />
      </div>
    );
  }

  return (
    <div
      className={cn(
        'size-8 rounded-full flex items-center justify-center',
        isTyping ? 'bg-primary cursor-pointer' : 'bg-muted cursor-default'
      )}
    >
      <ArrowUp
        className={cn('size-4', isTyping ? 'text-primary-foreground' : 'text-muted-foreground')}
      />
    </div>
  );
}
