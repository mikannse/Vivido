import { useCallback, useEffect, useRef, useState } from 'react';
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
 * E07.1 「那年今日」的 focus 驱动加载器。
 *
 * - 每次回到首页都重新查一次轻量候选（`SELECT id, title, createdAt FROM diaries`），
 *   与首页列表的 E02.1 版本重载逻辑相互独立：数据变了、或只是本地日期变了，
 *   下次 focus 都能按最新数据与最新本地日期重算（E07-REQ-08 / E07-REQ-11）。
 * - 不调用 `getDiariesPaginated`，不触碰列表的分页 / 缓存 / 滚动状态。
 * - 结果与上一次完全相同时不 setState：无变化 focus 不会给 Home 增加一次 commit，
 *   保持 E02.1「无变化 focus 零提交」的行为。
 * - DB 未就绪时完全跳过（E04.1）；就绪后（或重试成功）由 focus effect 重新触发。
 * - 单调递增的请求序号守卫：失焦或被新请求接管的旧响应不会落到 state。
 * - 查询失败只记录日志：保留上一次匹配（首次失败则不渲染），不影响首页列表。
 */
export const useOnThisDayMatches = (databaseReady: boolean): OnThisDayMatch[] => {
  const [matches, setMatches] = useState<OnThisDayMatch[]>([]);
  const matchesRef = useRef<OnThisDayMatch[]>([]);
  const requestIdRef = useRef(0);

  const applyMatches = useCallback((next: OnThisDayMatch[]) => {
    if (areSameMatches(matchesRef.current, next)) return;
    matchesRef.current = next;
    setMatches(next);
  }, []);

  // DB 回到未就绪（启动重试 / 重新初始化）：作废在途请求并清空上一次的匹配。
  useEffect(() => {
    if (databaseReady) return;
    requestIdRef.current += 1;
    applyMatches([]);
  }, [databaseReady, applyMatches]);

  useFocusEffect(
    useCallback(() => {
      if (!databaseReady) return undefined;

      const requestId = requestIdRef.current + 1;
      requestIdRef.current = requestId;

      void (async () => {
        try {
          const candidates = await getOnThisDayCandidates();
          if (requestId !== requestIdRef.current) return;
          // 响应落地时再取「今天」：跨午夜后重新 focus 即可按新本地日期重算。
          applyMatches(getOnThisDayMatches(candidates, new Date()).matches);
        } catch (error) {
          if (requestId !== requestIdRef.current) return;
          console.error('Failed to load on-this-day diaries:', error);
        }
      })();

      return () => {
        // 失焦后作废在途请求：旧响应不再落地；下次 focus 会重新查询。
        requestIdRef.current += 1;
      };
    }, [databaseReady, applyMatches]),
  );

  return matches;
};
