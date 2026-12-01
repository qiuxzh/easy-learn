import type { SessionRuntime } from '@main/agent/common-agent/session-runtime';
import type { RunStatus } from '@shared/types/chat/summary';

/** 一次 acquire 持有的租约；release 幂等，避免异常路径重复减 pin。 */
export interface RuntimeLease {
  runtime: SessionRuntime;
  release(): void;
}

/** 创建运行时池所需的依赖与策略。 */
export interface SessionRuntimePoolOptions {
  /** 按分支 id 创建运行时；只在 acquire 且池内没有实例时调用。 */
  createRuntime(branchId: string): SessionRuntime;
  /** 运行时被回收后调用，用于清理外部缓存。 */
  onDispose?: (branchId: string) => void;
  /** 空闲多久后回收，默认 10 分钟。 */
  idleTtlMs?: number;
  /** 池内最多保留多少 runtime，默认 8。 */
  maxRuntimes?: number;
  /** 后台清理间隔；传 0 可关闭自动清理，测试用 sweep 手动触发。 */
  sweepIntervalMs?: number;
  /** 取当前时间，测试可注入。 */
  now?: () => number;
}

interface RuntimeEntry {
  runtime: SessionRuntime;
  lastUsedAt: number;
  /** 正在使用/启动/运行中的租约数量；大于 0 时不可回收。 */
  pins: number;
  /** 正在异步销毁；并发 acquire 需要等它完成。 */
  disposing?: Promise<void>;
}

/**
 * 运行时池：按 branchId 管理 SessionRuntime 的创建、复用与回收。
 *
 * 运行中的 runtime 永远不会被回收；idle 的 runtime 在 TTL 到期或超过容量上限时按 LRU 清理。
 */
export class SessionRuntimePool {
  private readonly entries = new Map<string, RuntimeEntry>();
  private readonly createRuntime: (branchId: string) => SessionRuntime;
  private readonly onDispose?: (branchId: string) => void;
  private readonly idleTtlMs: number;
  private readonly maxRuntimes: number;
  private readonly now: () => number;
  private readonly timer: ReturnType<typeof setInterval> | undefined;
  private sweeping = false;

  constructor(options: SessionRuntimePoolOptions) {
    this.createRuntime = options.createRuntime;
    this.onDispose = options.onDispose;
    this.idleTtlMs = options.idleTtlMs ?? 10 * 60 * 1000;
    this.maxRuntimes = options.maxRuntimes ?? 8;
    this.now = options.now ?? (() => Date.now());

    const interval = options.sweepIntervalMs ?? 30_000;
    if (interval > 0) {
      this.timer = setInterval(() => {
        void this.sweep();
      }, interval);
      // 清理 timer 不应阻止进程退出。
      this.timer.unref?.();
    }
  }

  /** 当前池内 runtime 数量，供状态诊断与测试。 */
  get size(): number {
    return this.entries.size;
  }

  /** 创建或复用运行时，并自动 pin 住。 */
  async acquire(branchId: string): Promise<RuntimeLease> {
    const existing = this.entries.get(branchId);
    if (existing) {
      if (existing.disposing) {
        await existing.disposing;
        return this.acquire(branchId);
      }
      return this.lease(existing);
    }

    const runtime = this.createRuntime(branchId);
    const entry: RuntimeEntry = {
      runtime,
      lastUsedAt: this.now(),
      pins: 0,
    };
    this.entries.set(branchId, entry);
    return this.lease(entry);
  }

  /** 只查询，不创建 runtime。 */
  get(branchId: string): SessionRuntime | undefined {
    return this.entries.get(branchId)?.runtime;
  }

  /** 分支运行状态。 */
  status(branchId: string): RunStatus {
    const runtime = this.get(branchId);
    if (!runtime) return 'idle';
    return runtime.isStreaming ? 'running' : 'idle';
  }

  /** 收到事件时刷新最近使用时间。 */
  touch(branchId: string): void {
    const entry = this.entries.get(branchId);
    if (entry) entry.lastUsedAt = this.now();
  }

  /** 显式销毁某个分支的 runtime；删除分支时调用。 */
  async disposeBranch(branchId: string): Promise<void> {
    const entry = this.entries.get(branchId);
    if (!entry) return;

    // 保证幂等
    if (entry.disposing) {
      await entry.disposing;
      return;
    }

    this.entries.delete(branchId);
    const disposing = entry.runtime.dispose().finally(() => {
      this.onDispose?.(branchId);
    });
    entry.disposing = disposing;
    await disposing;
  }

  /** 应用退出时销毁全部 runtime。 */
  async disposeAll(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    const entries = [...this.entries.entries()];
    this.entries.clear();
    await Promise.all(
      entries.map(async ([branchId, entry]) => {
        if (entry.disposing) {
          await entry.disposing;
          return;
        }
        await entry.runtime.dispose();
        this.onDispose?.(branchId);
      })
    );
  }

  /**
   * 执行一次空闲回收。
   * 自动 timer 会调用它；测试也可以直接调用，便于注入 now 后断言。
   */
  async sweep(): Promise<void> {
    if (this.sweeping) return;
    this.sweeping = true;
    try {
      const now = this.now();

      // 第一遍按空闲时长省内存：超时的一律回收，与池大小无关。
      for (const [branchId, entry] of this.entries) {
        if (this.canEvict(entry) && now - entry.lastUsedAt >= this.idleTtlMs) {
          await this.evict(branchId, entry);
        }
      }

      if (this.entries.size <= this.maxRuntimes) return;

      // 第二遍为守容量上限：只放宽「多久没用」，canEvict 的 pin / isIdle 仍不可越过。
      const candidates = [...this.entries.entries()]
        .filter(([, entry]) => this.canEvict(entry))
        .sort((a, b) => a[1].lastUsedAt - b[1].lastUsedAt);

      for (const [branchId, entry] of candidates) {
        if (this.entries.size <= this.maxRuntimes) break;
        await this.evict(branchId, entry);
      }
    } finally {
      this.sweeping = false;
    }
  }

  /**
   * 把一个已存在的 RuntimeEntry 交给调用方独占一段时间
   * @param entry
   * @private
   */
  private lease(entry: RuntimeEntry): RuntimeLease {
    entry.pins += 1;
    entry.lastUsedAt = this.now();

    let released = false;
    return {
      runtime: entry.runtime,
      release: () => {
        if (released) return;
        released = true;
        entry.pins -= 1;
        entry.lastUsedAt = this.now();
      },
    };
  }

  private canEvict(entry: RuntimeEntry): boolean {
    return entry.pins === 0 && entry.runtime.isIdle && !entry.disposing;
  }

  private async evict(branchId: string, entry: RuntimeEntry): Promise<void> {
    if (!this.canEvict(entry)) return;

    this.entries.delete(branchId);
    const disposing = entry.runtime.dispose().finally(() => {
      this.onDispose?.(branchId);
    });
    entry.disposing = disposing;
    await disposing;
  }
}
