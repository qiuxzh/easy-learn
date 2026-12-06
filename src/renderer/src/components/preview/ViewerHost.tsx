import { memo, type ReactElement } from 'react';
import { FileQuestion } from 'lucide-react';
import type { ResourceDetailDTO } from '@shared/types/library';
import { EpubViewer } from './viewers/epub/EpubViewer';
import { MarkdownViewer } from './viewers/markdown/MarkdownViewer';
import { PdfViewer } from './viewers/pdf/PdfViewer';
import { TxtViewer } from './viewers/txt/TxtViewer';

/**
 * 预览页的内容分发器。
 *
 * 只按 `resource.format` 选 viewer，不解释 viewer 的任何状态与数据结构：
 * 目录、翻页模式、缩放、文本层都归 viewer 自己管理。
 */
export const ViewerHost = memo(function ViewerHost({
  detail,
}: {
  detail: ResourceDetailDTO;
}): ReactElement {
  const { resource } = detail;
  if (resource.kind !== 'file') {
    return <UnsupportedPreview />;
  }
  if (resource.format === 'pdf') return <PdfViewer detail={detail} />;
  if (resource.format === 'md') return <MarkdownViewer detail={detail} />;
  if (resource.format === 'epub') return <EpubViewer detail={detail} />;
  if (resource.format === 'txt') return <TxtViewer detail={detail} />;
  return <UnsupportedPreview />;
});

/** 资料库已支持 PDF / Markdown / EPUB / 纯文本；其它格式没有专用 viewer。 */
function UnsupportedPreview(): ReactElement {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
      <FileQuestion className="h-8 w-8 opacity-40" />
      <span>暂不支持预览的格式</span>
    </div>
  );
}
