/**
 * E05.2 海报服务层：确定性文件检查 + 按 mediaId 的并发去重（INV-5 / E05-REQ-12）。
 * 不渲染组件；expo-file-system/legacy 用内存集合 mock，只关心存在性。
 */
import { getInfoAsync } from 'expo-file-system/legacy';
import {
  findStoredVideoPoster,
  isVideoPosterFileAvailable,
  isVideoPosterInFlight,
  runVideoPosterTask,
  VIDEO_POSTER_TASK_TIMEOUT_MS,
} from '../src/services/videoPoster';
import { getVideoPosterUri } from '../src/services/storage';

const mockFiles = new Set<string>();

jest.mock('expo-file-system/legacy', () => ({
  getInfoAsync: jest.fn(async (uri: string) => ({ exists: mockFiles.has(uri) })),
  copyAsync: jest.fn(),
  deleteAsync: jest.fn(),
  makeDirectoryAsync: jest.fn(),
  documentDirectory: 'file:///documents/',
}));

const mockedGetInfoAsync = jest.mocked(getInfoAsync);

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T | PromiseLike<T>) => void;
  reject: (reason?: unknown) => void;
}

const createDeferred = <T>(): Deferred<T> => {
  let resolve!: Deferred<T>['resolve'];
  let reject!: Deferred<T>['reject'];
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

let consoleWarnSpy: jest.SpyInstance;

beforeEach(() => {
  jest.clearAllMocks();
  mockFiles.clear();
  consoleWarnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  consoleWarnSpy.mockRestore();
});

describe('findStoredVideoPoster', () => {
  it('确定性海报文件存在 → 返回该 URI；不存在 → null', async () => {
    const posterUri = getVideoPosterUri('media-1');
    expect(posterUri).toMatch(/^file:\/\/\/documents\/media\/video-poster-[0-9a-f]+\.jpg$/);

    mockFiles.add(posterUri);
    await expect(findStoredVideoPoster('media-1')).resolves.toBe(posterUri);
    expect(mockedGetInfoAsync).toHaveBeenCalledWith(posterUri);

    await expect(findStoredVideoPoster('media-2')).resolves.toBeNull();
  });

  it('检查失败按不存在处理（不抛错，交给生成/回退路径）', async () => {
    mockedGetInfoAsync.mockRejectedValueOnce(new Error('fs down'));
    await expect(findStoredVideoPoster('media-1')).resolves.toBeNull();
    expect(consoleWarnSpy).toHaveBeenCalled();
  });

  it('空 mediaId 直接返回 null，不访问文件系统', async () => {
    await expect(findStoredVideoPoster('')).resolves.toBeNull();
    expect(mockedGetInfoAsync).not.toHaveBeenCalled();
  });
});

describe('isVideoPosterFileAvailable', () => {
  it('文件存在 → true；不存在 → false；检查失败 → false（不抛错）', async () => {
    const uri = 'file:///documents/media/video-poster-deadbeef.jpg';
    mockFiles.add(uri);
    await expect(isVideoPosterFileAvailable(uri)).resolves.toBe(true);
    await expect(isVideoPosterFileAvailable('file:///documents/media/missing.jpg')).resolves.toBe(
      false,
    );

    mockedGetInfoAsync.mockRejectedValueOnce(new Error('fs down'));
    await expect(isVideoPosterFileAvailable(uri)).resolves.toBe(false);
    expect(consoleWarnSpy).toHaveBeenCalledWith(
      'Failed to check video poster file:',
      expect.any(Error),
    );
  });

  it('空 URI → false，不访问文件系统', async () => {
    await expect(isVideoPosterFileAvailable('')).resolves.toBe(false);
    expect(mockedGetInfoAsync).not.toHaveBeenCalled();
  });
});

describe('runVideoPosterTask 整体超时（快速评审 #3）', () => {
  it('任务永不返回时在 timeoutMs 后 settle 为 null、清注册表、可重新发起', async () => {
    jest.useFakeTimers();
    try {
      const stuck = jest.fn(() => new Promise<string | null>(() => {}));
      const first = runVideoPosterTask('media-stuck', stuck, 50);
      const second = runVideoPosterTask('media-stuck', stuck, 50);

      expect(second).toBe(first);
      expect(isVideoPosterInFlight('media-stuck')).toBe(true);

      await jest.advanceTimersByTimeAsync(50);

      await expect(first).resolves.toBeNull();
      expect(isVideoPosterInFlight('media-stuck')).toBe(false);
      expect(stuck).toHaveBeenCalledTimes(1);
      expect(consoleWarnSpy).toHaveBeenCalledWith('Video poster task timed out:', 'media-stuck');

      // 超时清除注册表 → 下一次请求能重新发起（不被永久卡住）。
      const retry = jest.fn(async () => 'poster.jpg');
      await expect(runVideoPosterTask('media-stuck', retry)).resolves.toBe('poster.jpg');
      expect(retry).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it('默认超时是 10s 量级（与 8s onDisplay 闸门一致，8–10s 之间）', () => {
    expect(VIDEO_POSTER_TASK_TIMEOUT_MS).toBe(10000);
  });

  it('超时后底层任务才 resolve：已 settle 的 Promise 保持 null，注册表保持空', async () => {
    jest.useFakeTimers();
    try {
      const deferred = createDeferred<string | null>();
      const task = jest.fn(() => deferred.promise);
      const taskPromise = runVideoPosterTask('media-late', task, 20);

      await jest.advanceTimersByTimeAsync(20);
      await expect(taskPromise).resolves.toBeNull();
      expect(isVideoPosterInFlight('media-late')).toBe(false);

      deferred.resolve('late.jpg');
      await Promise.resolve();
      await expect(taskPromise).resolves.toBeNull();
      expect(isVideoPosterInFlight('media-late')).toBe(false);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('runVideoPosterTask 并发去重（E05-REQ-12）', () => {
  it('同一 mediaId 的两个并发请求只执行一次 task，共享同一个 Promise 结果', async () => {
    const deferred = createDeferred<string | null>();
    const task = jest.fn(() => deferred.promise);

    const first = runVideoPosterTask('media-1', task);
    const second = runVideoPosterTask('media-1', task);

    expect(first).toBe(second);
    expect(task).toHaveBeenCalledTimes(1);
    expect(isVideoPosterInFlight('media-1')).toBe(true);

    deferred.resolve('file:///documents/media/video-poster-media-1.jpg');
    await expect(Promise.all([first, second])).resolves.toEqual([
      'file:///documents/media/video-poster-media-1.jpg',
      'file:///documents/media/video-poster-media-1.jpg',
    ]);
    expect(isVideoPosterInFlight('media-1')).toBe(false);
  });

  it('第三个请求在任务完成后会重新执行（不永久缓存成功结果）', async () => {
    const task = jest.fn(async () => 'poster.jpg');
    await runVideoPosterTask('media-1', task);
    await runVideoPosterTask('media-1', task);
    expect(task).toHaveBeenCalledTimes(2);
  });

  it('任务抛错时所有并发调用方都 settle 为 null，注册表清理后可重试成功', async () => {
    const failing = jest.fn(async () => {
      throw new Error('generate failed');
    });

    const results = await Promise.all([
      runVideoPosterTask('media-1', failing),
      runVideoPosterTask('media-1', failing),
    ]);
    expect(results).toEqual([null, null]);
    expect(failing).toHaveBeenCalledTimes(1);
    expect(isVideoPosterInFlight('media-1')).toBe(false);
    expect(consoleWarnSpy).toHaveBeenCalledWith(
      'Failed to generate video poster:',
      expect.any(Error),
    );

    const retry = jest.fn(async () => 'poster.jpg');
    await expect(runVideoPosterTask('media-1', retry)).resolves.toBe('poster.jpg');
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('任务返回 null（失败/取消）同样清理注册表，下一次挂载可以重试', async () => {
    const first = jest.fn(async () => null);
    await expect(runVideoPosterTask('media-1', first)).resolves.toBeNull();
    expect(isVideoPosterInFlight('media-1')).toBe(false);

    const second = jest.fn(async () => 'poster.jpg');
    await expect(runVideoPosterTask('media-1', second)).resolves.toBe('poster.jpg');
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('不同 mediaId 互不阻塞，各自执行一次', async () => {
    const a = createDeferred<string | null>();
    const b = createDeferred<string | null>();
    const taskA = jest.fn(() => a.promise);
    const taskB = jest.fn(() => b.promise);

    const pa = runVideoPosterTask('media-a', taskA);
    const pb = runVideoPosterTask('media-b', taskB);

    expect(taskA).toHaveBeenCalledTimes(1);
    expect(taskB).toHaveBeenCalledTimes(1);

    a.resolve('a.jpg');
    b.resolve('b.jpg');
    await expect(Promise.all([pa, pb])).resolves.toEqual(['a.jpg', 'b.jpg']);
    expect(isVideoPosterInFlight('media-a')).toBe(false);
    expect(isVideoPosterInFlight('media-b')).toBe(false);
  });

  it('空 mediaId 不参与去重也不执行 task，直接解析为 null', async () => {
    const task = jest.fn(async () => 'poster.jpg');
    await expect(runVideoPosterTask('', task)).resolves.toBeNull();
    expect(task).not.toHaveBeenCalled();
  });

  it('第一个任务在 microtask 中同步抛错也不会把注册表卡死', async () => {
    const throwingTask = jest.fn((): Promise<string | null> => {
      throw new Error('sync throw');
    });
    await expect(runVideoPosterTask('media-sync', throwingTask)).resolves.toBeNull();
    expect(isVideoPosterInFlight('media-sync')).toBe(false);
    expect(consoleWarnSpy).toHaveBeenCalled();
  });
});
