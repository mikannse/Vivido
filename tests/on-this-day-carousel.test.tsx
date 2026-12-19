/**
 * E07.1 轮播让位 — 结构 / 渲染测试。
 *
 * 「那年今日」出现后轮播列表可用高度变小；CarouselCard 的 mediaArea 旧实现是
 * `height: windowHeight * 0.42` 固定值 + card `flex: 1` + `overflow: hidden`，
 * 会把 body 裁掉。现在 mediaArea 用 `flex: 1` + `maxHeight: 0.42 × 屏高`：
 * 有空间时保持原上限（旧观感），列表变矮时先收缩，body 保持自然高度。
 *
 * react-test-renderer 不做真实布局，这里对**真实** CarouselCard 的渲染样式做结构断言：
 * 父级 wrapper 100% 高、card flex:1、mediaArea flex:1 + cap 且无固定 height、body 无固定高度。
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act } from 'react';
import { Dimensions, StyleSheet, View } from 'react-native';
import { create } from 'react-test-renderer';
import type { ReactTestRenderer } from 'react-test-renderer';
import { OnThisDaySection } from '../src/components/OnThisDaySection';
import { CAROUSEL_MEDIA_MAX_HEIGHT_RATIO, CarouselCard } from '../src/components/CarouselCard';
import type { DiaryEntry } from '../src/types';
import { getOnThisDayMatches } from '../src/utils/onThisDay';

jest.mock('expo-image', () => ({ Image: () => null }));
jest.mock('../src/components/VideoPoster', () => ({ VideoPoster: () => null }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type JsonNode = { props?: Record<string, unknown>; children?: unknown };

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

const jsonNodesByTestId = (r: ReactTestRenderer, testID: string): JsonNode[] => {
  const found: JsonNode[] = [];
  walkJson(r.toJSON(), (node) => {
    if (node.props?.testID === testID) found.push(node);
  });
  return found;
};

const hasTestId = (r: ReactTestRenderer, testID: string): boolean =>
  r.root.findAll((node) => node.props?.testID === testID).length > 0;

const styleAt = (r: ReactTestRenderer, testID: string): Record<string, unknown> => {
  const nodes = jsonNodesByTestId(r, testID);
  if (nodes.length === 0) throw new Error(`testID not found: ${testID}`);
  return StyleSheet.flatten(nodes[0].props?.style as never) ?? {};
};

const windowHeight = Dimensions.get('window').height;

const NOW = new Date(2026, 11, 19, 12, 0, 0);
const diary: DiaryEntry = {
  id: 'carousel-1',
  title: '轮播里的今天',
  content: '轮播里的一段正文',
  media: [],
  tags: [],
  createdAt: new Date(2026, 11, 19, 9, 0, 0).getTime(),
  updatedAt: new Date(2026, 11, 19, 9, 0, 0).getTime(),
};

const matches = getOnThisDayMatches(
  [
    {
      id: 'old-2025',
      title: '去年的今天',
      createdAt: new Date(2025, 11, 19, 9, 0, 0).getTime(),
    },
  ],
  NOW,
).matches;

const renderTree = async (withSection: boolean): Promise<ReactTestRenderer> => {
  let r: ReactTestRenderer | null = null;
  await act(async () => {
    r = create(
      <View>
        {withSection ? <OnThisDaySection matches={matches} onPress={() => undefined} /> : null}
        <CarouselCard diary={diary} width={390} onPress={() => undefined} />
      </View>,
    );
  });
  return r!;
};

describe('E07.1 轮播让位 — CarouselCard mediaArea 响应式（E07-REQ-13 结构）', () => {
  const originalTZ = process.env.TZ;

  it('非空 section 存在时：真实 CarouselCard 的 mediaArea 是 flex + 0.42 屏高上限，body 保持自然高度', async () => {
    expect(matches).toHaveLength(1);
    const r = await renderTree(true);

    // 非空 section 确实渲染，且在真实 CarouselCard 之前（同一列，不是卡片内部）。
    expect(hasTestId(r, 'on-this-day-section')).toBe(true);
    expect(hasTestId(r, 'on-this-day-row-old-2025')).toBe(true);
    const ordered = r.root.findAll((node) => {
      const id = node.props?.testID;
      return id === 'on-this-day-section' || id === `carousel-card-wrapper-${diary.id}`;
    });
    const firstSection = ordered.findIndex((node) => node.props.testID === 'on-this-day-section');
    const firstCard = ordered.findIndex(
      (node) => node.props.testID === `carousel-card-wrapper-${diary.id}`,
    );
    expect(firstSection).toBeGreaterThanOrEqual(0);
    expect(firstCard).toBeGreaterThan(firstSection);

    // wrapper 把列表剩余高度交给 card；card 仍 flex:1（旧观感不变）。
    expect(styleAt(r, `carousel-card-wrapper-${diary.id}`).height).toBe('100%');
    const card = styleAt(r, `carousel-card-${diary.id}`);
    expect(card.flex).toBe(1);
    expect(card.overflow).toBe('hidden');

    // mediaArea：flex 可收缩 + 旧的 0.42 屏高变成 maxHeight 上限；不再有固定 height。
    const media = styleAt(r, `carousel-card-media-${diary.id}`);
    expect(media.flex).toBe(1);
    expect(media.maxHeight).toBeCloseTo(windowHeight * CAROUSEL_MEDIA_MAX_HEIGHT_RATIO);
    expect(CAROUSEL_MEDIA_MAX_HEIGHT_RATIO).toBe(0.42);
    expect(media.maxHeight).toBeLessThan(windowHeight);
    expect(media.minHeight).toBe(0);
    expect(media.height).toBeUndefined();

    // body 保持自然高度：不参与 flex、没有固定 height / maxHeight，不再被裁掉。
    const body = styleAt(r, `carousel-card-body-${diary.id}`);
    expect(body.height).toBeUndefined();
    expect(body.maxHeight).toBeUndefined();
    expect(body.flex).toBeUndefined();
    expect(body.flexGrow).toBeUndefined();
    expect(body.flexShrink).toBeUndefined();
  });

  it('没有 section 时上限仍是旧的 0.42 屏高（有空间时保持原观感）', async () => {
    const r = await renderTree(false);
    expect(hasTestId(r, 'on-this-day-section')).toBe(false);
    const media = styleAt(r, `carousel-card-media-${diary.id}`);
    expect(media.maxHeight).toBeCloseTo(windowHeight * 0.42);
    expect(media.flex).toBe(1);
    expect(media.height).toBeUndefined();
  });

  it('CarouselCard 源码不再对 mediaArea 写固定 height: height * 0.42，改用 maxHeight 上限', () => {
    const source = readFileSync(
      join(__dirname, '..', 'src', 'components', 'CarouselCard.tsx'),
      'utf8',
    );
    expect(source).not.toMatch(/height:\s*height\s*\*\s*0\.42/);
    expect(source).not.toMatch(/mediaArea:\s*\{[^}]*\n\s*height:/);
    expect(source).toContain('const MEDIA_MAX_HEIGHT = height * CAROUSEL_MEDIA_MAX_HEIGHT_RATIO;');
    expect(source).toMatch(
      /mediaArea:\s*\{[\s\S]*?flex:\s*1,[\s\S]*?maxHeight:\s*MEDIA_MAX_HEIGHT/,
    );
  });

  afterAll(() => {
    // 本文件未改父进程 TZ；显式断言以防后续改动悄悄污染环境。
    expect(process.env.TZ).toBe(originalTZ);
  });
});
