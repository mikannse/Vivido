/**
 * E04.1 — 启动数据库尝试生命周期（useStartupDatabase）。
 *
 * 覆盖：每次 attempt 只调一次 initDatabase；8 s 超时只针对 DB；成功 / 失败 / 超时清定时器；
 * 过期 attempt 的晚到结果被忽略；retry 开新 attempt，pending 中重复回调被挡；
 * 卸载清理；enabled=false（Web）不调 initDatabase。
 *
 * console.error 在 beforeEach 被 spy 抑制输出，但每个 test 都断言了期望的调用次数
 * （0 次或精确条数），因此意外的 console.error / React act 警告会让测试失败。
 */
import { StrictMode, act } from 'react';
import { create } from 'react-test-renderer';
import type { ReactTestRenderer } from 'react-test-renderer';
import { initDatabase } from '../src/services/database';
import {
  DB_INIT_FAILED_MESSAGE,
  DB_INIT_TIMEOUT_MESSAGE,
  DB_INIT_TIMEOUT_MS,
  useStartupDatabase,
  type DatabaseStartupState,
} from '../src/hooks/useStartupDatabase';

jest.mock('../src/services/database', () => ({ initDatabase: jest.fn() }));

const mockedInit = jest.mocked(initDatabase);

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
};

const createDeferred = <T,>(): Deferred<T> => {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const flush = async (): Promise<void> => {
  for (let i = 0; i < 8; i += 1) await Promise.resolve();
};

let latest: DatabaseStartupState | null = null;
let consoleErrorSpy: jest.SpyInstance;

const Probe: React.FC<{ enabled?: boolean }> = ({ enabled = true }) => {
  latest = useStartupDatabase(enabled);
  return null;
};

const mount = async (enabled = true): Promise<ReactTestRenderer> => {
  let renderer: ReactTestRenderer | null = null;
  await act(async () => {
    renderer = create(<Probe enabled={enabled} />);
  });
  if (!renderer) throw new Error('Probe was not rendered');
  return renderer;
};

const state = (): DatabaseStartupState => {
  if (!latest) throw new Error('Probe has not rendered yet');
  return latest;
};

const advance = async (ms: number): Promise<void> => {
  await act(async () => {
    jest.advanceTimersByTime(ms);
    await flush();
  });
};

beforeEach(() => {
  jest.useFakeTimers();
  latest = null;
  mockedInit.mockReset();
  mockedInit.mockResolvedValue(undefined);
  consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  consoleErrorSpy.mockRestore();
  jest.useRealTimers();
});

describe('useStartupDatabase — 尝试生命周期（E04-REQ-04 / 08 / 09 / 10）', () => {
  it('挂载即开始：initDatabase 只调一次，resolve 后 databaseReady=true；重渲染 / 就绪态 retry 不再调', async () => {
    const deferred = createDeferred<void>();
    mockedInit.mockReturnValueOnce(deferred.promise);

    const renderer = await mount();
    expect(mockedInit).toHaveBeenCalledTimes(1);
    expect(state().databaseReady).toBe(false);
    expect(state().startupError).toBeNull();

    await act(async () => {
      deferred.resolve();
      await flush();
    });

    expect(state().databaseReady).toBe(true);
    expect(state().startupError).toBeNull();
    expect(mockedInit).toHaveBeenCalledTimes(1);

    // 就绪态下 retryDatabase 是 no-op（不重复初始化）。
    await act(async () => {
      state().retryDatabase();
      await flush();
    });
    expect(mockedInit).toHaveBeenCalledTimes(1);

    await act(async () => {
      renderer.unmount();
    });
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });

  it('8000 ms 才超时（7999 ms 仍正常等待）：报超时错误；超时后旧 promise resolve 被忽略', async () => {
    const deferred = createDeferred<void>();
    mockedInit.mockReturnValueOnce(deferred.promise);

    await mount();
    expect(state().startupError).toBeNull();

    await advance(DB_INIT_TIMEOUT_MS - 1);
    expect(state().databaseReady).toBe(false);
    expect(state().startupError).toBeNull();

    await advance(1);
    expect(state().databaseReady).toBe(false);
    expect(state().startupError).toBe(DB_INIT_TIMEOUT_MESSAGE);
    expect(consoleErrorSpy).toHaveBeenCalledTimes(1);
    expect(consoleErrorSpy).toHaveBeenCalledWith(
      `Database initialization timed out after ${DB_INIT_TIMEOUT_MS}ms`,
    );
    expect(mockedInit).toHaveBeenCalledTimes(1);

    // 超时后旧 attempt 才 resolve：是过期结果，不能把 error 翻成 ready（也不再记日志）。
    await act(async () => {
      deferred.resolve();
      await flush();
    });
    expect(state().databaseReady).toBe(false);
    expect(state().startupError).toBe(DB_INIT_TIMEOUT_MESSAGE);
    expect(mockedInit).toHaveBeenCalledTimes(1);
    expect(consoleErrorSpy).toHaveBeenCalledTimes(1);
  });

  it('初始化 reject（未到 8s）：显示失败文案并清掉超时定时器；之后推进 8s 不再报超时', async () => {
    const deferred = createDeferred<void>();
    mockedInit.mockReturnValueOnce(deferred.promise);

    await mount();
    const failure = new Error('mock init failure');
    await act(async () => {
      deferred.reject(failure);
      await flush();
    });

    expect(state().databaseReady).toBe(false);
    expect(state().startupError).toBe(DB_INIT_FAILED_MESSAGE);
    expect(consoleErrorSpy).toHaveBeenCalledTimes(1);
    expect(consoleErrorSpy).toHaveBeenCalledWith('Failed to initialize database:', failure);

    consoleErrorSpy.mockClear();
    await advance(DB_INIT_TIMEOUT_MS);
    expect(state().startupError).toBe(DB_INIT_FAILED_MESSAGE);
    expect(consoleErrorSpy).not.toHaveBeenCalled();
    expect(mockedInit).toHaveBeenCalledTimes(1);
  });

  it('超时后 retry：开新 attempt（pending → ready）；旧 attempt 晚到 resolve/reject 都不影响新状态', async () => {
    const first = createDeferred<void>();
    const second = createDeferred<void>();
    mockedInit.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);

    await mount();
    await advance(DB_INIT_TIMEOUT_MS);
    expect(state().startupError).toBe(DB_INIT_TIMEOUT_MESSAGE);
    consoleErrorSpy.mockClear();

    await act(async () => {
      state().retryDatabase();
      await flush();
    });

    expect(mockedInit).toHaveBeenCalledTimes(2);
    expect(state().databaseReady).toBe(false);
    expect(state().startupError).toBeNull();

    // 旧 attempt 晚到 reject：不能把重试中的状态打成错误，也不重复记日志。
    await act(async () => {
      first.reject(new Error('stale failure'));
      await flush();
    });
    expect(state().startupError).toBeNull();
    expect(state().databaseReady).toBe(false);
    // 旧 attempt 的晚到 reject 不应再记日志（超时日志已在上方 clear 掉）。
    expect(consoleErrorSpy).not.toHaveBeenCalled();

    await act(async () => {
      second.resolve();
      await flush();
    });
    expect(state().databaseReady).toBe(true);
    expect(state().startupError).toBeNull();

    // 成功已清掉本次 attempt 的 8s 定时器。
    await advance(DB_INIT_TIMEOUT_MS);
    expect(state().databaseReady).toBe(true);
    expect(state().startupError).toBeNull();
    expect(mockedInit).toHaveBeenCalledTimes(2);
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });

  it('retry 守卫：失败后同 tick 连点两次只开一个 attempt；pending 期间再调 retry 也无效', async () => {
    const first = createDeferred<void>();
    const second = createDeferred<void>();
    mockedInit.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);

    await mount();
    await act(async () => {
      first.reject(new Error('boom'));
      await flush();
    });
    expect(state().startupError).toBe(DB_INIT_FAILED_MESSAGE);
    expect(consoleErrorSpy).toHaveBeenCalledTimes(1);

    await act(async () => {
      state().retryDatabase();
      state().retryDatabase();
      await flush();
    });
    expect(mockedInit).toHaveBeenCalledTimes(2);

    await act(async () => {
      state().retryDatabase();
      await flush();
    });
    expect(mockedInit).toHaveBeenCalledTimes(2);
    expect(state().startupError).toBeNull();
    expect(state().databaseReady).toBe(false);

    await act(async () => {
      second.resolve();
      await flush();
    });
    expect(state().databaseReady).toBe(true);
    // 重复 retry 被挡住，也不会多记任何日志。
    expect(consoleErrorSpy).toHaveBeenCalledTimes(1);
  });

  it('卸载清理：清掉 8s 定时器，之后定时器 / 旧 promise 回调都不会再改状态或报错', async () => {
    const deferred = createDeferred<void>();
    mockedInit.mockReturnValueOnce(deferred.promise);

    const renderer = await mount();
    await act(async () => {
      renderer.unmount();
    });

    await advance(DB_INIT_TIMEOUT_MS + 1000);
    expect(consoleErrorSpy).not.toHaveBeenCalled();

    await act(async () => {
      deferred.resolve();
      await flush();
    });
    // 卸载后旧回调被 runId / settled 检查丢弃，不抛错、不触发日志。
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });

  it('enabled=false（Web）：不调用 initDatabase，直接视为就绪；retry 为 no-op', async () => {
    await mount(false);

    expect(mockedInit).not.toHaveBeenCalled();
    expect(state().databaseReady).toBe(true);
    expect(state().startupError).toBeNull();

    await act(async () => {
      state().retryDatabase();
      await flush();
    });
    expect(mockedInit).not.toHaveBeenCalled();

    await advance(DB_INIT_TIMEOUT_MS);
    expect(state().startupError).toBeNull();
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });

  it('StrictMode 开发态重复执行 mount effect：同一 attempt 复用 init promise，initDatabase 仍只调一次', async () => {
    const deferred = createDeferred<void>();
    mockedInit.mockReturnValueOnce(deferred.promise);

    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(
        <StrictMode>
          <Probe />
        </StrictMode>,
      );
    });

    expect(mockedInit).toHaveBeenCalledTimes(1);
    expect(state().databaseReady).toBe(false);

    await act(async () => {
      deferred.resolve();
      await flush();
    });
    expect(state().databaseReady).toBe(true);
    expect(state().startupError).toBeNull();
    expect(mockedInit).toHaveBeenCalledTimes(1);

    await act(async () => {
      renderer.unmount();
    });
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });
});
