import { createContext, useContext, type ReactNode } from 'react';

/** 面板是否处于激活的 Tab；不在 Tab 里的调用方拿到的默认值是 true。 */
const TabActivityContext = createContext(true);

/**
 * 把所在的 Tab 是激活还是隐藏显式交给面板自身。
 * 隐藏的面板仍然挂载，组件无法从生命周期知道自己不可见，只能从 display:none 量到 0 尺寸。
 */
export function TabActivityProvider({
  active,
  children,
}: {
  active: boolean;
  children: ReactNode;
}) {
  return <TabActivityContext.Provider value={active}>{children}</TabActivityContext.Provider>;
}

/** 当前子树所在的 Tab 是否可见；隐藏期间不要测量尺寸，也不要注册会被全局触发的行为。 */
export function useTabActive(): boolean {
  return useContext(TabActivityContext);
}
