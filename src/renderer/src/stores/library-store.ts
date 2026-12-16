import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import type { LibraryQuickFilter } from '@/utils/library-quick-filter';
import {
  readLibraryUiPreferences,
  writeLibraryUiPreferences,
} from '@/utils/library-ui-preferences';
import type {
  ImportFilesResult,
  ResourceBatchFailureDTO,
  ResourceChunkStateDTO,
  ResourceDTO,
  ResourceFormat,
  ResourcePathItem,
  ResourceSort,
  ResourceStateDTO,
  SortDirection,
} from '@shared/types/library';

/** 资料库当前打开的真实目录；根目录的 parentId 为 null。 */
export interface LibraryLocation {
  parentId: string | null;
}

/** 面包屑的一段；根的 id 为 null。 */
export interface LibraryPathItem {
  id: string | null;
  name: string;
}

/** 根的展示名。 */
const ROOT_PATH_ITEM: LibraryPathItem = { id: null, name: '资料库' };

/** 批量操作结果：部分成功与失败可以同时存在。 */
export interface LibraryBatchOutcome {
  error: string | null;
  succeededCount: number;
  failed: ResourceBatchFailureDTO[];
}

/** 目录缓存的键：顶层用固定字符串，避免拿 null 当对象索引。 */
export const LIBRARY_ROOT_KEY = '__root__';

/** 把 parentId 映射成缓存键。 */
function cacheKey(parentId: string | null): string {
  return parentId ?? LIBRARY_ROOT_KEY;
}

/** 按目录取数据；排序与格式过滤只对当前目录生效。 */
async function fetchResources(
  parentId: string | null,
  options: { sort: ResourceSort; direction: SortDirection; formats: ResourceFormat[] }
): Promise<ResourceDTO[]> {
  return window.api.library.listChildren({
    parentId,
    sort: options.sort,
    direction: options.direction,
    formats: options.formats.length > 0 ? options.formats : undefined,
  });
}

interface LibraryState {
  /** 当前目录；根目录的 parentId 为 null。 */
  view: LibraryLocation;
  /** 面包屑，从根到当前目录。 */
  path: LibraryPathItem[];
  /** 当前目录的条目。 */
  items: ResourceDTO[];
  /** 目录子项缓存，供文件夹选择器使用。 */
  childrenCache: Record<string, ResourceDTO[]>;
  /** 内容区选中项。 */
  selectedIds: string[];
  /** 网格或详细信息。 */
  viewMode: 'grid' | 'detail';
  /** 当前目录内的快速筛选。 */
  quickFilter: LibraryQuickFilter;
  /** 目录视图的排序字段。 */
  sort: ResourceSort;
  /** 排序方向。 */
  direction: SortDirection;
  /** 目录视图的格式过滤；空数组表示全部。 */
  formats: ResourceFormat[];
  loading: boolean;
  error: string | null;
  /** 资料库占用的字节数；未加载为 null。 */
  storageUsageBytes: number | null;
  importing: boolean;
  /** 最近一次导入结果，供页面提示使用。 */
  lastImport: ImportFilesResult | null;
  /** 按资源 id 缓存的正文处理状态：识别结果与分片一起读。 */
  resourceStates: Record<string, ResourceStateDTO>;
  /** 每个资源的状态加载态。 */
  stateLoading: Record<string, boolean>;
  /** 每个资源的状态读取错误。 */
  stateErrors: Record<string, string | null>;
  /** 切分动作的失败原因；读取状态失败记在 stateErrors。 */
  chunkErrors: Record<string, string | null>;

  /** 按当前目录重新取数。 */
  load: () => Promise<string | null>;
  /** 单独加载某目录的子项，用于文件夹选择器。 */
  loadChildren: (parentId: string | null) => Promise<string | null>;
  /** 打开某个目录。 */
  openFolder: (parentId: string | null) => Promise<string | null>;
  /** 读取某目录到根的路径。 */
  loadPath: (id: string) => Promise<void>;
  /** 刷新当前目录。 */
  refresh: () => Promise<string | null>;
  /** 修改排序并重新取数。 */
  setSort: (sort: ResourceSort, direction?: SortDirection) => Promise<string | null>;
  /** 修改格式过滤并重新取数。 */
  setFormats: (formats: ResourceFormat[]) => Promise<string | null>;
  setViewMode: (mode: 'grid' | 'detail') => void;
  setQuickFilter: (filter: LibraryQuickFilter) => void;
  select: (ids: string[]) => void;
  /** 弹框导入文件到当前目录。 */
  importFiles: () => Promise<string | null>;
  /** 在当前目录新建文件夹。 */
  createFolder: (name: string) => Promise<string | null>;
  renameResource: (id: string, name: string) => Promise<string | null>;
  reparentResource: (id: string, newParentId: string | null) => Promise<string | null>;
  deleteFile: (id: string) => Promise<string | null>;
  /** 批量删除文件与文件夹，成功与失败逐项返回。 */
  deleteResources: (ids: string[]) => Promise<LibraryBatchOutcome>;
  /** 批量移动文件与文件夹，成功与失败逐项返回。 */
  moveResources: (ids: string[], newParentId: string | null) => Promise<LibraryBatchOutcome>;
  deleteFolderRecursive: (id: string) => Promise<string | null>;
  setStarred: (id: string, starred: boolean) => Promise<string | null>;
  /** 记录预览页打开过的文件，更新最近打开时间。 */
  markOpened: (id: string) => Promise<void>;
  /** 读取存储占用。 */
  loadStorageUsage: () => Promise<void>;
  /** 读取单个资料的正文处理状态。 */
  loadResourceState: (resourceId: string) => Promise<void>;
  /** 批量读取正文处理状态，供列表展示。 */
  loadResourceStates: (resourceIds: readonly string[]) => Promise<void>;
  /** 启动识别，返回任务 id。 */
  startOcr: (resourceId: string, restart?: boolean) => Promise<string>;
  /** 重新切分正文分片，返回切分后的状态。 */
  chunkResource: (resourceId: string) => Promise<ResourceChunkStateDTO>;
  /** 启动向量化，返回任务 id。 */
  embedResource: (resourceId: string, force?: boolean) => Promise<string>;
}

/** 资料库状态仓库。 */
export const useLibraryStore = create<LibraryState>()(
  immer((set, get) => ({
    view: { parentId: null },
    path: [ROOT_PATH_ITEM],
    items: [],
    childrenCache: {},
    selectedIds: [],
    viewMode: readLibraryUiPreferences().viewMode,
    quickFilter: 'all',
    sort: 'name',
    direction: 'asc',
    formats: [],
    loading: false,
    error: null,
    storageUsageBytes: null,
    importing: false,
    lastImport: null,
    resourceStates: {},
    stateLoading: {},
    stateErrors: {},
    chunkErrors: {},

    load: async () => {
      const { view, sort, direction, formats } = get();
      set(state => {
        state.loading = true;
        state.error = null;
      });

      try {
        const items = await fetchResources(view.parentId, { sort, direction, formats });
        set(state => {
          state.items = items;
          state.loading = false;
          state.childrenCache[cacheKey(view.parentId)] = items;
        });
        return null;
      } catch (e) {
        const message = String(e);
        set(state => {
          state.loading = false;
          state.error = message;
        });
        return message;
      }
    },

    loadChildren: async parentId => {
      try {
        const items = await window.api.library.listChildren({ parentId });
        set(state => {
          state.childrenCache[cacheKey(parentId)] = items;
        });
        return null;
      } catch (e) {
        return String(e);
      }
    },

    openFolder: async parentId => {
      set(state => {
        state.view = { parentId };
        state.items = [];
        state.selectedIds = [];
        state.quickFilter = 'all';
        state.error = null;
        state.path = [ROOT_PATH_ITEM];
      });
      if (parentId !== null) await get().loadPath(parentId);
      return get().load();
    },

    loadPath: async id => {
      try {
        const segments: ResourcePathItem[] = await window.api.library.getResourcePath({ id });
        set(state => {
          state.path = [
            ROOT_PATH_ITEM,
            ...segments.map(item => ({ id: item.id, name: item.name })),
          ];
        });
      } catch (e) {
        console.warn('[library] loadPath failed:', e);
      }
    },

    refresh: async () => {
      const error = await get().load();
      await get().loadStorageUsage();
      return error;
    },

    setSort: async (sort, direction) => {
      set(state => {
        state.sort = sort;
        if (direction) state.direction = direction;
      });
      return get().load();
    },

    setFormats: async formats => {
      set(state => {
        state.formats = formats;
        state.selectedIds = [];
      });
      return get().load();
    },

    setViewMode: mode => {
      set(state => {
        state.viewMode = mode;
      });
      writeLibraryUiPreferences({ viewMode: mode });
    },

    setQuickFilter: filter => {
      set(state => {
        state.quickFilter = filter;
        state.selectedIds = [];
      });
    },

    select: ids => {
      set(state => {
        state.selectedIds = ids;
      });
    },

    importFiles: async () => {
      if (get().importing) return null;
      const view = get().view;
      const parentId = view.parentId;

      set(state => {
        state.importing = true;
        state.error = null;
      });

      try {
        const result = await window.api.library.importFiles({ parentId });
        set(state => {
          state.importing = false;
          state.lastImport = result;
        });
        if (!result.canceled) {
          await get().load();
          await get().loadChildren(parentId);
          await get().loadStorageUsage();
        }
        return null;
      } catch (e) {
        const message = String(e);
        set(state => {
          state.importing = false;
          state.error = message;
        });
        return message;
      }
    },

    createFolder: async name => {
      const parentId = get().view.parentId;

      try {
        await window.api.library.createFolder({ parentId, name });
        await get().load();
        await get().loadChildren(parentId);
        return null;
      } catch (e) {
        return String(e);
      }
    },

    renameResource: async (id, name) => {
      try {
        const updated = await window.api.library.renameResource({ id, name });
        set(state => {
          state.items = state.items.map(item => (item.id === id ? updated : item));
          // 目录树与侧栏缓存里仍是旧名字，交给下次展开时重新拉取
          state.childrenCache = {};
        });
        return null;
      } catch (e) {
        return String(e);
      }
    },

    reparentResource: async (id, newParentId) => {
      try {
        await window.api.library.reparentResource({ id, newParentId });
        set(state => {
          state.childrenCache = {};
          state.selectedIds = [];
        });
        return get().load();
      } catch (e) {
        return String(e);
      }
    },

    deleteFile: async id => {
      try {
        await window.api.library.deleteFile({ id });
        set(state => {
          state.items = state.items.filter(item => item.id !== id);
          state.selectedIds = [];
          state.childrenCache = {};
        });
        await get().load();
        await get().loadStorageUsage();
        return null;
      } catch (e) {
        return String(e);
      }
    },

    deleteResources: async ids => {
      try {
        const result = await window.api.library.deleteResources({ ids });
        set(state => {
          state.selectedIds = [];
          state.childrenCache = {};
        });
        await get().load();
        await get().loadStorageUsage();
        return { error: null, succeededCount: result.deletedIds.length, failed: result.failed };
      } catch (e) {
        return { error: String(e), succeededCount: 0, failed: [] };
      }
    },

    moveResources: async (ids, newParentId) => {
      try {
        const result = await window.api.library.moveResources({ ids, newParentId });
        set(state => {
          state.selectedIds = [];
          state.childrenCache = {};
        });
        await get().load();
        return { error: null, succeededCount: result.moved.length, failed: result.failed };
      } catch (e) {
        return { error: String(e), succeededCount: 0, failed: [] };
      }
    },

    deleteFolderRecursive: async id => {
      try {
        await window.api.library.deleteFolderRecursive({ id });
        set(state => {
          state.childrenCache = {};
          state.selectedIds = [];
          if (state.view.parentId === id) {
            state.view = { parentId: null };
            state.path = [ROOT_PATH_ITEM];
          }
        });
        await get().load();
        await get().loadStorageUsage();
        return null;
      } catch (e) {
        return String(e);
      }
    },

    setStarred: async (id, starred) => {
      try {
        const updated = await window.api.library.setStarred({ id, starred });
        set(state => {
          state.items = state.items.map(item => (item.id === id ? updated : item));
        });
        return null;
      } catch (e) {
        return String(e);
      }
    },

    markOpened: async id => {
      try {
        const updated = await window.api.library.markOpened(id);
        set(state => {
          state.items = state.items.map(item => (item.id === id ? updated : item));
        });
      } catch (e) {
        console.warn('[library] markOpened failed:', e);
      }
    },

    loadStorageUsage: async () => {
      try {
        const usage = await window.api.library.getStorageUsage();
        set(state => {
          state.storageUsageBytes = usage.usedBytes;
        });
      } catch (e) {
        console.warn('[library] loadStorageUsage failed:', e);
      }
    },

    loadResourceState: async resourceId => {
      set(state => {
        state.stateLoading[resourceId] = true;
        state.stateErrors[resourceId] = null;
      });

      try {
        const value = await window.api.library.resourceState(resourceId);
        set(state => {
          state.resourceStates[resourceId] = value;
        });
      } catch (e) {
        set(state => {
          state.stateErrors[resourceId] = String(e);
        });
      } finally {
        set(state => {
          state.stateLoading[resourceId] = false;
        });
      }
    },

    loadResourceStates: async resourceIds => {
      const ids = [...new Set(resourceIds)];
      if (ids.length === 0) return;

      set(state => {
        for (const id of ids) {
          state.stateLoading[id] = true;
          state.stateErrors[id] = null;
        }
      });

      try {
        const values = await window.api.library.resourceStates({ resourceIds: ids });
        set(state => {
          for (const [resourceId, value] of Object.entries(values)) {
            state.resourceStates[resourceId] = value;
          }
        });
      } catch (e) {
        set(state => {
          for (const id of ids) state.stateErrors[id] = String(e);
        });
      } finally {
        set(state => {
          for (const id of ids) state.stateLoading[id] = false;
        });
      }
    },

    startOcr: async (resourceId, restart = false) => {
      const { taskId } = await window.api.library.ocrStart({ resourceId, restart });
      await get().loadResourceState(resourceId);
      return taskId;
    },

    chunkResource: async resourceId => {
      set(state => {
        state.stateLoading[resourceId] = true;
        state.chunkErrors[resourceId] = null;
      });

      try {
        const value = await window.api.library.chunkStart(resourceId);
        const current = get().resourceStates[resourceId];
        if (current) {
          set(state => {
            state.resourceStates[resourceId].chunk = value;
          });
        } else {
          await get().loadResourceState(resourceId);
        }
        return value;
      } catch (e) {
        set(state => {
          state.chunkErrors[resourceId] = String(e);
        });
        throw e;
      } finally {
        set(state => {
          state.stateLoading[resourceId] = false;
        });
      }
    },

    embedResource: async (resourceId, force = false) => {
      const { taskId } = await window.api.library.embeddingStart({ resourceId, force });
      await get().loadResourceState(resourceId);
      return taskId;
    },
  }))
);
