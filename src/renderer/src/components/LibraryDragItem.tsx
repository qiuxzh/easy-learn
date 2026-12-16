import { forwardRef, type ForwardedRef, type HTMLAttributes, type ReactNode } from 'react';
import { useDraggable, useDroppable } from '@dnd-kit/core';
import { CSS } from '@dnd-kit/utilities';
import { cn } from '@/lib/utils';
import type { ResourceDTO } from '@shared/types/library';

/** 让资料库条目可拖动，并让文件夹成为放置目标。 */
export const LibraryDragItem = forwardRef(function LibraryDragItem(
  {
    item,
    className,
    children,
    ...props
  }: {
    item: ResourceDTO;
    className?: string;
    children: ReactNode;
  } & HTMLAttributes<HTMLDivElement>,
  forwardedRef: ForwardedRef<HTMLDivElement>
) {
  const {
    listeners,
    setNodeRef: setDragRef,
    transform,
    isDragging,
  } = useDraggable({ id: item.id, data: { item } });
  const { setNodeRef: setDropRef, isOver } = useDroppable({
    id: `folder:${item.id}`,
    data: { folderId: item.id },
    disabled: item.kind !== 'folder',
  });

  function setRefs(node: HTMLDivElement | null): void {
    setDragRef(node);
    setDropRef(node);
    if (typeof forwardedRef === 'function') forwardedRef(node);
    else if (forwardedRef) forwardedRef.current = node;
  }

  return (
    <div
      ref={setRefs}
      {...props}
      style={{ ...props.style, transform: CSS.Transform.toString(transform) }}
      className={cn(
        'select-none focus:outline-none focus-visible:outline-none',
        className,
        isDragging && 'opacity-40',
        isOver && 'ring-2 ring-primary ring-inset'
      )}
      {...listeners}
    >
      {children}
    </div>
  );
});

/** 面包屑上的目录放置目标；当前目录传 disabled，避免把条目拖回原目录。 */
export function LibraryBreadcrumbDrop({
  children,
  className,
  folderId,
  disabled = false,
}: {
  children: ReactNode;
  className?: string;
  folderId: string | null;
  disabled?: boolean;
}) {
  const { setNodeRef, isOver } = useDroppable({
    id: folderId ? `folder:${folderId}` : 'folder:root',
    data: { folderId },
    disabled,
  });

  return (
    <span
      ref={setNodeRef}
      className={cn(className, !disabled && isOver && 'ring-2 ring-primary ring-inset')}
    >
      {children}
    </span>
  );
}
