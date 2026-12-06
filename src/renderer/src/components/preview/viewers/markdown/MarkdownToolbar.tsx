import { List } from 'lucide-react';
import { IconButton } from '@/components/ui/icon-button';
import {
  DocumentTypography,
  type DocumentFontSize,
  type DocumentReadingWidth,
} from '@/components/preview/viewers/shared/DocumentTypography';

interface MarkdownToolbarProps {
  tocOpen: boolean;
  onToggleToc: () => void;
  fontSize: DocumentFontSize;
  onFontSizeChange: (value: DocumentFontSize) => void;
  readingWidth: DocumentReadingWidth;
  onReadingWidthChange: (value: DocumentReadingWidth) => void;
}

/**
 * Markdown 工具行：目录开关与排版设置。
 *
 * 目录开关是 viewer 自己的状态，不向预览页外层暴露；排版设置同样只活在本实例内。
 */
export function MarkdownToolbar({
  tocOpen,
  onToggleToc,
  fontSize,
  onFontSizeChange,
  readingWidth,
  onReadingWidthChange,
}: MarkdownToolbarProps) {
  return (
    <div className="relative z-10 flex h-10 shrink-0 items-center gap-1 border-b border-stroke-3 bg-background px-2">
      <IconButton label={tocOpen ? '关闭目录' : '打开目录'} pressed={tocOpen} onClick={onToggleToc}>
        <List />
      </IconButton>

      <span className="flex-1" />

      <DocumentTypography
        fontSize={fontSize}
        onFontSizeChange={onFontSizeChange}
        readingWidth={readingWidth}
        onReadingWidthChange={onReadingWidthChange}
      />
    </div>
  );
}
