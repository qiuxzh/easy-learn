'use client';

import { memo, useCallback, useState } from 'react';
import { FileText, Folder } from 'lucide-react';
import type { MessageRef } from '@shared/types/chat';
import { useLibraryStore } from '@/stores/library-store';
import { useTabsStore } from '@/stores/tabs-store';
import { cn } from '@/lib/utils';
import type { UIMessageUser } from '@/types/chat-view';
import { getTextOfParts, isImagePart } from '@/utils/chat-view-util';
import { toAttachmentUrl } from '@shared/utils/app-url';
import { ImagePreviewDialog } from './ImagePreview';

export type UserMessageProps = {
  message: UIMessageUser;
  className?: string;
  /** 是否允许点击图片全屏预览 */
  enableImagePreview?: boolean;
};

/** 用户消息：渲染图片 part 与 text part，气泡右对齐 */
export const UserMessage = memo(function UserMessage({
  message,
  className,
  enableImagePreview = true,
}: UserMessageProps) {
  /** 正在预览的图片地址 */
  const [previewSrc, setPreviewSrc] = useState<string | null>(null);

  const text = getTextOfParts(message.parts);
  const images = message.parts.filter(isImagePart);
  const refs = message.refs ?? [];

  const handlePreview = useCallback(
    (attachmentId: string) => {
      if (enableImagePreview) setPreviewSrc(toAttachmentUrl(attachmentId));
    },
    [enableImagePreview]
  );

  /** 文件开预览页，文件夹打开资料库并进入该目录。 */
  const handleOpenRef = useCallback((ref: MessageRef) => {
    if (ref.kind === 'folder') {
      useTabsStore.getState().addTab('library');
      void useLibraryStore.getState().openFolder(ref.id);
      return;
    }
    useTabsStore.getState().addTab('preview', { resourceId: ref.id, title: ref.name });
  }, []);

  if (!text && images.length === 0 && refs.length === 0) return null;

  return (
    <div className={cn('flex flex-col items-end gap-1', className)}>
      <div className="max-w-[80%] min-w-0 flex flex-col items-end gap-2">
        {images.length > 0 && (
          <div className="flex flex-wrap justify-end gap-2">
            {images.map(image => (
              <button
                key={image.attachmentId}
                type="button"
                onClick={() => handlePreview(image.attachmentId)}
                title="预览图片"
                aria-label="预览图片"
                className="block cursor-pointer rounded-xl border-0 bg-transparent p-0"
              >
                <img
                  src={toAttachmentUrl(image.attachmentId)}
                  alt="图片"
                  className="h-24 w-24 rounded-xl object-cover ring-1 ring-stroke-2 transition-opacity hover:opacity-90"
                />
              </button>
            ))}
          </div>
        )}

        {refs.length > 0 && (
          <div className="flex flex-wrap justify-end gap-1.5">
            {refs.map(ref => (
              <button
                key={ref.id}
                type="button"
                onClick={() => handleOpenRef(ref)}
                title={ref.kind === 'folder' ? '打开所在文件夹' : '预览文件'}
                className="flex h-7 max-w-56 items-center gap-1.5 rounded-md bg-surface-2 px-2 text-xs text-ink-secondary transition-colors hover:bg-hover-fill-strong hover:text-foreground"
              >
                {ref.kind === 'folder' ? (
                  <Folder className="size-3.5 shrink-0" />
                ) : (
                  <FileText className="size-3.5 shrink-0" />
                )}
                <span className="truncate">{ref.name}</span>
              </button>
            ))}
          </div>
        )}

        {text && (
          <div className="px-3.5 py-1.5 text-body-lg transition-colors rounded-2xl bg-muted text-foreground">
            <p className="leading-5 wrap-break-word whitespace-pre-wrap">{text}</p>
          </div>
        )}
      </div>

      <ImagePreviewDialog
        src={previewSrc}
        onOpenChange={open => {
          if (!open) setPreviewSrc(null);
        }}
      />
    </div>
  );
});
