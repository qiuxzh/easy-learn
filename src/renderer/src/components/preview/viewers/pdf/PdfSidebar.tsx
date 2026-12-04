import { memo, useState } from 'react';
import { Search, X } from 'lucide-react';
import { IconButton } from '@/components/ui/icon-button';
import { Input } from '@/components/ui/input';
import { SegmentedToggle } from '@/components/ui/segmented-toggle';
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { PdfToc } from '@shared/types/library';
import { PdfOutline } from './PdfOutline';
import { PdfThumbnails } from './PdfThumbnails';

/** 侧栏的两个页签。 */
export type PdfSidebarTab = 'outline' | 'thumbs';

const TAB_OPTIONS: ReadonlyArray<{ value: PdfSidebarTab; label: string }> = [
  { value: 'outline', label: '目录' },
  { value: 'thumbs', label: '缩略图' },
];

interface PdfSidebarProps {
  tab: PdfSidebarTab;
  onTabChange: (tab: PdfSidebarTab) => void;
  onClose: () => void;
  toc: PdfToc | null;
  pdf: PDFDocumentProxy | null;
  baseSize: { width: number; height: number };
  currentPage: number;
  pageCount: number;
  /** 侧栏内宽，缩略图按它决定尺寸 */
  width: number;
  onJump: (page: number) => void;
}

/**
 * PDF viewer 的左侧栏：目录与缩略图共用一个面板，页签切换。
 *
 * 两块内容都是「按空间定位」的导航，分成两条栏会永久吃掉两份宽度，
 * 而阅读时通常只需要其中一种。面板本身可拖宽（由 viewer 的 usePanelWidth 提供）。
 */
export const PdfSidebar = memo(function PdfSidebar({
  tab,
  onTabChange,
  onClose,
  toc,
  pdf,
  baseSize,
  currentPage,
  pageCount,
  width,
  onJump,
}: PdfSidebarProps) {
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');

  // 搜索状态不随页签清空：去缩略图翻两页再切回来，还停在原来的搜索结果上。
  // 收起侧栏会卸载整个面板，状态自然归零。

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <div className="flex h-9 shrink-0 items-center gap-1 border-b border-stroke-3 px-1.5">
        <SegmentedToggle value={tab} options={TAB_OPTIONS} onChange={onTabChange} />

        <span className="min-w-1 flex-1" />

        {tab === 'outline' && (
          <IconButton
            label={searchOpen ? '收起搜索' : '搜索目录'}
            size="xs"
            pressed={searchOpen}
            onClick={() => {
              if (searchOpen) setQuery('');
              setSearchOpen(!searchOpen);
            }}
          >
            <Search />
          </IconButton>
        )}
        <IconButton label="收起侧栏" size="xs" onClick={onClose}>
          <X />
        </IconButton>
      </div>

      {tab === 'outline' && searchOpen && (
        <div className="shrink-0 border-b border-stroke-3 px-1.5 py-1.5">
          <Input
            autoFocus
            value={query}
            onChange={event => setQuery(event.target.value)}
            placeholder="在目录中搜索"
            aria-label="搜索目录"
            className="h-7 w-full px-2 text-xs"
          />
        </div>
      )}

      <div className="min-h-0 flex-1">
        {tab === 'outline' ? (
          <PdfOutline
            toc={toc}
            currentPage={currentPage}
            pageCount={pageCount}
            query={query}
            onJump={onJump}
          />
        ) : (
          <PdfThumbnails
            pdf={pdf}
            pageCount={pageCount}
            currentPage={currentPage}
            width={width}
            baseSize={baseSize}
            onJump={onJump}
          />
        )}
      </div>
    </div>
  );
});
