import {
  accumulateWordFrequency,
  buildWordCloudData,
  type WordCount,
} from '../src/utils/wordcloud';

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

describe('buildWordCloudData（Top 20 + 1–5 级，口径不变）', () => {
  it('按加权分排序、用原始频次分级；raw 决定 level，weighted 只决定排序', () => {
    const map = new Map<string, WordCount>([
      ['甲甲', { raw: 10, weighted: 10 }],
      ['乙乙', { raw: 9, weighted: 20 }],
      ['丙丙', { raw: 7, weighted: 7 }],
      ['丁丁', { raw: 5, weighted: 5 }],
      ['戊戊', { raw: 3, weighted: 3 }],
      ['己己', { raw: 2, weighted: 2 }],
      ['庚庚', { raw: 1, weighted: 1 }],
    ]);

    const data = buildWordCloudData(map);

    // weighted 最高的“乙乙”排第一，但它的 level 由 raw 9 / maxRaw 10 = 0.9 决定 → 5。
    expect(data.map((item) => item.word)).toEqual([
      '乙乙',
      '甲甲',
      '丙丙',
      '丁丁',
      '戊戊',
      '己己',
      '庚庚',
    ]);
    expect(data.find((item) => item.word === '甲甲')).toEqual({
      word: '甲甲',
      count: 10,
      level: 5,
    });
    expect(data.map((item) => item.level)).toEqual([5, 5, 4, 3, 2, 1, 1]);
  });

  it('只保留加权分 Top 20；raw < 1 的条目被过滤', () => {
    const map = new Map<string, WordCount>();
    for (let i = 0; i < 25; i += 1) {
      map.set(`词${i}`, { raw: i + 1, weighted: i + 1 });
    }
    map.set('零词', { raw: 0, weighted: 999 });

    const data = buildWordCloudData(map);

    expect(data).toHaveLength(20);
    expect(data[0].word).toBe('词24');
    expect(data[19].word).toBe('词5');
    expect(data.some((item) => item.word === '零词')).toBe(false);
    expect(data.every((item) => item.count >= 1)).toBe(true);
  });

  it('空 Map 返回空数组', () => {
    expect(buildWordCloudData(new Map())).toEqual([]);
  });
});
