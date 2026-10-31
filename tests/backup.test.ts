// backup.ts 顶层 import 了多个原生模块（zip、sharing、document-picker、
// file-system、sqlite），这些在 Jest 环境不存在或需要原生宿主。
// 此处仅测 formatBytes / formatDuration 两个纯函数，因此只 mock 到
// “模块可被加载”的程度即可。
import { formatBytes, formatDuration } from '../src/services/backup';

jest.mock('react-native-zip-archive', () => ({
  zip: jest.fn(),
  unzip: jest.fn(),
}));

jest.mock('expo-sharing', () => ({
  isAvailableAsync: jest.fn().mockResolvedValue(false),
  shareAsync: jest.fn(),
}));

jest.mock('expo-document-picker', () => ({
  getDocumentAsync: jest.fn(),
}));

jest.mock('expo-file-system/legacy', () => ({
  getInfoAsync: jest.fn(),
  copyAsync: jest.fn(),
  deleteAsync: jest.fn(),
  makeDirectoryAsync: jest.fn(),
  readAsStringAsync: jest.fn(),
  writeAsStringAsync: jest.fn(),
  readDirectoryAsync: jest.fn(),
  documentDirectory: 'file:///documents/',
  cacheDirectory: 'file:///cache/',
}));

jest.mock('expo-sqlite', () => ({
  openDatabaseAsync: jest.fn(),
}));

describe('formatBytes', () => {
  it('小于 1 KB 以 B 显示', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1023)).toBe('1023 B');
  });

  it('KB 量级保留 1 位小数', () => {
    expect(formatBytes(1024)).toBe('1.0 KB');
    expect(formatBytes(1536)).toBe('1.5 KB');
  });

  it('MB 量级保留 1 位小数', () => {
    expect(formatBytes(1024 * 1024)).toBe('1.0 MB');
  });

  it('GB 量级保留 2 位小数', () => {
    expect(formatBytes(1024 * 1024 * 1024)).toBe('1.00 GB');
  });
});

describe('formatDuration', () => {
  it('非正值返回“几秒”', () => {
    expect(formatDuration(0)).toBe('几秒');
    expect(formatDuration(-5)).toBe('几秒');
  });

  it('小于 60 秒显示“约 N 秒”', () => {
    expect(formatDuration(1000)).toBe('约 1 秒');
    expect(formatDuration(59000)).toBe('约 59 秒');
  });

  it('整分钟显示“约 N 分钟”', () => {
    expect(formatDuration(60000)).toBe('约 1 分钟');
    expect(formatDuration(120000)).toBe('约 2 分钟');
  });

  it('带余数时显示“约 N 分 N 秒”', () => {
    expect(formatDuration(61000)).toBe('约 1 分 1 秒');
    expect(formatDuration(90000)).toBe('约 1 分 30 秒');
  });
});
