import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import type { AppStateStatus } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { getOnThisDayCandidates } from '../services/database';
import { getOnThisDayMatches, type OnThisDayMatch } from '../utils/onThisDay';

/** 两份匹配列表是否逐项相同（顺序、id、标题、createdAt、年份都一致）。 */
const areSameMatches = (a: readonly OnThisDayMatch[], b: readonly OnThisDayMatch[]): boolean => {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  return a.every(
    (match, index) =>
      match.id === b[index].id &&
      match.title === b[index].title &&
      match.createdAt === b[index].createdAt &&
      match.year === b[index].year,
  );
};

/**
 * E07.1 「那年今日」的 focus / 回前台驱动加载器。
 *
 * - 每次回到首页都重新查一次轻量候选（`SELECT id, title, createdAt FROM diaries`），
 *   与首页列表的 E02.1 版本重载逻辑相互独立：数据变了、或只是本地日期变了，
 *   下次 focus 都能按最新数据与最新本地日期重算（E07-REQ-08 / E07-REQ-11）。
 * - 同一屏过夜：Home 一直 focused 时系统不会再次触发 focus effect。AppState 从
 *   后台 / inactive 回到 `active` 时（且 Home 仍 focused、DB 已就绪）再查一次，
 *   并按响应落地时的本地 `new Date()` 重算（E07-REQ-11）。若后台期间 focus effect
 *   已经重跑过（离开又回到本页），回前台时不再重复查询。
 * - 不调用 `getDiariesPaginated`，不触碰列表的分页 / 缓存 / 滚动状态。
 * - 结果与上一次完全相同时不 setState：无变化 focus / 回前台不会给 Home 增加一次
 *   commit，保持 E02.1「无变化 focus 零提交」的行为。
 * - DB 未就绪时完全跳过（E04.1）；就绪后（或重试成功）由 focus effect 重新触发。
 * - 单调递增的请求序号守卫：失焦、回前台或新请求接管后，旧的响应不会落到 state。
 * - 查询失败只记录日志：保留上一次匹配（首次失败则不渲染），不影响首页列表。
 */
export const useOnThisDayMatches = (databaseReady: boolean): OnThisDayMatch[] => {
  const [matches, setMatches] = useState<OnThisDayMatch[]>([]);
  const matchesRef = useRef<OnThisDayMatch[]>([]);
  const requestIdRef = useRef(0);
  const focusedRef = useRef(false);
  // 每次 focus effect 重跑 +1；用于判断「退后台期间 focus 是否已经重算过」。
  const focusGenerationRef = useRef(0);
  const focusGenerationAtBackgroundRef = useRef<number | null>(null);
  // 已由 AppState active 完成重算的 focus 代数：紧随其后的重复 focus 回调不再查询。
  const resumedRefreshGenerationRef = useRef<number | null>(null);
  const appStateRef = useRef<AppStateStatus | null>(AppState.currentState ?? null);

  const applyMatches = useCallback((next: OnThisDayMatch[]) => {
    if (areSameMatches(matchesRef.current, next)) return;
    matchesRef.current = next;
    setMatches(next);
  }, []);

  /** 发起一次候选查询 + 本地日期匹配；新请求的序号会让在途旧响应失效。 */
  const refresh = useCallback(() => {
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;

    void (async () => {
      try {
        const candidates = await getOnThisDayCandidates();
        if (requestId !== requestIdRef.current) return;
        // 响应落地时再取「今天」：跨午夜 / 回前台后按新的本地日期重算。
        applyMatches(getOnThisDayMatches(candidates, new Date()).matches);
      } catch (error) {
        if (requestId !== requestIdRef.current) return;
        console.error('Failed to load on-this-day diaries:', error);
      }
    })();
  }, [applyMatches]);

  // DB 回到未就绪（启动重试 / 重新初始化）：作废在途请求并清空上一次的匹配。
  useEffect(() => {
    if (databaseReady) return;
    requestIdRef.current += 1;
    applyMatches([]);
  }, [databaseReady, applyMatches]);

  useFocusEffect(
    useCallback(() => {
      if (!databaseReady) return undefined;

      // 回前台时 AppState 已经重算过、紧接着又收到同一个 focus 回调（中间没有 blur）：
      // 不再重复查询。失焦 cleanup 会清掉这个标记，下一次真正的 focus 仍会重查。
      const alreadyRefreshedOnResume =
        resumedRefreshGenerationRef.current === focusGenerationRef.current;
      resumedRefreshGenerationRef.current = null;

      focusedRef.current = true;
      focusGenerationRef.current += 1;
      if (!alreadyRefreshedOnResume) refresh();

      return () => {
        // 失焦后作废在途请求：旧响应不再落地；下次 focus 会重新查询。
        focusedRef.current = false;
        resumedRefreshGenerationRef.current = null;
        requestIdRef.current += 1;
      };
    }, [databaseReady, refresh]),
  );

  // E07-REQ-11 同一屏过夜：App 回前台时屏幕仍是 focused，focus effect 不会重跑。
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      const previousState = appStateRef.current;
      appStateRef.current = nextState;

      if (nextState !== 'active') {
        // 离开前台：记住此刻的 focus 代数，回前台时据此判断期间是否已发生 focus 重算。
        focusGenerationAtBackgroundRef.current = focusGenerationRef.current;
        resumedRefreshGenerationRef.current = null;
        return;
      }

      // active→active 不重复；启动瞬间 currentState 可能为 null，随后的首个 active
      // 事件不应叠加一次查询（初始数据已由 focus effect 加载）。
      if (previousState === 'active' || previousState === null) return;
      if (!focusedRef.current || !databaseReady) return; // 未聚焦 / DB 未就绪：交给 focus effect

      const generationAtBackground = focusGenerationAtBackgroundRef.current;
      focusGenerationAtBackgroundRef.current = null;
      if (
        generationAtBackground !== null &&
        generationAtBackground !== focusGenerationRef.current
      ) {
        // 退后台期间 focus effect 已经重跑过（离开又回到本页）→ 不与 focus 重复查询。
        return;
      }

      resumedRefreshGenerationRef.current = focusGenerationRef.current;
      refresh();
    });

    return () => subscription.remove();
  }, [databaseReady, refresh]);

  return matches;
};
