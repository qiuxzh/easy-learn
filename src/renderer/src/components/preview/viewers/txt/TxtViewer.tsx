import { memo, useEffect, useState, type ReactElement } from 'react';
import { Loader2 } from 'lucide-react';
import type { ResourceDetailDTO } from '@shared/types/library';
import { decodeTextBytes } from '@shared/utils/text-encoding';
import { cn } from '@/lib/utils';
import type {
  DocumentFontSize,
  DocumentReadingWidth,
} from '@/components/preview/viewers/shared/DocumentTypography';
import { PAPER_SURFACE_CLASS } from '@/components/preview/viewers/shared/reading-surface';
import { TxtToolbar } from '@/components/preview/viewers/txt/TxtToolbar';

/** 纸张与正文的排版：保留源文件的空格与换行，长串拉丁词在纸张内折行。 */
const TXT_SURFACE_CLASS = cn(
  PAPER_SURFACE_CLASS,
  'whitespace-pre-wrap break-words leading-[1.9] text-foreground'
);

type LoadStatus = 'loading' | 'ready' | 'error';

interface LoadResult {
  url: string;
  status: 'ready' | 'error';
  content: string;
  error: string | null;
}

/**
 * 纯文本预览器。
 *
 * 读取 `resource.url` 的字节后按 BOM / UTF-8 / GB18030 解码；纯文本没有结构，
 * 不生成目录，也不回写 doc_meta。整篇一次性渲染而不做虚拟滚动，超大文件的
 * 首屏渲染会阻塞主线程。
 */
export const TxtViewer = memo(function TxtViewer({
  detail,
}: {
  detail: ResourceDetailDTO;
}): ReactElement {
  const [loadResult, setLoadResult] = useState<LoadResult | null>(null);
  const [fontSize, setFontSize] = useState<DocumentFontSize>(16);
  const [readingWidth, setReadingWidth] = useState<DocumentReadingWidth>(800);

  const url = detail.resource.url;
  const result = loadResult?.url === url ? loadResult : null;
  const status: LoadStatus = !url ? 'error' : (result?.status ?? 'loading');
  const content = result?.content ?? '';
  const error = !url ? '资料文件不存在' : (result?.error ?? null);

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

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <TxtToolbar
        fontSize={fontSize}
        onFontSizeChange={setFontSize}
        readingWidth={readingWidth}
        onReadingWidthChange={setReadingWidth}
      />

      <div className="min-h-0 flex-1 overflow-auto bg-secondary">
        {!url ? (
          <div className="flex h-full items-center justify-center px-6 text-center text-sm text-muted-foreground">
            无法打开纯文本：资料文件不存在
          </div>
        ) : status === 'loading' ? (
          <div className="flex h-full items-center justify-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            正在加载文本…
          </div>
        ) : status === 'error' ? (
          <div className="flex h-full items-center justify-center px-6 text-center text-sm text-muted-foreground">
            无法打开纯文本：{error}
          </div>
        ) : (
          <article
            className={TXT_SURFACE_CLASS}
            style={{
              width: 'calc(100% - 48px)',
              maxWidth: readingWidth,
              fontSize: `${fontSize}px`,
            }}
          >
            {content}
          </article>
        )}
      </div>
    </div>
  );
});

TxtViewer.displayName = 'TxtViewer';
