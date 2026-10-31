import {
  formatDateInputValue,
  formatLocalDateKey,
  getDateRangeForKey,
  getRelativeTimeGroup,
  getWeekDayLabel,
  parseDateInputValue,
} from '../src/utils/date';

// 所有断言均基于本地时区推导，避免依赖运行机器的 TZ 设置。
describe('formatDateInputValue', () => {
  it('将时间戳格式化为 YYYY-MM-DD', () => {
    const ts = new Date(2026, 9, 31, 14, 30, 5).getTime(); // 本地 2026-10-31
    expect(formatDateInputValue(ts)).toBe('2026-10-31');
  });

  it('对个位数月/日补零', () => {
    const ts = new Date(2026, 0, 5).getTime(); // 本地 2026-01-05
    expect(formatDateInputValue(ts)).toBe('2026-01-05');
  });
});

describe('formatLocalDateKey', () => {
  it('接受 Date 对象', () => {
    expect(formatLocalDateKey(new Date(2026, 4, 6))).toBe('2026-05-06');
  });

  it('接受时间戳数字', () => {
    expect(formatLocalDateKey(new Date(2026, 4, 6).getTime())).toBe('2026-05-06');
  });
});

describe('parseDateInputValue', () => {
  const reference = new Date(2026, 0, 1, 12, 30, 45, 123).getTime();

  it('解析合法日期并沿用参考时间的时分秒', () => {
    const expected = new Date(2026, 9, 31, 12, 30, 45, 123).getTime();
    expect(parseDateInputValue('2026-10-31', reference)).toBe(expected);
  });

  it('忽略首尾空格', () => {
    const expected = new Date(2026, 9, 31, 12, 30, 45, 123).getTime();
    expect(parseDateInputValue('  2026-10-31  ', reference)).toBe(expected);
  });

  it('格式不符返回 null', () => {
    expect(parseDateInputValue('2026/10/31', reference)).toBeNull();
    expect(parseDateInputValue('10-31', reference)).toBeNull();
    expect(parseDateInputValue('', reference)).toBeNull();
  });

  it('非法日期（如 2 月 30 日）返回 null', () => {
    expect(parseDateInputValue('2026-02-30', reference)).toBeNull();
  });
});

describe('getDateRangeForKey', () => {
  it('返回某日 [00:00:00, 次日 00:00:00) 区间', () => {
    const start = new Date(2026, 9, 31, 0, 0, 0, 0).getTime();
    const end = new Date(2026, 10, 1, 0, 0, 0, 0).getTime() - 1;
    expect(getDateRangeForKey('2026-10-31')).toEqual({ start, end });
  });

  it('非法日期返回 null', () => {
    expect(getDateRangeForKey('not-a-date')).toBeNull();
  });
});

describe('getWeekDayLabel', () => {
  it('返回中文星期标签', () => {
    const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    const d = new Date(2026, 0, 1);
    expect(getWeekDayLabel('2026-01-01')).toBe(weekdays[d.getDay()]);
  });

  it('非法日期返回“日期无效”', () => {
    expect(getWeekDayLabel('bad')).toBe('日期无效');
  });
});

describe('getRelativeTimeGroup', () => {
  const now = new Date(2026, 9, 31, 12, 0, 0).getTime(); // 本地 2026-10-31 12:00

  it('当天归入“今天”', () => {
    const t = new Date(2026, 9, 31, 8, 0, 0).getTime();
    expect(getRelativeTimeGroup(t, now)).toBe('今天');
  });

  it('前一天归入“昨天”', () => {
    const t = new Date(2026, 9, 30, 23, 0, 0).getTime();
    expect(getRelativeTimeGroup(t, now)).toBe('昨天');
  });

  it('前两天归入“前天”', () => {
    const t = new Date(2026, 9, 29, 10, 0, 0).getTime();
    expect(getRelativeTimeGroup(t, now)).toBe('前天');
  });

  it('同一自然周归入“本周”', () => {
    // 2026-10-31 是周六，本周一为 2026-10-26
    const t = new Date(2026, 9, 26, 9, 0, 0).getTime();
    expect(getRelativeTimeGroup(t, now)).toBe('本周');
  });

  it('上一自然周归入“上周”', () => {
    const t = new Date(2026, 9, 25, 9, 0, 0).getTime();
    expect(getRelativeTimeGroup(t, now)).toBe('上周');
  });

  it('同年更早归入“N月”', () => {
    const t = new Date(2026, 4, 1, 9, 0, 0).getTime();
    expect(getRelativeTimeGroup(t, now)).toBe('5月');
  });

  it('跨年归入“YYYY年N月”', () => {
    const t = new Date(2025, 11, 1, 9, 0, 0).getTime();
    expect(getRelativeTimeGroup(t, now)).toBe('2025年12月');
  });
});
