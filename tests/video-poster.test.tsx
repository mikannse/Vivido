/**
 * E05.2 视频封面组件：有海报复用不生成；缺海报生成一次并持久化；失败回退；
 * 并发去重；卸载取消；旧的仅内存路径与未启用生成的 MediaPicker/MediaViewer 路径。
 *
 * 用内存文件系统跑真实的 storage/videoPoster 服务；mock 原生模块（expo-video、
 * expo-image、react-native-view-shot）与 database.updateMediaThumbnail。
 * 另含 INV-5 同口径调用计数：改前 2 次挂载 → 2 次生成；改后首见 1 次 + 重挂 0 次。
 */
import { act } from 'react';
import { create } from 'react-test-renderer';
import type { ReactElement } from 'react';
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer';
import { useVideoPlayer } from 'expo-video';
import { captureRef } from 'react-native-view-shot';
import { updateMediaThumbnail } from '../src/services/database';
import { VideoPoster } from '../src/components/VideoPoster';
import * as storage from '../src/services/storage';
import { getVideoPosterUri } from '../src/services/storage';
import { isVideoPosterInFlight } from '../src/services/videoPoster';

// ---------- 原生模块 mock ----------

const mockFiles = new Map<string, string>();

jest.mock('expo-file-system/legacy', () => ({
  getInfoAsync: jest.fn(async (uri: string) => ({ exists: mockFiles.has(uri) })),
  copyAsync: jest.fn(async ({ from, to }: { from: string; to: string }) => {
    if (!mockFiles.has(from)) throw new Error(`missing source: ${from}`);
    mockFiles.set(to, mockFiles.get(from)!);
  }),
  deleteAsync: jest.fn(async (uri: string) => {
    mockFiles.delete(uri);
  }),
  moveAsync: jest.fn(async ({ from, to }: { from: string; to: string }) => {
    if (!mockFiles.has(from)) throw new Error(`missing source: ${from}`);
    mockFiles.set(to, mockFiles.get(from)!);
    mockFiles.delete(from);
  }),
  makeDirectoryAsync: jest.fn(async () => {}),
  documentDirectory: 'file:///documents/',
}));

jest.mock('expo-video', () => ({
  useVideoPlayer: jest.fn(),
}));

const mockImageState = { autoDisplay: true };

jest.mock('expo-image', () => {
  const actualReact = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  function MockImage(props: Record<string, unknown>) {
    const { source, onDisplay, ...rest } = props;
    const isSharedRef =
      Boolean(source) && typeof source === 'object' && !('uri' in (source as object));
    actualReact.useEffect(() => {
      if (isSharedRef && typeof onDisplay === 'function' && mockImageState.autoDisplay) {
        (onDisplay as () => void)();
      }
    }, [source, onDisplay, isSharedRef]);
    return actualReact.createElement(View, { ...rest, source, onDisplay } as never);
  }
  return { Image: MockImage };
});

jest.mock('react-native-view-shot', () => ({
  captureRef: jest.fn(),
}));

jest.mock('../src/services/database', () => ({
  updateMediaThumbnail: jest.fn(),
}));

const mockedUseVideoPlayer = jest.mocked(useVideoPlayer);
const mockedCaptureRef = jest.mocked(captureRef);
const mockedUpdateMediaThumbnail = jest.mocked(updateMediaThumbnail);

// ---------- 测试辅助 ----------

interface MockSharedRef {
  __sharedRef: string;
  release: jest.Mock;
}

interface MockPlayer {
  source: unknown;
  generateThumbnailsAsync: jest.Mock;
  release: jest.Mock;
}

let mockPlayers: MockPlayer[] = [];
let mockSharedRefs: MockSharedRef[] = [];
let mockCaptureTargets: unknown[] = [];
let mockGenerateImpl: (
  times: number[],
  options?: { maxWidth?: number; maxHeight?: number },
) => Promise<unknown[]>;
let mockCaptureSeq = 0;

const makeSharedRef = (): MockSharedRef => ({
  __sharedRef: `shared-${mockSharedRefs.length + 1}`,
  release: jest.fn(),
});

const installDefaultGenerate = (): void => {
  mockGenerateImpl = async () => {
    const shared = makeSharedRef();
    mockSharedRefs.push(shared);
    return [shared];
  };
};

const deferred = <T,>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
} => {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const flushTicks = async (turns = 12): Promise<void> => {
  for (let i = 0; i < turns; i += 1) await Promise.resolve();
};

/** act 内部反复让微任务/副作用/重渲染跑几轮，直到异步海报链路 settle。 */
const settle = async (rounds = 8): Promise<void> => {
  for (let i = 0; i < rounds; i += 1) {
    await act(async () => {
      await flushTicks(12);
    });
  }
};

let renderers: ReactTestRenderer[] = [];

const mount = async (element: ReactElement): Promise<ReactTestRenderer> => {
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = create(element);
    await flushTicks(12);
  });
  renderers.push(renderer);
  await settle();
  return renderer;
};

const unmount = async (renderer: ReactTestRenderer): Promise<void> => {
  const index = renderers.indexOf(renderer);
  if (index >= 0) renderers.splice(index, 1);
  await act(async () => {
    renderer.unmount();
    await flushTicks(8);
  });
  await settle(3);
};

const byTestId = (renderer: ReactTestRenderer, testID: string): ReactTestInstance[] =>
  renderer.root.findAll((node) => node.props?.testID === testID);

const posterProps = (overrides: Record<string, unknown> = {}) => ({
  mediaId: 'media-v1',
  videoUri: 'file:///picker/clip.mp4',
  enableGeneratedThumbnail: true,
  ...overrides,
});

let consoleWarnSpy: jest.SpyInstance;
let warnMessages: string[];

beforeEach(() => {
  jest.clearAllMocks();
  mockFiles.clear();
  mockPlayers = [];
  mockSharedRefs = [];
  mockCaptureSeq = 0;
  mockImageState.autoDisplay = true;
  installDefaultGenerate();

  mockedUseVideoPlayer.mockImplementation((source: unknown) => {
    const player: MockPlayer = {
      source,
      generateThumbnailsAsync: jest.fn((times: number[], options?: unknown) =>
        mockGenerateImpl(times, options as { maxWidth?: number; maxHeight?: number } | undefined),
      ),
      release: jest.fn(),
    };
    mockPlayers.push(player);
    return player as never;
  });

  mockCaptureTargets = [];
  mockedCaptureRef.mockImplementation(async (target: unknown) => {
    mockCaptureTargets.push((target as { current?: unknown }).current);
    mockCaptureSeq += 1;
    const uri = `file:///tmp/video-poster-capture-${mockCaptureSeq}.jpg`;
    mockFiles.set(uri, 'jpeg-bytes');
    return uri;
  });
  mockedUpdateMediaThumbnail.mockResolvedValue(true);

  warnMessages = [];
  consoleWarnSpy = jest.spyOn(console, 'warn').mockImplementation((...args: unknown[]) => {
    warnMessages.push(args.map((arg) => String(arg)).join(' '));
  });
});

afterEach(async () => {
  // 卸载所有仍挂着的根，清掉 8s onDisplay 超时定时器等。
  const remaining = [...renderers];
  renderers = [];
  for (const renderer of remaining) {
    await act(async () => {
      renderer.unmount();
      await flushTicks(4);
    });
  }
  await settle(1);
  consoleWarnSpy.mockRestore();
});

const totalGenerateCalls = (): number =>
  mockPlayers.reduce((sum, player) => sum + player.generateThumbnailsAsync.mock.calls.length, 0);

describe('视频封面：复用已存海报（E05-REQ-08）', () => {
  it('有 stored thumbnail（文件存在）：不创建 player、不 generate、不截图，直接显示该 URI', async () => {
    const stored = getVideoPosterUri('media-v1');
    mockFiles.set(stored, 'stored-jpeg');
    const renderer = await mount(<VideoPoster {...posterProps({ thumbnailUri: stored })} />);

    expect(mockedUseVideoPlayer).not.toHaveBeenCalled();
    expect(totalGenerateCalls()).toBe(0);
    expect(mockedCaptureRef).not.toHaveBeenCalled();
    expect(mockedUpdateMediaThumbnail).not.toHaveBeenCalled();

    const images = byTestId(renderer, 'video-poster-image');
    expect(images.length).toBeGreaterThan(0);
    expect(images[0].props.source).toEqual({ uri: stored });
    expect(byTestId(renderer, 'video-poster-fallback')).toHaveLength(0);
  });

  it('同一实例换视频（mediaId/videoUri 变化）：不沿用上一个视频的本地海报，为新视频重新生成', async () => {
    const renderer = await mount(<VideoPoster {...posterProps()} />);
    const posterA = getVideoPosterUri('media-v1');
    expect(byTestId(renderer, 'video-poster-image')[0].props.source).toEqual({ uri: posterA });
    expect(totalGenerateCalls()).toBe(1);

    await act(async () => {
      renderer.update(
        <VideoPoster
          mediaId="media-v2"
          videoUri="file:///picker/clip-2.mp4"
          enableGeneratedThumbnail
        />,
      );
      await flushTicks(12);
    });
    await settle();

    const posterB = getVideoPosterUri('media-v2');
    expect(posterB).not.toBe(posterA);
    expect(mockFiles.has(posterB)).toBe(true);
    expect(totalGenerateCalls()).toBe(2);
    const images = byTestId(renderer, 'video-poster-image');
    expect(images.length).toBeGreaterThan(0);
    expect(images[0].props.source).toEqual({ uri: posterB });
  });

  it('缺 thumbnail 但确定性海报文件已存在（旧 diary 对象）：复用文件、零生成、不建 player', async () => {
    const posterUri = getVideoPosterUri('media-v1');
    mockFiles.set(posterUri, 'stored-jpeg');
    const onPersisted = jest.fn();
    const onSettled = jest.fn();

    const renderer = await mount(
      <VideoPoster
        {...posterProps({ onPosterPersisted: onPersisted, onPosterSettled: onSettled })}
      />,
    );

    expect(mockedUseVideoPlayer).not.toHaveBeenCalled();
    expect(totalGenerateCalls()).toBe(0);
    expect(mockedCaptureRef).not.toHaveBeenCalled();
    // 复用文件的同时把缺失的 thumbnail 补写回 DB。
    expect(mockedUpdateMediaThumbnail).toHaveBeenCalledTimes(1);
    expect(mockedUpdateMediaThumbnail).toHaveBeenCalledWith('media-v1', posterUri);
    expect(onPersisted).toHaveBeenCalledWith(posterUri);
    expect(onSettled).toHaveBeenCalledWith(posterUri);
    expect(byTestId(renderer, 'video-poster-image')[0].props.source).toEqual({ uri: posterUri });
  });
});

describe('视频封面：首见补全（E05-REQ-07 / E05-REQ-06 链路）', () => {
  it('缺失海报首次挂载：generate 1 次 → onDisplay → 截纯图片节点 → JPEG 落 media 目录 → 写 DB → 显示文件 URI', async () => {
    const onPersisted = jest.fn();
    const onSettled = jest.fn();
    const renderer = await mount(
      <VideoPoster
        {...posterProps({ onPosterPersisted: onPersisted, onPosterSettled: onSettled })}
      />,
    );

    const posterUri = getVideoPosterUri('media-v1');

    expect(mockedUseVideoPlayer).toHaveBeenCalledWith('file:///picker/clip.mp4');
    // 生成器每次重渲染都会调用 useVideoPlayer hook（真实 expo-video 按 source 复用
    // 同一个 player），所以对生成次数只统计 generateThumbnailsAsync。
    expect(totalGenerateCalls()).toBe(1);
    expect(mockPlayers[0].generateThumbnailsAsync).toHaveBeenCalledWith([0.1], {
      maxWidth: 1200,
      maxHeight: 1200,
    });

    // 截图：目标是被 collapsable={false} 的纯图片节点，参数为 JPEG/0.9/tmpfile。
    expect(mockedCaptureRef).toHaveBeenCalledTimes(1);
    const options = mockedCaptureRef.mock.calls[0][1];
    expect(options).toEqual({ format: 'jpg', quality: 0.9, result: 'tmpfile' });

    const captured = mockCaptureTargets[0] as
      { props?: { testID?: string; children?: unknown } } | undefined;
    expect(captured?.props?.testID).toBe('video-poster-capture');
    // 捕获节点只包住图片：播放按钮覆盖层是外层兄弟节点，不在被截取的子树里。
    const capturedChildren = JSON.stringify(captured?.props?.children ?? null);
    expect(capturedChildren).toContain('video-poster-generated-image');
    expect(capturedChildren).not.toContain('video-poster-overlay');
    // 播放覆盖层仍显示在最终海报上（只是不入镜）。
    expect(byTestId(renderer, 'video-poster-overlay').length).toBeGreaterThan(0);

    // 临时截图被搬进确定性文件并清理；DB 写入该 URI；回调都拿到 URI。
    expect(mockFiles.has(posterUri)).toBe(true);
    expect([...mockFiles.keys()].filter((key) => key.startsWith('file:///tmp/'))).toEqual([]);
    expect(mockedUpdateMediaThumbnail).toHaveBeenCalledTimes(1);
    expect(mockedUpdateMediaThumbnail).toHaveBeenCalledWith('media-v1', posterUri);
    expect(onPersisted).toHaveBeenCalledWith(posterUri);
    expect(onSettled).toHaveBeenCalledWith(posterUri);

    // 最终显示持久化后的文件 URI；内存 SharedRef 已释放；fallback 消失。
    const images = byTestId(renderer, 'video-poster-image');
    expect(images.length).toBeGreaterThan(0);
    expect(images[0].props.source).toEqual({ uri: posterUri });
    expect(byTestId(renderer, 'video-poster-fallback')).toHaveLength(0);
    expect(mockSharedRefs[0].release).toHaveBeenCalled();
  });

  it('INV-5 / OKR-5 同口径计数：改后首见 1 次生成；再次挂载（旧对象缺 thumbnail 或带 thumbnail）0 次', async () => {
    // 第一次挂载：缺海报 → 1 次生成。
    const first = await mount(<VideoPoster {...posterProps()} />);
    expect(totalGenerateCalls()).toBe(1);
    expect(mockedCaptureRef).toHaveBeenCalledTimes(1);
    const posterUri = getVideoPosterUri('media-v1');
    expect(mockFiles.has(posterUri)).toBe(true);
    await unmount(first);

    // 第二次挂载：diary 对象仍是旧的（没带 thumbnail）→ 确定性文件命中 → 0 次生成，
    // 连生成器都不挂载（不调用 useVideoPlayer）。
    mockedUseVideoPlayer.mockClear();
    const second = await mount(<VideoPoster {...posterProps()} />);
    expect(totalGenerateCalls()).toBe(1);
    expect(mockedCaptureRef).toHaveBeenCalledTimes(1);
    expect(mockedUseVideoPlayer).not.toHaveBeenCalled();
    expect(byTestId(second, 'video-poster-image')[0].props.source).toEqual({ uri: posterUri });
    await unmount(second);

    // 第三次挂载：正常从 DB 读到的 diary 带 thumbnail → 0 次生成、连 player 都不建。
    mockedUseVideoPlayer.mockClear();
    const third = await mount(<VideoPoster {...posterProps({ thumbnailUri: posterUri })} />);
    expect(totalGenerateCalls()).toBe(1);
    expect(mockedUseVideoPlayer).not.toHaveBeenCalled();
    expect(byTestId(third, 'video-poster-image')[0].props.source).toEqual({ uri: posterUri });
  });
});

describe('视频封面：并发去重（E05-REQ-12）', () => {
  it('两个视图同时请求同一缺失海报：只生成一次、只截图一次；两侧都拿到同一 URI 并显示', async () => {
    const pending = deferred<unknown[]>();
    mockGenerateImpl = jest.fn(() => pending.promise);
    const onPersistedA = jest.fn();
    const onSettledA = jest.fn();
    const onPersistedB = jest.fn();
    const onSettledB = jest.fn();

    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(
        <>
          <VideoPoster
            {...posterProps({
              onPosterPersisted: onPersistedA,
              onPosterSettled: onSettledA,
            })}
          />
          <VideoPoster
            {...posterProps({
              onPosterPersisted: onPersistedB,
              onPosterSettled: onSettledB,
            })}
          />
        </>,
      );
      await flushTicks(12);
    });
    renderers.push(renderer);
    await settle();

    // 两个视图都渲染了生成器（各自调用 useVideoPlayer hook），但只有第一个真正
    // 调用 generateThumbnailsAsync（另一个 await 同一条 in-flight Promise）。
    expect(mockedUseVideoPlayer).toHaveBeenCalledWith('file:///picker/clip.mp4');
    expect(totalGenerateCalls()).toBe(1);
    expect(isVideoPosterInFlight('media-v1')).toBe(true);

    const shared = makeSharedRef();
    mockSharedRefs.push(shared);
    await act(async () => {
      pending.resolve([shared]);
      await flushTicks(12);
    });
    await settle();

    const posterUri = getVideoPosterUri('media-v1');
    expect(totalGenerateCalls()).toBe(1);
    expect(mockedCaptureRef).toHaveBeenCalledTimes(1);
    expect(mockedUpdateMediaThumbnail).toHaveBeenCalledTimes(1);
    expect(onPersistedA).toHaveBeenCalledWith(posterUri);
    expect(onSettledA).toHaveBeenCalledWith(posterUri);
    expect(onPersistedB).toHaveBeenCalledWith(posterUri);
    expect(onSettledB).toHaveBeenCalledWith(posterUri);
    expect(mockFiles.has(posterUri)).toBe(true);
    expect(isVideoPosterInFlight('media-v1')).toBe(false);

    const images = byTestId(renderer, 'video-poster-image');
    expect(images.length).toBeGreaterThanOrEqual(2);
    for (const image of images) {
      expect(image.props.source).toEqual({ uri: posterUri });
    }
    expect(byTestId(renderer, 'video-poster-fallback')).toHaveLength(0);
  });
});

describe('视频封面：失败回退（E05-REQ-09）', () => {
  it('generateThumbnailsAsync 拒绝：显示「视频 / 点击播放」fallback，不写 DB/文件；之后重新挂载可重试成功', async () => {
    mockGenerateImpl = async () => {
      throw new Error('decode failed');
    };
    const onPersisted = jest.fn();
    const onSettled = jest.fn();

    const first = await mount(
      <VideoPoster
        {...posterProps({ onPosterPersisted: onPersisted, onPosterSettled: onSettled })}
      />,
    );
    const posterUri = getVideoPosterUri('media-v1');

    expect(totalGenerateCalls()).toBe(1);
    expect(consoleWarnSpy).toHaveBeenCalledWith(
      'Failed to generate video poster:',
      expect.any(Error),
    );
    expect(mockedCaptureRef).not.toHaveBeenCalled();
    expect(mockedUpdateMediaThumbnail).not.toHaveBeenCalled();
    expect(onPersisted).not.toHaveBeenCalled();
    expect(onSettled).toHaveBeenCalledWith(null);
    expect(mockFiles.has(posterUri)).toBe(false);
    expect(byTestId(first, 'video-poster-fallback').length).toBeGreaterThan(0);
    expect(JSON.stringify(first.toJSON())).toContain('点击播放');
    expect(byTestId(first, 'video-poster-image')).toHaveLength(0);
    expect(isVideoPosterInFlight('media-v1')).toBe(false);

    await unmount(first);

    // 失败不永久缓存：下一次挂载重新生成并成功。
    installDefaultGenerate();
    const onPersistedRetry = jest.fn();
    const second = await mount(
      <VideoPoster {...posterProps({ onPosterPersisted: onPersistedRetry })} />,
    );
    expect(totalGenerateCalls()).toBe(2);
    expect(mockedCaptureRef).toHaveBeenCalledTimes(1);
    expect(mockFiles.has(posterUri)).toBe(true);
    expect(onPersistedRetry).toHaveBeenCalledWith(posterUri);
    expect(byTestId(second, 'video-poster-image')[0].props.source).toEqual({ uri: posterUri });
  });

  it('view-shot 截图失败：释放 native 缩略图并回退 fallback，不留下海报文件/DB 写入', async () => {
    mockedCaptureRef.mockRejectedValueOnce(new Error('view-shot failed'));
    const onPersisted = jest.fn();
    const onSettled = jest.fn();

    const renderer = await mount(
      <VideoPoster
        {...posterProps({ onPosterPersisted: onPersisted, onPosterSettled: onSettled })}
      />,
    );
    const posterUri = getVideoPosterUri('media-v1');

    expect(totalGenerateCalls()).toBe(1);
    expect(mockSharedRefs[0].release).toHaveBeenCalled();
    expect(mockFiles.has(posterUri)).toBe(false);
    expect(mockedUpdateMediaThumbnail).not.toHaveBeenCalled();
    expect(onPersisted).not.toHaveBeenCalled();
    expect(onSettled).toHaveBeenCalledWith(null);
    expect(byTestId(renderer, 'video-poster-fallback').length).toBeGreaterThan(0);
    expect(byTestId(renderer, 'video-poster-image')).toHaveLength(0);
    expect(warnMessages.join('\n')).toContain('Failed to generate video poster');
  });

  it('generate 返回空数组：回退 fallback，不截图不写库', async () => {
    mockGenerateImpl = async () => [];
    const onSettled = jest.fn();
    const renderer = await mount(<VideoPoster {...posterProps({ onPosterSettled: onSettled })} />);

    expect(mockedCaptureRef).not.toHaveBeenCalled();
    expect(mockedUpdateMediaThumbnail).not.toHaveBeenCalled();
    expect(onSettled).toHaveBeenCalledWith(null);
    expect(byTestId(renderer, 'video-poster-fallback').length).toBeGreaterThan(0);
    expect(byTestId(renderer, 'video-poster-image')).toHaveLength(0);
  });
});

describe('视频封面：卸载/取消与旧路径', () => {
  it('发起方在生成中卸载：仍挂载的跟随者自动恢复（自己重试一次），最终显示持久化海报而不是永久 fallback', async () => {
    mockImageState.autoDisplay = false; // 手动控制 onDisplay，模拟「图片尚未显示」
    const onPersistedA = jest.fn();
    const onSettledA = jest.fn();
    const onPersistedB = jest.fn();
    const onSettledB = jest.fn();

    let rootA!: ReactTestRenderer;
    let rootB!: ReactTestRenderer;
    await act(async () => {
      rootA = create(
        <VideoPoster
          {...posterProps({ onPosterPersisted: onPersistedA, onPosterSettled: onSettledA })}
        />,
      );
      rootB = create(
        <VideoPoster
          {...posterProps({ onPosterPersisted: onPersistedB, onPosterSettled: onSettledB })}
        />,
      );
      await flushTicks(12);
    });
    renderers.push(rootA, rootB);
    await settle(4);

    expect(totalGenerateCalls()).toBe(1);
    expect(isVideoPosterInFlight('media-v1')).toBe(true);
    expect(byTestId(rootA, 'video-poster-generated-image').length).toBeGreaterThan(0);

    // A（首个执行任务的发起方）在 onDisplay 之前卸载：它的尝试被取消。
    const index = renderers.indexOf(rootA);
    if (index >= 0) renderers.splice(index, 1);
    await act(async () => {
      rootA.unmount();
      await flushTicks(12);
    });
    await settle(8);

    // 跟随者 B 仍挂载 → 自动恢复：确定性文件不存在 → 以自己为新发起方重试一次
    // （第二次 generate），不会永久停在 fallback。
    expect(onSettledA).not.toHaveBeenCalled();
    expect(onSettledB).not.toHaveBeenCalled();
    expect(totalGenerateCalls()).toBe(2);
    expect(isVideoPosterInFlight('media-v1')).toBe(true);
    expect(mockSharedRefs[0].release).toHaveBeenCalled();
    expect(mockFiles.has(getVideoPosterUri('media-v1'))).toBe(false);
    const generatedInB = byTestId(rootB, 'video-poster-generated-image')[0];
    expect(generatedInB).toBeDefined();
    expect(typeof generatedInB.props.onDisplay).toBe('function');

    // 手动触发 B 的生成图 onDisplay → 截屏 → 落盘 → DB → 成功。
    await act(async () => {
      (generatedInB.props.onDisplay as () => void)();
      await flushTicks(20);
    });
    await settle(10);

    const posterUri = getVideoPosterUri('media-v1');
    expect(totalGenerateCalls()).toBe(2);
    expect(mockedCaptureRef).toHaveBeenCalledTimes(1);
    expect(mockedUpdateMediaThumbnail).toHaveBeenCalledWith('media-v1', posterUri);
    expect(onPersistedB).toHaveBeenCalledWith(posterUri);
    expect(onSettledB).toHaveBeenCalledWith(posterUri);
    expect(mockFiles.has(posterUri)).toBe(true);
    expect(byTestId(rootB, 'video-poster-image')[0].props.source).toEqual({ uri: posterUri });
    expect(byTestId(rootB, 'video-poster-fallback')).toHaveLength(0);
    expect(isVideoPosterInFlight('media-v1')).toBe(false);

    // B 卸载后重新挂载：复用已存文件，0 次新生成。
    await unmount(rootB);
    const retry = await mount(<VideoPoster {...posterProps()} />);
    expect(totalGenerateCalls()).toBe(2);
    expect(byTestId(retry, 'video-poster-image')[0].props.source).toEqual({ uri: posterUri });
  });

  it('发起方在 DB 提交后卸载：跟随者仍拿到同一 URI 并显示，不重试、不删 DB 已引用的海报', async () => {
    const dbPending = deferred<boolean>();
    mockedUpdateMediaThumbnail.mockImplementationOnce(() => dbPending.promise);
    const onPersistedA = jest.fn();
    const onSettledA = jest.fn();
    const onPersistedB = jest.fn();
    const onSettledB = jest.fn();

    let rootA!: ReactTestRenderer;
    let rootB!: ReactTestRenderer;
    await act(async () => {
      rootA = create(
        <VideoPoster
          {...posterProps({ onPosterPersisted: onPersistedA, onPosterSettled: onSettledA })}
        />,
      );
      rootB = create(
        <VideoPoster
          {...posterProps({ onPosterPersisted: onPersistedB, onPosterSettled: onSettledB })}
        />,
      );
      await flushTicks(12);
    });
    renderers.push(rootA, rootB);
    await settle(8);

    const posterUri = getVideoPosterUri('media-v1');
    expect(totalGenerateCalls()).toBe(1);
    expect(mockFiles.has(posterUri)).toBe(true);
    expect(mockedUpdateMediaThumbnail).toHaveBeenCalledWith('media-v1', posterUri);

    // DB 写入在途：发起方 A 卸载 → 取消；DB 稍后确认写入成功。
    await act(async () => {
      rootA.unmount();
      await flushTicks(8);
    });
    await act(async () => {
      dbPending.resolve(true);
      await flushTicks(24);
    });
    await settle(10);

    expect(onSettledA).not.toHaveBeenCalled();
    expect(onPersistedB).toHaveBeenCalledWith(posterUri);
    expect(onSettledB).toHaveBeenCalledWith(posterUri);
    expect(totalGenerateCalls()).toBe(1);
    expect(mockFiles.has(posterUri)).toBe(true);
    expect(byTestId(rootB, 'video-poster-image')[0].props.source).toEqual({ uri: posterUri });
    expect(byTestId(rootB, 'video-poster-fallback')).toHaveLength(0);
    expect(isVideoPosterInFlight('media-v1')).toBe(false);
  });

  it('无 mediaId 的旧调用方：保持仅内存缩略图（生成并显示 SharedRef，不截图不落盘）', async () => {
    const renderer = await mount(
      <VideoPoster
        videoUri="file:///picker/clip.mp4"
        enableGeneratedThumbnail
        onPosterPersisted={jest.fn()}
        onPosterSettled={jest.fn()}
      />,
    );

    expect(totalGenerateCalls()).toBe(1);
    expect(mockedCaptureRef).not.toHaveBeenCalled();
    expect(mockedUpdateMediaThumbnail).not.toHaveBeenCalled();
    expect(byTestId(renderer, 'video-poster-generated-image').length).toBeGreaterThan(0);
    expect(byTestId(renderer, 'video-poster-fallback')).toHaveLength(0);
    expect(mockFiles.size).toBe(0);
  });

  it('未开启 enableGeneratedThumbnail（MediaPicker/MediaViewer 只消费）：不建 player、不生成，缺封面显示 fallback', async () => {
    const renderer = await mount(
      <VideoPoster
        mediaId="media-v1"
        videoUri="file:///picker/clip.mp4"
        enableGeneratedThumbnail={false}
      />,
    );

    expect(mockedUseVideoPlayer).not.toHaveBeenCalled();
    expect(totalGenerateCalls()).toBe(0);
    expect(mockedCaptureRef).not.toHaveBeenCalled();
    expect(byTestId(renderer, 'video-poster-fallback').length).toBeGreaterThan(0);
  });
});

describe('视频封面：stored thumbnail 有效性（快速评审 #5）', () => {
  it('stored thumbnail 文件缺失：当作没有海报 → 重新生成并显示（不渲染空白 Image）', async () => {
    const posterUri = getVideoPosterUri('media-v1');
    // 故意不把 posterUri 放进 mockFiles（文件丢失 / 被手工清理）。
    const onPersisted = jest.fn();
    const onSettled = jest.fn();

    const renderer = await mount(
      <VideoPoster
        {...posterProps({
          thumbnailUri: posterUri,
          onPosterPersisted: onPersisted,
          onPosterSettled: onSettled,
        })}
      />,
    );

    expect(totalGenerateCalls()).toBe(1);
    expect(mockedCaptureRef).toHaveBeenCalledTimes(1);
    expect(mockFiles.has(posterUri)).toBe(true);
    expect(onPersisted).toHaveBeenCalledWith(posterUri);
    expect(onSettled).toHaveBeenCalledWith(posterUri);

    const images = byTestId(renderer, 'video-poster-image');
    expect(images.length).toBeGreaterThan(0);
    expect(images[0].props.source).toEqual({ uri: posterUri });
    expect(byTestId(renderer, 'video-poster-fallback')).toHaveLength(0);
  });

  it('stored thumbnail 文件缺失且未开启生成：回退「视频 / 点击播放」fallback', async () => {
    const missing = getVideoPosterUri('media-v1');
    const renderer = await mount(
      <VideoPoster
        mediaId="media-v1"
        videoUri="file:///picker/clip.mp4"
        thumbnailUri={missing}
        enableGeneratedThumbnail={false}
      />,
    );

    expect(totalGenerateCalls()).toBe(0);
    expect(mockedUseVideoPlayer).not.toHaveBeenCalled();
    expect(byTestId(renderer, 'video-poster-image')).toHaveLength(0);
    expect(byTestId(renderer, 'video-poster-fallback').length).toBeGreaterThan(0);
    expect(JSON.stringify(renderer.toJSON())).toContain('点击播放');
  });

  it('stored Image onError（文件存在但无法解码/损坏）：标记无效 → 重新生成并显示', async () => {
    const corrupt = 'file:///documents/media/corrupt-thumb.jpg';
    mockFiles.set(corrupt, 'not-a-real-jpeg');
    const onPersisted = jest.fn();

    const renderer = await mount(
      <VideoPoster {...posterProps({ thumbnailUri: corrupt, onPosterPersisted: onPersisted })} />,
    );
    expect(totalGenerateCalls()).toBe(0);
    const storedImage = byTestId(renderer, 'video-poster-image')[0];
    expect(storedImage.props.source).toEqual({ uri: corrupt });

    await act(async () => {
      (storedImage.props.onError as () => void)();
      await flushTicks(16);
    });
    await settle(10);

    const posterUri = getVideoPosterUri('media-v1');
    expect(totalGenerateCalls()).toBe(1);
    expect(mockFiles.has(posterUri)).toBe(true);
    expect(onPersisted).toHaveBeenCalledWith(posterUri);
    const images = byTestId(renderer, 'video-poster-image');
    expect(images.length).toBeGreaterThan(0);
    expect(images[0].props.source).toEqual({ uri: posterUri });
    expect(byTestId(renderer, 'video-poster-fallback')).toHaveLength(0);
  });
});

describe('视频封面：取消发生在各阶段之后（快速评审 #1/#4）', () => {
  it('DB 提交后卸载：不删 DB 已引用的海报；下一次挂载直接复用（不 blank、不重新生成）', async () => {
    const dbPending = deferred<boolean>();
    mockedUpdateMediaThumbnail.mockImplementationOnce(() => dbPending.promise);
    const onSettled = jest.fn();

    const renderer = await mount(<VideoPoster {...posterProps({ onPosterSettled: onSettled })} />);
    const posterUri = getVideoPosterUri('media-v1');

    expect(totalGenerateCalls()).toBe(1);
    expect(mockFiles.has(posterUri)).toBe(true);
    expect(mockedUpdateMediaThumbnail).toHaveBeenCalledWith('media-v1', posterUri);
    expect(onSettled).not.toHaveBeenCalled();

    // DB 写入在途时卸载（取消）。
    await unmount(renderer);
    await act(async () => {
      dbPending.resolve(true);
      await flushTicks(24);
    });
    await settle(6);

    // DB 行已指向该海报 → 必须保留文件（否则 DB 引用一个不存在的 thumbnail）。
    expect(mockFiles.has(posterUri)).toBe(true);
    expect(onSettled).not.toHaveBeenCalled();

    // 下一次挂载（旧对象仍缺 thumbnail）：确定性文件命中 → 直接显示，0 次新生成。
    const second = await mount(<VideoPoster {...posterProps()} />);
    expect(totalGenerateCalls()).toBe(1);
    expect(byTestId(second, 'video-poster-image')[0].props.source).toEqual({ uri: posterUri });
    expect(byTestId(second, 'video-poster-fallback')).toHaveLength(0);
  });

  it('生成期间日记被删（DB 返回行不存在）：删掉刚写入的海报，回退 fallback（无孤儿文件）', async () => {
    mockedUpdateMediaThumbnail.mockResolvedValue(false);
    const onPersisted = jest.fn();
    const onSettled = jest.fn();
    const renderer = await mount(
      <VideoPoster
        {...posterProps({ onPosterPersisted: onPersisted, onPosterSettled: onSettled })}
      />,
    );
    const posterUri = getVideoPosterUri('media-v1');

    expect(totalGenerateCalls()).toBe(1);
    expect(mockedUpdateMediaThumbnail).toHaveBeenCalledWith('media-v1', posterUri);
    expect(mockFiles.has(posterUri)).toBe(false);
    expect(onPersisted).not.toHaveBeenCalled();
    expect(onSettled).toHaveBeenCalledWith(null);
    expect(byTestId(renderer, 'video-poster-fallback').length).toBeGreaterThan(0);
    expect(byTestId(renderer, 'video-poster-image')).toHaveLength(0);
    expect(isVideoPosterInFlight('media-v1')).toBe(false);
  });

  it('取消时 DB 返回行不存在（媒体已删）：刚写入的海报被删掉，不留孤儿', async () => {
    const dbPending = deferred<boolean>();
    mockedUpdateMediaThumbnail.mockImplementationOnce(() => dbPending.promise);
    const renderer = await mount(<VideoPoster {...posterProps()} />);
    const posterUri = getVideoPosterUri('media-v1');

    expect(mockFiles.has(posterUri)).toBe(true);
    await unmount(renderer);
    await act(async () => {
      dbPending.resolve(false);
      await flushTicks(24);
    });
    await settle(6);

    expect(mockFiles.has(posterUri)).toBe(false);
  });

  it('截屏在途卸载：临时截图被清理，不写最终文件 / 不写 DB / 不回调', async () => {
    const capture = deferred<string>();
    mockedCaptureRef.mockImplementationOnce(() => capture.promise);
    const onPersisted = jest.fn();
    const onSettled = jest.fn();
    const renderer = await mount(
      <VideoPoster
        {...posterProps({ onPosterPersisted: onPersisted, onPosterSettled: onSettled })}
      />,
    );
    const posterUri = getVideoPosterUri('media-v1');

    expect(mockedCaptureRef).toHaveBeenCalledTimes(1);
    await unmount(renderer);

    const tempUri = 'file:///tmp/late-capture.jpg';
    mockFiles.set(tempUri, 'jpeg-bytes');
    await act(async () => {
      capture.resolve(tempUri);
      await flushTicks(24);
    });
    await settle(6);

    expect(mockFiles.has(tempUri)).toBe(false);
    expect(mockFiles.has(posterUri)).toBe(false);
    expect(mockedUpdateMediaThumbnail).not.toHaveBeenCalled();
    expect(onPersisted).not.toHaveBeenCalled();
    expect(onSettled).not.toHaveBeenCalled();
  });

  it('落盘在途卸载（尚未写 DB）：保存完成后删掉新写入的海报，不写 DB / 不回调', async () => {
    const saveGate = deferred<void>();
    const originalSave = storage.saveVideoPoster;
    const saveSpy = jest
      .spyOn(storage, 'saveVideoPoster')
      .mockImplementation(async (mediaId, src) => {
        await saveGate.promise;
        return originalSave(mediaId, src);
      });
    try {
      const onPersisted = jest.fn();
      const onSettled = jest.fn();
      const renderer = await mount(
        <VideoPoster
          {...posterProps({ onPosterPersisted: onPersisted, onPosterSettled: onSettled })}
        />,
      );
      const posterUri = getVideoPosterUri('media-v1');

      expect(saveSpy).toHaveBeenCalledTimes(1);
      await unmount(renderer);

      await act(async () => {
        saveGate.resolve();
        await flushTicks(24);
      });
      await settle(8);

      expect(mockFiles.has(posterUri)).toBe(false);
      expect(mockedUpdateMediaThumbnail).not.toHaveBeenCalled();
      expect(onPersisted).not.toHaveBeenCalled();
      expect(onSettled).not.toHaveBeenCalled();
    } finally {
      saveSpy.mockRestore();
    }
  });
});

describe('视频封面：整体超时（快速评审 #3）', () => {
  it('generate 永不返回：10s 后 fallback + settled(null) + 注册表清空，之后重新挂载可重试成功', async () => {
    jest.useFakeTimers();
    try {
      mockGenerateImpl = jest.fn(() => new Promise<unknown[]>(() => {}));
      const onSettled = jest.fn();

      let renderer!: ReactTestRenderer;
      await act(async () => {
        renderer = create(<VideoPoster {...posterProps({ onPosterSettled: onSettled })} />);
        await flushTicks(12);
      });
      renderers.push(renderer);
      await settle(4);

      expect(totalGenerateCalls()).toBe(1);
      expect(isVideoPosterInFlight('media-v1')).toBe(true);
      expect(onSettled).not.toHaveBeenCalled();

      await act(async () => {
        await jest.advanceTimersByTimeAsync(10000);
        await flushTicks(24);
      });
      await settle(8);

      expect(onSettled).toHaveBeenCalledWith(null);
      expect(warnMessages.join('\n')).toContain('Video poster task timed out');
      expect(byTestId(renderer, 'video-poster-fallback').length).toBeGreaterThan(0);
      expect(isVideoPosterInFlight('media-v1')).toBe(false);
      expect(mockFiles.has(getVideoPosterUri('media-v1'))).toBe(false);

      // 超时不是永久失败：下一次挂载重新生成成功。
      installDefaultGenerate();
      const retry = await mount(<VideoPoster {...posterProps()} />);
      expect(totalGenerateCalls()).toBe(2);
      expect(byTestId(retry, 'video-poster-image')[0].props.source).toEqual({
        uri: getVideoPosterUri('media-v1'),
      });
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('视频封面：超时后底层操作才完成（快速评审 #3）', () => {
  it('超时后 captureRef 才返回：被放弃的尝试自行清掉临时截图，不悄悄落最终海报 / 不写 DB', async () => {
    jest.useFakeTimers();
    try {
      const capture = deferred<string>();
      mockedCaptureRef.mockImplementationOnce(() => capture.promise);
      const onSettled = jest.fn();

      let renderer!: ReactTestRenderer;
      await act(async () => {
        renderer = create(<VideoPoster {...posterProps({ onPosterSettled: onSettled })} />);
        await flushTicks(12);
      });
      renderers.push(renderer);
      await settle(4);
      expect(mockedCaptureRef).toHaveBeenCalledTimes(1);

      await act(async () => {
        await jest.advanceTimersByTimeAsync(10000);
        await flushTicks(24);
      });
      await settle(6);
      expect(onSettled).toHaveBeenCalledWith(null);
      expect(byTestId(renderer, 'video-poster-fallback').length).toBeGreaterThan(0);

      const lateTmp = 'file:///tmp/late-after-timeout.jpg';
      mockFiles.set(lateTmp, 'jpeg');
      await act(async () => {
        capture.resolve(lateTmp);
        await flushTicks(24);
      });
      await settle(8);

      expect(mockFiles.has(lateTmp)).toBe(false);
      expect(mockFiles.has(getVideoPosterUri('media-v1'))).toBe(false);
      expect(mockedUpdateMediaThumbnail).not.toHaveBeenCalled();
      expect(byTestId(renderer, 'video-poster-image')).toHaveLength(0);
    } finally {
      jest.useRealTimers();
    }
  });
});
