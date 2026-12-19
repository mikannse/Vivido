/**
 * E01.1 编辑器草稿保存集成测试。
 *
 * 渲染真实 EditorScreen（真实 useDraftAutosave 与 StyledDialog），mock 数据库/
 * 存储/导航与重型原生子组件；覆盖 E01-REQ-01..14、INV-2 与三处兜底落盘。
 */
import { act } from 'react';
import { AppState, Keyboard } from 'react-native';
import { create } from 'react-test-renderer';
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer';
import { EditorScreen } from '../src/screens/EditorScreen';
import {
  createDiary,
  deleteDraft,
  getDiaryById,
  getDraft,
  saveDraft,
  updateDiary,
} from '../src/services/database';
import { deleteDiaryMedia, saveMedia } from '../src/services/storage';
import type { Draft } from '../src/services/database';
import type { DiaryEntry } from '../src/types';

const mockNavigation = {
  addListener: jest.fn(),
  dispatch: jest.fn(),
  goBack: jest.fn(),
  navigate: jest.fn(),
};
let mockRouteParams: { diaryId?: string } = {};
const beforeRemoveListeners: ((event: LeaveEvent) => void)[] = [];

interface LeaveEvent {
  preventDefault: jest.Mock;
  data: { action: { type: string } };
}

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => mockNavigation,
  useRoute: () => ({ params: mockRouteParams }),
}));

jest.mock('react-native-safe-area-context', () => {
  const actualReact = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    SafeAreaView: (props: Record<string, unknown>) => actualReact.createElement(View, props),
  };
});

jest.mock('../src/components/DatePickerModal', () => ({ DatePickerModal: () => null }));
jest.mock('../src/components/MediaPicker', () => ({ MediaPicker: () => null }));
jest.mock('../src/components/TagEditor', () => ({ TagEditor: () => null }));
jest.mock('../src/components/AudioRecorder', () => ({ AudioRecorder: () => null }));
jest.mock('expo-image-picker', () => ({
  requestMediaLibraryPermissionsAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn(),
}));
jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));
// E05.2：EditorScreen 静态引入 VideoPoster（选片海报补全宿主），而 jest-expo
// 没有为 expo-video 的 VideoPlayer 类提供可用 mock（import 即抛）；本套件不选视频，
// 只需让模块可加载，不会触发任何生成。
jest.mock('expo-video', () => ({
  useVideoPlayer: jest.fn(() => ({
    generateThumbnailsAsync: jest.fn(async () => []),
    release: jest.fn(),
  })),
}));

jest.mock('../src/services/storage', () => ({
  saveMedia: jest.fn(),
  deleteMedia: jest.fn(),
  deleteDiaryMedia: jest.fn(),
  MEDIA_DIR_PATH: 'file:///media/',
}));

jest.mock('../src/services/database', () => ({
  getDiaryById: jest.fn(),
  createDiary: jest.fn(),
  updateDiary: jest.fn(),
  saveDraft: jest.fn(),
  getDraft: jest.fn(),
  deleteDraft: jest.fn(),
}));

const mockedGetDiaryById = jest.mocked(getDiaryById);
const mockedCreateDiary = jest.mocked(createDiary);
const mockedUpdateDiary = jest.mocked(updateDiary);
const mockedSaveDraft = jest.mocked(saveDraft);
const mockedGetDraft = jest.mocked(getDraft);
const mockedDeleteDraft = jest.mocked(deleteDraft);
const mockedSaveMedia = jest.mocked(saveMedia);
const mockedDeleteDiaryMedia = jest.mocked(deleteDiaryMedia);

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T | PromiseLike<T>) => void;
  reject: (reason?: unknown) => void;
}

const createDeferred = <T,>(): Deferred<T> => {
  let resolve!: Deferred<T>['resolve'];
  let reject!: Deferred<T>['reject'];
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const dbState: { diary: DiaryEntry | null; draft: Draft | null } = {
  diary: null,
  draft: null,
};

const appStateListeners: ((state: string) => void)[] = [];
const keyboardListeners: Record<string, ((event?: unknown) => void)[]> = {};
const consoleErrors: string[] = [];

let appStateSpy: jest.SpiedFunction<typeof AppState.addEventListener>;
let keyboardSpy: jest.SpiedFunction<typeof Keyboard.addListener>;
let consoleErrorSpy: jest.SpiedFunction<typeof console.error>;
let renderer: ReactTestRenderer | null = null;

const flushTicks = async (turns = 12): Promise<void> => {
  for (let i = 0; i < turns; i += 1) {
    await Promise.resolve();
  }
};

const advance = async (ms: number): Promise<void> => {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
    await flushTicks(12);
  });
};

const renderEditor = async (params: { diaryId?: string } = {}): Promise<ReactTestRenderer> => {
  mockRouteParams = params;
  const holder: { current: ReactTestRenderer | null } = { current: null };
  await act(async () => {
    holder.current = create(<EditorScreen />);
    await flushTicks(24);
  });
  if (!holder.current) throw new Error('EditorScreen was not rendered');
  renderer = holder.current;
  return holder.current;
};

const unmountEditor = async (): Promise<void> => {
  if (!renderer) return;
  const current = renderer;
  renderer = null;
  await act(async () => {
    current.unmount();
    await flushTicks(12);
  });
};

const root = (): ReactTestInstance => {
  if (!renderer) throw new Error('editor is not mounted');
  return renderer.root;
};

const nodesWithTestId = (testID: string): ReactTestInstance[] =>
  root().findAll((node) => node.props?.testID === testID);

const hasTestId = (testID: string): boolean => nodesWithTestId(testID).length > 0;

const pressable = (testID: string): ReactTestInstance => {
  const matches = root().findAll(
    (node) => node.props?.testID === testID && typeof node.props?.onPress === 'function',
  );
  const composite = matches.find((node) => typeof node.type !== 'string');
  if (!composite) throw new Error(`No pressable node with testID "${testID}"`);
  return composite;
};

const press = async (testID: string): Promise<void> => {
  const node = pressable(testID);
  await act(async () => {
    node.props.onPress();
    await flushTicks(20);
  });
};

const changeText = async (testID: string, value: string): Promise<void> => {
  const matches = root().findAll(
    (node) => node.props?.testID === testID && typeof node.props?.onChangeText === 'function',
  );
  const node = matches.find((item) => typeof item.type !== 'string') ?? matches[0];
  if (!node) throw new Error(`No text input with testID "${testID}"`);
  await act(async () => {
    node.props.onChangeText(value);
    await flushTicks(12);
  });
};

const inputValue = (testID: string): string => {
  const node = root().find(
    (item) => item.props?.testID === testID && typeof item.props?.value === 'string',
  );
  return node.props.value as string;
};

const inputEditable = (testID: string): unknown => {
  const nodes = root().findAll(
    (node) => node.props?.testID === testID && node.props?.editable !== undefined,
  );
  return nodes[0]?.props.editable;
};

const editorBodyPointerEvents = (): unknown => {
  const nodes = root().findAll(
    (node) => node.props?.testID === 'editor-body' && node.props?.pointerEvents !== undefined,
  );
  return nodes[0]?.props.pointerEvents;
};

const statusText = (): string => {
  const nodes = root().findAll(
    (node) => node.props?.testID === 'draft-status' && typeof node.props?.children === 'string',
  );
  return (nodes[0]?.props.children as string | undefined) ?? '';
};

const treeText = (): string => JSON.stringify(renderer?.toJSON() ?? null);

const triggerAppState = async (state: string): Promise<void> => {
  await act(async () => {
    for (const listener of [...appStateListeners]) listener(state);
    await flushTicks(12);
  });
};

const triggerKeyboard = async (event: string): Promise<void> => {
  await act(async () => {
    for (const listener of [...(keyboardListeners[event] ?? [])]) listener();
    await flushTicks(12);
  });
};

const requestLeave = async (
  action: { type: string } = { type: 'GO_BACK' },
): Promise<LeaveEvent> => {
  const event: LeaveEvent = { preventDefault: jest.fn(), data: { action } };
  await act(async () => {
    for (const listener of [...beforeRemoveListeners]) listener(event);
    await flushTicks(16);
  });
  return event;
};

const makeDiary = (overrides: Partial<DiaryEntry> = {}): DiaryEntry => ({
  id: 'diary-1',
  title: '旧日记标题',
  content: '旧日记正文',
  media: [],
  tags: [],
  createdAt: new Date(2026, 0, 1, 10, 0).getTime(),
  updatedAt: new Date(2026, 0, 1, 10, 0).getTime(),
  ...overrides,
});

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date(2026, 0, 2, 9, 5, 0));
  jest.clearAllMocks();

  dbState.diary = null;
  dbState.draft = null;
  mockRouteParams = {};
  beforeRemoveListeners.length = 0;
  appStateListeners.length = 0;
  for (const key of Object.keys(keyboardListeners)) delete keyboardListeners[key];
  consoleErrors.length = 0;
  renderer = null;

  mockNavigation.addListener.mockImplementation(
    (event: string, handler: (event: LeaveEvent) => void) => {
      if (event === 'beforeRemove') beforeRemoveListeners.push(handler);
      return () => {
        const index = beforeRemoveListeners.indexOf(handler);
        if (index >= 0) beforeRemoveListeners.splice(index, 1);
      };
    },
  );

  mockedGetDraft.mockImplementation(async () => dbState.draft);
  mockedSaveDraft.mockImplementation(async (draft) => {
    dbState.draft = draft;
  });
  mockedDeleteDraft.mockImplementation(async () => {
    dbState.draft = null;
  });
  mockedGetDiaryById.mockImplementation(async () => dbState.diary);
  mockedCreateDiary.mockResolvedValue(undefined);
  mockedUpdateDiary.mockResolvedValue(undefined);
  mockedSaveMedia.mockImplementation(async (_uri, fileName) => `file:///media/${fileName}`);
  mockedDeleteDiaryMedia.mockResolvedValue(undefined);

  appStateSpy = jest.spyOn(AppState, 'addEventListener').mockImplementation(((
    _type: string,
    handler: (state: string) => void,
  ) => {
    appStateListeners.push(handler);
    return {
      remove: jest.fn(() => {
        const index = appStateListeners.indexOf(handler);
        if (index >= 0) appStateListeners.splice(index, 1);
      }),
    };
  }) as unknown as typeof AppState.addEventListener);

  keyboardSpy = jest.spyOn(Keyboard, 'addListener').mockImplementation(((
    event: string,
    handler: (event?: unknown) => void,
  ) => {
    const list = (keyboardListeners[event] ||= []);
    list.push(handler);
    return {
      remove: jest.fn(() => {
        const index = list.indexOf(handler);
        if (index >= 0) list.splice(index, 1);
      }),
    };
  }) as unknown as typeof Keyboard.addListener);

  consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
    consoleErrors.push(args.map((arg) => String(arg)).join(' '));
  });
});

afterEach(async () => {
  await unmountEditor();
  appStateSpy.mockRestore();
  keyboardSpy.mockRestore();
  consoleErrorSpy.mockRestore();
  jest.useRealTimers();

  const actWarnings = consoleErrors.filter((message) => message.includes('not wrapped in act'));
  // 测试代码自身的 act 包裹问题必须暴露出来，不能静默吞掉。
  expect(actWarnings).toEqual([]);
});

describe('EditorScreen 草稿状态与 2 秒防抖', () => {
  it('新日记输入：正在写… → 1999ms 不写 → 2000ms 保存中… → 草稿已存 HH:mm（时间=updatedAt）', async () => {
    await renderEditor();
    expect(statusText()).toBe('');

    await changeText('editor-content-input', '第一句');
    expect(statusText()).toBe('正在写…');

    const pending = createDeferred<void>();
    mockedSaveDraft.mockImplementationOnce(async (draft) => {
      dbState.draft = draft;
      await pending.promise;
    });

    await advance(1999);
    expect(mockedSaveDraft).not.toHaveBeenCalled();

    await advance(1);
    expect(mockedSaveDraft).toHaveBeenCalledTimes(1);
    expect(statusText()).toBe('保存中…');

    const written = mockedSaveDraft.mock.calls[0][0];
    expect(written).toMatchObject({
      id: 'new',
      diaryId: null,
      title: '',
      content: '第一句',
      date: '2026-01-02',
      media: [],
      tags: [],
    });
    expect(written.updatedAt).toBe(new Date(2026, 0, 2, 9, 5, 2).getTime());

    await act(async () => {
      pending.resolve();
      await flushTicks(12);
    });
    expect(statusText()).toBe('草稿已存 09:05');
    expect(dbState.draft).toEqual(written);
  });

  it('草稿写成后无变化：background / keyboard / 离页都不重复写，离页仍会弹窗', async () => {
    await renderEditor();
    await changeText('editor-content-input', '已存内容');
    await advance(2000);
    expect(mockedSaveDraft).toHaveBeenCalledTimes(1);
    expect(statusText()).toBe('草稿已存 09:05');

    await triggerAppState('background');
    await triggerKeyboard('keyboardDidHide');
    await advance(3000);
    expect(mockedSaveDraft).toHaveBeenCalledTimes(1);

    const event = await requestLeave();
    expect(event.preventDefault).toHaveBeenCalled();
    expect(mockedSaveDraft).toHaveBeenCalledTimes(1);
    expect(hasTestId('unsaved-cancel')).toBe(true);
    expect(statusText()).toBe('草稿已存 09:05');
  });

  it('任何字段变化都会进入正在写…（标题修改），并写入最新字段', async () => {
    await renderEditor();
    await changeText('editor-title-input', '标题也触发');
    expect(statusText()).toBe('正在写…');
    await advance(2000);
    expect(mockedSaveDraft).toHaveBeenCalledTimes(1);
    expect(mockedSaveDraft.mock.calls[0][0]).toMatchObject({
      title: '标题也触发',
      content: '',
    });
    expect(statusText()).toBe('草稿已存 09:05');
  });
});

describe('EditorScreen 三处兜底落盘', () => {
  it('E01-REQ-06 AppState 退后台 / inactive：不等 2 秒，立即写入最新输入', async () => {
    await renderEditor();
    await changeText('editor-content-input', '切后台前那句');
    await triggerAppState('background');
    expect(mockedSaveDraft).toHaveBeenCalledTimes(1);
    expect(mockedSaveDraft.mock.calls[0][0].content).toBe('切后台前那句');
    expect(statusText()).toBe('草稿已存 09:05');
    expect(dbState.draft?.content).toBe('切后台前那句');

    await changeText('editor-content-input', 'inactive 也写');
    await triggerAppState('inactive');
    expect(mockedSaveDraft).toHaveBeenCalledTimes(2);
    expect(mockedSaveDraft.mock.calls[1][0].content).toBe('inactive 也写');

    await advance(3000);
    expect(mockedSaveDraft).toHaveBeenCalledTimes(2);
  });

  it('E01-REQ-07 键盘收起：立即写入最新输入，不等 2 秒', async () => {
    await renderEditor();
    await changeText('editor-content-input', '收键盘前那句');
    await triggerKeyboard('keyboardDidHide');
    expect(mockedSaveDraft).toHaveBeenCalledTimes(1);
    expect(mockedSaveDraft.mock.calls[0][0].content).toBe('收键盘前那句');
    expect(statusText()).toBe('草稿已存 09:05');

    await advance(3000);
    expect(mockedSaveDraft).toHaveBeenCalledTimes(1);
  });

  it('E01-REQ-08 离页：beforeRemove 先 preventDefault 并落盘，写入完成前不弹窗，完成后弹 4 按钮弹窗', async () => {
    const pending = createDeferred<void>();
    mockedSaveDraft.mockImplementationOnce(async (draft) => {
      dbState.draft = draft;
      await pending.promise;
    });
    await renderEditor();
    await changeText('editor-content-input', '离页前那句');

    const event = await requestLeave();
    expect(event.preventDefault).toHaveBeenCalled();
    expect(mockedSaveDraft).toHaveBeenCalledTimes(1);
    expect(statusText()).toBe('保存中…');
    // 写入尚未完成，弹窗还不能出现。
    expect(hasTestId('unsaved-cancel')).toBe(false);

    await act(async () => {
      pending.resolve();
      await flushTicks(16);
    });
    expect(statusText()).toBe('草稿已存 09:05');
    expect(dbState.draft?.content).toBe('离页前那句');
    expect(hasTestId('unsaved-cancel')).toBe(true);
    expect(hasTestId('unsaved-discard')).toBe(true);
    expect(hasTestId('unsaved-save-draft-exit')).toBe(true);
    expect(hasTestId('unsaved-save')).toBe(true);

    const text = treeText();
    for (const label of ['取消', '放弃', '存草稿退出', '保存']) {
      expect(text).toContain(label);
    }
    expect(mockNavigation.dispatch).not.toHaveBeenCalled();

    // 取消：回到编辑器，草稿与状态保持。
    await press('unsaved-cancel');
    expect(hasTestId('unsaved-cancel')).toBe(false);
    expect(hasTestId('editor-content-input')).toBe(true);
    expect(statusText()).toBe('草稿已存 09:05');
  });

  it('E01-REQ-04 / REQ-08 离页写入失败：仍弹窗，草稿未存且绝不出现已存；取消后可重试', async () => {
    mockedSaveDraft.mockRejectedValueOnce(new Error('db down'));
    await renderEditor();
    await changeText('editor-content-input', '写失败也要弹窗');

    const event = await requestLeave();
    expect(event.preventDefault).toHaveBeenCalled();
    expect(mockedSaveDraft).toHaveBeenCalledTimes(1);
    expect(statusText()).toBe('草稿未存');
    expect(treeText()).not.toContain('草稿已存');
    expect(hasTestId('unsaved-cancel')).toBe(true);

    await press('unsaved-cancel');
    expect(hasTestId('unsaved-cancel')).toBe(false);
    expect(statusText()).toBe('草稿未存');
    expect(inputValue('editor-content-input')).toBe('写失败也要弹窗');

    await triggerAppState('background');
    expect(mockedSaveDraft).toHaveBeenCalledTimes(2);
    expect(statusText()).toBe('草稿已存 09:05');
  });

  it('E01-REQ-11 空内容：不弹离页弹窗，也不在任何兜底时机写草稿', async () => {
    await renderEditor();

    const event = await requestLeave();
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(hasTestId('unsaved-cancel')).toBe(false);

    await changeText('editor-content-input', '   ');
    expect(statusText()).toBe('');
    const whitespaceEvent = await requestLeave();
    expect(whitespaceEvent.preventDefault).not.toHaveBeenCalled();

    await advance(3000);
    await triggerAppState('background');
    await triggerKeyboard('keyboardDidHide');
    expect(mockedSaveDraft).not.toHaveBeenCalled();
    expect(dbState.draft).toBeNull();
  });
});

describe('EditorScreen 初始化前兜底（getDraft 尚未返回）', () => {
  it('E01-REQ-06 pre-init：草稿检查未完成时输入并退后台 → 立即写草稿，initialize 后保持已存', async () => {
    const draftCheck = createDeferred<Draft | null>();
    mockedGetDraft.mockImplementationOnce(() => draftCheck.promise);
    await renderEditor();

    await changeText('editor-content-input', '草稿检查没完就切后台');
    expect(statusText()).toBe('正在写…');

    await triggerAppState('background');
    expect(mockedSaveDraft).toHaveBeenCalledTimes(1);
    expect(mockedSaveDraft.mock.calls[0][0].content).toBe('草稿检查没完就切后台');
    expect(statusText()).toBe('草稿已存 09:05');

    await act(async () => {
      draftCheck.resolve(null);
      await flushTicks(24);
    });
    // initialize 识别出 pre-init 期间的真实编辑，但已落盘 → 保持草稿已存。
    expect(statusText()).toBe('草稿已存 09:05');
    await advance(2500);
    await triggerKeyboard('keyboardDidHide');
    expect(mockedSaveDraft).toHaveBeenCalledTimes(1);
  });

  it('E01-REQ-07 pre-init：草稿检查未完成时输入并收键盘 → 立即写草稿', async () => {
    const draftCheck = createDeferred<Draft | null>();
    mockedGetDraft.mockImplementationOnce(() => draftCheck.promise);
    await renderEditor();

    await changeText('editor-content-input', '草稿检查没完就收键盘');
    await triggerKeyboard('keyboardDidHide');
    expect(mockedSaveDraft).toHaveBeenCalledTimes(1);
    expect(mockedSaveDraft.mock.calls[0][0].content).toBe('草稿检查没完就收键盘');
    expect(statusText()).toBe('草稿已存 09:05');

    await act(async () => {
      draftCheck.resolve(null);
      await flushTicks(24);
    });
    expect(statusText()).toBe('草稿已存 09:05');
  });

  it('E01-REQ-08 / 14 pre-init：草稿检查未完成时离页 → 先写草稿再弹窗；存草稿退出保留草稿并离页', async () => {
    const draftCheck = createDeferred<Draft | null>();
    mockedGetDraft.mockImplementationOnce(() => draftCheck.promise);
    await renderEditor();
    await changeText('editor-content-input', '草稿检查没完就要走');

    const action = { type: 'GO_BACK' };
    const event = await requestLeave(action);
    expect(event.preventDefault).toHaveBeenCalled();
    expect(mockedSaveDraft).toHaveBeenCalledTimes(1);
    expect(mockedSaveDraft.mock.calls[0][0].content).toBe('草稿检查没完就要走');
    expect(statusText()).toBe('草稿已存 09:05');
    expect(hasTestId('unsaved-save-draft-exit')).toBe(true);
    expect(mockNavigation.dispatch).not.toHaveBeenCalled();

    await press('unsaved-save-draft-exit');
    expect(mockNavigation.dispatch).toHaveBeenCalledWith(action);
    expect(mockedDeleteDraft).not.toHaveBeenCalled();
    expect(dbState.draft?.content).toBe('草稿检查没完就要走');
    expect(mockedSaveDraft).toHaveBeenCalledTimes(1);

    await act(async () => {
      draftCheck.resolve(null);
      await flushTicks(24);
    });
    await advance(2500);
    expect(mockedSaveDraft).toHaveBeenCalledTimes(1);
  });

  it('pre-init 离页写入失败：仍弹窗且显示草稿未存，不静默离页；取消后重试可成功', async () => {
    const draftCheck = createDeferred<Draft | null>();
    mockedGetDraft.mockImplementationOnce(() => draftCheck.promise);
    mockedSaveDraft.mockRejectedValueOnce(new Error('pre-init flush failed'));
    await renderEditor();
    await changeText('editor-content-input', 'pre-init 写入失败');

    const event = await requestLeave();
    expect(event.preventDefault).toHaveBeenCalled();
    expect(statusText()).toBe('草稿未存');
    expect(treeText()).not.toContain('草稿已存');
    expect(hasTestId('unsaved-cancel')).toBe(true);
    expect(mockNavigation.dispatch).not.toHaveBeenCalled();

    await press('unsaved-cancel');
    expect(hasTestId('unsaved-cancel')).toBe(false);
    await act(async () => {
      draftCheck.resolve(null);
      await flushTicks(24);
    });
    // initialize 识别 pre-init 编辑并重新排期；2 秒后兜底重试成功。
    expect(statusText()).toBe('正在写…');
    await advance(2000);
    expect(mockedSaveDraft).toHaveBeenCalledTimes(2);
    expect(statusText()).toBe('草稿已存 09:05');
    expect(dbState.draft?.content).toBe('pre-init 写入失败');
  });

  it('pre-init 编辑旧日记：加载基线先记录，输入后兜底写草稿且 initialize 不误判', async () => {
    dbState.diary = makeDiary();
    const draftCheck = createDeferred<Draft | null>();
    mockedGetDraft.mockImplementationOnce(() => draftCheck.promise);
    await renderEditor({ diaryId: 'diary-1' });
    expect(inputValue('editor-content-input')).toBe('旧日记正文');
    expect(statusText()).toBe('');

    await changeText('editor-content-input', '旧日记正文，pre-init 加一句');
    expect(statusText()).toBe('正在写…');
    await triggerAppState('background');
    expect(mockedSaveDraft).toHaveBeenCalledTimes(1);
    expect(mockedSaveDraft.mock.calls[0][0]).toMatchObject({
      id: 'diary-1',
      diaryId: 'diary-1',
      title: '旧日记标题',
      content: '旧日记正文，pre-init 加一句',
    });
    expect(statusText()).toBe('草稿已存 09:05');

    await act(async () => {
      draftCheck.resolve(null);
      await flushTicks(24);
    });
    expect(statusText()).toBe('草稿已存 09:05');
    await advance(2500);
    await triggerKeyboard('keyboardDidHide');
    expect(mockedSaveDraft).toHaveBeenCalledTimes(1);
  });
});

describe('EditorScreen 离开弹窗的四条去路', () => {
  it('E01-REQ-09 放弃：删除草稿、离页，且之后定时器/兜底事件不再复活草稿', async () => {
    await renderEditor();
    await changeText('editor-content-input', '要放弃的内容');
    const action = { type: 'GO_BACK' };
    const event = await requestLeave(action);
    expect(event.preventDefault).toHaveBeenCalled();
    expect(dbState.draft?.content).toBe('要放弃的内容');
    expect(hasTestId('unsaved-discard')).toBe(true);

    await press('unsaved-discard');
    expect(mockedDeleteDraft).toHaveBeenCalledWith('new');
    expect(dbState.draft).toBeNull();
    expect(mockNavigation.dispatch).toHaveBeenCalledWith(action);
    expect(hasTestId('unsaved-cancel')).toBe(false);

    const saveCalls = mockedSaveDraft.mock.calls.length;
    await advance(3000);
    await triggerAppState('background');
    await triggerKeyboard('keyboardDidHide');
    expect(mockedSaveDraft).toHaveBeenCalledTimes(saveCalls);
    expect(dbState.draft).toBeNull();
  });

  it('放弃时若已有兜底重试在途：先等在途写入结束再删除，避免写入复活草稿', async () => {
    mockedSaveDraft.mockRejectedValueOnce(new Error('first write failed'));
    await renderEditor();
    await changeText('editor-content-input', '竞态内容');
    await requestLeave();
    expect(statusText()).toBe('草稿未存');
    expect(hasTestId('unsaved-discard')).toBe(true);

    const retry = createDeferred<void>();
    mockedSaveDraft.mockImplementationOnce(async () => {
      await retry.promise;
    });
    await triggerAppState('background');
    expect(mockedSaveDraft).toHaveBeenCalledTimes(2);
    expect(statusText()).toBe('保存中…');

    await press('unsaved-discard');
    // 兜底重试尚未结束：必须等待它，不能先 deleteDraft。
    expect(mockedDeleteDraft).not.toHaveBeenCalled();
    expect(mockNavigation.dispatch).not.toHaveBeenCalled();
    expect(hasTestId('unsaved-cancel')).toBe(false);

    await act(async () => {
      retry.resolve();
      await flushTicks(20);
    });
    expect(mockedDeleteDraft).toHaveBeenCalledWith('new');
    expect(dbState.draft).toBeNull();
    expect(mockNavigation.dispatch).toHaveBeenCalledWith({ type: 'GO_BACK' });
    expect(hasTestId('unsaved-cancel')).toBe(false);
  });

  it('E01-REQ-09 放弃时 deleteDraft 失败：不静默离页，留在编辑器并可用「重试」再次放弃', async () => {
    mockedDeleteDraft.mockRejectedValueOnce(new Error('delete failed'));
    await renderEditor();
    await changeText('editor-content-input', '放弃失败不能丢');
    const action = { type: 'GO_BACK' };
    await requestLeave(action);
    expect(hasTestId('unsaved-discard')).toBe(true);

    await press('unsaved-discard');
    expect(mockNavigation.dispatch).not.toHaveBeenCalled();
    expect(hasTestId('editor-content-input')).toBe(true);
    expect(hasTestId('discard-error-retry')).toBe(true);
    expect(hasTestId('discard-error-cancel')).toBe(true);
    expect(treeText()).toContain('草稿删除失败');
    expect(dbState.draft?.content).toBe('放弃失败不能丢');
    expect(statusText()).toBe('草稿已存 09:05');

    await press('discard-error-retry');
    expect(mockedDeleteDraft).toHaveBeenCalledTimes(2);
    expect(dbState.draft).toBeNull();
    expect(mockNavigation.dispatch).toHaveBeenCalledWith(action);
    expect(hasTestId('discard-error-retry')).toBe(false);

    await advance(3000);
    await triggerAppState('background');
    await triggerKeyboard('keyboardDidHide');
    expect(mockedSaveDraft).toHaveBeenCalledTimes(1);
    expect(dbState.draft).toBeNull();
  });

  it('放弃删除失败后选择取消：留在编辑器，自动保存与再次放弃仍可用', async () => {
    mockedDeleteDraft.mockRejectedValueOnce(new Error('delete failed'));
    await renderEditor();
    await changeText('editor-content-input', '不能丢的内容');
    await requestLeave();
    await press('unsaved-discard');
    expect(hasTestId('discard-error-cancel')).toBe(true);
    expect(mockNavigation.dispatch).not.toHaveBeenCalled();
    expect(statusText()).toBe('草稿已存 09:05');

    await press('discard-error-cancel');
    expect(hasTestId('discard-error-cancel')).toBe(false);
    expect(hasTestId('editor-content-input')).toBe(true);
    expect(statusText()).toBe('草稿已存 09:05');

    // 删除失败后 autosave 已恢复：继续编辑仍能保存。
    await changeText('editor-content-input', '不能丢的内容，继续写');
    expect(statusText()).toBe('正在写…');
    await advance(2000);
    expect(mockedSaveDraft).toHaveBeenCalledTimes(2);
    expect(statusText()).toBe('草稿已存 09:05');
    expect(dbState.draft?.content).toBe('不能丢的内容，继续写');

    // 再次离开并放弃成功。
    await requestLeave();
    expect(hasTestId('unsaved-discard')).toBe(true);
    await press('unsaved-discard');
    expect(mockNavigation.dispatch).toHaveBeenCalled();
    expect(dbState.draft).toBeNull();
  });

  it('E01-REQ-10 保存日记成功：先落草稿再建日记、删草稿、离页，之后不重建草稿', async () => {
    await renderEditor();
    await changeText('editor-content-input', '要存成日记的内容');
    const action = { type: 'GO_BACK' };
    await requestLeave(action);
    expect(hasTestId('unsaved-save')).toBe(true);

    await press('unsaved-save');
    expect(mockedCreateDiary).toHaveBeenCalledTimes(1);
    const entry = mockedCreateDiary.mock.calls[0][0];
    expect(entry.content).toBe('要存成日记的内容');
    expect(entry.title).toBe('');
    expect(mockedDeleteDraft).toHaveBeenCalledWith('new');
    expect(dbState.draft).toBeNull();
    expect(mockNavigation.dispatch).toHaveBeenCalledWith(action);
    expect(hasTestId('unsaved-cancel')).toBe(false);

    // createDiary 成功后才会 deleteDraft。
    expect(mockedCreateDiary.mock.invocationCallOrder[0]).toBeLessThan(
      mockedDeleteDraft.mock.invocationCallOrder[0],
    );

    const saveCalls = mockedSaveDraft.mock.calls.length;
    await advance(3000);
    await triggerAppState('background');
    await triggerKeyboard('keyboardDidHide');
    expect(mockedSaveDraft).toHaveBeenCalledTimes(saveCalls);
    expect(dbState.draft).toBeNull();
  });

  it('顶部保存按钮成功路径：建日记 → 删草稿 → goBack，防抖不再写回草稿', async () => {
    await renderEditor();
    await changeText('editor-content-input', '头部保存的内容');
    await press('editor-save-button');

    expect(mockedCreateDiary).toHaveBeenCalledTimes(1);
    expect(mockedCreateDiary.mock.calls[0][0].content).toBe('头部保存的内容');
    expect(mockedDeleteDraft).toHaveBeenCalledWith('new');
    expect(mockNavigation.goBack).toHaveBeenCalledTimes(1);
    expect(mockNavigation.dispatch).not.toHaveBeenCalled();
    expect(dbState.draft).toBeNull();

    await advance(3000);
    await triggerAppState('background');
    expect(mockedSaveDraft).not.toHaveBeenCalled();
    expect(dbState.draft).toBeNull();
  });

  it('保存日记失败：autosave 恢复，草稿保存仍会继续（不会被卡在挂起状态）', async () => {
    mockedCreateDiary.mockRejectedValueOnce(new Error('disk full'));
    await renderEditor();
    await changeText('editor-content-input', '保存失败的内容');
    await press('editor-save-button');

    expect(mockedCreateDiary).toHaveBeenCalledTimes(1);
    expect(mockNavigation.goBack).not.toHaveBeenCalled();
    expect(treeText()).toContain('保存失败');
    expect(statusText()).toBe('正在写…');
    // 失败后输入恢复可编辑，可以继续写。
    expect(inputEditable('editor-content-input')).toBe(true);
    expect(inputEditable('editor-title-input')).toBe(true);
    expect(editorBodyPointerEvents()).toBe('auto');
    await changeText('editor-content-input', '保存失败后继续写');
    expect(inputValue('editor-content-input')).toBe('保存失败后继续写');
    expect(statusText()).toBe('正在写…');

    await advance(2000);
    expect(mockedSaveDraft).toHaveBeenCalledTimes(1);
    expect(mockedSaveDraft.mock.calls[0][0].content).toBe('保存失败后继续写');
    expect(statusText()).toBe('草稿已存 09:05');
  });

  it('保存日记进行中锁定编辑：editable=false、pointerEvents=none、直接改文本被拒绝、保存内容不变', async () => {
    const createPending = createDeferred<void>();
    mockedCreateDiary.mockImplementationOnce(async () => {
      await createPending.promise;
    });
    await renderEditor();
    await changeText('editor-content-input', '保存前的内容');
    expect(inputEditable('editor-content-input')).toBe(true);
    expect(inputEditable('editor-title-input')).toBe(true);
    expect(editorBodyPointerEvents()).toBe('auto');

    await press('editor-save-button');
    expect(mockedCreateDiary).toHaveBeenCalledTimes(1);
    expect(mockedCreateDiary.mock.calls[0][0].content).toBe('保存前的内容');
    expect(inputEditable('editor-content-input')).toBe(false);
    expect(inputEditable('editor-title-input')).toBe(false);
    expect(editorBodyPointerEvents()).toBe('none');
    expect(mockNavigation.goBack).not.toHaveBeenCalled();
    expect(statusText()).not.toContain('草稿已存');

    // 即使绕过 UI 直接触发 onChangeText（硬件键盘/竞态），也不接受新内容。
    await changeText('editor-content-input', '保存中偷改');
    await changeText('editor-title-input', '保存中偷改标题');
    expect(inputValue('editor-content-input')).toBe('保存前的内容');
    expect(inputValue('editor-title-input')).toBe('');
    expect(statusText()).not.toContain('草稿已存');

    await act(async () => {
      createPending.resolve();
      await flushTicks(24);
    });
    expect(mockedCreateDiary.mock.calls[0][0].content).toBe('保存前的内容');
    expect(mockedCreateDiary.mock.calls[0][0].title).toBe('');
    expect(mockedDeleteDraft).toHaveBeenCalledWith('new');
    expect(mockNavigation.goBack).toHaveBeenCalledTimes(1);
    expect(mockedSaveDraft).not.toHaveBeenCalled();
    expect(dbState.draft).toBeNull();
  });

  it('E01-REQ-14 存草稿退出：草稿保留并离页；重新进入可恢复两行且显示原草稿时间', async () => {
    await renderEditor();
    await changeText('editor-title-input', '草稿标题');
    await changeText('editor-content-input', '存草稿退出保留的两行');
    const action = { type: 'GO_BACK' };
    await requestLeave(action);
    expect(hasTestId('unsaved-save-draft-exit')).toBe(true);

    await press('unsaved-save-draft-exit');
    expect(mockedDeleteDraft).not.toHaveBeenCalled();
    expect(dbState.draft).toMatchObject({
      title: '草稿标题',
      content: '存草稿退出保留的两行',
    });
    expect(mockNavigation.dispatch).toHaveBeenCalledWith(action);
    expect(statusText()).toBe('草稿已存 09:05');
    const savedAt = dbState.draft!.updatedAt;

    await unmountEditor();

    // 再进编辑器：发现草稿 → 恢复 → 两行都在，显示草稿 stored HH:mm。
    await renderEditor();
    expect(hasTestId('draft-restore')).toBe(true);
    expect(statusText()).toBe('');
    await press('draft-restore');
    expect(statusText()).toBe(`草稿已存 ${formatStoredTime(savedAt)}`);
    expect(inputValue('editor-title-input')).toBe('草稿标题');
    expect(inputValue('editor-content-input')).toBe('存草稿退出保留的两行');

    const saveCalls = mockedSaveDraft.mock.calls.length;
    await advance(3000);
    await triggerAppState('background');
    await triggerKeyboard('keyboardDidHide');
    expect(mockedSaveDraft).toHaveBeenCalledTimes(saveCalls);
  });

  it('存草稿退出时最新写入失败：不离开，弹窗关闭并保持草稿未存', async () => {
    mockedSaveDraft.mockRejectedValueOnce(new Error('first flush failed'));
    await renderEditor();
    await changeText('editor-content-input', '退出写入会失败');
    await requestLeave();
    expect(statusText()).toBe('草稿未存');
    expect(hasTestId('unsaved-save-draft-exit')).toBe(true);

    mockedSaveDraft.mockRejectedValueOnce(new Error('second flush failed'));
    await press('unsaved-save-draft-exit');
    expect(mockNavigation.dispatch).not.toHaveBeenCalled();
    expect(hasTestId('unsaved-cancel')).toBe(false);
    expect(hasTestId('editor-content-input')).toBe(true);
    expect(statusText()).toBe('草稿未存');
    expect(treeText()).not.toContain('草稿已存');

    // 仍可再次返回重试：第三次写入成功后弹窗，再存草稿退出。
    await requestLeave();
    expect(hasTestId('unsaved-save-draft-exit')).toBe(true);
    await press('unsaved-save-draft-exit');
    expect(mockNavigation.dispatch).toHaveBeenCalledWith({ type: 'GO_BACK' });
    expect(dbState.draft?.content).toBe('退出写入会失败');
  });
});

describe('EditorScreen 草稿恢复与旧日记基线', () => {
  it('E01-REQ-13 发现草稿 → 恢复：显示 draft.updatedAt 的 HH:mm、填入字段、不重写', async () => {
    const restored: Draft = {
      id: 'new',
      diaryId: null,
      title: '旧草稿标题',
      content: '旧草稿正文',
      date: '2026-01-01',
      media: [],
      tags: [],
      updatedAt: new Date(2026, 0, 2, 8, 7).getTime(),
    };
    dbState.draft = restored;
    await renderEditor();

    expect(hasTestId('draft-restore')).toBe(true);
    expect(hasTestId('draft-discard')).toBe(true);
    expect(statusText()).toBe('');

    await press('draft-restore');
    expect(statusText()).toBe('草稿已存 08:07');
    expect(inputValue('editor-title-input')).toBe('旧草稿标题');
    expect(inputValue('editor-content-input')).toBe('旧草稿正文');
    expect(mockedSaveDraft).not.toHaveBeenCalled();

    await advance(3000);
    await triggerAppState('background');
    await triggerKeyboard('keyboardDidHide');
    expect(mockedSaveDraft).not.toHaveBeenCalled();
  });

  it('发现草稿 → 丢弃：删除草稿并回到可自动保存的新编辑状态', async () => {
    dbState.draft = {
      id: 'new',
      diaryId: null,
      title: '要丢弃的草稿',
      content: '丢弃我',
      date: '2026-01-01',
      media: [],
      tags: [],
      updatedAt: new Date(2026, 0, 2, 8, 7).getTime(),
    };
    await renderEditor();
    expect(hasTestId('draft-discard')).toBe(true);

    await press('draft-discard');
    expect(mockedDeleteDraft).toHaveBeenCalledWith('new');
    expect(dbState.draft).toBeNull();
    expect(hasTestId('draft-restore')).toBe(false);
    expect(statusText()).toBe('');

    await changeText('editor-content-input', '丢弃后重新写');
    expect(statusText()).toBe('正在写…');
    await advance(2000);
    expect(mockedSaveDraft).toHaveBeenCalledTimes(1);
    expect(mockedSaveDraft.mock.calls[0][0].content).toBe('丢弃后重新写');
  });

  it('编辑旧日记：加载字段不算编辑，无变化离页不弹窗不写；编辑后才写 diaryId 草稿', async () => {
    dbState.diary = makeDiary();
    await renderEditor({ diaryId: 'diary-1' });
    expect(inputValue('editor-title-input')).toBe('旧日记标题');
    expect(inputValue('editor-content-input')).toBe('旧日记正文');
    expect(statusText()).toBe('');

    const noChangeEvent = await requestLeave();
    expect(noChangeEvent.preventDefault).not.toHaveBeenCalled();
    expect(hasTestId('unsaved-cancel')).toBe(false);

    await advance(2500);
    await triggerAppState('background');
    await triggerKeyboard('keyboardDidHide');
    expect(mockedSaveDraft).not.toHaveBeenCalled();

    await changeText('editor-content-input', '旧日记正文，加一句');
    expect(statusText()).toBe('正在写…');
    await advance(2000);
    expect(mockedSaveDraft).toHaveBeenCalledTimes(1);
    expect(mockedSaveDraft.mock.calls[0][0]).toMatchObject({
      id: 'diary-1',
      diaryId: 'diary-1',
      title: '旧日记标题',
      content: '旧日记正文，加一句',
    });

    const leaveEvent = await requestLeave();
    expect(leaveEvent.preventDefault).toHaveBeenCalled();
    expect(mockedSaveDraft).toHaveBeenCalledTimes(1);
    expect(hasTestId('unsaved-cancel')).toBe(true);
  });

  it('E01-REQ-12 编辑旧日记后 2 秒内改回原值：不写草稿、不显示已存；再次真实编辑仍保存', async () => {
    dbState.diary = makeDiary();
    await renderEditor({ diaryId: 'diary-1' });
    expect(inputValue('editor-content-input')).toBe('旧日记正文');

    await changeText('editor-content-input', '旧日记正文X');
    expect(statusText()).toBe('正在写…');
    await changeText('editor-content-input', '旧日记正文');
    expect(statusText()).toBe('');
    expect(treeText()).not.toContain('草稿已存');

    await advance(3000);
    await triggerAppState('background');
    await triggerKeyboard('keyboardDidHide');
    expect(mockedSaveDraft).not.toHaveBeenCalled();
    expect(dbState.draft).toBeNull();

    const noChangeEvent = await requestLeave();
    expect(noChangeEvent.preventDefault).not.toHaveBeenCalled();

    await changeText('editor-content-input', '旧日记正文Y');
    expect(statusText()).toBe('正在写…');
    await advance(2000);
    expect(mockedSaveDraft).toHaveBeenCalledTimes(1);
    expect(mockedSaveDraft.mock.calls[0][0]).toMatchObject({
      id: 'diary-1',
      diaryId: 'diary-1',
      content: '旧日记正文Y',
    });
    expect(statusText()).toBe('草稿已存 09:05');
  });

  it('编辑旧日记时已有不同草稿：弹发现草稿；恢复后显示草稿时间且不把日记内容写回', async () => {
    dbState.diary = makeDiary();
    dbState.draft = {
      id: 'diary-1',
      diaryId: 'diary-1',
      title: '草稿改题',
      content: '草稿改文',
      date: '2026-01-01',
      media: [],
      tags: [],
      updatedAt: new Date(2026, 0, 2, 8, 7).getTime(),
    };
    await renderEditor({ diaryId: 'diary-1' });

    expect(hasTestId('draft-restore')).toBe(true);
    await press('draft-restore');
    expect(statusText()).toBe('草稿已存 08:07');
    expect(inputValue('editor-title-input')).toBe('草稿改题');
    expect(inputValue('editor-content-input')).toBe('草稿改文');

    await advance(2500);
    await triggerAppState('background');
    await triggerKeyboard('keyboardDidHide');
    expect(mockedSaveDraft).not.toHaveBeenCalled();
  });

  it('编辑旧日记时草稿与日记一致：自动删除旧草稿，不弹恢复框、不写草稿', async () => {
    const diary = makeDiary();
    dbState.diary = diary;
    dbState.draft = {
      id: 'diary-1',
      diaryId: 'diary-1',
      title: diary.title,
      content: diary.content,
      date: '2026-01-01',
      media: diary.media,
      tags: diary.tags,
      updatedAt: new Date(2026, 0, 2, 8, 7).getTime(),
    };
    await renderEditor({ diaryId: 'diary-1' });

    expect(mockedDeleteDraft).toHaveBeenCalledWith('diary-1');
    expect(hasTestId('draft-restore')).toBe(false);
    expect(statusText()).toBe('');
    expect(inputValue('editor-content-input')).toBe('旧日记正文');

    await advance(2500);
    await triggerAppState('background');
    expect(mockedSaveDraft).not.toHaveBeenCalled();
  });
});

function formatStoredTime(timestamp: number): string {
  const date = new Date(timestamp);
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}
