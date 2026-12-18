import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import type {
  ProcessingAttemptAction,
  ProcessingCapabilities,
  ProcessingStatusChangedEvent,
  ResourceProcessingStatusView,
} from '@shared/types/processing-status';
import type { ResourceChunkStateDTO } from '@shared/types/library';
import type { TaskOpResult } from '@shared/types/task';

interface ProcessingStatusState {
  /** 按资源 id 缓存的综合状态。 */
  statuses: Record<string, ResourceProcessingStatusView>;
  loading: Record<string, boolean>;
  errors: Record<string, string | null>;
  /** 页面级处理能力；未加载前先按可用处理，避免无谓禁用。 */
  capabilities: ProcessingCapabilities;

  /** 批量获取状态；返回列表用于当前目录或指定资源。 */
  load: (resourceIds: readonly string[]) => Promise<void>;
  /** 全资料库状态列表（处理状态页）。 */
  loadAll: () => Promise<void>;
  loadingAll: boolean;
  listError: string | null;
  /** 是否已经成功拉过全资料库列表；导入新资料时用它决定是否补拉未知资源。 */
  globalLoaded: boolean;
  /** 获取单份资料的最新状态；资料不存在时移除缓存。 */
  loadOne: (resourceId: string) => Promise<void>;
  /** 处理状态中心的变更通知：只重新获取已加载过的资源。 */
  applyEvent: (event: ProcessingStatusChangedEvent) => void;
  /** 重新读取 OCR / 向量模型可用性。 */
  loadCapabilities: () => Promise<void>;

  /** 通过状态中心开始 OCR 或重新识别。 */
  startOcr: (resourceId: string, restart?: boolean) => Promise<void>;
  /** 通过状态中心开始向量化。 */
  startEmbedding: (resourceId: string, force?: boolean) => Promise<void>;
  /** 通过状态中心同步重切分片。 */
  chunk: (resourceId: string) => Promise<ResourceChunkStateDTO>;
  /** 通过状态中心对当前阶段尝试执行 task 操作。 */
  actAttempt: (
    resourceId: string,
    stage: 'ocr' | 'embedding',
    action: ProcessingAttemptAction
  ) => Promise<TaskOpResult>;
}

/** 状态中心返回的 revision 只前进不后退，避免旧请求覆盖新状态。 */
function isNewer(
  view: ResourceProcessingStatusView,
  current: ResourceProcessingStatusView | undefined
): boolean {
  return current === undefined || view.revision >= current.revision;
}

/** 资料处理状态缓存：只通过状态中心读取。 */
export const useProcessingStatusStore = create<ProcessingStatusState>()(
  immer((set, get) => ({
    statuses: {},
    loading: {},
    errors: {},
    loadingAll: false,
    listError: null,
    globalLoaded: false,
    capabilities: { ocrAvailable: true, embeddingAvailable: true },

    load: async resourceIds => {
      const ids = [...new Set(resourceIds)];
      if (ids.length === 0) return;

      set(state => {
        for (const id of ids) {
          state.loading[id] = true;
          state.errors[id] = null;
        }
      });

      try {
        const views = await window.api.library.processingStatus.list(ids);
        const byId = new Map(views.map(view => [view.resourceId, view]));
        set(state => {
          for (const view of views) {
            if (isNewer(view, state.statuses[view.resourceId])) {
              state.statuses[view.resourceId] = view;
            }
          }
          for (const id of ids) {
            if (!byId.has(id) && state.statuses[id]) delete state.statuses[id];
            state.loading[id] = false;
          }
        });
      } catch (e) {
        set(state => {
          for (const id of ids) {
            state.errors[id] = String(e);
            state.loading[id] = false;
          }
        });
      }
    },

    loadAll: async () => {
      set(state => {
        state.loadingAll = true;
        state.listError = null;
      });

      try {
        const views = await window.api.library.processingStatus.list();
        const present = new Set(views.map(view => view.resourceId));
        set(state => {
          for (const id of Object.keys(state.statuses)) {
            if (!present.has(id)) delete state.statuses[id];
          }
          for (const view of views) {
            if (isNewer(view, state.statuses[view.resourceId])) {
              state.statuses[view.resourceId] = view;
            }
          }
          state.loadingAll = false;
          state.globalLoaded = true;
        });
      } catch (e) {
        set(state => {
          state.loadingAll = false;
          state.listError = String(e);
        });
      }
    },

    loadOne: async resourceId => {
      set(state => {
        state.loading[resourceId] = true;
        state.errors[resourceId] = null;
      });

      try {
        const view = await window.api.library.processingStatus.get(resourceId);
        set(state => {
          if (!view) {
            delete state.statuses[resourceId];
            return;
          }
          if (isNewer(view, state.statuses[resourceId])) {
            state.statuses[resourceId] = view;
          }
        });
      } catch (e) {
        set(state => {
          state.errors[resourceId] = String(e);
        });
      } finally {
        set(state => {
          state.loading[resourceId] = false;
        });
      }
    },

    applyEvent: event => {
      const { statuses, globalLoaded } = get();
      const ids = event.resourceIds.filter(id => statuses[id] !== undefined || globalLoaded);
      if (ids.length > 0) void get().load(ids);
    },

    loadCapabilities: async () => {
      try {
        const capabilities = await window.api.library.processingStatus.capabilities();
        set(state => {
          state.capabilities = capabilities;
        });
      } catch (error) {
        console.warn('[processing-status] loadCapabilities failed:', error);
      }
    },

    startOcr: async (resourceId, restart = false) => {
      await window.api.library.processingStatus.startOcr(resourceId, restart);
      await get().loadOne(resourceId);
    },

    startEmbedding: async (resourceId, force = false) => {
      await window.api.library.processingStatus.startEmbedding(resourceId, force);
      await get().loadOne(resourceId);
    },

    chunk: async resourceId => {
      const state = await window.api.library.processingStatus.chunk(resourceId);
      await get().loadOne(resourceId);
      return state;
    },

    actAttempt: async (resourceId, stage, action) => {
      const result = await window.api.library.processingStatus.act({
        resourceId,
        stage,
        action,
      });
      await get().loadOne(resourceId);
      return result;
    },
  }))
);

let initialized = false;

/**
 * 常驻订阅状态变更；收到通知后只刷新已经加载过的状态。
 *
 * 订阅与 task 无关，进入应用就挂上，避免切换页面后丢掉后台任务的完成通知。
 */
export function ensureProcessingStatusStreamInitialized(): void {
  if (initialized) return;
  initialized = true;

  window.api.library.processingStatus.onChanged(event => {
    useProcessingStatusStore.getState().applyEvent(event);
  });
}
