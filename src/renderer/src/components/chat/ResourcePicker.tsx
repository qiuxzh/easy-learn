'use client';

import { Fragment, useCallback, useEffect, useState } from 'react';
import { Check, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { SegmentedToggle } from '@/components/ui/segmented-toggle';
import { ResourceIcon } from '@/components/ResourceIcon';
import type { ResourceDTO, ResourcePathItem } from '@shared/types/library';

/** 面板的两个来源：收藏是平铺清单，「全部」按目录下钻 */
const SOURCES = [
  { value: 'starred', label: '收藏' },
  { value: 'all', label: '全部' },
] as const;

type PickerSource = (typeof SOURCES)[number]['value'];

export type ResourcePickerProps = {
  /** 已选中的资料 id，由输入区持有 */
  selectedIds: string[];
  /** 点一行交给输入区判断是加入还是移出 */
  onToggle: (resource: ResourceDTO) => void;
  /** 收起面板 */
  onDone: () => void;
};

/**
 * 「选择资料」面板：从资料库里挑若干条目作为本条消息的引用。
 * 文件夹按整个目录引用，所以这里不做展开，只提供下钻浏览。
 */
export function ResourcePicker({ selectedIds, onToggle, onDone }: ResourcePickerProps) {
  const [source, setSource] = useState<PickerSource>('all');
  /** 「全部」里当前所在目录，空数组表示资料库根目录 */
  const [path, setPath] = useState<ResourcePathItem[]>([]);
  /** 已取回的清单与它对应的请求，key 不匹配即说明正在换源，避免再维护一个 loading 状态 */
  const [loaded, setLoaded] = useState<{ key: string; items: ResourceDTO[] }>({
    key: '',
    items: [],
  });

  const folderId = path.length > 0 ? path[path.length - 1].id : null;
  const requestKey = source === 'starred' ? 'starred' : `folder:${folderId ?? 'root'}`;
  const isLoading = loaded.key !== requestKey;
  const items = loaded.key === requestKey ? loaded.items : [];

  useEffect(() => {
    // 切来源或下钻时旧请求可能后到，用标记丢弃过期结果
    let stale = false;
    const request =
      source === 'starred'
        ? window.api.library.listStarredResources({})
        : window.api.library.listChildren({ parentId: folderId });

    void request
      .then(list => {
        if (!stale) setLoaded({ key: requestKey, items: list });
      })
      .catch(() => {
        if (!stale) setLoaded({ key: requestKey, items: [] });
      });

    return () => {
      stale = true;
    };
  }, [source, folderId, requestKey]);

  const handleEnter = useCallback((folder: ResourceDTO) => {
    setPath(prev => [...prev, { id: folder.id, name: folder.name }]);
  }, []);

  const isAtRoot = path.length === 0;
  const emptyText =
    source === 'starred' ? '还没有收藏的资料' : isAtRoot ? '资料库还是空的' : '这个文件夹是空的';

  return (
    <div className="flex flex-col">
      <div className="flex items-center justify-between gap-2 px-2.5 pt-2.5">
        <SegmentedToggle value={source} options={SOURCES} onChange={setSource} />
        <span className="text-xs text-ink-caption">选择资料或资料文件夹</span>
      </div>

      {source === 'all' && !isAtRoot && (
        <div className="flex items-center gap-0.5 overflow-x-auto px-2.5 pt-2 text-xs text-ink-tertiary">
          <button
            type="button"
            onClick={() => setPath([])}
            className="shrink-0 cursor-pointer rounded-xs border-0 bg-transparent px-1 py-0.5 hover:bg-hover-fill hover:text-foreground"
          >
            资料库
          </button>
          {path.map((item, index) => (
            <Fragment key={item.id}>
              <ChevronRight className="size-3 shrink-0 text-ink-caption" />
              <button
                type="button"
                onClick={() => setPath(prev => prev.slice(0, index + 1))}
                className="max-w-40 shrink-0 cursor-pointer truncate rounded-xs border-0 bg-transparent px-1 py-0.5 hover:bg-hover-fill hover:text-foreground"
              >
                {item.name}
              </button>
            </Fragment>
          ))}
        </div>
      )}

      <ScrollArea className="scroll-area-fit mt-2 h-64">
        {isLoading ? (
          <p className="px-3 py-6 text-center text-xs text-ink-caption">正在读取…</p>
        ) : items.length === 0 ? (
          <p className="px-3 py-6 text-center text-xs text-ink-caption">{emptyText}</p>
        ) : (
          <div className="px-1.5 pb-1">
            {items.map(resource => {
              const isSelected = selectedIds.includes(resource.id);
              const canEnter = source === 'all' && resource.kind === 'folder';
              return (
                <div
                  key={resource.id}
                  className="flex h-8 items-center rounded-sm pr-0.5 hover:bg-hover-fill"
                >
                  <button
                    type="button"
                    onClick={() => onToggle(resource)}
                    title={resource.name}
                    className="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-2 border-0 bg-transparent pl-1.5 text-left"
                  >
                    <ResourceIcon kind={resource.kind} format={resource.format} size="sm" />
                    <span className="min-w-0 flex-1 truncate text-body text-foreground">
                      {resource.name}
                    </span>
                    {isSelected && <Check className="size-3.5 shrink-0 text-primary" />}
                  </button>
                  {canEnter && (
                    <button
                      type="button"
                      onClick={() => handleEnter(resource)}
                      title="进入文件夹"
                      aria-label={`进入 ${resource.name}`}
                      className="flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-xs border-0 bg-transparent text-ink-caption hover:bg-hover-fill-strong hover:text-foreground"
                    >
                      <ChevronRight className="size-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </ScrollArea>

      <div className="flex h-10 items-center justify-between gap-2 border-t border-stroke-2 px-3">
        <span className="text-xs text-ink-tertiary">
          已选 {selectedIds.length} 项
        </span>
        <Button size="sm" variant="solid" onClick={onDone}>
          完成
        </Button>
      </div>
    </div>
  );
}
