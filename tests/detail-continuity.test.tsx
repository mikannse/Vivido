/**
 * E02.2 打开另一篇也不闪：详情先留上一帧。
 *
 * 覆盖 E02-REQ-09..14 以及响应顺序守卫 / 待定期间动作禁用 / 删除确认守卫。
 * 导航、数据库、存储与重型原生子组件全部 mock；用 deferred promise 将请求挂起。
 */
import { act, Profiler } from 'react';
import type { ReactElement } from 'react';
import { ScrollView } from 'react-native';
import { create } from 'react-test-renderer';
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer';
import type { DiaryEntry, MediaItem } from '../src/types';
import { DetailScreen } from '../src/screens/DetailScreen';
import { deleteDiary, getAdjacentDiaryIds, getDiaryById } from '../src/services/database';
import { deleteDiaryMedia } from '../src/services/storage';

const mockNavigation = {
  navigate: jest.fn(),
  goBack: jest.fn(),
};
const mockRouteState: { diaryId: string } = { diaryId: 'diary-a' };
const mockFocusState = {
  tick: 0,
  paused: false,
  pending: [] as (() => void | (() => void))[],
};

jest.mock('@react-navigation/native', () => {
  const actualReact = jest.requireActual<typeof import('react')>('react');
  return {
    useNavigation: () => mockNavigation,
    useRoute: () => ({ params: { diaryId: mockRouteState.diaryId } }),
    useFocusEffect: (callback: () => void | (() => void)) => {
      const tick = mockFocusState.tick;
      actualReact.useEffect(() => {
        if (mockFocusState.paused) {
          mockFocusState.pending.push(callback);
          return undefined;
        }
        return callback();
      }, [callback, tick]);
    },
  };
});

jest.mock('react-native-safe-area-context', () => {
  const actualReact = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  function MockSafeAreaView(props: Record<string, unknown>) {
    return actualReact.createElement(View, props);
  }
  return {
    SafeAreaView: MockSafeAreaView,
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  };
});

jest.mock('expo-image', () => {
  const actualReact = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  function MockImage(props: Record<string, unknown>) {
    return actualReact.createElement(View, props);
  }
  return { Image: MockImage };
});

jest.mock('../src/components/DiaryContent', () => {
  const actualReact = jest.requireActual<typeof import('react')>('react');
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  function MockDiaryContent({ content }: { content: string }) {
    return actualReact.createElement(Text, null, content);
  }
  return { DiaryContent: MockDiaryContent };
});

jest.mock('../src/components/AudioPlayer', () => {
  const actualReact = jest.requireActual<typeof import('react')>('react');
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  function MockAudioPlayer({ uri }: { uri: string }) {
    return actualReact.createElement(Text, { testID: 'mock-audio-player' }, uri);
  }
  return { AudioPlayer: MockAudioPlayer };
});

jest.mock('../src/components/VideoPoster', () => {
  const actualReact = jest.requireActual<typeof import('react')>('react');
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  function MockVideoPoster({ videoUri }: { videoUri?: string }) {
    return actualReact.createElement(Text, { testID: 'mock-video-poster' }, videoUri ?? '');
  }
  return { VideoPoster: MockVideoPoster };
});

jest.mock('../src/components/FullScreenGallery', () => {
  const actualReact = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  function MockFullScreenGallery(props: { media?: MediaItem[]; visible?: boolean }) {
    const viewProps: {
      testID: string;
      galleryMedia?: MediaItem[];
      galleryVisible?: boolean;
    } = {
      testID: 'mock-fullscreen-gallery',
      galleryMedia: props.media,
      galleryVisible: props.visible,
    };
    return actualReact.createElement(View, viewProps);
  }
  return { FullScreenGallery: MockFullScreenGallery };
});

jest.mock('../src/components/StyledDialog', () => {
  const actualReact = jest.requireActual<typeof import('react')>('react');
  const { View, Text } = jest.requireActual<typeof import('react-native')>('react-native');
  type MockDialogProps = {
    visible?: boolean;
    title?: string;
    message?: string;
    buttons?: { text: string; onPress?: () => void }[];
  };
  function MockStyledDialog({ visible, title, message, buttons }: MockDialogProps) {
    if (!visible) return null;
    const viewProps: {
      testID: string;
      dialogTitle?: string;
      dialogMessage?: string;
      dialogButtons?: { text: string; onPress?: () => void }[];
    } = {
      testID: 'mock-dialog',
      dialogTitle: title,
      dialogMessage: message,
      dialogButtons: buttons,
    };
    return actualReact.createElement(View, viewProps, actualReact.createElement(Text, null, title));
  }
  return { StyledDialog: MockStyledDialog };
});

jest.mock('../src/services/database', () => ({
  getDiaryById: jest.fn(),
  getAdjacentDiaryIds: jest.fn(),
  deleteDiary: jest.fn(),
}));

jest.mock('../src/services/storage', () => ({
  deleteDiaryMedia: jest.fn(),
}));

jest.mock('../src/services/preferences', () => ({
  PREF_KEYS: {
    homeLayout: 'pref.home.layout',
    homeScrollY: 'pref.home.scrollY',
    detailMode: 'pref.detail.mode',
  },
  getPreferenceSync: (_key: string, fallback: string) => fallback,
  setPreference: jest.fn(),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockedGetDiaryById = jest.mocked(getDiaryById);
const mockedGetAdjacentDiaryIds = jest.mocked(getAdjacentDiaryIds);
const mockedDeleteDiary = jest.mocked(deleteDiary);
const mockedDeleteDiaryMedia = jest.mocked(deleteDiaryMedia);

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

const BASE_TIME = 1_760_000_000_000;

const imageA: MediaItem = {
  id: 'media-a-image',
  type: 'image',
  uri: 'file:///media/a.jpg',
  position: 0,
};
const audioA: MediaItem = {
  id: 'media-a-audio',
  type: 'audio',
  uri: 'file:///media/a.m4a',
  position: 1,
};
const imageB: MediaItem = {
  id: 'media-b-image',
  type: 'image',
  uri: 'file:///media/b.jpg',
  position: 0,
};
const videoB: MediaItem = {
  id: 'media-b-video',
  type: 'video',
  uri: 'file:///media/b.mp4',
  thumbnail: 'file:///media/b-thumb.jpg',
  position: 1,
};

const tagA = { id: 'tag-a', name: '旧标签', color: '#c47030', createdAt: BASE_TIME };
const tagB = { id: 'tag-b', name: '新标签', color: '#2f7d6d', createdAt: BASE_TIME };

const makeDiary = (id: string, title: string, overrides: Partial<DiaryEntry> = {}): DiaryEntry => ({
  id,
  title,
  content: `${title}的正文内容`,
  media: [],
  tags: [],
  createdAt: BASE_TIME,
  updatedAt: BASE_TIME,
  ...overrides,
});

const diaryA = (): DiaryEntry =>
  makeDiary('diary-a', '旧日记标题', { media: [imageA, audioA], tags: [tagA] });
const diaryB = (): DiaryEntry =>
  makeDiary('diary-b', '新日记标题', { media: [imageB, videoB], tags: [tagB] });
const diaryD = (): DiaryEntry => makeDiary('diary-d', '丁日记标题');
const updatedDiaryA = (): DiaryEntry =>
  makeDiary('diary-a', '改过的标题', { content: '改过的正文内容', media: [imageA], tags: [tagA] });

const flushTicks = async (): Promise<void> => {
  for (let i = 0; i < 8; i += 1) {
    await Promise.resolve();
  }
};

const flush = async (): Promise<void> => {
  await act(async () => {
    await flushTicks();
  });
};

let renderer: ReactTestRenderer | null = null;

const mount = async (element: ReactElement = <DetailScreen />): Promise<ReactTestRenderer> => {
  const holder: { current: ReactTestRenderer | null } = { current: null };
  await act(async () => {
    holder.current = create(element);
  });
  if (!holder.current) throw new Error('DetailScreen was not rendered');
  renderer = holder.current;
  return holder.current;
};

const settleDeferred = async <T,>(deferred: Deferred<T>, value: T): Promise<void> => {
  await act(async () => {
    deferred.resolve(value);
    await flushTicks();
  });
};

const rejectDeferred = async <T,>(deferred: Deferred<T>, error: Error): Promise<void> => {
  await act(async () => {
    deferred.reject(error);
    await flushTicks();
  });
};

/** 整棵树序列化为字符串，便于断言标题/正文/媒体 URI 是否存在。 */
const text = (r: ReactTestRenderer): string => JSON.stringify(r.toJSON());

const hasTestId = (r: ReactTestRenderer, testID: string): boolean =>
  r.root.findAll((node) => node.props?.testID === testID).length > 0;

const pressable = (r: ReactTestRenderer, testID: string): ReactTestInstance => {
  const matches = r.root.findAll(
    (node) => node.props?.testID === testID && typeof node.props?.onPress === 'function',
  );
  const composite = matches.find((node) => typeof node.type !== 'string');
  if (!composite) throw new Error(`No pressable node with testID "${testID}"`);
  return composite;
};

const press = async (r: ReactTestRenderer, testID: string): Promise<void> => {
  const node = pressable(r, testID);
  await act(async () => {
    node.props.onPress();
    await flushTicks();
  });
};

const galleryMedia = (r: ReactTestRenderer): MediaItem[] => {
  const node = r.root.findAll((n) => n.props?.testID === 'mock-fullscreen-gallery')[0];
  if (!node) throw new Error('FullScreenGallery was not rendered');
  return node.props.galleryMedia as MediaItem[];
};

const uidAndTitle = (r: ReactTestRenderer): string[] =>
  galleryMedia(r).map((item) => `${item.id}:${item.uri}`);

const findDialog = (r: ReactTestRenderer, title: string): ReactTestInstance => {
  const node = r.root
    .findAll((n) => n.props?.testID === 'mock-dialog' && n.props?.dialogTitle === title)
    .find((n) => Array.isArray(n.props?.dialogButtons));
  if (!node) throw new Error(`No dialog titled "${title}"`);
  return node;
};

const pressDialogButton = async (
  r: ReactTestRenderer,
  title: string,
  index: number,
): Promise<void> => {
  const node = findDialog(r, title);
  await act(async () => {
    node.props.dialogButtons[index].onPress();
    await flushTicks();
  });
};

let consoleErrorSpy: jest.SpyInstance;

beforeEach(() => {
  jest.clearAllMocks();
  mockRouteState.diaryId = 'diary-a';
  mockFocusState.tick = 0;
  mockFocusState.paused = false;
  mockFocusState.pending = [];
  mockedGetDiaryById.mockReset();
  mockedGetAdjacentDiaryIds.mockReset();
  mockedDeleteDiary.mockReset();
  mockedDeleteDiaryMedia.mockReset();
  // 每篇日记的相邻 ID 默认由用例显式给出；这里给一个无害的默认值。
  mockedGetAdjacentDiaryIds.mockResolvedValue({ prevId: null, nextId: null });
  mockedDeleteDiary.mockResolvedValue();
  mockedDeleteDiaryMedia.mockResolvedValue();
  consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(async () => {
  if (renderer) {
    const active = renderer;
    renderer = null;
    await act(async () => {
      active.unmount();
    });
  }
  jest.restoreAllMocks();
});

describe('Detail 详情保帧（E02.2）', () => {
  it('首次加载显示既有加载态；数据到达后渲染标题、正文、媒体、标签与音频（E02-REQ-12 / INV-1）', async () => {
    const pending = createDeferred<DiaryEntry | null>();
    mockedGetDiaryById.mockReturnValueOnce(pending.promise);
    mockedGetAdjacentDiaryIds.mockResolvedValueOnce({ prevId: 'diary-prev', nextId: 'diary-next' });

    const r = await mount();

    // 首次没有上一帧：沿用整屏「加载中...」
    expect(hasTestId(r, 'detail-loading')).toBe(true);
    expect(text(r)).toContain('加载中...');
    expect(hasTestId(r, 'detail-loading-progress')).toBe(false);
    expect(hasTestId(r, 'detail-error')).toBe(false);
    expect(text(r)).not.toContain('旧日记标题');
    // 每次 focus 仍然只读一次库
    expect(mockedGetDiaryById).toHaveBeenCalledTimes(1);
    expect(mockedGetDiaryById).toHaveBeenCalledWith('diary-a');
    expect(mockedGetAdjacentDiaryIds).toHaveBeenCalledTimes(1);
    expect(mockedGetAdjacentDiaryIds).toHaveBeenCalledWith('diary-a');

    await settleDeferred(pending, diaryA());

    expect(hasTestId(r, 'detail-loading')).toBe(false);
    expect(hasTestId(r, 'detail-loading-progress')).toBe(false);
    expect(hasTestId(r, 'detail-error')).toBe(false);
    expect(text(r)).toContain('旧日记标题');
    expect(text(r)).toContain('旧日记标题的正文内容');
    expect(text(r)).toContain('旧标签');
    expect(text(r)).toContain('file:///media/a.jpg');
    expect(hasTestId(r, 'mock-audio-player')).toBe(true);
    expect(uidAndTitle(r)).toEqual(['media-a-image:file:///media/a.jpg']);

    // 邻接关系加载完成后，底部导航可点并指向相邻日记
    expect(pressable(r, 'detail-prev').props.disabled).toBe(false);
    expect(pressable(r, 'detail-next').props.disabled).toBe(false);
    await press(r, 'detail-prev');
    expect(mockNavigation.navigate).toHaveBeenLastCalledWith('Detail', {
      diaryId: 'diary-prev',
    });
    await press(r, 'detail-next');
    expect(mockNavigation.navigate).toHaveBeenLastCalledWith('Detail', {
      diaryId: 'diary-next',
    });
  });

  it('切换日记时保留上一帧并显示顶部细进度，新数据到达后就地替换（E02-REQ-09 / 10 / 11）', async () => {
    const scrollToSpy = jest.spyOn(ScrollView.prototype, 'scrollTo');
    const firstLoad = createDeferred<DiaryEntry | null>();
    mockedGetDiaryById.mockReturnValueOnce(firstLoad.promise);
    mockedGetAdjacentDiaryIds.mockResolvedValueOnce({ prevId: null, nextId: 'diary-b' });

    const r = await mount();
    await settleDeferred(firstLoad, diaryA());
    expect(text(r)).toContain('旧日记标题');
    expect(scrollToSpy).toHaveBeenCalledWith({ y: 0, animated: false });
    scrollToSpy.mockClear();

    const pendingB = createDeferred<DiaryEntry | null>();
    mockedGetDiaryById.mockReturnValueOnce(pendingB.promise);
    mockedGetAdjacentDiaryIds.mockResolvedValueOnce({ prevId: 'diary-a', nextId: null });

    mockRouteState.diaryId = 'diary-b';
    await act(async () => {
      r.update(<DetailScreen />);
    });

    // 请求已发出，但新日记还没回来
    expect(mockedGetDiaryById).toHaveBeenCalledTimes(2);
    expect(mockedGetDiaryById).toHaveBeenLastCalledWith('diary-b');
    expect(text(r)).toContain('旧日记标题');
    expect(text(r)).toContain('旧日记标题的正文内容');
    expect(text(r)).toContain('旧标签');
    expect(text(r)).toContain('file:///media/a.jpg');
    expect(text(r)).not.toContain('新日记标题');
    expect(uidAndTitle(r)).toEqual(['media-a-image:file:///media/a.jpg']);

    // 非阻塞的顶部细进度条；不是整屏 loading
    expect(hasTestId(r, 'detail-loading-progress')).toBe(true);
    expect(hasTestId(r, 'detail-loading')).toBe(false);
    expect(text(r)).not.toContain('加载中...');
    expect(hasTestId(r, 'detail-error')).toBe(false);

    // 目标加载待定期间，旧帧的上一/下一篇（相对目标而言已过期）禁用
    expect(pressable(r, 'detail-prev').props.disabled).toBe(true);
    expect(pressable(r, 'detail-next').props.disabled).toBe(true);
    // 滚动容器仍在（内容保持可滚动、可交互）
    expect(r.root.findAll((node) => node.type === 'RCTScrollView').length).toBeGreaterThan(0);
    // 待定期间不把旧帧跳回顶部
    expect(scrollToSpy).not.toHaveBeenCalled();

    await settleDeferred(pendingB, diaryB());

    // 就地替换：标题 / 正文 / 媒体 / 标签全换成新日记
    expect(text(r)).toContain('新日记标题');
    expect(text(r)).toContain('新日记标题的正文内容');
    expect(text(r)).toContain('新标签');
    expect(text(r)).toContain('file:///media/b.jpg');
    expect(text(r)).toContain('file:///media/b.mp4');
    expect(text(r)).not.toContain('旧日记标题');
    expect(text(r)).not.toContain('file:///media/a.jpg');
    expect(text(r)).not.toContain('旧标签');
    expect(uidAndTitle(r)).toEqual([
      'media-b-image:file:///media/b.jpg',
      'media-b-video:file:///media/b.mp4',
    ]);
    expect(hasTestId(r, 'detail-loading-progress')).toBe(false);
    expect(hasTestId(r, 'detail-loading')).toBe(false);
    // 邻接关系也换成新日记的
    expect(pressable(r, 'detail-prev').props.disabled).toBe(false);
    expect(pressable(r, 'detail-next').props.disabled).toBe(true);
    // 同口径：一次切换只多一次 getDiaryById，无重复请求
    expect(mockedGetDiaryById).toHaveBeenCalledTimes(2);
    // 新日记到达后回到顶部（沿用切换后从顶部开始阅读的既有行为）
    expect(scrollToSpy).toHaveBeenCalledWith({ y: 0, animated: false });
  });

  it('从编辑返回重新 focus：旧内容先留着，重新读库后就地替换，不出现整屏加载态（E02-REQ-14）', async () => {
    const scrollToSpy = jest.spyOn(ScrollView.prototype, 'scrollTo');
    const firstLoad = createDeferred<DiaryEntry | null>();
    mockedGetDiaryById.mockReturnValueOnce(firstLoad.promise);

    const r = await mount();
    await settleDeferred(firstLoad, diaryA());
    expect(text(r)).toContain('旧日记标题');
    scrollToSpy.mockClear();

    const reload = createDeferred<DiaryEntry | null>();
    mockedGetDiaryById.mockReturnValueOnce(reload.promise);

    // 模拟 Editor 关闭、Detail 重新获得焦点
    mockFocusState.tick += 1;
    await act(async () => {
      r.update(<DetailScreen />);
    });

    // 每次 focus 仍然重新读库
    expect(mockedGetDiaryById).toHaveBeenCalledTimes(2);
    expect(mockedGetDiaryById).toHaveBeenLastCalledWith('diary-a');
    expect(mockedGetAdjacentDiaryIds).toHaveBeenCalledTimes(2);
    // 返回瞬间保留旧帧 + 细进度；没有整屏「加载中...」
    expect(text(r)).toContain('旧日记标题');
    expect(hasTestId(r, 'detail-loading-progress')).toBe(true);
    expect(hasTestId(r, 'detail-loading')).toBe(false);
    expect(text(r)).not.toContain('加载中...');

    await settleDeferred(reload, updatedDiaryA());

    expect(text(r)).toContain('改过的标题');
    expect(text(r)).toContain('改过的正文内容');
    expect(text(r)).not.toContain('旧日记标题');
    expect(hasTestId(r, 'detail-loading-progress')).toBe(false);
    expect(hasTestId(r, 'detail-error')).toBe(false);
    // 同一篇日记重新加载：保留阅读位置，不强制回顶
    expect(scrollToSpy).not.toHaveBeenCalled();
  });

  it('首次加载失败：显示错误信息、「重试」与「返回」；重试先回到加载态，成功后显示日记（E02-REQ-13）', async () => {
    mockedGetDiaryById.mockRejectedValueOnce(new Error('database down'));

    const r = await mount();
    await flush();

    expect(consoleErrorSpy).toHaveBeenCalledWith('Failed to load diary:', expect.any(Error));
    expect(hasTestId(r, 'detail-error-view')).toBe(true);
    expect(hasTestId(r, 'detail-loading')).toBe(false);
    expect(hasTestId(r, 'detail-loading-progress')).toBe(false);
    expect(text(r)).toContain('无法加载这篇日记');
    expect(hasTestId(r, 'detail-error-message')).toBe(true);
    expect(hasTestId(r, 'detail-retry')).toBe(true);
    expect(hasTestId(r, 'detail-error-back')).toBe(true);
    expect(text(r)).toContain('重试');
    expect(text(r)).toContain('返回');

    await press(r, 'detail-error-back');
    expect(mockNavigation.goBack).toHaveBeenCalledTimes(1);

    const retryLoad = createDeferred<DiaryEntry | null>();
    mockedGetDiaryById.mockReturnValueOnce(retryLoad.promise);
    mockedGetAdjacentDiaryIds.mockResolvedValueOnce({ prevId: null, nextId: 'diary-b' });

    await press(r, 'detail-retry');
    expect(mockedGetDiaryById).toHaveBeenCalledTimes(2);
    expect(mockedGetDiaryById).toHaveBeenLastCalledWith('diary-a');
    // 重试时仍没有可显示的上一帧 → 保留既有整屏加载态
    expect(hasTestId(r, 'detail-loading')).toBe(true);
    expect(hasTestId(r, 'detail-error-view')).toBe(false);
    expect(text(r)).toContain('加载中...');

    await settleDeferred(retryLoad, diaryA());

    expect(hasTestId(r, 'detail-loading')).toBe(false);
    expect(text(r)).toContain('旧日记标题');
    expect(hasTestId(r, 'detail-retry')).toBe(false);
  });

  it('日记缺失（getDiaryById 返回 null）同样进入可重试的错误态（E02-REQ-13）', async () => {
    mockedGetDiaryById.mockResolvedValueOnce(null);

    const r = await mount();
    await flush();

    expect(hasTestId(r, 'detail-error-view')).toBe(true);
    expect(text(r)).toContain('这篇日记不存在或已被删除');
    expect(hasTestId(r, 'detail-retry')).toBe(true);
    expect(hasTestId(r, 'detail-error-back')).toBe(true);

    // 缺失之后点重试：日记存在了就正常显示
    mockedGetDiaryById.mockResolvedValueOnce(diaryA());
    await press(r, 'detail-retry');
    expect(text(r)).toContain('旧日记标题');
    expect(hasTestId(r, 'detail-error-view')).toBe(false);
    expect(mockedGetDiaryById).toHaveBeenCalledTimes(2);
  });

  it('切换到已不存在的日记（null）：显示目标错误视图（不保留旧帧）+ 重试成功（E02-REQ-13）', async () => {
    mockedGetDiaryById.mockResolvedValueOnce(diaryA());
    const r = await mount();
    await flush();
    expect(text(r)).toContain('旧日记标题');

    mockedGetDiaryById.mockResolvedValueOnce(null);
    mockRouteState.diaryId = 'diary-b';
    await act(async () => {
      r.update(<DetailScreen />);
      await flushTicks();
    });

    // 失败的目标与旧帧不同：显示目标错误视图，不把旧帧留成持久错配状态
    expect(hasTestId(r, 'detail-error-view')).toBe(true);
    expect(text(r)).toContain('这篇日记不存在或已被删除');
    expect(text(r)).not.toContain('旧日记标题');
    expect(hasTestId(r, 'detail-error')).toBe(false);
    expect(hasTestId(r, 'detail-loading')).toBe(false);
    expect(hasTestId(r, 'detail-loading-progress')).toBe(false);
    expect(hasTestId(r, 'detail-retry')).toBe(true);
    expect(hasTestId(r, 'detail-error-back')).toBe(true);

    // 重试重新读取同一个目标；这次存在则显示新日记
    mockedGetDiaryById.mockResolvedValueOnce(diaryB());
    mockedGetAdjacentDiaryIds.mockResolvedValueOnce({ prevId: 'diary-a', nextId: null });
    await press(r, 'detail-retry');
    expect(mockedGetDiaryById).toHaveBeenLastCalledWith('diary-b');
    expect(text(r)).toContain('新日记标题');
    expect(hasTestId(r, 'detail-error-view')).toBe(false);
    expect(hasTestId(r, 'detail-error')).toBe(false);
  });

  it('切换失败（拒绝）：显示目标错误视图而不是旧帧；「重试」成功后就地显示新日记（E02-REQ-13）', async () => {
    const firstLoad = createDeferred<DiaryEntry | null>();
    mockedGetDiaryById.mockReturnValueOnce(firstLoad.promise);
    mockedGetAdjacentDiaryIds.mockResolvedValueOnce({ prevId: null, nextId: 'diary-b' });
    const r = await mount();
    await settleDeferred(firstLoad, diaryA());

    mockedGetDiaryById.mockRejectedValueOnce(new Error('boom'));
    mockRouteState.diaryId = 'diary-b';
    await act(async () => {
      r.update(<DetailScreen />);
      await flushTicks();
    });

    // 目标与旧帧不同 → 不保留旧帧 + 内联错误，而是目标错误视图
    expect(hasTestId(r, 'detail-error-view')).toBe(true);
    expect(text(r)).toContain('无法加载这篇日记');
    expect(text(r)).not.toContain('旧日记标题');
    expect(text(r)).not.toContain('旧日记标题的正文内容');
    expect(hasTestId(r, 'detail-error')).toBe(false);
    expect(hasTestId(r, 'detail-retry')).toBe(true);
    expect(hasTestId(r, 'detail-error-back')).toBe(true);
    expect(hasTestId(r, 'detail-loading')).toBe(false);
    expect(hasTestId(r, 'detail-loading-progress')).toBe(false);
    expect(text(r)).not.toContain('加载中...');

    // 返回仍然可用
    await press(r, 'detail-error-back');
    expect(mockNavigation.goBack).toHaveBeenCalledTimes(1);

    const retryLoad = createDeferred<DiaryEntry | null>();
    mockedGetDiaryById.mockReturnValueOnce(retryLoad.promise);
    mockedGetAdjacentDiaryIds.mockResolvedValueOnce({ prevId: 'diary-a', nextId: null });

    await press(r, 'detail-retry');
    expect(mockedGetDiaryById).toHaveBeenCalledTimes(3);
    expect(mockedGetDiaryById).toHaveBeenLastCalledWith('diary-b');
    // 旧帧已不再作为可显示的上一帧：重试期是整屏加载态
    expect(hasTestId(r, 'detail-loading')).toBe(true);
    expect(text(r)).not.toContain('旧日记标题');
    expect(hasTestId(r, 'detail-error-view')).toBe(false);

    await settleDeferred(retryLoad, diaryB());

    expect(text(r)).toContain('新日记标题');
    expect(text(r)).not.toContain('旧日记标题');
    expect(hasTestId(r, 'detail-error-view')).toBe(false);
    expect(hasTestId(r, 'detail-loading')).toBe(false);
    expect(hasTestId(r, 'detail-loading-progress')).toBe(false);
    expect(pressable(r, 'detail-prev').props.disabled).toBe(false);
  });

  it('旧的响应晚到不会覆盖较新的日记，也不会把 loading/error 状态改错（响应顺序守卫）', async () => {
    const slowA = createDeferred<DiaryEntry | null>();
    mockedGetDiaryById.mockReturnValueOnce(slowA.promise);

    const r = await mount();

    // 第一篇还在路上就切到第二篇
    const slowB = createDeferred<DiaryEntry | null>();
    mockedGetDiaryById.mockReturnValueOnce(slowB.promise);
    mockRouteState.diaryId = 'diary-b';
    await act(async () => {
      r.update(<DetailScreen />);
    });

    // 新请求先到
    await settleDeferred(slowB, diaryB());
    expect(text(r)).toContain('新日记标题');
    expect(hasTestId(r, 'detail-loading-progress')).toBe(false);

    // 旧请求后到：必须被丢弃
    await settleDeferred(slowA, diaryA());
    expect(text(r)).toContain('新日记标题');
    expect(text(r)).not.toContain('旧日记标题');
    expect(hasTestId(r, 'detail-loading-progress')).toBe(false);
    expect(hasTestId(r, 'detail-error')).toBe(false);
    expect(hasTestId(r, 'detail-loading')).toBe(false);

    // 旧请求晚到的失败也不能弹出错误
    const slowC = createDeferred<DiaryEntry | null>();
    mockedGetDiaryById.mockReturnValueOnce(slowC.promise);
    mockRouteState.diaryId = 'diary-c';
    await act(async () => {
      r.update(<DetailScreen />);
    });

    const slowD = createDeferred<DiaryEntry | null>();
    mockedGetDiaryById.mockReturnValueOnce(slowD.promise);
    mockRouteState.diaryId = 'diary-d';
    await act(async () => {
      r.update(<DetailScreen />);
    });

    await settleDeferred(slowD, diaryD());
    expect(text(r)).toContain('丁日记标题');
    expect(hasTestId(r, 'detail-loading-progress')).toBe(false);

    await rejectDeferred(slowC, new Error('late failure'));
    expect(text(r)).toContain('丁日记标题');
    expect(hasTestId(r, 'detail-error')).toBe(false);
    expect(hasTestId(r, 'detail-error-view')).toBe(false);
    expect(hasTestId(r, 'detail-loading-progress')).toBe(false);
    expect(consoleErrorSpy).not.toHaveBeenCalled();

    expect(mockedGetDiaryById.mock.calls.map((call) => call[0])).toEqual([
      'diary-a',
      'diary-b',
      'diary-c',
      'diary-d',
    ]);
  });

  it('切换待定期间：分享 / 编辑 / 删除与底部导航禁用，阅读与模式切换仍可用；到达后恢复并指向新日记', async () => {
    mockedGetDiaryById.mockResolvedValueOnce(diaryA());
    mockedGetAdjacentDiaryIds.mockResolvedValueOnce({ prevId: 'diary-prev', nextId: 'diary-b' });

    const r = await mount();
    await flush();
    expect(text(r)).toContain('旧日记标题');
    // 稳态：头部动作可用
    expect(pressable(r, 'detail-share').props.disabled).toBe(false);
    expect(pressable(r, 'detail-edit').props.disabled).toBe(false);
    expect(pressable(r, 'detail-delete').props.disabled).toBe(false);

    const pendingB = createDeferred<DiaryEntry | null>();
    mockedGetDiaryById.mockReturnValueOnce(pendingB.promise);
    mockedGetAdjacentDiaryIds.mockResolvedValueOnce({ prevId: 'diary-a', nextId: null });
    mockRouteState.diaryId = 'diary-b';
    await act(async () => {
      r.update(<DetailScreen />);
    });
    expect(hasTestId(r, 'detail-loading-progress')).toBe(true);

    // 头部动作与底部导航全部禁用
    expect(pressable(r, 'detail-share').props.disabled).toBe(true);
    expect(pressable(r, 'detail-edit').props.disabled).toBe(true);
    expect(pressable(r, 'detail-delete').props.disabled).toBe(true);
    expect(pressable(r, 'detail-prev').props.disabled).toBe(true);
    expect(pressable(r, 'detail-next').props.disabled).toBe(true);

    // 即便绕过 disabled 直接触发 onPress，也不会导航 / 编辑 / 打开确认 / 删除 / 用旧邻接导航
    await act(async () => {
      pressable(r, 'detail-share').props.onPress();
      pressable(r, 'detail-edit').props.onPress();
      pressable(r, 'detail-delete').props.onPress();
      pressable(r, 'detail-prev').props.onPress();
      pressable(r, 'detail-next').props.onPress();
    });
    expect(mockNavigation.navigate).not.toHaveBeenCalled();
    expect(hasTestId(r, 'mock-dialog')).toBe(false);
    expect(mockedDeleteDiary).not.toHaveBeenCalled();

    // 阅读 / 滚动 / 模式切换仍可用，旧帧与旧媒体仍显示
    expect(text(r)).toContain('旧日记标题');
    expect(text(r)).toContain('旧日记标题的正文内容');
    expect(r.root.findAll((node) => node.type === 'RCTScrollView').length).toBeGreaterThan(0);
    expect(uidAndTitle(r)).toEqual(['media-a-image:file:///media/a.jpg']);
    await press(r, 'detail-mode-toggle');
    expect(text(r)).toContain('精致');
    expect(text(r)).toContain('旧日记标题的正文内容');

    // 到达后：动作恢复，并且指向新显示的 diary-b
    await settleDeferred(pendingB, diaryB());
    expect(text(r)).toContain('新日记标题');
    expect(pressable(r, 'detail-share').props.disabled).toBe(false);
    expect(pressable(r, 'detail-edit').props.disabled).toBe(false);
    expect(pressable(r, 'detail-delete').props.disabled).toBe(false);
    await press(r, 'detail-edit');
    expect(mockNavigation.navigate).toHaveBeenLastCalledWith('Editor', { diaryId: 'diary-b' });
    await press(r, 'detail-share');
    expect(mockNavigation.navigate).toHaveBeenLastCalledWith('SharePreview', {
      diaryId: 'diary-b',
    });
  });

  it('删除确认守卫：切换目标时确认框自动关闭，旧确认处理器即使被调用也不会删除任何日记', async () => {
    mockedGetDiaryById.mockResolvedValueOnce(diaryA());
    const r = await mount();
    await flush();

    // 对显示中的 A 打开确认框，并记下当时的「删除」处理器
    await press(r, 'detail-delete');
    const staleConfirm = findDialog(r, '确认删除').props.dialogButtons[1].onPress as () => void;

    // 切到 B（待定）：route 目标变化 → 确认框自动关闭
    const pendingB = createDeferred<DiaryEntry | null>();
    mockedGetDiaryById.mockReturnValueOnce(pendingB.promise);
    mockRouteState.diaryId = 'diary-b';
    await act(async () => {
      r.update(<DetailScreen />);
    });
    expect(
      r.root.findAll(
        (n) => n.props?.testID === 'mock-dialog' && n.props?.dialogTitle === '确认删除',
      ),
    ).toHaveLength(0);

    // 即便旧处理器在竞态中被调用，也不会删除 A / B
    await act(async () => {
      await staleConfirm();
      await flushTicks();
    });
    expect(mockedDeleteDiary).not.toHaveBeenCalled();
    expect(mockedDeleteDiaryMedia).not.toHaveBeenCalled();
    expect(mockNavigation.goBack).not.toHaveBeenCalled();

    // B 到达后确认框保持关闭；重新打开后正常删除的是 B
    await settleDeferred(pendingB, diaryB());
    expect(text(r)).toContain('新日记标题');
    await press(r, 'detail-delete');
    await pressDialogButton(r, '确认删除', 1);
    expect(mockedDeleteDiary).toHaveBeenCalledWith('diary-b');
    expect(mockedDeleteDiaryMedia).toHaveBeenCalledWith(diaryB().media);
    expect(mockNavigation.goBack).toHaveBeenCalledTimes(1);
  });

  it('同一篇重新加载失败（如编辑返回）：保留旧帧 + 内联错误，不出现整屏 loading；「重试」成功后更新', async () => {
    mockedGetDiaryById.mockResolvedValueOnce(diaryA());
    const r = await mount();
    await flush();
    expect(text(r)).toContain('旧日记标题');

    mockedGetDiaryById.mockRejectedValueOnce(new Error('reload failed'));
    mockFocusState.tick += 1;
    await act(async () => {
      r.update(<DetailScreen />);
      await flushTicks();
    });

    // 目标仍是当前显示的这一篇 → 旧帧保留 + 内联错误卡，而不是整屏 loading / 错误视图
    expect(text(r)).toContain('旧日记标题');
    expect(text(r)).toContain('旧日记标题的正文内容');
    expect(hasTestId(r, 'detail-error')).toBe(true);
    expect(text(r)).toContain('无法加载这篇日记');
    expect(hasTestId(r, 'detail-error-view')).toBe(false);
    expect(hasTestId(r, 'detail-loading')).toBe(false);
    expect(text(r)).not.toContain('加载中...');
    expect(hasTestId(r, 'detail-loading-progress')).toBe(false);
    // 仍是同一篇：头部动作保持可用（编辑返回后不会指向别的日记）
    expect(pressable(r, 'detail-share').props.disabled).toBe(false);
    expect(pressable(r, 'detail-edit').props.disabled).toBe(false);
    expect(pressable(r, 'detail-delete').props.disabled).toBe(false);

    // 内联错误卡的「重试」：旧帧继续保留 + 细进度，成功后更新内容
    const retryLoad = createDeferred<DiaryEntry | null>();
    mockedGetDiaryById.mockReturnValueOnce(retryLoad.promise);
    await press(r, 'detail-retry');
    expect(mockedGetDiaryById).toHaveBeenCalledTimes(3);
    expect(mockedGetDiaryById).toHaveBeenLastCalledWith('diary-a');
    expect(hasTestId(r, 'detail-error')).toBe(false);
    expect(hasTestId(r, 'detail-loading-progress')).toBe(true);
    expect(text(r)).toContain('旧日记标题');

    await settleDeferred(retryLoad, updatedDiaryA());
    expect(text(r)).toContain('改过的标题');
    expect(text(r)).toContain('改过的正文内容');
    expect(hasTestId(r, 'detail-loading-progress')).toBe(false);
    expect(hasTestId(r, 'detail-error')).toBe(false);
  });

  it('同一篇重新加载失败后再切走：切换首帧即显示进度，旧错误不会显示在新目标上（loadError targetId）', async () => {
    mockedGetDiaryById.mockResolvedValueOnce(diaryA());
    const r = await mount();
    await flush();
    expect(text(r)).toContain('旧日记标题');

    // 1) 同一篇 refocus 失败 → 旧帧 + 内联错误
    mockedGetDiaryById.mockRejectedValueOnce(new Error('reload failed'));
    mockFocusState.tick += 1;
    await act(async () => {
      r.update(<DetailScreen />);
      await flushTicks();
    });
    expect(hasTestId(r, 'detail-error')).toBe(true);
    expect(text(r)).toContain('无法加载这篇日记');

    // 2) 暂停 focus effect：只渲染路由切换后的第一帧（新请求尚未发出）
    const pendingB = createDeferred<DiaryEntry | null>();
    mockedGetDiaryById.mockReturnValueOnce(pendingB.promise);
    mockedGetAdjacentDiaryIds.mockResolvedValueOnce({ prevId: 'diary-a', nextId: null });
    mockFocusState.pending = [];
    mockFocusState.paused = true;
    mockRouteState.diaryId = 'diary-b';
    await act(async () => {
      r.update(<DetailScreen />);
    });

    // 首帧：旧错误属于 diary-a，不能显示在新目标 diary-b 上；进度条必须出现
    expect(hasTestId(r, 'detail-loading-progress')).toBe(true);
    expect(hasTestId(r, 'detail-error')).toBe(false);
    expect(text(r)).not.toContain('无法加载这篇日记');
    expect(text(r)).toContain('旧日记标题');
    expect(mockedGetDiaryById).toHaveBeenCalledTimes(2);
    expect(mockFocusState.pending).toHaveLength(1);

    // 3) 恢复 focus effect：新的目标请求发出，到达后替换
    mockFocusState.paused = false;
    mockFocusState.tick += 1;
    await act(async () => {
      r.update(<DetailScreen />);
    });
    expect(mockedGetDiaryById).toHaveBeenCalledTimes(3);
    expect(mockedGetDiaryById).toHaveBeenLastCalledWith('diary-b');
    expect(hasTestId(r, 'detail-loading-progress')).toBe(true);
    expect(text(r)).toContain('旧日记标题');

    await settleDeferred(pendingB, diaryB());
    expect(text(r)).toContain('新日记标题');
    expect(text(r)).not.toContain('旧日记标题');
    expect(hasTestId(r, 'detail-loading-progress')).toBe(false);
    expect(hasTestId(r, 'detail-error')).toBe(false);
    expect(hasTestId(r, 'detail-error-view')).toBe(false);
  });

  it('getAdjacentDiaryIds 拒绝同样按加载失败处理：错误视图 + 重试，切换时也不留旧帧（E02-REQ-13）', async () => {
    mockedGetDiaryById.mockResolvedValueOnce(diaryA());
    mockedGetAdjacentDiaryIds.mockRejectedValueOnce(new Error('adjacent failed'));

    const r = await mount();
    await flush();

    // 首次加载：相邻查询拒绝 → 整个加载失败，错误视图 + 重试（不显示半成品帧）
    expect(hasTestId(r, 'detail-error-view')).toBe(true);
    expect(text(r)).toContain('无法加载这篇日记');
    expect(text(r)).not.toContain('旧日记标题');
    expect(hasTestId(r, 'detail-retry')).toBe(true);

    // 重试成功：两侧查询都返回后正常显示，底部导航可用
    mockedGetDiaryById.mockResolvedValueOnce(diaryA());
    mockedGetAdjacentDiaryIds.mockResolvedValueOnce({ prevId: null, nextId: 'diary-b' });
    await press(r, 'detail-retry');
    expect(text(r)).toContain('旧日记标题');
    expect(hasTestId(r, 'detail-error-view')).toBe(false);
    expect(pressable(r, 'detail-next').props.disabled).toBe(false);

    // 切换时 getDiaryById 成功但相邻查询拒绝：同样进入目标错误视图，不保留旧帧
    mockedGetDiaryById.mockResolvedValueOnce(diaryB());
    mockedGetAdjacentDiaryIds.mockRejectedValueOnce(new Error('adjacent failed again'));
    mockRouteState.diaryId = 'diary-b';
    await act(async () => {
      r.update(<DetailScreen />);
      await flushTicks();
    });
    expect(hasTestId(r, 'detail-error-view')).toBe(true);
    expect(text(r)).toContain('无法加载这篇日记');
    expect(text(r)).not.toContain('旧日记标题');
    expect(text(r)).not.toContain('新日记标题');
    expect(hasTestId(r, 'detail-retry')).toBe(true);
  });

  it('OKR-2：每次 focus 仍是 2 个 DB 调用；切换 / 编辑返回的 render-commit 计数与基线一致，期间没有整屏 loading', async () => {
    let commits = 0;
    const onRender = () => {
      commits += 1;
    };
    const profiled = (): ReactElement => (
      <Profiler id="detail" onRender={onRender}>
        <DetailScreen />
      </Profiler>
    );

    mockedGetDiaryById.mockResolvedValueOnce(diaryA());
    mockedGetAdjacentDiaryIds.mockResolvedValueOnce({ prevId: null, nextId: 'diary-b' });
    const r = await mount(profiled());
    await flush();
    expect(text(r)).toContain('旧日记标题');
    const mountCommits = commits;
    // 基线同口径：每次 focus = getDiaryById×1 + getAdjacentDiaryIds×1 = 2
    expect(mockedGetDiaryById).toHaveBeenCalledTimes(1);
    expect(mockedGetAdjacentDiaryIds).toHaveBeenCalledTimes(1);

    // —— 切换 A → B ——
    commits = 0;
    const pendingB = createDeferred<DiaryEntry | null>();
    mockedGetDiaryById.mockReturnValueOnce(pendingB.promise);
    mockedGetAdjacentDiaryIds.mockResolvedValueOnce({ prevId: 'diary-a', nextId: null });
    mockRouteState.diaryId = 'diary-b';
    await act(async () => {
      r.update(profiled());
    });
    const switchPendingCommits = commits;
    expect(mockedGetDiaryById).toHaveBeenCalledTimes(2);
    expect(mockedGetAdjacentDiaryIds).toHaveBeenCalledTimes(2);
    expect(hasTestId(r, 'detail-loading-progress')).toBe(true);
    expect(hasTestId(r, 'detail-loading')).toBe(false);
    expect(text(r)).not.toContain('加载中...');
    await settleDeferred(pendingB, diaryB());
    const switchTotalCommits = commits;
    expect(text(r)).toContain('新日记标题');

    // —— 编辑返回（同 id refocus）——
    commits = 0;
    const reload = createDeferred<DiaryEntry | null>();
    mockedGetDiaryById.mockReturnValueOnce(reload.promise);
    mockedGetAdjacentDiaryIds.mockResolvedValueOnce({ prevId: 'diary-a', nextId: null });
    mockFocusState.tick += 1;
    await act(async () => {
      r.update(profiled());
    });
    const refocusPendingCommits = commits;
    expect(mockedGetDiaryById).toHaveBeenCalledTimes(3);
    expect(mockedGetAdjacentDiaryIds).toHaveBeenCalledTimes(3);
    expect(hasTestId(r, 'detail-loading-progress')).toBe(true);
    expect(hasTestId(r, 'detail-loading')).toBe(false);
    await settleDeferred(reload, makeDiary('diary-b', '改过的新日记标题'));
    const refocusTotalCommits = commits;
    expect(text(r)).toContain('改过的新日记标题');

    // 与基线 throwaway harness（git HEAD 版 DetailScreen，同一组 mock / Profiler / 场景）
    // 实测逐项一致：mount 3、切换 2+2=4、编辑返回 2+1=3 → 没有新增 render / DB 调用。
    expect(mountCommits).toBe(3);
    expect(switchPendingCommits).toBe(2);
    expect(switchTotalCommits).toBe(4);
    expect(refocusPendingCommits).toBe(2);
    expect(refocusTotalCommits).toBe(3);
  });

  it('保留既有详情行为：精致 / 随手记切换、取消删除、删除成功与删除失败提示', async () => {
    mockedGetDiaryById.mockResolvedValueOnce(diaryA());
    mockedGetAdjacentDiaryIds.mockResolvedValueOnce({ prevId: null, nextId: 'diary-b' });

    const r = await mount();
    await flush();

    // 精致模式 → 随手记 → 精致
    expect(text(r)).toContain('随手记');
    await press(r, 'detail-mode-toggle');
    expect(text(r)).toContain('精致');
    expect(text(r)).toContain('旧日记标题的正文内容');
    await press(r, 'detail-mode-toggle');
    expect(text(r)).toContain('随手记');
    // 模式切换只是本地状态变化，不额外触发读库（OKR-2：API 调用次数不增加）
    expect(mockedGetDiaryById).toHaveBeenCalledTimes(1);

    // 取消删除：不调用 deleteDiary
    await press(r, 'detail-delete');
    await pressDialogButton(r, '确认删除', 0);
    expect(mockedDeleteDiary).not.toHaveBeenCalled();
    expect(mockedGetDiaryById).toHaveBeenCalledTimes(1);
    expect(
      r.root.findAll(
        (n) => n.props?.testID === 'mock-dialog' && n.props?.dialogTitle === '确认删除',
      ),
    ).toHaveLength(0);

    // 删除失败：显示「删除失败」错误弹窗，不返回
    mockedDeleteDiary.mockRejectedValueOnce(new Error('delete failed'));
    await press(r, 'detail-delete');
    await pressDialogButton(r, '确认删除', 1);
    expect(findDialog(r, '错误').props.dialogMessage).toBe('删除失败');
    expect(mockNavigation.goBack).not.toHaveBeenCalled();

    // 关闭错误弹窗后重试删除成功：删当前显示日记并返回
    await pressDialogButton(r, '错误', 0);
    await press(r, 'detail-delete');
    await pressDialogButton(r, '确认删除', 1);
    expect(mockedDeleteDiary).toHaveBeenLastCalledWith('diary-a');
    expect(mockedDeleteDiaryMedia).toHaveBeenLastCalledWith(diaryA().media);
    expect(mockNavigation.goBack).toHaveBeenCalledTimes(1);
  });
});
