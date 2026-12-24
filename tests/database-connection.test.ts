const mockOpen = jest.fn();
jest.mock('expo-sqlite', () => ({ openDatabaseAsync: mockOpen }));

const nativeError = new Error(
  "Call to function 'NativeDatabase.prepareAsync' has been rejected. Caused by: java.lang.NullPointerException",
);
const makeConnection = () => ({
  execAsync: jest.fn().mockResolvedValue(undefined),
  getAllAsync: jest
    .fn()
    .mockResolvedValueOnce([{ name: 'position' }])
    .mockResolvedValueOnce([{ table: 'diaries', from: 'diaryId' }])
    .mockResolvedValue([]),
  getFirstAsync: jest.fn().mockResolvedValue({ version: 3 }),
  closeAsync: jest.fn().mockResolvedValue(undefined),
});

let service: typeof import('../src/services/database');
let original: ReturnType<typeof makeConnection>;

beforeEach(() => {
  jest.isolateModules(() => {
    service = jest.requireActual('../src/services/database');
    original = makeConnection();
    mockOpen.mockReset().mockResolvedValueOnce(original);
  });
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

it('并发启动共用一次初始化，未就绪前不发布连接', async () => {
  const first = service.initDatabase();
  const second = service.initDatabase();
  await expect(service.getAllTags()).rejects.toThrow('Database not initialized');
  await Promise.all([first, second]);
  expect(mockOpen).toHaveBeenCalledTimes(1);
  expect(mockOpen).toHaveBeenCalledWith('diary.db', { useNewConnection: true });
  expect(original.getFirstAsync).toHaveBeenCalledTimes(1);
});

it('回顾岛和历史上的今天同时失败时只重连一次，并保留原查询参数', async () => {
  await service.initDatabase();
  original.getAllAsync.mockRejectedValue(nativeError);
  original.getFirstAsync.mockRejectedValue(nativeError);
  const fresh = makeConnection();
  fresh.getAllAsync.mockReset().mockResolvedValue([]);
  mockOpen.mockResolvedValueOnce(fresh);
  await Promise.all([
    service.searchDiaries('private', [], 'all'),
    service.getOnThisDayCandidates(),
    service.getAllTags(),
  ]);
  expect(mockOpen).toHaveBeenCalledTimes(2);
  expect(original.closeAsync).toHaveBeenCalledTimes(1);
  expect(fresh.execAsync).toHaveBeenCalledWith('PRAGMA foreign_keys = ON;');
  expect(fresh.getAllAsync).toHaveBeenCalledTimes(3);
  expect(fresh.getAllAsync).toHaveBeenCalledWith(expect.stringContaining('title LIKE'), [
    '%private%',
    '%private%',
  ]);
  expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('Connection replaced'));
  expect(console.warn).not.toHaveBeenCalledWith(expect.stringContaining('private'));
});

it('连接探测正常时只重试一次，不重新打开', async () => {
  await service.initDatabase();
  original.getAllAsync.mockClear().mockRejectedValue(nativeError);
  await expect(service.getAllTags()).rejects.toBe(nativeError);
  expect(original.getAllAsync).toHaveBeenCalledTimes(2);
  expect(mockOpen).toHaveBeenCalledTimes(1);
});

it('普通 SQL 错误直接上抛', async () => {
  await service.initDatabase();
  original.getAllAsync.mockClear().mockRejectedValue(new Error('no such table'));
  await expect(service.getAllTags()).rejects.toThrow('no such table');
  expect(original.getAllAsync).toHaveBeenCalledTimes(1);
  expect(mockOpen).toHaveBeenCalledTimes(1);
});

it('替换连接验证失败时关闭新连接，下次请求仍可恢复', async () => {
  await service.initDatabase();
  original.getAllAsync.mockRejectedValue(nativeError);
  original.getFirstAsync.mockRejectedValue(nativeError);
  const bad = makeConnection();
  bad.getFirstAsync.mockRejectedValue(nativeError);
  const good = makeConnection();
  good.getAllAsync.mockReset().mockResolvedValue([]);
  mockOpen.mockResolvedValueOnce(bad).mockResolvedValueOnce(good);
  await expect(service.getAllTags()).rejects.toBe(nativeError);
  expect(bad.closeAsync).toHaveBeenCalledTimes(1);
  expect(original.closeAsync).not.toHaveBeenCalled();
  await expect(service.getAllTags()).resolves.toEqual([]);
  expect(mockOpen).toHaveBeenCalledTimes(3);
});
