import { accumulateWordFrequency, type WordCount } from '../src/utils/wordcloud';

const collect = (text: string): Map<string, WordCount> => {
  const map = new Map<string, WordCount>();
  accumulateWordFrequency(text, map);
  return map;
};

const words = (text: string): string[] => Array.from(collect(text).keys());

describe('accumulateWordFrequency', () => {
  it('以虚词字符切分中文并累积实词块', () => {
    // “去”是虚词分隔符，切开后得到 4 字块“公园散步”
    const map = collect('今天去了公园散步');
    expect(map.get('公园散步')).toEqual({ raw: 1, weighted: 2 });
    // “今天”是停用词，被过滤
    expect(map.has('今天')).toBe(false);
  });

  it('过滤停用词', () => {
    const map = collect('每天散步，每天阅读');
    expect(map.has('每天')).toBe(false);
    expect(map.get('散步')?.raw).toBe(1);
    expect(map.get('阅读')?.raw).toBe(1);
  });

  it('过滤双字动词前缀（如“开始”）', () => {
    // “开始学习”整体被动词前缀规则过滤，不产出任何词
    expect(words('开始学习')).toEqual([]);
  });

  it('过滤语气词后缀（如“啥”）', () => {
    expect(words('干啥')).toEqual([]);
  });

  it('名词后缀词加权分 ×1.5', () => {
    // “公司”是名词后缀：长度权重 1.6 × 1.5 = 2.4
    const map = collect('新公司');
    expect(map.get('新公司')?.weighted).toBeCloseTo(2.4);
  });

  it('相同词跨分句累积 raw 计数', () => {
    // “散步，散步”被标点切开为两个独立块，各自累加
    const map = collect('散步，散步');
    expect(map.get('散步')).toEqual({ raw: 2, weighted: 2 });
  });

  it('4 字块保留，超过 4 字的粘连块丢弃', () => {
    // “散步散步”是 4 个连续非虚词字 → 作为 4 字块保留
    expect(collect('散步散步').get('散步散步')).toEqual({ raw: 1, weighted: 2 });
    // “散步散步散”是 5 个连续非虚词字 → 超长丢弃
    expect(words('散步散步散')).toEqual([]);
  });

  it('非中文文本不产出词', () => {
    expect(words('hello world 123')).toEqual([]);
  });

  it('空字符串不产出词', () => {
    expect(words('')).toEqual([]);
  });
});
