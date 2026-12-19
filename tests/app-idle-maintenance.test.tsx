/**
 * E03.3 App 接线：App 在 initDatabase 成功、databaseReady 渲染提交后才挂上空闲维护；
 * 重试成功（首次 ready）同样只排期一次；首选全局 requestIdleCallback，空闲回调真正
 * 调用维护；空闲前卸载会 cancelIdleCallback 取消。
 *
 * 渲染真实 App（只 mock 屏幕 / 导航 / 字体等重依赖，保留真实 startup hook、空闲 hook
 * 与调度逻辑；E04 重排 App 后 `useIdleDatabaseMaintenance(databaseReady && !isWeb)`）。
 */
import { act, type ReactNode } from 'react';
import { InteractionManager } from 'react-native';
import { create } from 'react-test-renderer';
import type { ReactTestRenderer } from 'react-test-renderer';
import App from '../App';
import { initDatabase, runDatabaseMaintenance } from '../src/services/database';

jest.mock('expo-font', () => ({ useFonts: () => [true] }));
jest.mock('expo-status-bar', () => ({ StatusBar: () => null }));

jest.mock('react-native-safe-area-context', () => {
  const actualReact = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    SafeAreaProvider: ({ children }: { children?: ReactNode }) =>
      actualReact.createElement(View, null, children),
    SafeAreaView: (props: Record<string, unknown>) => actualReact.createElement(View, props),
  };
});

jest.mock('@react-navigation/native', () => {
  const actualReact = jest.requireActual<typeof import('react')>('react');
  return {
    NavigationContainer: ({ children }: { children?: ReactNode }) =>
      actualReact.createElement(actualReact.Fragment, null, children),
    useNavigation: () => ({ navigate: jest.fn(), goBack: jest.fn() }),
    useFocusEffect: () => undefined,
  };
});

jest.mock('@react-navigation/native-stack', () => {
  const actualReact = jest.requireActual<typeof import('react')>('react');
  const Navigator = ({ children }: { children?: ReactNode }) =>
    actualReact.createElement(actualReact.Fragment, null, children);
  const Screen = () => null;
  return { createNativeStackNavigator: () => ({ Navigator, Screen }) };
});

jest.mock('../src/screens/HomeScreen', () => ({ HomeScreen: () => null }));
jest.mock('../src/screens/EditorScreen', () => ({ EditorScreen: () => null }));
jest.mock('../src/screens/DetailScreen', () => ({ DetailScreen: () => null }));
jest.mock('../src/screens/SettingsScreen', () => ({ SettingsScreen: () => null }));
jest.mock('../src/screens/DiscoveryScreen', () => ({ DiscoveryScreen: () => null }));
jest.mock('../src/screens/SharePreviewScreen', () => ({ SharePreviewScreen: () => null }));

jest.mock('../src/services/database', () => ({
  initDatabase: jest.fn(async () => undefined),
  runDatabaseMaintenance: jest.fn(async () => undefined),
}));

const mockedInit = jest.mocked(initDatabase);
const mockedRunMaintenance = jest.mocked(runDatabaseMaintenance);

type IdleHost = {
  requestIdleCallback?: (callback: () => void, options?: { timeout?: number }) => number;
  cancelIdleCallback?: (handle: number) => void;
};

const idleHost = globalThis as unknown as IdleHost;
const originalRequestIdleCallback = idleHost.requestIdleCallback;
const originalCancelIdleCallback = idleHost.cancelIdleCallback;

type IdleTask = { handle: number; callback: () => void; cancelled: boolean };

let idleTasks: IdleTask[] = [];
let nextHandle = 1;
let requestIdleCallbackMock: jest.Mock;
let cancelIdleCallbackMock: jest.Mock;
let runAfterInteractionsSpy: jest.SpyInstance;

beforeEach(() => {
  idleTasks = [];
  nextHandle = 1;
  mockedInit.mockReset();
  mockedInit.mockResolvedValue(undefined);
  mockedRunMaintenance.mockClear();

  requestIdleCallbackMock = jest.fn((callback: () => void) => {
    const handle = nextHandle;
    nextHandle += 1;
    idleTasks.push({ handle, callback, cancelled: false });
    return handle;
  });
  cancelIdleCallbackMock = jest.fn((handle: number) => {
    const task = idleTasks.find((item) => item.handle === handle);
    if (task) task.cancelled = true;
  });
  idleHost.requestIdleCallback = requestIdleCallbackMock;
  idleHost.cancelIdleCallback = cancelIdleCallbackMock;

  // 记录兜底路径有没有被误用（首选路径存在时不应碰 InteractionManager）。
  runAfterInteractionsSpy = jest.spyOn(InteractionManager, 'runAfterInteractions');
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

const flushMicrotasks = async (): Promise<void> => {
  for (let i = 0; i < 8; i += 1) await Promise.resolve();
};

const fireIdle = async (): Promise<void> => {
  await act(async () => {
    for (const task of [...idleTasks]) {
      if (!task.cancelled) task.callback();
    }
    await flushMicrotasks();
  });
};

const unmount = async (renderer: ReactTestRenderer): Promise<void> => {
  await act(async () => {
    renderer.unmount();
  });
};

const mountApp = async (): Promise<ReactTestRenderer> => {
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = create(<App />);
  });
  await act(async () => {
    await flushMicrotasks();
  });
  return renderer;
};

describe('App — 空闲维护接线（E03-REQ-14）', () => {
  it('initDatabase 成功 → databaseReady 渲染提交 → requestIdleCallback 排期 → 空闲回调执行维护一次', async () => {
    const renderer = await mountApp();

    expect(mockedInit).toHaveBeenCalledTimes(1);
    // 数据库就绪 + 渲染完成后才排期；队列未触发（未空闲）时维护尚未执行。
    expect(requestIdleCallbackMock).toHaveBeenCalledTimes(1);
    expect(requestIdleCallbackMock.mock.calls[0][1]).toEqual({ timeout: 2000 });
    expect(runAfterInteractionsSpy).not.toHaveBeenCalled();
    expect(mockedRunMaintenance).not.toHaveBeenCalled();

    await fireIdle();
    expect(mockedRunMaintenance).toHaveBeenCalledTimes(1);

    // 再冲刷一次，不会重复执行。
    await fireIdle();
    expect(mockedRunMaintenance).toHaveBeenCalledTimes(1);

    await unmount(renderer);
  });

  it('初始化失败不排期；点「重新尝试」成功后才排期一次，空闲执行一次', async () => {
    mockedInit.mockRejectedValueOnce(new Error('mock db init failure'));
    const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    const renderer = await mountApp();

    expect(mockedInit).toHaveBeenCalledTimes(1);
    expect(requestIdleCallbackMock).not.toHaveBeenCalled();
    expect(mockedRunMaintenance).not.toHaveBeenCalled();

    // 错误界面上的「重新尝试」按钮（App 保留 retryInit 名字）。
    const retry = renderer.root.find(
      (node) => typeof node.props.onPress === 'function' && node.props.onPress.name === 'retryInit',
    );
    await act(async () => {
      retry.props.onPress();
      await flushMicrotasks();
    });

    expect(mockedInit).toHaveBeenCalledTimes(2);
    expect(requestIdleCallbackMock).toHaveBeenCalledTimes(1);
    expect(mockedRunMaintenance).not.toHaveBeenCalled();

    await fireIdle();
    expect(mockedRunMaintenance).toHaveBeenCalledTimes(1);

    await unmount(renderer);
    consoleErrorSpy.mockRestore();
  });

  it('空闲前卸载 App：cancelIdleCallback 取消排期，已取消回调不执行维护', async () => {
    const renderer = await mountApp();
    expect(requestIdleCallbackMock).toHaveBeenCalledTimes(1);
    expect(idleTasks).toHaveLength(1);
    const { handle, callback } = idleTasks[0];

    await unmount(renderer);
    expect(cancelIdleCallbackMock).toHaveBeenCalledTimes(1);
    expect(cancelIdleCallbackMock).toHaveBeenCalledWith(handle);

    // 即使已取消的回调仍被调用，也不执行维护。
    await act(async () => {
      callback();
      await flushMicrotasks();
    });
    expect(mockedRunMaintenance).not.toHaveBeenCalled();
  });
});
