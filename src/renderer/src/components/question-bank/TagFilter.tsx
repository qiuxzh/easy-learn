import { useState } from 'react';
import { Check, ChevronDown, ChevronRight, Tag } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { ScrollArea } from '@/components/ui/scroll-area';
import { tagLabel, type QuestionTagTreeNode } from '@/utils/question-bank-util';

interface TagFilterProps {
  tree: QuestionTagTreeNode[];
  selectedTag: string | null;
  onSelect: (tag: string | null) => void;
}

/** 层级标签筛选：默认只展示一级标签，分支按需展开，父级包含全部子级。 */
export function TagFilter({ tree, selectedTag, onSelect }: TagFilterProps) {
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  function handleOpenChange(nextOpen: boolean): void {
    setOpen(nextOpen);
    if (!nextOpen) return;
    const next = new Set<string>();
    const parts = selectedTag?.split('::').filter(Boolean) ?? [];
    let path = '';
    for (let index = 0; index < parts.length - 1; index += 1) {
      path = path ? `${path}::${parts[index]}` : parts[index];
      next.add(path);
    }
    setExpanded(next);
  }

  function select(tag: string | null): void {
    onSelect(tag);
    setOpen(false);
  }

  function toggleBranch(name: string): void {
    setExpanded(previous => {
      const next = new Set(previous);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  }

  function renderNode(node: QuestionTagTreeNode, depth: number) {
    const hasChildren = node.children.length > 0;
    const isExpanded = expanded.has(node.name);
    const active = selectedTag === node.name;

    return (
      <div key={node.name}>
        <div className="flex items-center gap-0.5" style={{ paddingLeft: depth * 14 }}>
          {hasChildren ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              icon
              aria-label={`${isExpanded ? '收起' : '展开'}标签 ${node.name}`}
              aria-expanded={isExpanded}
              onClick={() => toggleBranch(node.name)}
            >
              {isExpanded ? <ChevronDown /> : <ChevronRight />}
            </Button>
          ) : (
            <span className="block size-7 shrink-0" aria-hidden="true" />
          )}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            pressed={active}
            className="min-w-0 flex-1 justify-between px-2"
            title={node.name}
            onClick={() => select(node.name)}
          >
            <span className="truncate">{node.label}</span>
            <span className="text-xs text-ink-tertiary tabular-nums">{node.count}</span>
          </Button>
        </div>
        {hasChildren && isExpanded && (
          <div className="flex flex-col gap-0.5">
            {node.children.map(child => renderNode(child, depth + 1))}
          </div>
        )}
      </div>
    );
  }

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          pressed={selectedTag !== null}
          disabled={tree.length === 0}
          className="max-w-40 justify-start"
          aria-label={selectedTag ? `按标签筛选，当前标签：${selectedTag}` : '按标签筛选，不限标签'}
          title={selectedTag ?? '按标签筛选'}
        >
          <Tag />
          <span className="truncate">{selectedTag ? tagLabel(selectedTag) : '全部标签'}</span>
          <ChevronDown className="ml-auto opacity-60" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-0">
        <div className="border-b border-stroke-3 px-3 py-2.5">
          <div className="text-sm font-medium">按标签筛选</div>
          <div className="mt-0.5 text-xs text-ink-tertiary">选父级会包含全部子级，箭头只展开层级</div>
        </div>
        <ScrollArea className="max-h-80" scrollBarClassName="w-2">
          <div className="flex flex-col gap-0.5 p-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="justify-between px-2"
              pressed={selectedTag === null}
              onClick={() => select(null)}
            >
              <span>全部标签</span>
              {selectedTag === null && <Check />}
            </Button>
            <div className="my-1 h-px bg-stroke-2" aria-hidden="true" />
            {tree.map(node => renderNode(node, 0))}
          </div>
        </ScrollArea>
      </PopoverContent>
    </Popover>
  );
}
