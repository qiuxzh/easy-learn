import { memo, useState, type ReactElement } from 'react';
import { ChevronRight, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { EpubSectionMeta, EpubTocItem } from '@shared/types/library';
import { resolveEpubSectionIndex } from '@/components/preview/viewers/epub/epub-toc';

interface EpubOutlineProps {
  toc: readonly EpubTocItem[] | null;
  sections: readonly EpubSectionMeta[] | null;
  currentSectionIndex: number | null;
  onJump: (item: EpubTocItem, sectionIndex: number | null) => void;
  onClose: () => void;
}

/**
 * EPUB viewer 自己的目录面板。
 *
 * 数据只来自后端 docMeta：toc 为空或缺失时显示空态，阅读器不自行推导目录。
 * sectionIndex 优先；缺失时按 href 匹配 sections。
 */
export const EpubOutline = memo(function EpubOutline({
  toc,
  sections,
  currentSectionIndex,
  onJump,
  onClose,
}: EpubOutlineProps): ReactElement {
  const empty = !toc || toc.length === 0;

  return (
    <div className="flex h-full min-h-0 w-full flex-col bg-background">
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-stroke-3 px-2.5 text-sm font-medium">
        <span>目录</span>
        <button
          type="button"
          title="关闭目录"
          aria-label="关闭目录"
          className="flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary"
          onClick={onClose}
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-auto px-1.5 py-1.5">
        {empty ? (
          <div className="px-2 py-1 text-sm leading-relaxed text-muted-foreground">
            该资料没有内置目录
          </div>
        ) : (
          toc.map((item, index) => (
            <EpubTocRow
              key={`${item.id}-${index}`}
              item={item}
              depth={0}
              sections={sections}
              currentSectionIndex={currentSectionIndex}
              onJump={onJump}
            />
          ))
        )}
      </div>

      <div className="flex h-7 shrink-0 items-center border-t border-stroke-3 px-2.5 text-xs text-muted-foreground">
        点击标题跳转
      </div>
    </div>
  );
});

function EpubTocRow({
  item,
  depth,
  sections,
  currentSectionIndex,
  onJump,
}: {
  item: EpubTocItem;
  depth: number;
  sections: readonly EpubSectionMeta[] | null;
  currentSectionIndex: number | null;
  onJump: (item: EpubTocItem, sectionIndex: number | null) => void;
}): ReactElement {
  const [open, setOpen] = useState(true);
  const hasChildren = Boolean(item.subitems?.length);
  const sectionIndex = resolveEpubSectionIndex(item, sections);
  const active = sectionIndex !== null && sectionIndex === currentSectionIndex;
  const canJump = sectionIndex !== null || Boolean(item.href);
  const title = item.title || '未命名章节';

  return (
    <>
      <div
        className={cn(
          'flex items-center rounded-md text-sm',
          active ? 'bg-secondary font-medium text-foreground' : 'text-ink-secondary'
        )}
        style={{ paddingLeft: 4 + depth * 12 }}
      >
        {hasChildren ? (
          <button
            type="button"
            aria-label={open ? '折叠子目录' : '展开子目录'}
            className="flex h-8 w-4 shrink-0 items-center justify-center text-muted-foreground hover:text-foreground"
            onClick={() => setOpen(value => !value)}
          >
            <ChevronRight className={cn('h-3 w-3 transition-transform', open && 'rotate-90')} />
          </button>
        ) : (
          <span className="h-8 w-4 shrink-0" />
        )}

        <button
          type="button"
          disabled={!canJump}
          title={title}
          className={cn(
            'min-w-0 flex-1 truncate py-1.5 pr-1 text-left',
            canJump ? 'hover:text-foreground' : 'cursor-default'
          )}
          onClick={() => {
            if (canJump) onJump(item, sectionIndex);
          }}
        >
          {title}
        </button>
      </div>

      {hasChildren && open ? (
        <div>
          {item.subitems?.map((child, index) => (
            <EpubTocRow
              key={`${child.id}-${index}`}
              item={child}
              depth={depth + 1}
              sections={sections}
              currentSectionIndex={currentSectionIndex}
              onJump={onJump}
            />
          ))}
        </div>
      ) : null}
    </>
  );
}
