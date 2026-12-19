import { useState, useCallback, useEffect, useRef } from 'react';
import { DiaryEntry, Tag, TimeFilter, WordFrequency, MonthFilter } from '../types';
import {
  searchDiaries,
  getAllTags,
  getWordFrequency,
  getDiaryDataVersion,
} from '../services/database';
import { buildWordCloudData } from '../utils/wordcloud';
import { formatLocalDateKey } from '../utils/date';

const DEBOUNCE_MS = 300;

interface DiscoveryQueryParams {
  query: string;
  tagIds: string[];
  timeFilter: TimeFilter;
  selectedDate: string | null;
  monthFilter: MonthFilter | null;
}

interface UseDiscoveryReturn {
  // State
  diaries: DiaryEntry[];
  tags: Tag[];
  wordCloudData: WordFrequency[];
  isLoading: boolean;
  error: string | null;
  searchQuery: string;
  selectedTags: string[];
  timeFilter: TimeFilter;
  selectedDate: string | null;
  monthFilter: MonthFilter | null;

  // Actions
  setSearchQuery: (query: string) => void;
  setTimeFilter: (filter: TimeFilter) => void;
  toggleTag: (tagId: string) => void;
  clearTags: () => void;
  selectDate: (date: string | null) => void;
  setMonthFilter: (filter: MonthFilter | null) => void;
  clearFilters: () => void;
  refresh: () => Promise<void>;
  /** 屏幕聚焦时的稳定回调：重拉标签、结果，并按缓存检查词频。 */
  handleFocus: () => void;
}

/**
 * 词频缓存键 = 日记数据版本 + 本地自然日。
 * - 新建/编辑/删除/导入日记 → 版本 +1 → 下次 ensure 重算；
 * - 本地零点后自然日变化 → 「近 30 天」窗口滚动 → 重算；
 * - 草稿写入不会 bump 版本，因此不会触发重算。
 */
export const buildWordFrequencyCacheKey = (revision: number, now: Date = new Date()): string =>
  `${revision}:${formatLocalDateKey(now)}`;

// 词频是「近 30 天全部日记」口径，与筛选无关：同一数据版本 + 自然日内只应计算一次。
// 放模块级内存缓存，离开回顾岛再回来（组件重挂载）也能命中；不落盘、不加 schema。
const WORD_FREQUENCY_CACHE_LIMIT = 4;
let wordFrequencyCache = new Map<string, WordFrequency[]>();
let wordFrequencyInFlight: { key: string; promise: Promise<void> } | null = null;
let wordFrequencyCacheGeneration = 0;

/** 清空词频内存缓存；仅供测试隔离使用，不参与业务路径。 */
export const resetDiscoveryWordFrequencyCache = (): void => {
  wordFrequencyCache = new Map();
  wordFrequencyInFlight = null;
  wordFrequencyCacheGeneration += 1;
};

export const useDiscovery = (): UseDiscoveryReturn => {
  const [diaries, setDiaries] = useState<DiaryEntry[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [wordCloudData, setWordCloudData] = useState<WordFrequency[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [resultError, setResultError] = useState(false);
  const [tagsError, setTagsError] = useState(false);
  const [wordFrequencyError, setWordFrequencyError] = useState(false);
  const [searchQuery, setSearchQueryState] = useState('');
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState('');
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [timeFilter, setTimeFilterState] = useState<TimeFilter>('all');
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [monthFilter, setMonthFilterState] = useState<MonthFilter | null>(null);

  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isMountedRef = useRef(true);
  const resultRequestIdRef = useRef(0);
  const tagsRequestIdRef = useRef(0);
  const didMountFilterEffectRef = useRef(false);
  const queryRef = useRef<DiscoveryQueryParams>({
    query: '',
    tagIds: [],
    timeFilter: 'all',
    selectedDate: null,
    monthFilter: null,
  });

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // 把最新筛选参数同步进 ref：handleFocus / refresh 是稳定回调，不能闭包旧筛选值。
  useEffect(() => {
    queryRef.current = {
      query: debouncedSearchQuery,
      tagIds: selectedTags,
      timeFilter,
      selectedDate,
      monthFilter,
    };
  }, [debouncedSearchQuery, selectedTags, timeFilter, selectedDate, monthFilter]);

  // Debounce search query
  useEffect(() => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = setTimeout(() => {
      setDebouncedSearchQuery(searchQuery);
    }, DEBOUNCE_MS);
    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, [searchQuery]);

  /** 结果请求：latest wins 由 resultRequestIdRef 保证；请求期间不清空旧列表。 */
  const loadResults = useCallback(async (params: DiscoveryQueryParams): Promise<void> => {
    const requestId = ++resultRequestIdRef.current;
    setResultError(false);
    setIsLoading(true);

    try {
      const result = await searchDiaries(
        params.query,
        params.tagIds,
        params.timeFilter,
        params.selectedDate,
        params.monthFilter,
      );

      if (!isMountedRef.current || requestId !== resultRequestIdRef.current) return;
      setDiaries(result);
    } catch (err) {
      console.error('Failed to fetch discovery data:', err);
      if (isMountedRef.current && requestId === resultRequestIdRef.current) {
        setResultError(true);
      }
    } finally {
      if (isMountedRef.current && requestId === resultRequestIdRef.current) {
        setIsLoading(false);
      }
    }
  }, []);

  /** 标签只在聚焦 / 显式刷新 / 重试时拉取；筛选变化不触发。 */
  const loadTags = useCallback(async (): Promise<void> => {
    const requestId = ++tagsRequestIdRef.current;
    setTagsError(false);

    try {
      const result = await getAllTags();
      if (!isMountedRef.current || requestId !== tagsRequestIdRef.current) return;
      setTags(result);
    } catch (err) {
      console.error('Failed to fetch discovery data:', err);
      if (isMountedRef.current && requestId === tagsRequestIdRef.current) {
        setTagsError(true);
      }
    }
  }, []);

  /**
   * 词频 ensure：当前「数据版本 + 自然日」已有缓存则 0 查询；否则合并并发请求，
   * 计算一次并缓存。请求期间数据版本/自然日变了就不写回旧结果，并以新键继续 ensure
   * （循环）：旧键的失败不会被静默吞掉，旧键的成功也会立刻补算新键。
   */
  const ensureWordFrequency = useCallback(async (): Promise<void> => {
    if (!isMountedRef.current) return;

    // 键可能在请求途中变化（版本 / 自然日），所以每次都以「此刻」的键为准循环：
    // 旧键的结果不写回；旧键失败时对新键重新 ensure，错误只在当前键上暴露。
    for (;;) {
      const key = buildWordFrequencyCacheKey(getDiaryDataVersion());
      const cached = wordFrequencyCache.get(key);
      if (cached) {
        setWordFrequencyError(false);
        setWordCloudData(cached);
        return;
      }

      const generation = wordFrequencyCacheGeneration;
      let inFlight = wordFrequencyInFlight;
      if (!inFlight || inFlight.key !== key) {
        setWordFrequencyError(false);

        let settle: () => void = () => undefined;
        const entry: { key: string; promise: Promise<void> } = {
          key,
          promise: new Promise<void>((resolve) => {
            settle = resolve;
          }),
        };
        wordFrequencyInFlight = entry;
        inFlight = entry;

        void (async () => {
          try {
            const frequency = await getWordFrequency();
            if (generation === wordFrequencyCacheGeneration) {
              wordFrequencyCache.set(key, buildWordCloudData(frequency));
              // 旧键（旧版本/旧自然日）不会再命中，只保留最近几个，避免同一会话内无限增长。
              while (wordFrequencyCache.size > WORD_FREQUENCY_CACHE_LIMIT) {
                const oldestKey = wordFrequencyCache.keys().next().value;
                if (oldestKey === undefined) break;
                wordFrequencyCache.delete(oldestKey);
              }
            }
          } catch (err) {
            console.error('Failed to fetch discovery data:', err);
          } finally {
            if (wordFrequencyInFlight === entry) {
              wordFrequencyInFlight = null;
            }
            settle();
          }
        })();
      }

      await inFlight.promise;

      if (!isMountedRef.current) return;

      // 键仍是最新：成功就写回；失败（无缓存）就在当前键上暴露错误，等待重试。
      if (buildWordFrequencyCacheKey(getDiaryDataVersion()) === key) {
        const fresh = wordFrequencyCache.get(key);
        if (fresh) {
          setWordFrequencyError(false);
          setWordCloudData(fresh);
        } else {
          setWordFrequencyError(true);
        }
        return;
      }

      // 键已变化：不写回旧结果，继续循环，以新键重新 ensure（必要时发起新请求）。
    }
  }, []);

  /** 显式刷新（下拉 / 重试）与聚焦：结果 + 标签 + 词频检查。 */
  const refresh = useCallback(async (): Promise<void> => {
    await Promise.all([loadResults(queryRef.current), loadTags(), ensureWordFrequency()]);
  }, [loadResults, loadTags, ensureWordFrequency]);

  const handleFocus = useCallback(() => {
    void refresh();
  }, [refresh]);

  // 筛选 / 防抖后的搜索词变化：重查结果，并做一次词频新鲜度检查。
  // 缓存命中时 ensure 是 no-op（0 次 getWordFrequency）；只有数据版本或本地自然日变了
  // （例如屏幕一直聚焦跨过零点后再改筛选）才会重算。首次挂载由聚焦回调加载（避免重复请求）。
  useEffect(() => {
    if (!didMountFilterEffectRef.current) {
      didMountFilterEffectRef.current = true;
      return;
    }
    void ensureWordFrequency();
    void loadResults({
      query: debouncedSearchQuery,
      tagIds: selectedTags,
      timeFilter,
      selectedDate,
      monthFilter,
    });
  }, [
    debouncedSearchQuery,
    selectedTags,
    timeFilter,
    selectedDate,
    monthFilter,
    loadResults,
    ensureWordFrequency,
  ]);

  const setSearchQuery = useCallback((query: string) => {
    setSearchQueryState(query);
  }, []);

  const setTimeFilter = useCallback((filter: TimeFilter) => {
    setTimeFilterState(filter);
    setSelectedDate(null);
    setMonthFilterState(null);
  }, []);

  const toggleTag = useCallback((tagId: string) => {
    setSelectedTags((prev) =>
      prev.includes(tagId) ? prev.filter((id) => id !== tagId) : [...prev, tagId],
    );
  }, []);

  const clearTags = useCallback(() => {
    setSelectedTags([]);
  }, []);

  const selectDate = useCallback((date: string | null) => {
    setSelectedDate(date);
    setMonthFilterState(null);
    if (date) {
      setTimeFilterState('all');
    }
  }, []);

  const setMonthFilter = useCallback((filter: MonthFilter | null) => {
    setMonthFilterState(filter);
    setSelectedDate(null);
    if (filter) {
      setTimeFilterState('all');
    }
  }, []);

  const clearFilters = useCallback(() => {
    setSearchQueryState('');
    setSelectedTags([]);
    setTimeFilterState('all');
    setSelectedDate(null);
    setMonthFilterState(null);
  }, []);

  return {
    diaries,
    tags,
    wordCloudData,
    isLoading,
    error: resultError || tagsError || wordFrequencyError ? '加载数据失败' : null,
    searchQuery,
    selectedTags,
    timeFilter,
    selectedDate,
    monthFilter,
    setSearchQuery,
    setTimeFilter,
    toggleTag,
    clearTags,
    selectDate,
    setMonthFilter,
    clearFilters,
    refresh,
    handleFocus,
  };
};
