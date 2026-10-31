import { generateId } from '../src/utils/uuid';

const UUID_V4_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('generateId', () => {
  it('生成符合 UUID v4 格式的字符串', () => {
    expect(generateId()).toMatch(UUID_V4_PATTERN);
  });

  it('每次生成不同值', () => {
    const ids = new Set(Array.from({ length: 100 }, () => generateId()));
    expect(ids.size).toBe(100);
  });

  it('version 字段恒为 4，variant 字段恒为 8/9/a/b', () => {
    const id = generateId();
    expect(id[14]).toBe('4');
    expect('89ab').toContain(id[19]);
  });
});
