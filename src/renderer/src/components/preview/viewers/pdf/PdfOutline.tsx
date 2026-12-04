import { memo, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import type { PdfToc, PdfTocItem } from '@shared/types/library';

interface PdfOutlineProps {
  toc: PdfToc | null;
  currentPage: number;
  pageCount: number;
  /** 目录内搜索的关键词，由侧栏的搜索框提供；空串表示不过滤 */
  query: string;
  onJump: (page: number) => void;
}

/** 折叠与搜索结算后的一个目录行。 */
interface OutlineRow {
  key: string;
  title: string;
  page: number | null;
  pageLabel?: string | null;
  depth: number;
  hasChildren: boolean;
}

/**
 * 找当前位置：页号不超过当前页的项里，页号最大的那个；同页取更深的一项。
 *
 * 不能按遍历顺序取「最后一个」，目录页号未必单调（前言、附录、交叉引用都会回头），
 * 那样高亮会停在一个更早的章节上。
 */
function findActiveKey(items: readonly PdfTocItem[], currentPage: number): string | null {
  let bestKey: string | null = null;
  let bestPage = 0;
  let bestDepth = -1;

  const walk = (list: readonly PdfTocItem[], prefix: string, depth: number): void => {
    list.forEach((item, index) => {
      const key = `${prefix}${index}`;
      if (item.page !== null && item.page <= currentPage) {
        const better = item.page > bestPage || (item.page === bestPage && depth > bestDepth);
        if (better) {
          bestKey = key;
          bestPage = item.page;
          bestDepth = depth;
        }
      }
      if (item.items?.length) walk(item.items, `${key}.`, depth + 1);
    });
  };

  walk(items, '', 0);
  return bestKey;
}

/** 由子项 key 推出全部祖先 key：'0.2.1' → ['0', '0.2']。 */
function ancestorKeys(key: string): string[] {
  const segments = key.split('.');
  const keys: string[] = [];
  for (let length = 1; length < segments.length; length += 1) {
    keys.push(segments.slice(0, length).join('.'));
  }
  return keys;
}

/**
 * 把目录树摊平成要渲染的行。
 *
 * keep 为 null 表示没有搜索，按 expanded 决定是否展开子级；
 * 搜索时 keep 给出「命中项 + 其祖先」，一律展开，避免命中项藏在折叠里。
 */
function flattenRows(
  items: readonly PdfTocItem[],
  expanded: ReadonlySet<string>,
  keep: ReadonlySet<string> | null,
  prefix = '',
  depth = 0,
  rows: OutlineRow[] = []
): OutlineRow[] {
  items.forEach((item, index) => {
    const key = `${prefix}${index}`;
    if (keep && !keep.has(key)) return;

    const children = item.items;
    rows.push({
      key,
      title: item.title,
      page: item.page,
      pageLabel: item.pageLabel,
      depth,
      hasChildren: Boolean(children?.length),
    });

    if (!children?.length) return;
    const open = keep ? true : expanded.has(key);
    if (open) flattenRows(children, expanded, keep, `${key}.`, depth + 1, rows);
  });
  return rows;
}

/**
 * 目录列表。
 *
 * 数据只来自导入时写下的 docMeta：前端不解析、不回退，null 就是没有目录数据。
 * 当前项会沿祖先链自动展开并滚进视口，长目录才不会「打开了却不知道自己在哪」。
 */
export const PdfOutline = memo(function PdfOutline({
  toc,
  currentPage,
  pageCount,
  query,
  onJump,
}: PdfOutlineProps) {
  const [jumpValue, setJumpValue] = useState('');
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set<string>());
  const listRef = useRef<HTMLDivElement>(null);

  const activeKey = toc ? findActiveKey(toc.items, currentPage) : null;
  const keyword = query.trim().toLowerCase();
  const searching = keyword.length > 0;

  /** 搜索时保留「命中项 + 祖先」，没有搜索时为 null。 */
  const keep = useMemo(() => {
    if (!searching || !toc) return null;
    const matched = new Set<string>();

    const collect = (items: readonly PdfTocItem[], prefix: string): void => {
      items.forEach((item, index) => {
        const key = `${prefix}${index}`;
        if (item.title.toLowerCase().includes(keyword)) matched.add(key);
        if (item.items?.length) collect(item.items, `${key}.`);
      });
    };
    collect(toc.items, '');

    const kept = new Set<string>();
    matched.forEach(key => {
      kept.add(key);
      for (const ancestor of ancestorKeys(key)) kept.add(ancestor);
    });
    return kept;
  }, [searching, keyword, toc]);

  const rows = useMemo(
    () => (toc ? flattenRows(toc.items, expanded, keep) : []),
    [toc, expanded, keep]
  );

  // 换资料时清空折叠状态，避免上一份目录的展开记录串到下一份。
  useEffect(() => {
    setExpanded(new Set<string>());
  }, [toc]);

  // 读到新位置时沿祖先链自动展开；用户手动收起过的分支不会被强制打开。
  useEffect(() => {
    if (!activeKey) return;
    setExpanded(previous => {
      const next = new Set(previous);
      let changed = false;
      for (const key of ancestorKeys(activeKey)) {
        if (!next.has(key)) {
          next.add(key);
          changed = true;
        }
      }
      return changed ? next : previous;
    });
  }, [activeKey]);

  // 当前项滚进视口：只在它离开可见区域时移动，避免阅读时目录一直抖。
  useEffect(() => {
    const element = listRef.current?.querySelector<HTMLElement>('[data-active="true"]');
    element?.scrollIntoView({ block: 'nearest' });
  }, [activeKey, rows]);

  const toggle = (key: string): void => {
    setExpanded(previous => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const submitJump = (event: FormEvent): void => {
    event.preventDefault();
    const target = Number.parseInt(jumpValue, 10);
    if (Number.isFinite(target) && target > 0) {
      onJump(Math.min(pageCount || target, Math.floor(target)));
      setJumpValue('');
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div ref={listRef} className="min-h-0 flex-1 overflow-auto px-1.5 py-1.5">
        {!toc || toc.items.length === 0 ? (
          <div className="px-2 py-1 text-xs leading-relaxed text-muted-foreground">
            该资料没有内置目录
          </div>
        ) : rows.length === 0 ? (
          <div className="px-2 py-1 text-xs leading-relaxed text-muted-foreground">
            没有匹配的目录项
          </div>
        ) : (
          rows.map(row => {
            const active = activeKey === row.key;
            return (
              <div
                key={row.key}
                className={cn(
                  'flex h-7 items-center rounded-md text-xs',
                  active ? 'bg-secondary font-medium' : 'hover:bg-secondary'
                )}
                style={{ paddingLeft: 2 + row.depth * 12 }}
              >
                {row.hasChildren && !searching ? (
                  <Button
                    variant="ghost"
                    size="xs"
                    icon
                    className="shrink-0 text-muted-foreground"
                    aria-label={expanded.has(row.key) ? '收起子目录' : '展开子目录'}
                    aria-expanded={expanded.has(row.key)}
                    onClick={() => toggle(row.key)}
                  >
                    {expanded.has(row.key) ? <ChevronDown /> : <ChevronRight />}
                  </Button>
                ) : (
                  <span className="w-6 shrink-0" />
                )}

                <button
                  type="button"
                  title={row.title}
                  disabled={row.page === null}
                  data-active={active ? 'true' : undefined}
                  className="flex h-7 min-w-0 flex-1 items-center gap-1 pr-1.5 text-left disabled:cursor-default"
                  onClick={() => {
                    if (row.page !== null) onJump(row.page);
                  }}
                >
                  <span className="min-w-0 flex-1 truncate">{row.title}</span>
                  {row.page !== null && (
                    <span className="shrink-0 text-[10px] text-muted-foreground">
                      {row.pageLabel ?? row.page}
                    </span>
                  )}
                </button>
              </div>
            );
          })
        )}
      </div>

      <form
        onSubmit={submitJump}
        className="flex h-9 shrink-0 items-center gap-1 border-t border-stroke-3 px-2.5 text-xs text-muted-foreground"
      >
        <span className="shrink-0">跳至</span>
        <input
          value={jumpValue}
          onChange={event => setJumpValue(event.target.value)}
          inputMode="numeric"
          aria-label="跳转页码"
          className="h-6 w-12 rounded border border-stroke-3 bg-background px-1.5 text-center text-xs text-foreground outline-none focus:border-primary"
        />
        <span className="shrink-0">/ {pageCount} 页</span>
      </form>
    </div>
  );
});
