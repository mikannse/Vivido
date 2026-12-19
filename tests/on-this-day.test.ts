/**
 * E07.1 「那年今日」纯匹配 / 排序工具测试。
 *
 * 全部用本地构造函数造时间戳（new Date(y, m - 1, d, h, min)），
 * 与实现同一口径：比较设备本地日历的年 / 月 / 日，不依赖 UTC 或运行机器的 TZ。
 */
import {
  ON_THIS_DAY_TITLE,
  ON_THIS_DAY_UNTITLED,
  getOnThisDayCountLabel,
  getOnThisDayMatches,
  getOnThisDayTitle,
  getOnThisDayYearLabel,
  type OnThisDayCandidate,
} from '../src/utils/onThisDay';

/** 本地时间 y-m-d h:min。 */
const at = (year: number, month: number, day: number, hour = 12, minute = 0): Date =>
  new Date(year, month - 1, day, hour, minute, 0, 0);

const candidate = (id: string, date: Date, title = `标题 ${id}`): OnThisDayCandidate => ({
  id,
  title,
  createdAt: date.getTime(),
});

const idsOf = (result: ReturnType<typeof getOnThisDayMatches>): string[] =>
  result.matches.map((match) => match.id);

describe('getOnThisDayMatches — 有旧日记才出现，没有就不出现（E07-REQ-01 / E07-REQ-02）', () => {
  const now = at(2026, 12, 19, 12);

  it('往年今天有日记：返回匹配项、本地年份与可展示的年份字段', () => {
    const created = at(2025, 12, 19, 8, 30);
    const result = getOnThisDayMatches([candidate('old', created, '去年的今天')], now);

    expect(result.matches).toEqual([
      { id: 'old', title: '去年的今天', createdAt: created.getTime(), year: 2025 },
    ]);
    expect(result.localYear).toBe(2026);
    expect(result.localMonth).toBe(12);
    expect(result.localDay).toBe(19);
  });

  it('没有任何匹配：返回空数组，不抛错', () => {
    const result = getOnThisDayMatches(
      [
        candidate('yesterday', at(2025, 12, 18, 12)),
        candidate('tomorrow', at(2025, 12, 20, 12)),
        candidate('other-month', at(2024, 11, 19, 12)),
        candidate('same-year', at(2026, 12, 19, 12)),
      ],
      now,
    );

    expect(result.matches).toEqual([]);
    expect(result.localYear).toBe(2026);
  });

  it('空候选集返回空匹配', () => {
    expect(getOnThisDayMatches([], now).matches).toEqual([]);
  });
});

describe('getOnThisDayMatches — 只算往年（E07-REQ-03）', () => {
  const now = at(2026, 12, 19, 12);

  it('今年今天的日记被排除，只有今年今天时不显示', () => {
    const sameYear = [
      candidate('jan', at(2026, 12, 19, 0, 1)),
      candidate('dec', at(2026, 12, 19, 23, 59)),
    ];
    expect(getOnThisDayMatches(sameYear, now).matches).toEqual([]);
  });

  it('未来年份的同月同日也不算', () => {
    const future = [candidate('next-year', at(2027, 12, 19, 12))];
    expect(getOnThisDayMatches(future, now).matches).toEqual([]);
  });

  it('今年今天与往年今天同时存在时，只保留往年', () => {
    const result = getOnThisDayMatches(
      [candidate('this-year', at(2026, 12, 19, 9)), candidate('last-year', at(2025, 12, 19, 9))],
      now,
    );
    expect(idsOf(result)).toEqual(['last-year']);
  });
});

describe('getOnThisDayMatches — 本地月日匹配（E07-REQ-04）', () => {
  const now = at(2026, 3, 15, 12);

  it('本地同月同日、不同时刻都命中；差一天（前后各一天）不命中', () => {
    const result = getOnThisDayMatches(
      [
        candidate('prev-day-late', at(2025, 3, 14, 23, 59)),
        candidate('start-of-day', at(2025, 3, 15, 0, 0)),
        candidate('midday', at(2024, 3, 15, 12, 34)),
        candidate('end-of-day', at(2023, 3, 15, 23, 59)),
        candidate('next-day-early', at(2025, 3, 16, 0, 1)),
      ],
      now,
    );

    expect(idsOf(result)).toEqual(['start-of-day', 'midday', 'end-of-day']);
    expect(result.matches.map((match) => match.year)).toEqual([2025, 2024, 2023]);
  });

  it('按本地日历比较，不做 UTC / ISO 日期截取', () => {
    // 本地 00:05 与 23:55 在多数时区会对应不同的 UTC 日期；按 UTC 切日时至少一个会落空。
    const result = getOnThisDayMatches(
      [candidate('early', at(2025, 3, 15, 0, 5)), candidate('late', at(2025, 3, 15, 23, 55))],
      now,
    );
    // 同一年内按 createdAt 从新到旧：23:55 在 00:05 之前。
    expect(idsOf(result)).toEqual(['late', 'early']);
  });

  it('跨月边界：本地 12 月 31 日不匹配 1 月 1 日（反之亦然）', () => {
    const dec31 = at(2026, 12, 31, 12);
    expect(
      idsOf(
        getOnThisDayMatches(
          [candidate('old-jan1', at(2025, 1, 1)), candidate('old-dec31', at(2025, 12, 31))],
          dec31,
        ),
      ),
    ).toEqual(['old-dec31']);
  });
});

describe('getOnThisDayMatches — 跨年边界（E07-REQ-04 / E07-REQ-11）', () => {
  it('1 月 1 日：往年 1 月 1 日命中，去年 12 月 31 日不命中', () => {
    const now = at(2026, 1, 1, 0, 5);
    const result = getOnThisDayMatches(
      [
        candidate('dec31', at(2025, 12, 31, 23, 55)),
        candidate('jan1-2024', at(2024, 1, 1, 12)),
        candidate('jan1-2025', at(2025, 1, 1, 8)),
      ],
      now,
    );
    expect(idsOf(result)).toEqual(['jan1-2025', 'jan1-2024']);
  });

  it('12 月 31 日：只匹配往年 12 月 31 日，不匹配明年 1 月 1 日', () => {
    const now = at(2025, 12, 31, 23, 55);
    const result = getOnThisDayMatches(
      [
        candidate('next-jan1', at(2026, 1, 1, 0, 1)),
        candidate('dec31-2024', at(2024, 12, 31, 12)),
        candidate('jan1-2025', at(2025, 1, 1, 12)),
      ],
      now,
    );
    expect(idsOf(result)).toEqual(['dec31-2024']);
  });
});

describe('getOnThisDayMatches — 闰日边界（E07-REQ-10）', () => {
  it('今天是 2 月 29 日：只匹配往年闰年的 2 月 29 日，2 月 28 日与今年 2 月 29 日不算', () => {
    const now = at(2024, 2, 29, 12);
    const result = getOnThisDayMatches(
      [
        candidate('leap-2020', at(2020, 2, 29, 9)),
        candidate('leap-2016', at(2016, 2, 29, 22)),
        candidate('feb28-2020', at(2020, 2, 28, 12)),
        candidate('this-year-feb29', at(2024, 2, 29, 8)),
        // 非闰年没有 2 月 29 日：JS 会归一化为 3 月 1 日，不得命中，也不得崩溃。
        candidate('normalized-mar1', new Date(2023, 1, 29, 12)),
      ],
      now,
    );

    expect(idsOf(result)).toEqual(['leap-2020', 'leap-2016']);
    expect(result.matches.map((match) => match.year)).toEqual([2020, 2016]);
  });

  it('非闰年的 2 月 28 日不会匹配往年 2 月 29 日', () => {
    const now = at(2025, 2, 28, 12);
    const result = getOnThisDayMatches(
      [
        candidate('leap-day', at(2024, 2, 29, 12)),
        candidate('feb28-2024', at(2024, 2, 28, 12)),
        candidate('feb28-2023', at(2023, 2, 28, 12)),
      ],
      now,
    );

    expect(idsOf(result)).toEqual(['feb28-2024', 'feb28-2023']);
  });

  it('2 月 29 日的 now 遇到空库 / 全不匹配也安全返回空数组', () => {
    expect(getOnThisDayMatches([], at(2024, 2, 29, 0)).matches).toEqual([]);
    expect(
      getOnThisDayMatches([candidate('feb28', at(2020, 2, 28))], at(2024, 2, 29)).matches,
    ).toEqual([]);
  });
});

describe('getOnThisDayMatches — 多条排序与不截断（E07-REQ-06）', () => {
  const now = at(2026, 6, 15, 12);

  it('按年份从新到旧，同一年内按 createdAt 从新到旧；全部保留', () => {
    const result = getOnThisDayMatches(
      [
        candidate('y2021', at(2021, 6, 15, 10)),
        candidate('y2024-morning', at(2024, 6, 15, 8)),
        candidate('y2024-evening', at(2024, 6, 15, 20)),
        candidate('y2023', at(2023, 6, 15, 12)),
        candidate('y2024-noon', at(2024, 6, 15, 12)),
        candidate('this-year', at(2026, 6, 15, 12)),
        candidate('other-day', at(2024, 6, 16, 12)),
      ],
      now,
    );

    expect(idsOf(result)).toEqual([
      'y2024-evening',
      'y2024-noon',
      'y2024-morning',
      'y2023',
      'y2021',
    ]);
    expect(result.matches.map((match) => match.year)).toEqual([2024, 2024, 2024, 2023, 2021]);
    // 同一年内 createdAt 严格从新到旧。
    const y2024 = result.matches.filter((match) => match.year === 2024);
    expect(y2024.map((match) => match.createdAt)).toEqual(
      [...y2024.map((m) => m.createdAt)].sort((a, b) => b - a),
    );
  });

  it('输入顺序不影响输出顺序', () => {
    const entries = [
      candidate('y2021', at(2021, 6, 15, 10)),
      candidate('y2024-morning', at(2024, 6, 15, 8)),
      candidate('y2024-evening', at(2024, 6, 15, 20)),
      candidate('y2023', at(2023, 6, 15, 12)),
    ];
    const forward = idsOf(getOnThisDayMatches(entries, now));
    const reversed = idsOf(getOnThisDayMatches([...entries].reverse(), now));
    expect(forward).toEqual(['y2024-evening', 'y2024-morning', 'y2023', 'y2021']);
    expect(reversed).toEqual(forward);
  });

  it('同年同 createdAt 的并列项按 id 稳定排序', () => {
    const sameTime = at(2024, 6, 15, 12).getTime();
    const result = getOnThisDayMatches(
      [
        { id: 'b', title: 'B', createdAt: sameTime },
        { id: 'a', title: 'A', createdAt: sameTime },
      ],
      now,
    );
    expect(idsOf(result)).toEqual(['a', 'b']);
  });

  it('不截断：30 条匹配全部列出，且年份整体从新到旧', () => {
    const candidates = Array.from({ length: 30 }, (_, index) =>
      candidate(`match-${index}`, at(2025 - (index % 10), 6, 15, 0, index)),
    );
    const result = getOnThisDayMatches(candidates, now);

    expect(result.matches).toHaveLength(30);
    expect(new Set(idsOf(result)).size).toBe(30);
    const years = result.matches.map((match) => match.year);
    expect(years).toEqual([...years].sort((a, b) => b - a));
  });
});

describe('getOnThisDayMatches — 日期更替重算（E07-REQ-11）', () => {
  const candidates = [
    candidate('dec19', at(2025, 12, 19, 12)),
    candidate('dec20', at(2025, 12, 20, 12)),
  ];

  it('now 前移一天：匹配随新本地日期重算', () => {
    expect(idsOf(getOnThisDayMatches(candidates, at(2026, 12, 19, 23, 59)))).toEqual(['dec19']);
    expect(idsOf(getOnThisDayMatches(candidates, at(2026, 12, 20, 0, 1)))).toEqual(['dec20']);
  });

  it('没有对应旧日记的新日期返回空', () => {
    expect(getOnThisDayMatches(candidates, at(2026, 12, 21, 12)).matches).toEqual([]);
  });

  it('now 同时接受 Date 与毫秒时间戳', () => {
    const asDate = getOnThisDayMatches(candidates, at(2026, 12, 19, 12));
    const asNumber = getOnThisDayMatches(candidates, at(2026, 12, 19, 12).getTime());
    expect(asNumber).toEqual(asDate);
  });
});

describe('getOnThisDayMatches — 健壮性与纯函数约束', () => {
  const now = at(2026, 12, 19, 12);

  it('无效 createdAt（NaN）被忽略，其他匹配不受影响', () => {
    const result = getOnThisDayMatches(
      [
        { id: 'bad', title: '坏时间', createdAt: Number.NaN },
        candidate('good', at(2025, 12, 19, 12)),
      ],
      now,
    );
    expect(idsOf(result)).toEqual(['good']);
  });

  it('无效 now 返回空匹配，不抛错', () => {
    const result = getOnThisDayMatches([candidate('old', at(2025, 12, 19))], new Date(Number.NaN));
    expect(result.matches).toEqual([]);
  });

  it('不修改入参数组与候选对象', () => {
    const entries = [candidate('y2021', at(2021, 12, 19)), candidate('y2024', at(2024, 12, 19))];
    const snapshot = JSON.parse(JSON.stringify(entries));
    getOnThisDayMatches(entries, now);
    expect(entries).toEqual(snapshot);
  });

  it('返回的 localMonth 为 1–12', () => {
    const result = getOnThisDayMatches([], at(2026, 1, 5, 12));
    expect(result.localMonth).toBe(1);
    expect(result.localDay).toBe(5);
    expect(result.localYear).toBe(2026);
  });
});

describe('「那年今日」文案 helpers（E07-REQ-05 / E07-REQ-14）', () => {
  it('区块标题与「无标题」常量', () => {
    expect(ON_THIS_DAY_TITLE).toBe('那年今日');
    expect(ON_THIS_DAY_UNTITLED).toBe('无标题');
  });

  it('年份展示为 `YYYY 年`，篇数展示为 `N 篇`', () => {
    expect(getOnThisDayYearLabel(2024)).toBe('2024 年');
    expect(getOnThisDayYearLabel(1999)).toBe('1999 年');
    expect(getOnThisDayCountLabel(3)).toBe('3 篇');
    expect(getOnThisDayCountLabel(1)).toBe('1 篇');
    expect(getOnThisDayCountLabel(0)).toBe('0 篇');
  });

  it('有标题显示原标题；空 / 纯空白 / null / undefined 显示「无标题」', () => {
    expect(getOnThisDayTitle('海边的下午')).toBe('海边的下午');
    expect(getOnThisDayTitle('')).toBe('无标题');
    expect(getOnThisDayTitle('   ')).toBe('无标题');
    expect(getOnThisDayTitle('\n\t')).toBe('无标题');
    expect(getOnThisDayTitle(null)).toBe('无标题');
    expect(getOnThisDayTitle(undefined)).toBe('无标题');
  });
});
