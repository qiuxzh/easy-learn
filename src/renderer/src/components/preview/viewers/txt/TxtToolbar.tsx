import type { ReactElement } from 'react';
import {
  DocumentTypography,
  type DocumentFontSize,
  type DocumentReadingWidth,
} from '@/components/preview/viewers/shared/DocumentTypography';

interface TxtToolbarProps {
  fontSize: DocumentFontSize;
  onFontSizeChange: (value: DocumentFontSize) => void;
  readingWidth: DocumentReadingWidth;
  onReadingWidthChange: (value: DocumentReadingWidth) => void;
}

/**
 * 纯文本工具行：只放排版设置。
 *
 * 纯文本没有可解析的结构，工具行不提供目录入口。
 */
export function TxtToolbar({
  fontSize,
  onFontSizeChange,
  readingWidth,
  onReadingWidthChange,
}: TxtToolbarProps): ReactElement {
  return (
    <div className="relative z-10 flex h-10 shrink-0 items-center gap-1 border-b border-stroke-3 bg-background px-2">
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
