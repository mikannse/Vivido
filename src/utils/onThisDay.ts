/**
 * E07.1 「那年今日」纯匹配 / 排序工具（零依赖、纯本地）。
 *
 * 匹配口径：把 createdAt 与 now 都按设备本地日历拆成年 / 月 / 日，只保留
 * 「月、日与今天相同，且本地年份早于今年」的日记。不做 UTC / ISO 字符串截取，
 * 跨时区偏移与夏令时由 Date 的本地 getter 负责。
 *
 * 2 月 29 日不需要额外分支：只有闰年的本地 2 月 29 日才会得到 month=1 / day=29
 * （非闰年构造的 2 月 29 日会被 JS 归一化为 3 月 1 日，自然不会命中）。
 */

export type OnThisDayCandidate = {
  id: string;
  title: string;
  createdAt: number;
};

export type OnThisDayMatch = OnThisDayCandidate & {
  /** createdAt 的本地年份，用于行内 `YYYY 年` 展示。 */
  year: number;
};

export type OnThisDayResult = {
  /** now 的本地年份；matches 只包含更早年份。 */
  localYear: number;
  /** now 的本地月份（1–12）。 */
  localMonth: number;
  /** now 的本地日（1–31）。 */
  localDay: number;
  matches: OnThisDayMatch[];
};

export const ON_THIS_DAY_TITLE = '那年今日';
export const ON_THIS_DAY_UNTITLED = '无标题';

type LocalDateParts = { year: number; month: number; day: number };

/** 按设备本地日历取年 / 月（1–12）/ 日，不使用 UTC 或 ISO 字符串。 */
const getLocalDateParts = (value: Date | number): LocalDateParts => {
  const date = value instanceof Date ? value : new Date(value);
  return {
    year: date.getFullYear(),
    month: date.getMonth() + 1,
    day: date.getDate(),
  };
};

/**
 * 从候选集中筛出「往年今天」，并按年份从新到旧、同年 createdAt 从新到旧排序。
 *
 * - `now` 可注入（Date 或时间戳），每次调用都按它重新计算「今天」；
 *   日期更替后重新调用即可得到新日期的匹配（E07-REQ-11）。
 * - 今年今天的日记不算（E07-REQ-03），未来年份同样排除。
 * - 不截断：所有匹配都保留（E07-REQ-06）。
 * - 无效时间戳（NaN）被忽略，不抛错。
 */
export const getOnThisDayMatches = (
  candidates: readonly OnThisDayCandidate[],
  now: Date | number = new Date(),
): OnThisDayResult => {
  const today = getLocalDateParts(now);
  const result = (matches: OnThisDayMatch[]): OnThisDayResult => ({
    localYear: today.year,
    localMonth: today.month,
    localDay: today.day,
    matches,
  });

  if (
    !Number.isFinite(today.year) ||
    !Number.isFinite(today.month) ||
    !Number.isFinite(today.day)
  ) {
    return result([]);
  }

  const matches: OnThisDayMatch[] = [];

  for (const candidate of candidates) {
    const createdAt = new Date(candidate.createdAt);
    if (Number.isNaN(createdAt.getTime())) continue;

    const month = createdAt.getMonth() + 1;
    const day = createdAt.getDate();
    const year = createdAt.getFullYear();

    if (month !== today.month || day !== today.day) continue;
    if (year >= today.year) continue;

    matches.push({
      id: candidate.id,
      title: candidate.title,
      createdAt: candidate.createdAt,
      year,
    });
  }

  matches.sort((a, b) => {
    if (b.year !== a.year) return b.year - a.year;
    if (b.createdAt !== a.createdAt) return b.createdAt - a.createdAt;
    // 同年同时间戳时按 id 稳定排序，保证输出与输入顺序无关。
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  return result(matches);
};

/** 行内年份展示：`YYYY 年`。 */
export const getOnThisDayYearLabel = (year: number): string => `${year} 年`;

/** 篇数展示：`N 篇`。 */
export const getOnThisDayCountLabel = (count: number): string => `${count} 篇`;

/** 标题为空 / 纯空白时展示「无标题」，否则保留原标题。 */
export const getOnThisDayTitle = (title: string | null | undefined): string => {
  if (typeof title !== 'string' || title.trim().length === 0) return ON_THIS_DAY_UNTITLED;
  return title;
};
