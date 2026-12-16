/** 资料库界面偏好：侧栏折叠与网格/列表视图。 */
export type LibraryUiPreferences = {
  sidebarCollapsed: boolean;
  viewMode: 'grid' | 'detail';
};

const STORAGE_KEY = 'library-ui-preferences';

const DEFAULT_PREFERENCES: LibraryUiPreferences = {
  sidebarCollapsed: false,
  viewMode: 'grid',
};

/** 读取 localStorage；渲染进程不可用或无权限时返回 null。 */
function getStorage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** 同步读取界面偏好；字段类型不合法时回退到默认值。 */
export function readLibraryUiPreferences(): LibraryUiPreferences {
  const storage = getStorage();
  if (!storage) return { ...DEFAULT_PREFERENCES };

  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PREFERENCES };
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ...DEFAULT_PREFERENCES };
    }
    const value = parsed as Partial<Record<keyof LibraryUiPreferences, unknown>>;
    return {
      sidebarCollapsed:
        typeof value.sidebarCollapsed === 'boolean'
          ? value.sidebarCollapsed
          : DEFAULT_PREFERENCES.sidebarCollapsed,
      viewMode:
        value.viewMode === 'grid' || value.viewMode === 'detail'
          ? value.viewMode
          : DEFAULT_PREFERENCES.viewMode,
    };
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

/** 合并并写回界面偏好，保留另一个入口写入的字段。 */
export function writeLibraryUiPreferences(patch: Partial<LibraryUiPreferences>): void {
  const storage = getStorage();
  if (!storage) return;

  try {
    const current = readLibraryUiPreferences();
    storage.setItem(STORAGE_KEY, JSON.stringify({ ...current, ...patch }));
  } catch {
    // 写入失败只影响下次启动的恢复，不阻断当前交互。
  }
}
