import { memo, type ReactElement } from 'react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { SegmentedToggle } from '@/components/ui/segmented-toggle';
import {
  EPUB_FONT_SIZE_OPTIONS,
  EPUB_LINE_HEIGHT_OPTIONS,
  EPUB_READING_WIDTH_OPTIONS,
  type EpubTypography as EpubTypographyValue,
} from '@/components/preview/viewers/epub/epub-theme';

interface EpubTypographyProps {
  value: EpubTypographyValue;
  onChange: (value: EpubTypographyValue) => void;
}

/**
 * 工具行右侧的 Aa 弹层。
 *
 * 只改本地 state；父组件负责把新值重新注入 iframe，弹层自身不碰 rendition。
 */
export const EpubTypography = memo(function EpubTypography({
  value,
  onChange,
}: EpubTypographyProps): ReactElement {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm" icon aria-label="排版" title="排版">
          <span className="text-body font-semibold">Aa</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" side="bottom" className="w-72 p-3">
        <div className="mb-1 text-sm font-semibold">排版</div>
        <SettingRow label="字号">
          <SegmentedToggle
            value={value.fontSize}
            options={EPUB_FONT_SIZE_OPTIONS}
            onChange={fontSize => onChange({ ...value, fontSize })}
          />
        </SettingRow>
        <SettingRow label="行距">
          <SegmentedToggle
            value={value.lineHeight}
            options={EPUB_LINE_HEIGHT_OPTIONS}
            onChange={lineHeight => onChange({ ...value, lineHeight })}
          />
        </SettingRow>
        <SettingRow label="阅读宽度">
          <SegmentedToggle
            value={value.readingWidth}
            options={EPUB_READING_WIDTH_OPTIONS}
            onChange={readingWidth => onChange({ ...value, readingWidth })}
          />
        </SettingRow>
      </PopoverContent>
    </Popover>
  );
});

function SettingRow({ label, children }: { label: string; children: ReactElement }): ReactElement {
  return (
    <div className="flex items-center justify-between gap-3 py-1.5">
      <span className="shrink-0 text-xs text-muted-foreground">{label}</span>
      {children}
    </div>
  );
}
