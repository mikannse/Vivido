/**
 * E07.1 「那年今日」集成测试（Phase 1：不经过 HomeScreen）。
 *
 * 1. 直接渲染 OnThisDaySection：可见性、标题 / 年份 / 篇数 / 无标题、排序、点按、
 *    共享 token 与字体回退、静默（无红点 / 连续 / 网络）。
 * 2. 用真实 useOnThisDayMatches + 真实匹配器 + mock 数据库渲染一个最小挂载器：
 *    focus 触发整库候选查询、无匹配不渲染、全量（超出首页一页）仍命中、
 *    数据变化 / 日期更替后 refocus 重算、DB 未就绪跳过、请求序号守卫、失败静默。
 *
 * HomeScreen 的最终接线（位置、E02.1 列表 / 滚动 / 分页、E06.2 图标）由 Phase 2 的
 * Home 集成测试覆盖（tests/on-this-day-home.test.tsx）。
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Profiler, act } from 'react';
import { AppState, StyleSheet } from 'react-native';
import { create } from 'react-test-renderer';
import type { ReactTestRenderer } from 'react-test-renderer';
import { ON_THIS_DAY_LIST_MAX_HEIGHT, OnThisDaySection } from '../src/components/OnThisDaySection';
import { useOnThisDayMatches } from '../src/hooks/useOnThisDay';
import { AppStartupProvider, type AppStartupState } from '../src/contexts/AppStartupContext';
import { getDiariesPaginated, getOnThisDayCandidates } from '../src/services/database';
import {
  getOnThisDayMatches,
  type OnThisDayCandidate,
  type OnThisDayMatch,
} from '../src/utils/onThisDay';
import { colors, fontFamilies, radius, spacing } from '../src/theme';

type FocusEntry = {
  callback: () => void | (() => void);
  cleanup: (() => void) | undefined;
};

/**
 * 聚焦回调注册表（与 tests/home-render-count.test.tsx 同思路）：
 * 外部 focus 只调用已注册回调、不强制 rerender，因此可以测量 focus 引起的真实 commit。
 * 与 E02.1 测试一样，callback 身份变化（如 databaseReady 翻转）时 effect 会重跑。
 */
const mockFocus: { entries: FocusEntry[] } = { entries: [] };

/** AppState change 监听器注册表：测「同一屏过夜 / 回前台」时手动触发。 */
const appStateListeners: ((state: string) => void)[] = [];
let appStateSpy: jest.SpiedFunction<typeof AppState.addEventListener>;

jest.mock('@react-navigation/native', () => {
  const actualReact = jest.requireActual<typeof import('react')>('react');
  return {
    useFocusEffect: (callback: () => void | (() => void)) => {
      actualReact.useEffect(() => {
        const entry: FocusEntry = { callback, cleanup: undefined };
        mockFocus.entries.push(entry);
        const cleanup = callback();
        entry.cleanup = typeof cleanup === 'function' ? cleanup : undefined;
        return () => {
          mockFocus.entries = mockFocus.entries.filter((candidate) => candidate !== entry);
          if (entry.cleanup) entry.cleanup();
        };
      }, [callback]);
    },
  };
});

jest.mock('../src/services/database', () => ({
  getOnThisDayCandidates: jest.fn(),
  getDiariesPaginated: jest.fn(),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockedGetOnThisDayCandidates = jest.mocked(getOnThisDayCandidates);
const mockedGetDiariesPaginated = jest.mocked(getDiariesPaginated);

// ---------------------------------------------------------------------------
// Fake clock: 2026-12-19 12:00 本地时间
// ---------------------------------------------------------------------------

const NOW = new Date(2026, 11, 19, 12, 0, 0);
const at = (year: number, month: number, day: number, hour = 12, minute = 0): number =>
  new Date(year, month - 1, day, hour, minute, 0, 0).getTime();
const candidate = (id: string, createdAt: number, title = `标题 ${id}`): OnThisDayCandidate => ({
  id,
  createdAt,
  title,
});

// ---------------------------------------------------------------------------
// Harness: 真实 hook + 真实 section（没有任何 Home 依赖）
// ---------------------------------------------------------------------------

const onPress = jest.fn();

const OnThisDayHarness: React.FC<{ databaseReady: boolean }> = ({ databaseReady }) => {
  const matches = useOnThisDayMatches(databaseReady);
  return <OnThisDaySection matches={matches} onPress={onPress} />;
};

let profiledCommits = 0;

const ProfiledHarness: React.FC<{ databaseReady: boolean }> = ({ databaseReady }) => (
  <Profiler
    id="on-this-day"
    onRender={() => {
      profiledCommits += 1;
    }}
  >
    <OnThisDayHarness databaseReady={databaseReady} />
  </Profiler>
);

const createStartup = (overrides: Partial<AppStartupState> = {}): AppStartupState => ({
  databaseReady: true,
  startupError: null,
  retryDatabase: jest.fn(),
  fontsLoaded: true,
  fontsFailed: false,
  ...overrides,
});

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

const flushTicks = async (): Promise<void> => {
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
};

type JsonNode = {
  type?: unknown;
  props?: Record<string, unknown>;
  children?: unknown;
};

const walkJson = (node: unknown, visit: (node: JsonNode) => void): void => {
  if (Array.isArray(node)) {
    node.forEach((child) => walkJson(child, visit));
    return;
  }
  if (node && typeof node === 'object') {
    const jsonNode = node as JsonNode;
    visit(jsonNode);
    if (jsonNode.children != null) walkJson(jsonNode.children, visit);
  }
};

const collectText = (node: unknown): string => {
  if (typeof node === 'string') return node;
  if (typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(collectText).join(' ');
  if (node && typeof node === 'object') {
    const children = (node as { children?: unknown }).children;
    if (children != null) return collectText(children);
  }
  return '';
};

const text = (r: ReactTestRenderer): string => collectText(r.toJSON());

const jsonNodesByTestId = (r: ReactTestRenderer, testID: string): JsonNode[] => {
  const found: JsonNode[] = [];
  walkJson(r.toJSON(), (node) => {
    if (node.props?.testID === testID) found.push(node);
  });
  return found;
};

const hasTestId = (r: ReactTestRenderer, testID: string): boolean =>
  jsonNodesByTestId(r, testID).length > 0;

/** 取某个 testID 节点上的可读文本（取第一处匹配的 host 节点即可）。 */
const textAt = (r: ReactTestRenderer, testID: string): string => {
  const nodes = jsonNodesByTestId(r, testID);
  if (nodes.length === 0) throw new Error(`testID not found: ${testID}`);
  return collectText(nodes[0].children).trim();
};

const styleAt = (r: ReactTestRenderer, testID: string): Record<string, unknown> => {
  const nodes = jsonNodesByTestId(r, testID);
  if (nodes.length === 0) throw new Error(`testID not found: ${testID}`);
  return StyleSheet.flatten(nodes[0].props?.style as never) ?? {};
};

/** 按渲染顺序取所有行的 diaryId（去重；toJSON 只含 host 节点）。 */
const candidateIds = (r: ReactTestRenderer): string[] => {
  const ids: string[] = [];
  walkJson(r.toJSON(), (node) => {
    const id = node.props?.testID;
    if (typeof id === 'string' && id.startsWith('on-this-day-row-') && !ids.includes(id)) {
      ids.push(id.slice('on-this-day-row-'.length));
    }
  });
  return ids;
};

/** 在某个 JSON 节点子树内按渲染顺序收集带前缀的 testID（去重）。 */
const descendantTestIdsWithPrefix = (node: JsonNode, prefix: string): string[] => {
  const ids: string[] = [];
  walkJson(node.children, (child) => {
    const id = child.props?.testID;
    if (typeof id === 'string' && id.startsWith(prefix) && !ids.includes(id)) ids.push(id);
  });
  return ids;
};

// ---------------------------------------------------------------------------
// Deferred helper（请求序号守卫）
// ---------------------------------------------------------------------------

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
};

const createDeferred = <T,>(): Deferred<T> => {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------

let allCandidates: OnThisDayCandidate[] = [];
let renderer: ReactTestRenderer | null = null;
let consoleErrorSpy: jest.SpyInstance;

beforeEach(() => {
  jest.clearAllMocks();
  mockFocus.entries = [];
  onPress.mockReset();
  jest.useFakeTimers({ doNotFake: ['hrtime'] });
  jest.setSystemTime(NOW);
  allCandidates = [];
  mockedGetOnThisDayCandidates.mockReset();
  mockedGetOnThisDayCandidates.mockImplementation(async () => allCandidates);
  mockedGetDiariesPaginated.mockReset();
  consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
  appStateListeners.length = 0;
  appStateSpy = jest.spyOn(AppState, 'addEventListener').mockImplementation(((
    _type: string,
    handler: (state: string) => void,
  ) => {
    appStateListeners.push(handler);
    return {
      remove: jest.fn(() => {
        const index = appStateListeners.indexOf(handler);
        if (index >= 0) appStateListeners.splice(index, 1);
      }),
    };
  }) as unknown as typeof AppState.addEventListener);
  renderer = null;
});

afterEach(async () => {
  if (renderer) {
    const active = renderer;
    renderer = null;
    await act(async () => {
      active.unmount();
      await flushTicks();
    });
  }
  consoleErrorSpy.mockRestore();
  appStateSpy.mockRestore();
  jest.useRealTimers();
});

const renderHarness = async (databaseReady = true): Promise<ReactTestRenderer> => {
  await act(async () => {
    renderer = create(<OnThisDayHarness databaseReady={databaseReady} />);
    await flushTicks();
  });
  return renderer!;
};

const rerenderHarness = async (r: ReactTestRenderer, databaseReady = true): Promise<void> => {
  await act(async () => {
    r.update(<OnThisDayHarness databaseReady={databaseReady} />);
    await flushTicks();
  });
};

/** 模拟 blur → focus：先运行上一轮 cleanup，再调用已注册的 focus callback（不 rerender）。 */
const refocus = async (): Promise<void> => {
  await act(async () => {
    for (const entry of [...mockFocus.entries]) entry.cleanup?.();
    for (const entry of [...mockFocus.entries]) {
      const cleanup = entry.callback();
      entry.cleanup = typeof cleanup === 'function' ? cleanup : undefined;
    }
    await flushTicks();
  });
};

/** 只模拟 blur（失焦）：运行 focus effect cleanup，不重新触发 focus callback。 */
const blurFocus = async (): Promise<void> => {
  await act(async () => {
    for (const entry of [...mockFocus.entries]) entry.cleanup?.();
    await flushTicks();
  });
};

/** 只模拟 focus（不先 blur）：调用已注册的 focus callback。 */
const focusWithoutBlur = async (): Promise<void> => {
  await act(async () => {
    for (const entry of [...mockFocus.entries]) {
      const cleanup = entry.callback();
      entry.cleanup = typeof cleanup === 'function' ? cleanup : undefined;
    }
    await flushTicks();
  });
};

/** 触发 AppState change 监听器（background / inactive / active）。 */
const triggerAppState = async (state: string): Promise<void> => {
  await act(async () => {
    for (const listener of [...appStateListeners]) listener(state);
    await flushTicks();
  });
};

// ===========================================================================
// 1. OnThisDaySection 组件
// ===========================================================================

describe('OnThisDaySection — 纸条内容 / 顺序 / 点按（E07-REQ-05 / 06 / 07 / 14）', () => {
  const buildMatches = (candidates: OnThisDayCandidate[]): OnThisDayMatch[] =>
    getOnThisDayMatches(candidates, NOW).matches;

  it('显示「那年今日」、篇数、年份与标题 / 「无标题」，全部匹配按传入顺序列出', async () => {
    const matches = buildMatches([
      candidate('y2022', at(2022, 12, 19, 12), '山上的清晨'),
      candidate('y2024-late', at(2024, 12, 19, 20), '海边的下午'),
      candidate('y2023', at(2023, 12, 19, 12), '   '),
      candidate('y2024-early', at(2024, 12, 19, 8), '旧年'),
    ]);
    expect(matches.map((match) => match.id)).toEqual([
      'y2024-late',
      'y2024-early',
      'y2023',
      'y2022',
    ]);

    await act(async () => {
      renderer = create(<OnThisDaySection matches={matches} onPress={onPress} />);
      await flushTicks();
    });
    const r = renderer!;

    // 区块 + 标题 + 篇数。
    expect(hasTestId(r, 'on-this-day-section')).toBe(true);
    expect(textAt(r, 'on-this-day-heading')).toBe('那年今日');
    expect(textAt(r, 'on-this-day-count')).toBe('4 篇');

    // 年份 / 标题（空白标题 → 无标题）。
    expect(textAt(r, 'on-this-day-year-y2024-late')).toBe('2024 年');
    expect(textAt(r, 'on-this-day-entry-title-y2024-late')).toBe('海边的下午');
    expect(textAt(r, 'on-this-day-entry-title-y2023')).toBe('无标题');
    expect(textAt(r, 'on-this-day-entry-title-y2022')).toBe('山上的清晨');

    // 全部 4 条都渲染，顺序：年份从新到旧、同年 createdAt 从新到旧。
    expect(candidateIds(r)).toEqual(['y2024-late', 'y2024-early', 'y2023', 'y2022']);
    expect(text(r)).toContain('那年今日');
    expect(text(r)).toContain('4 篇');
  });

  it('只有 1 条匹配：篇数显示 `1 篇`，只渲染 1 行', async () => {
    const matches = buildMatches([candidate('only', at(2025, 12, 19, 9), '只此一篇')]);
    await act(async () => {
      renderer = create(<OnThisDaySection matches={matches} onPress={onPress} />);
      await flushTicks();
    });
    const r = renderer!;

    expect(textAt(r, 'on-this-day-count')).toBe('1 篇');
    expect(candidateIds(r)).toEqual(['only']);
  });

  it('点按任意一行 → onPress 收到该行 diaryId（E07-REQ-07）', async () => {
    const matches = buildMatches([
      candidate('a', at(2024, 12, 19, 12), '甲'),
      candidate('b', at(2023, 12, 19, 12), '乙'),
    ]);
    await act(async () => {
      renderer = create(<OnThisDaySection matches={matches} onPress={onPress} />);
      await flushTicks();
    });
    const r = renderer!;

    // 取带 onPress 的 TouchableOpacity 节点（host View 上不一定保留 onPress 属性）。
    const pressableRow = (id: string) =>
      r.root.findAll(
        (node) =>
          node.props?.testID === `on-this-day-row-${id}` &&
          typeof node.props?.onPress === 'function',
      )[0];
    const rowA = pressableRow('a');
    const rowB = pressableRow('b');
    expect(rowA).toBeDefined();
    expect(rowB).toBeDefined();

    await act(async () => {
      (rowB.props.onPress as () => void)();
      (rowA.props.onPress as () => void)();
    });

    expect(onPress).toHaveBeenNthCalledWith(1, 'b');
    expect(onPress).toHaveBeenNthCalledWith(2, 'a');
  });

  it('没有匹配时组件自身不渲染任何内容（E07-REQ-02）', async () => {
    await act(async () => {
      renderer = create(<OnThisDaySection matches={[]} onPress={onPress} />);
      await flushTicks();
    });
    const r = renderer!;

    expect(r.toJSON()).toBeNull();
    expect(hasTestId(r, 'on-this-day-section')).toBe(false);
    expect(text(r)).toBe('');
  });

  it('无红点 / 连续天数 / 目标提示等打扰元素（E07-REQ-12）', async () => {
    const matches = buildMatches([candidate('quiet', at(2025, 12, 19, 12), '安静的一篇')]);
    await act(async () => {
      renderer = create(<OnThisDaySection matches={matches} onPress={onPress} />);
      await flushTicks();
    });
    const r = renderer!;
    const rendered = text(r);

    for (const forbidden of ['打卡', '连续', '目标', '红点', 'streak', 'notification']) {
      expect(rendered).not.toContain(forbidden);
    }
    // 只应出现：标题、篇数、年份、日记标题四类文本。
    expect(rendered.replace(/\s+/g, '')).toContain('那年今日1篇2025年安静的一篇');
  });

  it('30 条匹配：全部行都在封顶的可滚动 ScrollView 内、顺序不变（E07-REQ-06 / 13）', async () => {
    const candidates = Array.from({ length: 30 }, (_, index) =>
      candidate(`many-${index}`, at(2025 - (index % 10), 12, 19, 0, index), `很多 ${index}`),
    );
    const matches = buildMatches(candidates);
    expect(matches).toHaveLength(30);

    await act(async () => {
      renderer = create(<OnThisDaySection matches={matches} onPress={onPress} />);
      await flushTicks();
    });
    const r = renderer!;

    // 行列表是一个封顶高度的 ScrollView（不再是无限撑高的普通 View）。
    const listNode = jsonNodesByTestId(r, 'on-this-day-list')[0];
    expect(listNode).toBeDefined();
    const listStyle = styleAt(r, 'on-this-day-list');
    expect(listStyle.maxHeight).toBe(ON_THIS_DAY_LIST_MAX_HEIGHT);
    expect(ON_THIS_DAY_LIST_MAX_HEIGHT).toBeGreaterThan(0);
    expect(ON_THIS_DAY_LIST_MAX_HEIGHT).toBeLessThanOrEqual(240);
    expect(
      r.root.findAll(
        (node) =>
          node.props?.testID === 'on-this-day-list' && node.props?.nestedScrollEnabled === true,
      ).length,
    ).toBeGreaterThan(0);

    // 30 行全部渲染在 ScrollView 子树内（不截断、不只渲染可见几行），顺序与 matches 一致。
    const idsInScroll = descendantTestIdsWithPrefix(listNode, 'on-this-day-row-');
    expect(idsInScroll).toEqual(matches.map((match) => `on-this-day-row-${match.id}`));
    expect(idsInScroll).toHaveLength(30);
    expect(candidateIds(r)).toHaveLength(30);
    expect(textAt(r, 'on-this-day-count')).toBe('30 篇');
  });
});

describe('OnThisDaySection — 共享 theme token（E07-REQ-16）', () => {
  it('容器 / 标题 / 年份 / 行的颜色、字号、间距、圆角、阴影均来自 src/theme', async () => {
    const matches = getOnThisDayMatches(
      [candidate('t1', at(2025, 12, 19, 12), '标题')],
      NOW,
    ).matches;
    await act(async () => {
      renderer = create(<OnThisDaySection matches={matches} onPress={onPress} />);
      await flushTicks();
    });
    const r = renderer!;

    const section = styleAt(r, 'on-this-day-section');
    expect(section.backgroundColor).toBe(colors.surface);
    expect(section.borderRadius).toBe(radius[16]);
    expect(section.padding).toBe(spacing[16]);
    expect(section.marginHorizontal).toBe(spacing[16]);
    expect(section.marginTop).toBe(spacing[8]);

    const heading = styleAt(r, 'on-this-day-heading');
    expect(heading.color).toBe(colors.text);
    // 默认 startup context：fontsLoaded = true → 标题用共享 title 字体族。
    expect(heading.fontFamily).toBe(fontFamilies.title);

    const count = styleAt(r, 'on-this-day-count');
    expect(count.color).toBe(colors.textSecondary);
    expect(count.fontFamily).toBe(fontFamilies.body);

    const row = styleAt(r, 'on-this-day-row-t1');
    expect(row.paddingVertical).toBe(spacing[10]);
    expect(row.gap).toBe(spacing[12]);

    const year = styleAt(r, 'on-this-day-year-t1');
    expect(year.color).toBe(colors.textSecondary);

    const title = styleAt(r, 'on-this-day-entry-title-t1');
    expect(title.color).toBe(colors.text);
    expect(title.fontFamily).toBe(fontFamilies.title);
  });

  it('OnThisDaySection.tsx 无硬编码颜色 / 字号 / 行高 / 间距 / 圆角 / 阴影字面量，且 import 自 ../theme', () => {
    const source = readFileSync(
      join(__dirname, '..', 'src', 'components', 'OnThisDaySection.tsx'),
      'utf8',
    );
    expect(source).toContain("from '../theme'");

    // 与 tests/theme-tokens.test.ts 相同的 E06.1 audit 规则。
    const AUDIT_RULES: { id: string; re: RegExp }[] = [
      { id: 'color', re: /#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)/g },
      { id: 'fontFamily', re: /fontFamily\s*:\s*[^,\n}]*['"`][^'"`]+['"`]/g },
      { id: 'fontSize', re: /fontSize\s*:\s*-?[1-9]\d*(?:\.\d+)?/g },
      { id: 'lineHeight', re: /lineHeight\s*:\s*-?[1-9]\d*(?:\.\d+)?/g },
      {
        id: 'spacing',
        re: /(?:margin|padding)[A-Za-z]*\s*:\s*-?[1-9]\d*(?:\.\d+)?|(?:rowGap|columnGap|gap)\s*:\s*-?[1-9]\d*(?:\.\d+)?/g,
      },
      {
        id: 'radius',
        re: /border(?:TopLeft|TopRight|BottomLeft|BottomRight|TopStart|TopEnd|BottomStart|BottomEnd)?Radius\s*:\s*-?[1-9]\d*(?:\.\d+)?/g,
      },
      {
        id: 'shadow',
        re: /(?:shadowOffset\s*:\s*\{[^}]*[1-9]\d*|shadow(?:Opacity|Radius)\s*:\s*-?[1-9]\d*(?:\.\d+)?|elevation\s*:\s*-?[1-9]\d*)/g,
      },
    ];
    const code = stripComments(source);
    const violations: string[] = [];
    code.split('\n').forEach((line, index) => {
      for (const rule of AUDIT_RULES) {
        if (line.match(rule.re)) violations.push(`line ${index + 1} [${rule.id}] ${line.trim()}`);
      }
    });
    expect(violations).toEqual([]);
  });

  it('字体未就绪 / 失败时回退系统字体；就绪后在同一实例切回自定义字体（E04.1 连续性）', async () => {
    const matches = getOnThisDayMatches(
      [candidate('font', at(2025, 12, 19, 12), '字体')],
      NOW,
    ).matches;
    const wrap = (startup: AppStartupState) => (
      <AppStartupProvider value={startup}>
        <OnThisDaySection matches={matches} onPress={onPress} />
      </AppStartupProvider>
    );

    await act(async () => {
      renderer = create(wrap(createStartup({ fontsLoaded: false })));
      await flushTicks();
    });
    const r = renderer!;
    expect(styleAt(r, 'on-this-day-heading').fontFamily).toBeUndefined();
    expect(styleAt(r, 'on-this-day-entry-title-font').fontFamily).toBeUndefined();

    await act(async () => {
      r.update(wrap(createStartup({ fontsLoaded: true, fontsFailed: false })));
      await flushTicks();
    });
    expect(styleAt(r, 'on-this-day-heading').fontFamily).toBe(fontFamilies.title);
    expect(styleAt(r, 'on-this-day-entry-title-font').fontFamily).toBe(fontFamilies.title);

    await act(async () => {
      r.update(wrap(createStartup({ fontsLoaded: true, fontsFailed: true })));
      await flushTicks();
    });
    expect(styleAt(r, 'on-this-day-heading').fontFamily).toBeUndefined();
  });
});

// ===========================================================================
// 2. focus 驱动的 useOnThisDayMatches（真实匹配器 + mock 数据库）
// ===========================================================================

describe('useOnThisDayMatches — focus 全量查询、无匹配不渲染（E07-REQ-01 / 02 / 15）', () => {
  it('有往年今天匹配：首次 focus 后显示纸条；不调用 getDiariesPaginated', async () => {
    allCandidates = [
      candidate('same-year', at(2026, 12, 19, 9), '今年今天'),
      candidate('old', at(2025, 12, 19, 8), '去年的今天'),
      candidate('other-day', at(2025, 12, 18, 8), '昨天'),
    ];

    const r = await renderHarness(true);

    expect(mockedGetOnThisDayCandidates).toHaveBeenCalledTimes(1);
    expect(mockedGetDiariesPaginated).not.toHaveBeenCalled();

    expect(hasTestId(r, 'on-this-day-section')).toBe(true);
    expect(textAt(r, 'on-this-day-heading')).toBe('那年今日');
    expect(textAt(r, 'on-this-day-count')).toBe('1 篇');
    expect(candidateIds(r)).toEqual(['old']);
    expect(textAt(r, 'on-this-day-year-old')).toBe('2025 年');
    expect(textAt(r, 'on-this-day-entry-title-old')).toBe('去年的今天');
    // 今年今天与差一天的都不出现。
    expect(text(r)).not.toContain('今年今天');
    expect(text(r)).not.toContain('昨天');
  });

  it('没有匹配：完全不渲染 section；仍会查一次轻量候选、不查列表', async () => {
    allCandidates = [
      candidate('same-year', at(2026, 12, 19, 9), '今年今天'),
      candidate('yesterday', at(2025, 12, 18, 9), '昨天'),
      candidate('tomorrow', at(2025, 12, 20, 9), '明天'),
    ];

    const r = await renderHarness(true);

    expect(mockedGetOnThisDayCandidates).toHaveBeenCalledTimes(1);
    expect(mockedGetDiariesPaginated).not.toHaveBeenCalled();
    expect(hasTestId(r, 'on-this-day-section')).toBe(false);
    expect(text(r)).not.toContain('那年今日');
  });

  it('全量查找：24 篇较新日记 + 1 篇去年今天（超出首页一页）仍显示', async () => {
    allCandidates = [
      ...Array.from({ length: 24 }, (_, index) =>
        candidate(`new-${index}`, at(2026, 12, 19, 12, index), `今天的日记 ${index}`),
      ),
      candidate('old-beyond-page', at(2025, 12, 19, 7, 30), '去年的今天'),
    ];

    const r = await renderHarness(true);

    expect(mockedGetOnThisDayCandidates).toHaveBeenCalledTimes(1);
    expect(mockedGetDiariesPaginated).not.toHaveBeenCalled();
    expect(candidateIds(r)).toEqual(['old-beyond-page']);
    expect(textAt(r, 'on-this-day-count')).toBe('1 篇');
    expect(text(r)).toContain('去年的今天');
  });

  it('多条匹配按年份从新到旧、同年 createdAt 从新到旧列出（E07-REQ-06）', async () => {
    allCandidates = [
      candidate('y2021', at(2021, 12, 19, 12), '二一'),
      candidate('y2024-morning', at(2024, 12, 19, 8), '二四早'),
      candidate('y2024-evening', at(2024, 12, 19, 20), '二四晚'),
      candidate('y2023', at(2023, 12, 19, 12), '二三'),
    ];

    const r = await renderHarness(true);

    expect(candidateIds(r)).toEqual(['y2024-evening', 'y2024-morning', 'y2023', 'y2021']);
    expect(textAt(r, 'on-this-day-count')).toBe('4 篇');
  });

  it('农历式 2 月 29 日：只匹配往年闰日，不崩（E07-REQ-10）', async () => {
    jest.setSystemTime(new Date(2024, 1, 29, 12, 0, 0));
    allCandidates = [
      candidate('leap-2020', at(2020, 2, 29, 9), '四年前的今天'),
      candidate('feb28-2020', at(2020, 2, 28, 9), '差一天'),
      candidate('same-year-feb29', at(2024, 2, 29, 9), '今年今天'),
    ];

    const r = await renderHarness(true);

    expect(candidateIds(r)).toEqual(['leap-2020']);
    expect(textAt(r, 'on-this-day-count')).toBe('1 篇');
    expect(textAt(r, 'on-this-day-year-leap-2020')).toBe('2020 年');
  });
});

describe('useOnThisDayMatches — 数据变化 / 日期更替 / DB 就绪（E07-REQ-08 / 11）', () => {
  it('每次 focus 都重新取候选；数据变化后下一次 focus 更新 / 移除 / 恢复 section', async () => {
    allCandidates = [candidate('old-a', at(2025, 12, 19, 9), '旧标题')];
    const r = await renderHarness(true);
    expect(mockedGetOnThisDayCandidates).toHaveBeenCalledTimes(1);
    expect(candidateIds(r)).toEqual(['old-a']);
    expect(text(r)).toContain('旧标题');

    // 无变化的 focus 也会重新取一次轻量候选（日期可能已变），但绝不重查首页列表。
    await refocus();
    expect(mockedGetOnThisDayCandidates).toHaveBeenCalledTimes(2);
    expect(mockedGetDiariesPaginated).not.toHaveBeenCalled();
    expect(candidateIds(r)).toEqual(['old-a']);

    // 编辑：旧标题的日记改到别的日期（不再匹配），同时新出现一篇 2024 年的匹配。
    allCandidates = [candidate('old-b', at(2024, 12, 19, 10), '新标题')];
    await refocus();
    expect(mockedGetOnThisDayCandidates).toHaveBeenCalledTimes(3);
    expect(candidateIds(r)).toEqual(['old-b']);
    expect(text(r)).toContain('新标题');
    expect(text(r)).not.toContain('旧标题');
    expect(textAt(r, 'on-this-day-year-old-b')).toBe('2024 年');

    // 删除 / 改期：全部不匹配 → section 消失。
    allCandidates = [];
    await refocus();
    expect(mockedGetOnThisDayCandidates).toHaveBeenCalledTimes(4);
    expect(hasTestId(r, 'on-this-day-section')).toBe(false);

    // 导入 / 新建再次带来匹配 → section 重新出现。
    allCandidates = [candidate('old-c', at(2022, 12, 19, 10), '又一年')];
    await refocus();
    expect(mockedGetOnThisDayCandidates).toHaveBeenCalledTimes(5);
    expect(candidateIds(r)).toEqual(['old-c']);
    expect(text(r)).toContain('又一年');
    expect(mockedGetDiariesPaginated).not.toHaveBeenCalled();
  });

  it('无变化 refocus：仍重新查候选，但结果相同 → 不 setState、不增加 commit（E02.1 连续性地板）', async () => {
    allCandidates = [candidate('same', at(2025, 12, 19, 9), '不变的匹配')];
    profiledCommits = 0;
    await act(async () => {
      renderer = create(<ProfiledHarness databaseReady />);
      await flushTicks();
    });
    const r = renderer!;
    expect(candidateIds(r)).toEqual(['same']);
    expect(mockedGetOnThisDayCandidates).toHaveBeenCalledTimes(1);

    profiledCommits = 0;
    await refocus();
    expect(mockedGetOnThisDayCandidates).toHaveBeenCalledTimes(2);
    expect(profiledCommits).toBe(0);
    expect(candidateIds(r)).toEqual(['same']);

    // 结果真的变化时才提交一次。
    allCandidates = [candidate('changed', at(2024, 12, 19, 9), '变化后的匹配')];
    profiledCommits = 0;
    await refocus();
    expect(profiledCommits).toBeGreaterThan(0);
    expect(candidateIds(r)).toEqual(['changed']);
  });

  it('编辑守卫（只改 title）：id / createdAt 不变也要更新标题（E07-REQ-08）', async () => {
    allCandidates = [candidate('stable', at(2024, 12, 19, 9), '旧标题')];
    const r = await renderHarness(true);
    expect(textAt(r, 'on-this-day-entry-title-stable')).toBe('旧标题');

    // 只改 title，id 与 createdAt 保持完全一致：相等守卫不能把这次变化吞掉。
    allCandidates = [candidate('stable', at(2024, 12, 19, 9), '新标题')];
    await refocus();

    expect(mockedGetOnThisDayCandidates).toHaveBeenCalledTimes(2);
    expect(candidateIds(r)).toEqual(['stable']);
    expect(textAt(r, 'on-this-day-entry-title-stable')).toBe('新标题');
    expect(text(r)).not.toContain('旧标题');
    expect(textAt(r, 'on-this-day-year-stable')).toBe('2024 年');
  });

  it('编辑守卫（只改 createdAt）：同 id 同标题也要更新同年顺序与年份（E07-REQ-08）', async () => {
    allCandidates = [
      candidate('a', at(2024, 12, 19, 20), '甲'),
      candidate('b', at(2024, 12, 19, 8), '乙'),
    ];
    const r = await renderHarness(true);
    expect(candidateIds(r)).toEqual(['a', 'b']);

    // 只改 a 的 createdAt（同 id、同 title、同年）：20:00 → 07:00，顺序应变成 b, a。
    allCandidates = [
      candidate('a', at(2024, 12, 19, 7), '甲'),
      candidate('b', at(2024, 12, 19, 8), '乙'),
    ];
    await refocus();
    expect(candidateIds(r)).toEqual(['b', 'a']);
    expect(textAt(r, 'on-this-day-entry-title-a')).toBe('甲');
    expect(textAt(r, 'on-this-day-year-a')).toBe('2024 年');

    // 只改 a 的年份（2021），id / 标题不变 → 顺序仍 b 在前，a 的年份显示 2021 年。
    allCandidates = [
      candidate('a', at(2021, 12, 19, 20), '甲'),
      candidate('b', at(2024, 12, 19, 8), '乙'),
    ];
    await refocus();
    expect(candidateIds(r)).toEqual(['b', 'a']);
    expect(textAt(r, 'on-this-day-year-a')).toBe('2021 年');
    expect(textAt(r, 'on-this-day-entry-title-a')).toBe('甲');
  });

  it('跨午夜后回到首页（refocus）：按新的本地日期重算匹配', async () => {
    allCandidates = [
      candidate('dec19', at(2025, 12, 19, 9), '十九号'),
      candidate('dec20', at(2025, 12, 20, 9), '二十号'),
    ];
    const r = await renderHarness(true);
    expect(candidateIds(r)).toEqual(['dec19']);

    // 本地日期前进一天（数据没变）；refocus 重算。
    jest.setSystemTime(new Date(2026, 11, 20, 0, 1, 0));
    await refocus();
    expect(mockedGetOnThisDayCandidates).toHaveBeenCalledTimes(2);
    expect(candidateIds(r)).toEqual(['dec20']);
    expect(textAt(r, 'on-this-day-entry-title-dec20')).toBe('二十号');

    // 再前进一天：没有对应旧日记 → 隐藏。
    jest.setSystemTime(new Date(2026, 11, 21, 12, 0, 0));
    await refocus();
    expect(mockedGetOnThisDayCandidates).toHaveBeenCalledTimes(3);
    expect(hasTestId(r, 'on-this-day-section')).toBe(false);
    expect(mockedGetDiariesPaginated).not.toHaveBeenCalled();
  });

  it('DB 未就绪时跳过；就绪后加载；回到未就绪清空，再次就绪重新查询（E04.1）', async () => {
    allCandidates = [candidate('old', at(2025, 12, 19, 9), '旧日记')];

    const r = await renderHarness(false);
    expect(mockedGetOnThisDayCandidates).not.toHaveBeenCalled();
    expect(hasTestId(r, 'on-this-day-section')).toBe(false);

    // databaseReady false → true：focus effect 重跑，加载一次并显示。
    await rerenderHarness(r, true);
    expect(mockedGetOnThisDayCandidates).toHaveBeenCalledTimes(1);
    expect(candidateIds(r)).toEqual(['old']);

    // 回到未就绪（启动重试）：清空旧匹配，不发起查询。
    await rerenderHarness(r, false);
    expect(mockedGetOnThisDayCandidates).toHaveBeenCalledTimes(1);
    expect(hasTestId(r, 'on-this-day-section')).toBe(false);

    // 再次就绪：重新查询并恢复。
    await rerenderHarness(r, true);
    expect(mockedGetOnThisDayCandidates).toHaveBeenCalledTimes(2);
    expect(candidateIds(r)).toEqual(['old']);
  });
});

describe('useOnThisDayMatches — AppState 回前台重算（E07-REQ-11 同一屏过夜）', () => {
  it('background → active（Home 一直 focused）：同一天重查；跨午夜后按新本地日期重算', async () => {
    allCandidates = [
      candidate('dec19', at(2025, 12, 19, 9), '十九号'),
      candidate('dec20', at(2025, 12, 20, 9), '二十号'),
    ];
    const r = await renderHarness(true);
    expect(candidateIds(r)).toEqual(['dec19']);
    expect(mockedGetOnThisDayCandidates).toHaveBeenCalledTimes(1);
    expect(appStateListeners).toHaveLength(1);

    // 退后台再回前台（同一天）：仍重查一次并按本地日期重算；不触碰首页列表查询。
    await triggerAppState('background');
    await triggerAppState('active');
    expect(mockedGetOnThisDayCandidates).toHaveBeenCalledTimes(2);
    expect(candidateIds(r)).toEqual(['dec19']);
    expect(mockedGetDiariesPaginated).not.toHaveBeenCalled();

    // 同一屏过夜：Home 从未失焦，系统不会重跑 focus effect；日期已到 12-20。
    await triggerAppState('background');
    jest.setSystemTime(new Date(2026, 11, 20, 7, 30, 0));
    await triggerAppState('active');
    expect(mockedGetOnThisDayCandidates).toHaveBeenCalledTimes(3);
    expect(candidateIds(r)).toEqual(['dec20']);
    expect(textAt(r, 'on-this-day-entry-title-dec20')).toBe('二十号');
    expect(mockedGetDiariesPaginated).not.toHaveBeenCalled();

    // 再过一天回前台：按 12-21 重算 → 无匹配 → section 消失。
    await triggerAppState('background');
    jest.setSystemTime(new Date(2026, 11, 21, 8, 0, 0));
    await triggerAppState('active');
    expect(mockedGetOnThisDayCandidates).toHaveBeenCalledTimes(4);
    expect(hasTestId(r, 'on-this-day-section')).toBe(false);
  });

  it('inactive → active 也触发；重复的 active 事件不重复查询', async () => {
    allCandidates = [candidate('old', at(2025, 12, 19, 9), '旧日记')];
    const r = await renderHarness(true);
    expect(mockedGetOnThisDayCandidates).toHaveBeenCalledTimes(1);

    await triggerAppState('inactive');
    await triggerAppState('active');
    expect(mockedGetOnThisDayCandidates).toHaveBeenCalledTimes(2);
    expect(candidateIds(r)).toEqual(['old']);

    // 已经处于 active 时重复的 active 事件不查询。
    await triggerAppState('active');
    expect(mockedGetOnThisDayCandidates).toHaveBeenCalledTimes(2);
  });

  it('AppState active 的重新查询也作废旧的在途请求（request id 失效）', async () => {
    const first = createDeferred<OnThisDayCandidate[]>();
    const second = createDeferred<OnThisDayCandidate[]>();
    mockedGetOnThisDayCandidates
      .mockImplementationOnce(() => first.promise)
      .mockImplementationOnce(() => second.promise);

    const r = await renderHarness(true);
    // 首个 focus 请求仍在途：没有 section。
    expect(hasTestId(r, 'on-this-day-section')).toBe(false);

    await triggerAppState('background');
    await triggerAppState('active');
    expect(mockedGetOnThisDayCandidates).toHaveBeenCalledTimes(2);

    // 旧的 focus 请求先返回：必须被 active 发起的新请求作废。
    await act(async () => {
      first.resolve([candidate('stale', at(2025, 12, 19, 9), '旧响应')]);
      await flushTicks();
    });
    expect(hasTestId(r, 'on-this-day-section')).toBe(false);
    expect(text(r)).not.toContain('旧响应');

    // 新请求返回：正常落地。
    await act(async () => {
      second.resolve([candidate('fresh', at(2025, 12, 19, 9), '新响应')]);
      await flushTicks();
    });
    expect(candidateIds(r)).toEqual(['fresh']);
    expect(text(r)).toContain('新响应');
  });

  it('后台期间 focus 已经重算过：回前台不再重复查询（避免与 focus 冲突）', async () => {
    allCandidates = [candidate('old', at(2025, 12, 19, 9), '旧日记')];
    const r = await renderHarness(true);
    expect(mockedGetOnThisDayCandidates).toHaveBeenCalledTimes(1);

    await triggerAppState('background');
    // 后台期间页面又发生了一次 focus（离开又回到本页）→ focus 已经重算。
    await refocus();
    expect(mockedGetOnThisDayCandidates).toHaveBeenCalledTimes(2);

    // 回到前台：不重复查询。
    await triggerAppState('active');
    expect(mockedGetOnThisDayCandidates).toHaveBeenCalledTimes(2);
    expect(candidateIds(r)).toEqual(['old']);
  });

  it('active 已重算后紧跟的重复 focus 回调不再查询；之后经过 blur 的 focus 仍会重查', async () => {
    allCandidates = [candidate('old', at(2025, 12, 19, 9), '旧日记')];
    const r = await renderHarness(true);
    expect(mockedGetOnThisDayCandidates).toHaveBeenCalledTimes(1);

    await triggerAppState('background');
    await triggerAppState('active');
    expect(mockedGetOnThisDayCandidates).toHaveBeenCalledTimes(2);

    // 回前台已重算；同一屏紧跟的重复 focus 回调（中间没有 blur）不再查询。
    await focusWithoutBlur();
    expect(mockedGetOnThisDayCandidates).toHaveBeenCalledTimes(2);

    // 之后正常 blur → focus 仍会重查（去重标记已清）。
    await refocus();
    expect(mockedGetOnThisDayCandidates).toHaveBeenCalledTimes(3);
    expect(candidateIds(r)).toEqual(['old']);
  });

  it('未聚焦时 active 不查询：重新 focus 才查（active 与 focus 不重复）', async () => {
    allCandidates = [candidate('old', at(2025, 12, 19, 9), '旧日记')];
    const r = await renderHarness(true);
    expect(mockedGetOnThisDayCandidates).toHaveBeenCalledTimes(1);

    await blurFocus();
    await triggerAppState('background');
    await triggerAppState('active');
    expect(mockedGetOnThisDayCandidates).toHaveBeenCalledTimes(1);

    await focusWithoutBlur();
    expect(mockedGetOnThisDayCandidates).toHaveBeenCalledTimes(2);
    expect(candidateIds(r)).toEqual(['old']);
  });

  it('DB 未就绪时 active 不查询；卸载后移除 AppState 监听器', async () => {
    allCandidates = [candidate('old', at(2025, 12, 19, 9), '旧日记')];
    const r = await renderHarness(false);
    expect(mockedGetOnThisDayCandidates).not.toHaveBeenCalled();

    await triggerAppState('background');
    await triggerAppState('active');
    expect(mockedGetOnThisDayCandidates).not.toHaveBeenCalled();
    expect(appStateListeners).toHaveLength(1);

    // 就绪后由 focus effect 加载；卸载时监听器要移除。
    await rerenderHarness(r, true);
    expect(candidateIds(r)).toEqual(['old']);

    await act(async () => {
      r.unmount();
    });
    renderer = null;
    expect(appStateListeners).toHaveLength(0);
  });
});

describe('useOnThisDayMatches — 请求序号守卫与失败静默', () => {
  it('旧请求迟到：被新 focus 接管后不落地', async () => {
    const first = createDeferred<OnThisDayCandidate[]>();
    const second = createDeferred<OnThisDayCandidate[]>();
    mockedGetOnThisDayCandidates
      .mockImplementationOnce(() => first.promise)
      .mockImplementationOnce(() => second.promise);

    const r = await renderHarness(true);
    expect(hasTestId(r, 'on-this-day-section')).toBe(false);

    // 还没返回就再次 focus：发起第二个请求。
    await refocus();
    expect(mockedGetOnThisDayCandidates).toHaveBeenCalledTimes(2);

    // 第一个（旧）请求先返回：必须被丢弃。
    await act(async () => {
      first.resolve([candidate('stale', at(2025, 12, 19, 9), '旧响应')]);
      await flushTicks();
    });
    expect(hasTestId(r, 'on-this-day-section')).toBe(false);
    expect(text(r)).not.toContain('旧响应');

    // 第二个请求返回：正常落地。
    await act(async () => {
      second.resolve([candidate('fresh', at(2025, 12, 19, 9), '新响应')]);
      await flushTicks();
    });
    expect(candidateIds(r)).toEqual(['fresh']);
    expect(text(r)).toContain('新响应');
  });

  it('新请求先返回后，更早的旧请求再落地也不能覆盖新结果', async () => {
    const first = createDeferred<OnThisDayCandidate[]>();
    const second = createDeferred<OnThisDayCandidate[]>();
    mockedGetOnThisDayCandidates
      .mockImplementationOnce(() => first.promise)
      .mockImplementationOnce(() => second.promise);

    const r = await renderHarness(true);
    await refocus();

    await act(async () => {
      second.resolve([candidate('newest', at(2024, 12, 19, 9), '最新响应')]);
      await flushTicks();
    });
    expect(candidateIds(r)).toEqual(['newest']);

    await act(async () => {
      first.resolve([candidate('older', at(2025, 12, 19, 9), '更早请求')]);
      await flushTicks();
    });
    expect(candidateIds(r)).toEqual(['newest']);
    expect(text(r)).not.toContain('更早请求');
  });

  it('查询失败只记录日志：已有匹配保留，不显示错误、不影响后续 focus 恢复', async () => {
    allCandidates = [candidate('a', at(2025, 12, 19, 9), '已有匹配')];
    const r = await renderHarness(true);
    expect(candidateIds(r)).toEqual(['a']);

    mockedGetOnThisDayCandidates.mockRejectedValueOnce(new Error('db down'));
    await refocus();

    expect(consoleErrorSpy).toHaveBeenCalledWith(
      'Failed to load on-this-day diaries:',
      expect.any(Error),
    );
    // 不清空上一次匹配，也不显示其它错误 UI。
    expect(candidateIds(r)).toEqual(['a']);
    expect(text(r)).not.toContain('db down');

    // 下一次 focus 成功后照常更新。
    allCandidates = [candidate('b', at(2024, 12, 19, 9), '恢复后的匹配')];
    await refocus();
    expect(candidateIds(r)).toEqual(['b']);
    expect(text(r)).toContain('恢复后的匹配');
  });

  it('首次加载就失败：安静地不渲染 section，不崩；下次 focus 成功即可显示', async () => {
    mockedGetOnThisDayCandidates.mockRejectedValueOnce(new Error('db down'));

    const r = await renderHarness(true);
    expect(consoleErrorSpy).toHaveBeenCalledWith(
      'Failed to load on-this-day diaries:',
      expect.any(Error),
    );
    expect(hasTestId(r, 'on-this-day-section')).toBe(false);
    expect(text(r)).not.toContain('db down');

    allCandidates = [candidate('ok', at(2025, 12, 19, 9), '恢复正常')];
    await refocus();
    expect(candidateIds(r)).toEqual(['ok']);
  });
});

// ===========================================================================
// 3. 静默 / 本地 / 无网络静态检查（E07-REQ-09 / 12 / INV-3）
// ===========================================================================

/** 与 tests/theme-tokens.test.ts 一致的注释剥离（保留字符串内容）。 */
function stripComments(src: string): string {
  let out = '';
  let i = 0;
  let quote: string | null = null;
  while (i < src.length) {
    const c = src[i];
    const n = src[i + 1];
    if (quote) {
      out += c;
      if (c === '\\') {
        out += n ?? '';
        i += 2;
        continue;
      }
      if (c === quote) quote = null;
      i += 1;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') {
      quote = c;
      out += c;
      i += 1;
      continue;
    }
    if (c === '/' && n === '/') {
      while (i < src.length && src[i] !== '\n') {
        out += ' ';
        i += 1;
      }
      continue;
    }
    if (c === '/' && n === '*') {
      out += '  ';
      i += 2;
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) {
        out += src[i] === '\n' ? '\n' : ' ';
        i += 1;
      }
      out += '  ';
      i += 2;
      continue;
    }
    out += c;
    i += 1;
  }
  return out;
}

const ON_THIS_DAY_SOURCE_FILES = [
  'src/utils/onThisDay.ts',
  'src/hooks/useOnThisDay.ts',
  'src/components/OnThisDaySection.tsx',
];

describe('E07 — 静默 / 本地 / 无网络（E07-REQ-09 / E07-REQ-12 / INV-3）', () => {
  it('新代码不引入通知、网络、打卡 / 红点 / 目标等逻辑', () => {
    const root = join(__dirname, '..');
    for (const file of ON_THIS_DAY_SOURCE_FILES) {
      const code = stripComments(readFileSync(join(root, file), 'utf8'));

      // 无通知 / 网络 / 遥测依赖或调用。
      expect(code).not.toMatch(
        /expo-notifications|expo-network|NetInfo|@react-native-community\/netinfo/i,
      );
      expect(code).not.toMatch(/\bfetch\s*\(|\baxios\b|XMLHttpRequest|\bWebSocket\b|https?:\/\//i);
      expect(code).not.toMatch(/from\s+['"]https?['"]/);

      // 无打卡 / 连续 / 目标 / 红点 / 危险色等打扰元素。
      expect(code).not.toMatch(/streak|redDot|red\s*dot|打卡|连续|目标|红点|\bdanger\b/i);
    }
  });

  it('候选查询只读本地 SQLite，没有任何写入或远程来源', () => {
    const root = join(__dirname, '..');
    const databaseSource = readFileSync(join(root, 'src', 'services', 'database.ts'), 'utf8');
    const blockMatch = databaseSource.match(/export const getOnThisDayCandidates[\s\S]*?\n\};/);
    expect(blockMatch).not.toBeNull();
    const block = stripComments(blockMatch![0]);
    expect(block).toContain('SELECT id, title, createdAt FROM diaries');
    expect(block).not.toMatch(/\b(INSERT|UPDATE|DELETE|REPLACE|CREATE|ALTER|DROP)\b/i);
    expect(block).not.toMatch(/\bfetch\s*\(|\baxios\b|https?:\/\//i);
    expect(block).not.toMatch(/\bgetDiariesPaginated\b/);
  });
});
