/**
 * E07-REQ-04 本地时区固定测试（America/Los_Angeles）。
 *
 * 常规测试用本地构造函数造时间戳，在 UTC CI 上「本地」恰好等于「UTC」，无法真正
 * 区分 getMonth()/getDate() 与 getUTCMonth()/getUTCDate()。
 *
 * Jest 的 VM 测试上下文在创建时就固定了时区，运行中改 `process.env.TZ` 不会生效；
 * 因此这里用子 Node 进程（`TZ=America/Los_Angeles`）加载**真实**的
 * `src/utils/onThisDay.ts`（Node 原生 type stripping），对 UTC 与本地日期不同的
 * 边界时间戳断言匹配只按设备本地月 / 日。父进程的 TZ 完全不被修改。
 */
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const PINNED_TZ = 'America/Los_Angeles';
const MODULE_URL = pathToFileURL(join(__dirname, '..', 'src', 'utils', 'onThisDay.ts')).href;

type ProbeResult = {
  timeZone: string;
  offsetJan1: number;
  boundary: { utc: number[]; local: number[] };
  nowUtc: number[];
  scenarioA: {
    local: number[];
    matches: string[];
    years: number[];
    utcGetterWouldMatchLocalCandidate: boolean;
    utcGetterWouldMatchUtcOnlyCandidate: boolean;
  };
  scenarioB: {
    utcMonthDays: number[];
    dec31: string[];
    jan1: string[];
  };
};

/**
 * 在固定 TZ 的子进程中 import 真实匹配器，返回可断言的观察值。
 * 子进程的 TZ 只存在于该次执行环境；父进程与其它测试不受影响。
 */
const runProbe = (): ProbeResult => {
  const script = [
    `const { getOnThisDayMatches } = await import(${JSON.stringify(MODULE_URL)});`,
    'const utc = (y, m, d, h = 0, min = 0) => new Date(Date.UTC(y, m - 1, d, h, min, 0, 0));',
    'const now = utc(2025, 12, 31, 20); // 洛杉矶 2025-12-31 12:00',
    'const localMatch = utc(2025, 1, 1, 2); // 洛杉矶 2024-12-31 18:00（UTC 是 1 月 1 日）',
    'const utcOnlyMatch = utc(2024, 12, 31, 2); // UTC 月日与 now 相同，本地不同',
    'const localSameYear = utc(2026, 1, 1, 2); // 本地 2025-12-31 18:00（本地今年）',
    'const result = getOnThisDayMatches([',
    "  { id: 'local-match', title: '本地 12-31 的旧日记', createdAt: localMatch.getTime() },",
    "  { id: 'utc-only-match', title: 'UTC 月日相同但本地不同', createdAt: utcOnlyMatch.getTime() },",
    "  { id: 'local-same-year', title: '本地今年的 12-31', createdAt: localSameYear.getTime() },",
    '], now);',
    'const utcGetter = (candidate) =>',
    '  candidate.getUTCMonth() === now.getUTCMonth() &&',
    '  candidate.getUTCDate() === now.getUTCDate() &&',
    '  candidate.getUTCFullYear() < now.getUTCFullYear();',
    'const dec31Late = new Date(2025, 11, 31, 23, 59);',
    'const jan1Early = new Date(2026, 0, 1, 0, 1);',
    'const pair = [',
    "  { id: 'old-dec31', title: '旧年最后一天', createdAt: new Date(2024, 11, 31, 12).getTime() },",
    "  { id: 'old-jan1', title: '旧年第一天', createdAt: new Date(2024, 0, 1, 12).getTime() },",
    '];',
    'console.log(JSON.stringify({',
    '  timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,',
    '  offsetJan1: new Date(2025, 0, 1).getTimezoneOffset(),',
    '  boundary: {',
    '    utc: [localMatch.getUTCFullYear(), localMatch.getUTCMonth() + 1, localMatch.getUTCDate()],',
    '    local: [localMatch.getFullYear(), localMatch.getMonth() + 1, localMatch.getDate()],',
    '  },',
    '  nowUtc: [now.getUTCMonth() + 1, now.getUTCDate()],',
    '  scenarioA: {',
    '    local: [result.localYear, result.localMonth, result.localDay],',
    '    matches: result.matches.map((match) => match.id),',
    '    years: result.matches.map((match) => match.year),',
    '    utcGetterWouldMatchLocalCandidate: utcGetter(localMatch),',
    '    utcGetterWouldMatchUtcOnlyCandidate: utcGetter(utcOnlyMatch),',
    '  },',
    '  scenarioB: {',
    '    utcMonthDays: [',
    '      dec31Late.getUTCMonth() + 1, dec31Late.getUTCDate(),',
    '      jan1Early.getUTCMonth() + 1, jan1Early.getUTCDate(),',
    '    ],',
    '    dec31: getOnThisDayMatches(pair, dec31Late).matches.map((match) => match.id),',
    '    jan1: getOnThisDayMatches(pair, jan1Early).matches.map((match) => match.id),',
    '  },',
    '}));',
  ].join('\n');

  const raw = execFileSync(
    process.execPath,
    ['--experimental-strip-types', '--no-warnings', '--input-type=module', '-e', script],
    {
      env: { ...process.env, TZ: PINNED_TZ },
      encoding: 'utf8',
    },
  );
  return JSON.parse(raw.trim()) as ProbeResult;
};

describe('E07-REQ-04 本地月日匹配 — 固定 America/Los_Angeles 时区', () => {
  const originalEnvTz = process.env.TZ;
  const probe = runProbe();

  it('子进程 TZ 固定生效：2025-01-01 02:00 UTC 在洛杉矶是 2024-12-31 18:00', () => {
    expect(probe.timeZone).toBe(PINNED_TZ);
    expect(probe.offsetJan1).toBe(480); // PST = UTC-8
    expect(probe.boundary.utc).toEqual([2025, 1, 1]);
    expect(probe.boundary.local).toEqual([2024, 12, 31]);
    // 父进程（Jest VM）的 TZ 未被修改。
    expect(process.env.TZ).toBe(originalEnvTz);
  });

  it('UTC 跨年边界时间戳按本地月日命中：UTC 是 1 月 1 日、本地是 12 月 31 日', () => {
    // 真实匹配器在洛杉矶时区的结果：只有本地 2024-12-31 的旧日记命中。
    expect(probe.scenarioA.local).toEqual([2025, 12, 31]);
    expect(probe.scenarioA.matches).toEqual(['local-match']);
    expect(probe.scenarioA.years).toEqual([2024]);

    // 反证：若实现改用 UTC getters，local-match 会被漏掉（UTC 月日 1/1 ≠ now 的 UTC 月日 12/31）。
    expect(probe.nowUtc).toEqual([12, 31]);
    expect(probe.scenarioA.utcGetterWouldMatchLocalCandidate).toBe(false);
    // 反证：UTC 月日相同的 utcOnlyMatch 若按 UTC getters 会被错误命中（本地月日不同）。
    expect(probe.scenarioA.utcGetterWouldMatchUtcOnlyCandidate).toBe(true);
  });

  it('洛杉矶本地 12-31 23:59 与 1-1 00:01 分属不同月日（UTC 月日相同也按本地跨年）', () => {
    // 两个本地时刻的 UTC 月日都是 1 月 1 日。
    expect(probe.scenarioB.utcMonthDays).toEqual([1, 1, 1, 1]);
    // 但真实匹配器按本地月日：12-31 只命中旧年最后一天，1-1 只命中旧年第一天。
    expect(probe.scenarioB.dec31).toEqual(['old-dec31']);
    expect(probe.scenarioB.jan1).toEqual(['old-jan1']);
  });
});
