import 'katex/dist/katex.min.css';

import {
  memo,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactElement,
} from 'react';
import { Loader2 } from 'lucide-react';
import { Streamdown, type Components, type PluginConfig } from 'streamdown';
import { cjk } from '@streamdown/cjk';
import { createCodePlugin } from '@streamdown/code';
import { createMathPlugin } from '@streamdown/math';
import type { ResourceDetailDTO } from '@shared/types/library';
import { decodeTextBytes } from '@shared/utils/text-encoding';
import { cn } from '@/lib/utils';
import {
  MarkdownOutline,
  type MarkdownHeading,
} from '@/components/preview/viewers/markdown/MarkdownOutline';
import { MarkdownToolbar } from '@/components/preview/viewers/markdown/MarkdownToolbar';
import type {
  DocumentFontSize,
  DocumentReadingWidth,
} from '@/components/preview/viewers/shared/DocumentTypography';
import { PAPER_SURFACE_CLASS } from '@/components/preview/viewers/shared/reading-surface';

/** 表格里的最后一个单元格不画底边，避免和纸张边缘叠成双线。 */
const NO_LAST_ROW_BORDER = '[&_tr:last-child_td]:border-b-0';

/** 正文里参与目录的标题标签；渲染后的扫描与滚动高亮共用同一组选择器。 */
const HEADING_SELECTOR = 'h1, h2, h3, h4';

type HeadingLevel = MarkdownHeading['level'];

const HEADING_CLASS: Record<HeadingLevel, string> = {
  1: 'mt-0 mb-4 scroll-mt-6 text-[1.9em] leading-tight font-semibold tracking-tight text-foreground',
  2: 'mt-8 mb-3 scroll-mt-6 text-[1.45em] leading-snug font-semibold text-foreground',
  3: 'mt-6 mb-2 scroll-mt-6 text-[1.2em] leading-snug font-semibold text-foreground',
  4: 'mt-5 mb-2 scroll-mt-6 text-[1.05em] leading-snug font-semibold text-foreground',
};

/** 四个标题标签共用同一套排版，只按层级换标签与字号。 */
function DocumentHeading({
  level,
  children,
  ...props
}: { level: HeadingLevel } & ComponentProps<'h1'>): ReactElement {
  const Tag = `h${level}` as const;
  return (
    <Tag className={HEADING_CLASS[level]} {...props}>
      {children}
    </Tag>
  );
}

const DOC_COMPONENTS: Components = {
  h1: props => <DocumentHeading level={1} {...props} />,
  h2: props => <DocumentHeading level={2} {...props} />,
  h3: props => <DocumentHeading level={3} {...props} />,
  h4: props => <DocumentHeading level={4} {...props} />,
  p: ({ children, ...props }) => (
    <p className="my-3 leading-[1.9] text-foreground" {...props}>
      {children}
    </p>
  ),
  ul: ({ children, ...props }) => (
    <ul className="my-3 list-disc space-y-1 pl-6 text-foreground" {...props}>
      {children}
    </ul>
  ),
  ol: ({ children, ...props }) => (
    <ol className="my-3 list-decimal space-y-1 pl-6 text-foreground" {...props}>
      {children}
    </ol>
  ),
  li: ({ children, ...props }) => (
    <li className="pl-0.5 marker:text-ink-caption" {...props}>
      {children}
    </li>
  ),
  blockquote: ({ children, ...props }) => (
    <blockquote
      className="my-4 border-l-2 border-stroke-3 pl-4 text-ink-secondary italic [&_p]:my-0"
      {...props}
    >
      {children}
    </blockquote>
  ),
  table: ({ children, ...props }) => (
    <div className="my-4 overflow-x-auto">
      <table
        className={`w-full border-collapse text-left text-[0.9em] ${NO_LAST_ROW_BORDER}`}
        {...props}
      >
        {children}
      </table>
    </div>
  ),
  th: ({ children, ...props }) => (
    <th
      className="border-b border-stroke-3 bg-surface-2 px-3 py-2 text-left font-medium text-foreground"
      {...props}
    >
      {children}
    </th>
  ),
  td: ({ children, ...props }) => (
    <td className="border-b border-stroke-3 px-3 py-2 align-top text-foreground" {...props}>
      {children}
    </td>
  ),
  a: ({ children, href, ...props }) => {
    if (!href) return <span>{children}</span>;
    const isExternal = href.startsWith('http') || href.startsWith('mailto:');
    return (
      <a
        {...props}
        href={href}
        target={isExternal ? '_blank' : undefined}
        rel={isExternal ? 'noopener noreferrer' : undefined}
        className="text-primary underline-offset-2 hover:underline"
      >
        {children}
      </a>
    );
  },
  hr: props => <hr className="my-6 border-stroke-3" {...props} />,
  strong: ({ children, ...props }) => (
    <strong className="font-semibold text-foreground" {...props}>
      {children}
    </strong>
  ),
  inlineCode: ({ children, ...props }) => (
    <code
      className="rounded-xs bg-surface-2 px-1 py-0.5 font-mono text-[0.9em] text-foreground"
      {...props}
    >
      {children}
    </code>
  ),
};

const code = createCodePlugin({ themes: ['github-light', 'github-dark'] });
const math = createMathPlugin({ singleDollarTextMath: true });
const PLUGINS: PluginConfig = {
  code,
  math,
  // 修正中文标点附近的 Markdown 强调分隔符配对。
  cjk,
};

/** 正文滚动区距标题高亮判定线的距离，对应目录头部的大致高度。 */
const ACTIVE_HEADING_OFFSET = 88;

/** 纸张与正文的排版；代码块/表格的横向溢出都收在纸张内。 */
const ARTICLE_CLASS = cn(
  PAPER_SURFACE_CLASS,
  'leading-[1.85] text-foreground',
  '[&_li>p]:my-0 [&_li>p]:inline',
  '[&_img]:my-3 [&_img]:max-w-full [&_img]:rounded-sm',
  // Streamdown 自带 header + 操作按钮 + 代码体三层结构；这里收成一张卡片，避免三层边框叠加。
  '[&_[data-streamdown=code-block]]:my-4 [&_[data-streamdown=code-block]]:gap-0',
  '[&_[data-streamdown=code-block]]:rounded-md [&_[data-streamdown=code-block]]:border-stroke-3',
  '[&_[data-streamdown=code-block]]:bg-surface-2 [&_[data-streamdown=code-block]]:p-0',
  '[&_[data-streamdown=code-block-header]]:border-b [&_[data-streamdown=code-block-header]]:border-stroke-3',
  '[&_[data-streamdown=code-block-header]]:px-3',
  '[&_[data-streamdown=code-block-body]]:rounded-none [&_[data-streamdown=code-block-body]]:border-0',
  '[&_[data-streamdown=code-block-body]]:bg-transparent [&_[data-streamdown=code-block-body]]:p-3',
  '[&_pre]:m-0 [&_pre]:bg-transparent [&_pre]:p-0 [&_pre]:leading-6'
);

type LoadStatus = 'loading' | 'ready' | 'error';

interface LoadResult {
  url: string;
  status: 'ready' | 'error';
  content: string;
  error: string | null;
}

/** 按文档顺序取正文里的目录标题；三处扫描共用，避免选择器各写一份。 */
function findHeadingElements(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(HEADING_SELECTOR));
}

/** 标题最多支持 h1–h4；其余层级不进入目录。 */
function readHeadingLevel(element: HTMLElement): MarkdownHeading['level'] {
  const level = Number.parseInt(element.tagName.slice(1), 10);
  return level === 1 || level === 2 || level === 3 ? level : 4;
}

/**
 * 给渲染后的标题补稳定 id。
 *
 * 不解析 Markdown 源文，代码块里的 `#` 不会被误当成标题；重复标题按出现顺序追加序号。
 */
function assignHeadingIds(
  root: HTMLElement,
  usedIds: Set<string>,
  index: number,
  prefix: string
): string {
  const base = root.id || `${prefix}-heading-${index + 1}`;
  let candidate = base;
  let suffix = 2;
  while (usedIds.has(candidate)) {
    candidate = `${base}-${suffix}`;
    suffix += 1;
  }
  root.id = candidate;
  usedIds.add(candidate);
  return candidate;
}

/**
 * Markdown 预览器。
 *
 * 只负责读取 `resource.url`、渲染正文和维护目录；标题 id 与当前高亮都在本地完成，不回写资源元数据。
 */
export const MarkdownViewer = memo(function MarkdownViewer({
  detail,
}: {
  detail: ResourceDetailDTO;
}): ReactElement {
  const [loadResult, setLoadResult] = useState<LoadResult | null>(null);
  const [tocOpen, setTocOpen] = useState(false);
  const [fontSize, setFontSize] = useState<DocumentFontSize>(16);
  const [readingWidth, setReadingWidth] = useState<DocumentReadingWidth>(800);
  const [headings, setHeadings] = useState<MarkdownHeading[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);

  const scrollRef = useRef<HTMLDivElement>(null);
  const articleRef = useRef<HTMLElement>(null);
  // 同一资料可能在多个 Tab 里打开；标题 id 必须按实例隔离，否则目录跳转会串到别的 viewer。
  const headingPrefix = useId().replace(/:/g, '');

  const url = detail.resource.url;
  const result = loadResult?.url === url ? loadResult : null;
  const status: LoadStatus = !url ? 'error' : (result?.status ?? 'loading');
  const content = result?.content ?? '';
  const error = !url ? '资料文件不存在' : (result?.error ?? null);
  const visibleHeadings = status === 'ready' ? headings : [];

  useEffect(() => {
    if (!url) return;

    const controller = new AbortController();

    void fetch(url, { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.arrayBuffer();
      })
      .then(buffer => {
        if (controller.signal.aborted) return;
        setLoadResult({
          url,
          status: 'ready',
          content: decodeTextBytes(new Uint8Array(buffer)),
          error: null,
        });
      })
      .catch(reason => {
        if (controller.signal.aborted) return;
        setLoadResult({
          url,
          status: 'error',
          content: '',
          error: reason instanceof Error ? reason.message : String(reason),
        });
      });

    return () => controller.abort();
  }, [url]);

  useLayoutEffect(() => {
    const article = articleRef.current;
    if (status !== 'ready' || !article) return;

    const nodes = findHeadingElements(article);
    const usedIds = new Set<string>();
    const next = nodes.map((node, index) => {
      const id = assignHeadingIds(node, usedIds, index, headingPrefix);
      const text = (node.textContent ?? '').replace(/\s+/g, ' ').trim();
      return { id, text: text || '未命名标题', level: readHeadingLevel(node) };
    });

    setHeadings(next);
    setActiveId(current =>
      current && next.some(heading => heading.id === current) ? current : (next[0]?.id ?? null)
    );
  }, [content, status, headingPrefix]);

  useEffect(() => {
    const container = scrollRef.current;
    const article = articleRef.current;
    if (status !== 'ready' || !container || !article || headings.length === 0) return;

    const headingIds = new Set(headings.map(heading => heading.id));
    const elements = findHeadingElements(article).filter(element => headingIds.has(element.id));
    if (elements.length === 0) return;

    const updateActive = (): void => {
      const topLine = container.getBoundingClientRect().top + ACTIVE_HEADING_OFFSET;
      let current = elements[0].id;
      for (const element of elements) {
        if (element.getBoundingClientRect().top <= topLine) current = element.id;
        else break;
      }
      setActiveId(previous => (previous === current ? previous : current));
    };

    updateActive();

    const observer = new IntersectionObserver(updateActive, {
      root: container,
      rootMargin: `-${ACTIVE_HEADING_OFFSET}px 0px -65% 0px`,
      threshold: 0,
    });
    elements.forEach(element => observer.observe(element));

    // 打开目录或切换字号/宽度都会改变正文布局，重算一次当前标题。
    const resizeObserver = new ResizeObserver(updateActive);
    resizeObserver.observe(article);

    return () => {
      observer.disconnect();
      resizeObserver.disconnect();
    };
  }, [headings, status]);

  const selectHeading = useCallback((id: string) => {
    const article = articleRef.current;
    const element = article
      ? findHeadingElements(article).find(heading => heading.id === id)
      : null;
    if (!element) return;
    element.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setActiveId(id);
  }, []);

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <MarkdownToolbar
        tocOpen={tocOpen}
        onToggleToc={() => setTocOpen(value => !value)}
        fontSize={fontSize}
        onFontSizeChange={setFontSize}
        readingWidth={readingWidth}
        onReadingWidthChange={setReadingWidth}
      />

      <div className="flex min-h-0 flex-1">
        {tocOpen && (
          <MarkdownOutline
            headings={visibleHeadings}
            activeId={status === 'ready' ? activeId : null}
            onSelect={selectHeading}
            onClose={() => setTocOpen(false)}
          />
        )}

        <div ref={scrollRef} className="min-h-0 flex-1 overflow-auto bg-secondary">
          {!url ? (
            <div className="flex h-full items-center justify-center px-6 text-center text-sm text-muted-foreground">
              无法打开 Markdown：资料文件不存在
            </div>
          ) : status === 'loading' ? (
            <div className="flex h-full items-center justify-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              正在加载 Markdown…
            </div>
          ) : status === 'error' ? (
            <div className="flex h-full items-center justify-center px-6 text-center text-sm text-muted-foreground">
              无法打开 Markdown：{error}
            </div>
          ) : (
            <article
              ref={articleRef}
              className={ARTICLE_CLASS}
              style={{
                width: 'calc(100% - 48px)',
                maxWidth: readingWidth,
                fontSize: `${fontSize}px`,
              }}
            >
              <Streamdown
                mode="static"
                parseIncompleteMarkdown={false}
                components={DOC_COMPONENTS}
                plugins={PLUGINS}
                className="min-w-0"
              >
                {content}
              </Streamdown>
            </article>
          )}
        </div>
      </div>
    </div>
  );
});

MarkdownViewer.displayName = 'MarkdownViewer';
