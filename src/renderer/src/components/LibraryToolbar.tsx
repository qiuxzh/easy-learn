import type { ReactNode } from 'react';

/**
 * 资料库顶部栏：只负责布局。
 * 导航与各视图的操作由调用方通过插槽组合，避免把资料库、收藏、最近打开的按钮写死在同一处。
 */
export function LibraryToolbar({
  leading,
  navigation,
  actions,
  trailing,
}: {
  /** 侧栏开关等最左侧控件。 */
  leading?: ReactNode;
  /** 面包屑导航。 */
  navigation?: ReactNode;
  /** 当前视图专属的筛选项与操作。 */
  actions?: ReactNode;
  /** 固定在右侧的通用操作，例如刷新。 */
  trailing?: ReactNode;
}) {
  return (
    <header className="flex h-9 shrink-0 items-center gap-2 border-b border-stroke-3 px-2">
      {leading}
      {navigation}
      <div className="ml-auto flex shrink-0 items-center gap-2">
        {actions}
        {trailing}
      </div>
    </header>
  );
}
