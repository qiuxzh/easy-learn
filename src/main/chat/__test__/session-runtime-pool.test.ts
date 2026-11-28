import { describe, expect, it, vi } from 'vitest';
import type { SessionRuntime } from '@main/agent/common-agent/session-runtime';
import { SessionRuntimePool } from '../session-runtime-pool';

/** 可控状态与时间的假 runtime；池只消费 isIdle / isStreaming / dispose。 */
function fakeRuntime(initial: { idle?: boolean; streaming?: boolean } = {}): SessionRuntime {
  let idle = initial.idle ?? true;
  let streaming = initial.streaming ?? false;
  return {
    get isIdle() {
      return idle;
    },
    get isStreaming() {
      return streaming;
    },
    dispose: vi.fn(async () => {
      idle = true;
      streaming = false;
    }),
  } as unknown as SessionRuntime;
}

function setup(
  options: {
    idleTtlMs?: number;
    maxRuntimes?: number;
    runtime?: { idle?: boolean; streaming?: boolean };
  } = {}
) {
  let now = 0;
  const created: SessionRuntime[] = [];
  const disposed: string[] = [];
  const pool = new SessionRuntimePool({
    createRuntime: _branchId => {
      const runtime = fakeRuntime(options.runtime);
      created.push(runtime);
      return runtime;
    },
    onDispose: branchId => disposed.push(branchId),
    idleTtlMs: options.idleTtlMs ?? 1000,
    maxRuntimes: options.maxRuntimes ?? 10,
    sweepIntervalMs: 0,
    now: () => now,
  });
  return {
    pool,
    created,
    disposed,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

describe('SessionRuntimePool', () => {
  it('同一分支复用运行时，release 后仍可再次获取', async () => {
    const { pool, created } = setup();

    const first = await pool.acquire('b1');
    first.release();
    const second = await pool.acquire('b1');

    expect(created).toHaveLength(1);
    expect(second.runtime).toBe(first.runtime);
    second.release();
  });

  it('空闲超过 TTL 的运行时被回收，再次 acquire 会重建', async () => {
    const { pool, created, disposed, advance } = setup({ idleTtlMs: 1000 });

    const first = await pool.acquire('b1');
    first.release();
    advance(1000);
    await pool.sweep();

    expect(pool.size).toBe(0);
    expect(disposed).toEqual(['b1']);

    const second = await pool.acquire('b1');
    expect(created).toHaveLength(2);
    expect(second.runtime).not.toBe(first.runtime);
    second.release();
  });

  it('运行中的运行时即使超过 TTL 也不回收', async () => {
    const { pool, advance } = setup({
      idleTtlMs: 1000,
      runtime: { idle: false, streaming: true },
    });

    const lease = await pool.acquire('b1');
    lease.release();
    advance(10_000);
    await pool.sweep();

    expect(pool.size).toBe(1);
  });

  it('未 release 的租约阻止 TTL 回收', async () => {
    const { pool, advance } = setup({ idleTtlMs: 1000 });
    const lease = await pool.acquire('b1');

    advance(10_000);
    await pool.sweep();
    expect(pool.size).toBe(1);

    lease.release();
    advance(1000);
    await pool.sweep();
    expect(pool.size).toBe(0);
  });

  it('超过 maxRuntimes 时按 LRU 回收 idle 运行时', async () => {
    const { pool, disposed, advance } = setup({ maxRuntimes: 2 });

    const a = await pool.acquire('a');
    a.release();
    advance(10);
    const b = await pool.acquire('b');
    b.release();
    advance(10);
    const c = await pool.acquire('c');
    c.release();

    await pool.sweep();

    expect(pool.size).toBe(2);
    expect(disposed).toEqual(['a']);
  });

  it('disposeBranch 与 disposeAll 会调用 runtime.dispose', async () => {
    const { pool, disposed } = setup();
    const a = await pool.acquire('a');
    a.release();
    const b = await pool.acquire('b');
    b.release();

    await pool.disposeBranch('a');
    expect(disposed).toContain('a');
    expect(pool.get('a')).toBeUndefined();

    await pool.disposeAll();
    expect(disposed).toEqual(['a', 'b']);
    expect(pool.size).toBe(0);
  });
});
