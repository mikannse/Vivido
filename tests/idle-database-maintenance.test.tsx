/**
 * E03.3 空闲维护的调度（E03-REQ-14 / no double-run）。
 *
 * 渲染真实的 useIdleDatabaseMaintenance：
 * - 只有 isReady 且完成一次渲染（effect 在 commit 后执行）才排期；
 * - 首选 RN 全局 requestIdleCallback（{ timeout: 2000 }）：回调还没来（未空闲）时维护不执行；
 * - 重渲染不重复排期；卸载用 cancelIdleCallback 取消；每次挂载最多执行一次；
 * - requestIdleCallback 不可用时退回 InteractionManager.runAfterInteractions。
 */
import { act } from 'react';
import { InteractionManager } from 'react-native';
import { create } from 'react-test-renderer';
import type { ReactTestRenderer } from 'react-test-renderer';
import {
  IDLE_MAINTENANCE_TIMEOUT_MS,
  useIdleDatabaseMaintenance,
} from '../src/hooks/useIdleDatabaseMaintenance';
import { runDatabaseMaintenance } from '../src/services/database';

jest.mock('../src/services/database', () => ({
  runDatabaseMaintenance: jest.fn(async () => undefined),
}));

const mockedRunMaintenance = jest.mocked(runDatabaseMaintenance);

type IdleHost = {
  requestIdleCallback?: (callback: () => void, options?: { timeout?: number }) => number;
  cancelIdleCallback?: (handle: number) => void;
};

const idleHost = globalThis as unknown as IdleHost;
// Jest / jest-expo 默认没有 requestIdleCallback；保存原值以便每个 test 后恢复。
const originalRequestIdleCallback = idleHost.requestIdleCallback;
const originalCancelIdleCallback = idleHost.cancelIdleCallback;

type IdleTask = {
  handle: number;
  callback: () => void;
  timeout: number | undefined;
  cancelled: boolean;
};

type InteractionTask = { callback: () => void; cancel: jest.Mock };

let idleTasks: IdleTask[] = [];
let interactionTasks: InteractionTask[] = [];
let nextHandle = 1;
let requestIdleCallbackMock: jest.Mock;
let cancelIdleCallbackMock: jest.Mock;
let runAfterInteractionsSpy: jest.SpyInstance;

beforeEach(() => {
  idleTasks = [];
  interactionTasks = [];
  nextHandle = 1;
  mockedRunMaintenance.mockClear();

  requestIdleCallbackMock = jest.fn((callback: () => void, options?: { timeout?: number }) => {
    const handle = nextHandle;
    nextHandle += 1;
    idleTasks.push({ handle, callback, timeout: options?.timeout, cancelled: false });
    return handle;
  });
  cancelIdleCallbackMock = jest.fn((handle: number) => {
    const task = idleTasks.find((item) => item.handle === handle);
    if (task) task.cancelled = true;
  });
  idleHost.requestIdleCallback = requestIdleCallbackMock;
  idleHost.cancelIdleCallback = cancelIdleCallbackMock;

  runAfterInteractionsSpy = jest
    .spyOn(InteractionManager, 'runAfterInteractions')
    .mockImplementation((task) => {
      const interactionTask: InteractionTask = {
        callback: task as unknown as () => void,
        cancel: jest.fn(),
      };
      interactionTasks.push(interactionTask);
      return {
        then: (onFulfilled?: () => unknown) => Promise.resolve().then(onFulfilled),
        done: jest.fn(),
        cancel: interactionTask.cancel,
      } as unknown as ReturnType<typeof InteractionManager.runAfterInteractions>;
    });
});

afterEach(() => {
  runAfterInteractionsSpy.mockRestore();
  if (originalRequestIdleCallback) {
    idleHost.requestIdleCallback = originalRequestIdleCallback;
  } else {
    delete idleHost.requestIdleCallback;
  }
  if (originalCancelIdleCallback) {
    idleHost.cancelIdleCallback = originalCancelIdleCallback;
  } else {
    delete idleHost.cancelIdleCallback;
  }
});

function IdleMaintenanceProbe({ isReady }: { isReady: boolean }) {
  useIdleDatabaseMaintenance(isReady);
  return null;
}

const renderProbe = async (isReady: boolean): Promise<ReactTestRenderer> => {
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = create(<IdleMaintenanceProbe isReady={isReady} />);
  });
  return renderer;
};

const unmount = async (renderer: ReactTestRenderer): Promise<void> => {
  await act(async () => {
    renderer.unmount();
  });
};

/** 模拟运行时判定「交互已空闲」：触发尚未取消的 requestIdleCallback 回调。 */
const fireIdle = async (): Promise<void> => {
  await act(async () => {
    for (const task of [...idleTasks]) {
      if (!task.cancelled) task.callback();
    }
    await Promise.resolve();
  });
};

/** 兜底路径：模拟 InteractionManager 排期的回调被触发。 */
const fireInteractionIdle = async (): Promise<void> => {
  await act(async () => {
    for (const task of [...interactionTasks]) task.callback();
    await Promise.resolve();
  });
};

describe('useIdleDatabaseMaintenance — 首选 requestIdleCallback（E03-REQ-14）', () => {
  it('未 ready 不排期；ready 渲染提交后才用 requestIdleCallback({ timeout: 2000 }) 排期；空闲回调触发前不执行维护', async () => {
    const renderer = await renderProbe(false);
    expect(requestIdleCallbackMock).not.toHaveBeenCalled();
    expect(runAfterInteractionsSpy).not.toHaveBeenCalled();
    expect(mockedRunMaintenance).not.toHaveBeenCalled();

    await act(async () => {
      renderer.update(<IdleMaintenanceProbe isReady={true} />);
    });

    // 渲染已提交 → 排了一次 requestIdleCallback；维护要等空闲回调，不同步阻塞。
    expect(requestIdleCallbackMock).toHaveBeenCalledTimes(1);
    expect(requestIdleCallbackMock.mock.calls[0][1]).toEqual({ timeout: 2000 });
    expect(IDLE_MAINTENANCE_TIMEOUT_MS).toBe(2000);
    expect(runAfterInteractionsSpy).not.toHaveBeenCalled();
    expect(idleTasks).toHaveLength(1);
    expect(typeof idleTasks[0].callback).toBe('function');
    expect(idleTasks[0].timeout).toBe(2000);
    expect(mockedRunMaintenance).not.toHaveBeenCalled();

    // 队列触发 = 判定空闲 → 才执行维护。
    await fireIdle();
    expect(mockedRunMaintenance).toHaveBeenCalledTimes(1);

    await unmount(renderer);
  });

  it('初始化失败后的重试：isReady 首次变 true 时排期一次，空闲时执行一次', async () => {
    const renderer = await renderProbe(false);
    // retryInit 会先 setIsReady(false)，失败后再试仍是 false：都不应排期。
    await act(async () => {
      renderer.update(<IdleMaintenanceProbe isReady={false} />);
    });
    expect(requestIdleCallbackMock).not.toHaveBeenCalled();

    await act(async () => {
      renderer.update(<IdleMaintenanceProbe isReady={true} />);
    });
    expect(requestIdleCallbackMock).toHaveBeenCalledTimes(1);

    await fireIdle();
    expect(mockedRunMaintenance).toHaveBeenCalledTimes(1);

    await unmount(renderer);
  });

  it('isReady 保持 true 的重复渲染不重复排期；执行过后再 ready 也不会再跑', async () => {
    const renderer = await renderProbe(true);
    expect(requestIdleCallbackMock).toHaveBeenCalledTimes(1);

    await fireIdle();
    expect(mockedRunMaintenance).toHaveBeenCalledTimes(1);

    // 多次重渲染（isReady 仍为 true）：不会再排期。
    await act(async () => {
      renderer.update(<IdleMaintenanceProbe isReady={true} />);
      renderer.update(<IdleMaintenanceProbe isReady={true} />);
    });
    expect(requestIdleCallbackMock).toHaveBeenCalledTimes(1);

    // 即使旧空闲回调被额外触发一次，也因已执行过而不再重复维护。
    await fireIdle();
    expect(mockedRunMaintenance).toHaveBeenCalledTimes(1);

    // isReady 抖回 false 再 true：本 mount 已执行过，不再排期 / 执行。
    await act(async () => {
      renderer.update(<IdleMaintenanceProbe isReady={false} />);
    });
    await act(async () => {
      renderer.update(<IdleMaintenanceProbe isReady={true} />);
    });
    expect(requestIdleCallbackMock).toHaveBeenCalledTimes(1);
    await fireIdle();
    expect(mockedRunMaintenance).toHaveBeenCalledTimes(1);

    await unmount(renderer);
  });

  it('卸载时 cancelIdleCallback 取消尚未触发的空闲任务；之后被调用的已取消回调不会执行维护', async () => {
    const renderer = await renderProbe(true);
    expect(requestIdleCallbackMock).toHaveBeenCalledTimes(1);
    expect(idleTasks).toHaveLength(1);
    const { handle, callback } = idleTasks[0];

    await unmount(renderer);
    expect(cancelIdleCallbackMock).toHaveBeenCalledTimes(1);
    expect(cancelIdleCallbackMock).toHaveBeenCalledWith(handle);

    // 模拟已取消的回调仍被调用：hook 的 cancelled 守卫应拦住。
    await act(async () => {
      callback();
      await Promise.resolve();
    });
    expect(mockedRunMaintenance).not.toHaveBeenCalled();
  });

  it('就绪后在空闲触发前被打断（isReady 回退），再次就绪仍能补上唯一一次维护', async () => {
    const renderer = await renderProbe(true);
    expect(requestIdleCallbackMock).toHaveBeenCalledTimes(1);
    const first = idleTasks[0];

    await act(async () => {
      renderer.update(<IdleMaintenanceProbe isReady={false} />);
    });
    expect(cancelIdleCallbackMock).toHaveBeenCalledWith(first.handle);
    // 已取消的第一次排期即使被调用也不会执行维护。
    await act(async () => {
      first.callback();
      await Promise.resolve();
    });
    expect(mockedRunMaintenance).not.toHaveBeenCalled();

    await act(async () => {
      renderer.update(<IdleMaintenanceProbe isReady={true} />);
    });
    expect(requestIdleCallbackMock).toHaveBeenCalledTimes(2);
    await fireIdle();
    expect(mockedRunMaintenance).toHaveBeenCalledTimes(1);

    await unmount(renderer);
  });
});

describe('useIdleDatabaseMaintenance — requestIdleCallback 不可用时回退 InteractionManager', () => {
  beforeEach(() => {
    delete idleHost.requestIdleCallback;
    delete idleHost.cancelIdleCallback;
  });

  it('回退到 InteractionManager.runAfterInteractions：排期一次，空闲回调触发后执行一次', async () => {
    const renderer = await renderProbe(true);
    expect(runAfterInteractionsSpy).toHaveBeenCalledTimes(1);
    expect(requestIdleCallbackMock).not.toHaveBeenCalled();
    expect(mockedRunMaintenance).not.toHaveBeenCalled();

    await fireInteractionIdle();
    expect(mockedRunMaintenance).toHaveBeenCalledTimes(1);

    await unmount(renderer);
  });

  it('回退路径下卸载会 cancel；之后已取消回调被调用也不执行维护', async () => {
    const renderer = await renderProbe(true);
    expect(interactionTasks).toHaveLength(1);

    await unmount(renderer);
    expect(interactionTasks[0].cancel).toHaveBeenCalledTimes(1);

    await act(async () => {
      interactionTasks[0].callback();
      await Promise.resolve();
    });
    expect(mockedRunMaintenance).not.toHaveBeenCalled();
  });
});
