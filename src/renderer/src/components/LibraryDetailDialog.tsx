import { ExternalLink, Star } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { ResourceDetailDrawer } from '@/components/ResourceDetailDrawer';
import { ResourceIcon } from '@/components/ResourceIcon';
import { FORMAT_LABEL, formatBytes, formatDate } from '@/utils/library-format';
import type { ResourceDTO } from '@shared/types/library';

/** 详情：只读元数据与入口，不承担编辑管理。 */
export function LibraryDetailDialog({
  resource,
  pathLabel,
  ocrLabel,
  ocrTone,
  onClose,
  onOpen,
  onToggleStar,
}: {
  resource: ResourceDTO | null;
  pathLabel: string;
  ocrLabel?: string;
  ocrTone?: 'default' | 'info' | 'warn' | 'success' | 'danger';
  onClose: () => void;
  onOpen: (resource: ResourceDTO) => void;
  onToggleStar: (resource: ResourceDTO) => void;
}) {
  if (!resource) return null;

  return (
    <Dialog open onOpenChange={open => !open && onClose()}>
      <DialogContent
        disableAutoFocus
        className="max-h-[calc(100vh-2rem)] w-[460px] max-w-[calc(100vw-2rem)] gap-0 overflow-y-auto p-0"
        onCloseAutoFocus={event => event.preventDefault()}
      >
        <DialogTitle className="sr-only">详情 {resource.name}</DialogTitle>
        <DialogDescription className="sr-only">查看文件基本信息和快捷操作</DialogDescription>

        <div className="flex h-44 items-center justify-center bg-muted/30">
          <ResourceIcon
            kind={resource.kind}
            format={resource.format}
            size="md"
            className="drop-shadow-sm"
          />
        </div>

        <div className="p-4">
          <div className="pr-8 text-base leading-6 font-semibold break-words">{resource.name}</div>
          <div className="mt-1 text-xs text-muted-foreground">
            {resource.kind === 'folder'
              ? '文件夹'
              : resource.format
                ? FORMAT_LABEL[resource.format]
                : '文件'}
            {resource.kind === 'file' && ` · ${formatBytes(resource.sizeBytes)}`}
          </div>

          <div className="mt-3 grid grid-cols-[56px_1fr] gap-y-1.5 border-t border-stroke-3 pt-3 text-xs">
            <span className="text-muted-foreground">位置</span>
            <span className="truncate" title={pathLabel}>
              {pathLabel}
            </span>
            <span className="text-muted-foreground">修改时间</span>
            <span>{formatDate(resource.updatedAt)}</span>
            {resource.kind === 'folder' && (
              <>
                <span className="text-muted-foreground">包含</span>
                <span>{resource.childrenCount ?? 0} 项</span>
              </>
            )}
            {ocrLabel && (
              <>
                <span className="text-muted-foreground">识别状态</span>
                <span>
                  <Badge variant="outline" tone={ocrTone ?? 'default'}>
                    {ocrLabel}
                  </Badge>
                </span>
              </>
            )}
          </div>

          {resource.kind === 'file' &&
            (resource.format === 'pdf' || resource.format === 'epub') && (
              <div className="mt-3">
                <ResourceDetailDrawer
                  resource={resource}
                  inline
                  hideMeta
                  loadStateOnMount={false}
                  onClose={() => undefined}
                />
              </div>
            )}

          <div className="mt-4 flex items-center gap-2">
            <Button
              variant="solid"
              size="sm"
              onClick={() => {
                onOpen(resource);
                onClose();
              }}
            >
              <ExternalLink className="h-4 w-4" />
              {resource.kind === 'folder' ? '打开文件夹' : '打开'}
            </Button>
            <Button variant="outline" size="sm" onClick={() => onToggleStar(resource)}>
              <Star className={resource.starred ? 'h-4 w-4 fill-current' : 'h-4 w-4'} />
              {resource.starred ? '已收藏' : '收藏'}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
