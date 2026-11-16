import { memo } from 'react';
import { X } from 'lucide-react';
import { IconButton } from '@/components/ui/icon-button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { cn } from '@/lib/utils';

/** 正文扫描出的一个标题；id 由 viewer 写回 DOM，供目录跳转与高亮使用。 */
export interface MarkdownHeading {
  id: string;
  text: string;
  level: 1 | 2 | 3 | 4;
}

interface MarkdownOutlineProps {
  headings: readonly MarkdownHeading[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onClose: () => void;
}

/** 标题层级只影响缩进与字重，不做折叠；文档目录通常一眼能看完。 */
const LEVEL_CLASS: Record<MarkdownHeading['level'], string> = {
  1: 'pl-2 font-medium text-foreground',
  2: 'pl-5 text-foreground',
  3: 'pl-8 text-ink-secondary',
  4: 'pl-11 text-ink-secondary',
};

/**
 * Markdown 文档目录。
 *
 * 只消费正文扫描出的标题，不从源文推导；空文档或没有 h1–h4 时显示空态。
 */
export const MarkdownOutline = memo(function MarkdownOutline({
  headings,
  activeId,
  onSelect,
  onClose,
}: MarkdownOutlineProps) {
  return (
    <aside className="flex w-[216px] shrink-0 flex-col border-r border-stroke-3 bg-background">
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-stroke-3 pl-3 pr-2">
        <span className="text-xs font-medium text-muted-foreground">目录</span>
        <IconButton label="关闭目录" size="xs" onClick={onClose}>
          <X />
        </IconButton>
      </div>

      <ScrollArea className="min-h-0 flex-1">
        <div className="p-1.5">
          {headings.length === 0 ? (
            <div className="px-2 py-6 text-center text-xs leading-relaxed text-muted-foreground">
              暂无目录
            </div>
          ) : (
            headings.map(heading => (
              <button
                key={heading.id}
                type="button"
                title={heading.text}
                aria-current={activeId === heading.id ? 'location' : undefined}
                className={cn(
                  'flex h-7 w-full items-center rounded-sm pr-1.5 text-left text-xs transition-colors hover:bg-secondary',
                  LEVEL_CLASS[heading.level],
                  activeId === heading.id && 'bg-secondary font-medium text-foreground'
                )}
                onClick={() => onSelect(heading.id)}
              >
                <span className="min-w-0 flex-1 truncate">{heading.text || '未命名标题'}</span>
              </button>
            ))
          )}
        </div>
      </ScrollArea>
    </aside>
  );
});
