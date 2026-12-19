import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Keyboard } from 'react-native';
import type { Draft } from '../services/database';
import {
  buildDraft,
  getDraftSignature,
  getDraftStatusText,
  hasDraftContent,
  pickDraftFields,
  type DraftFields,
  type DraftSaveStatus,
} from '../utils/draftAutosave';

export interface UseDraftAutosaveOptions {
  /** drafts 表主键：diaryId 或 'new' */
  draftId: string;
  diaryId: string | null;
  fields: DraftFields;
  /** 注入持久化函数（真实实现为 database.saveDraft），hook 只依赖 Draft 类型。 */
  saveDraft: (draft: Draft) => Promise<void>;
  debounceMs?: number;
  now?: () => number;
}

export interface DraftAutosave {
  status: DraftSaveStatus;
  statusText: string | null;
  savedAt: number | null;
  /**
   * 记录当前加载基线（旧日记加载完成后的字段，或新日记的初始空字段）。
   * 当前字段等于基线即视为「没有未保存的修改」，不会写草稿。
   * 旧日记应在 getDraft 完成前调用，才能让 pre-init 兜底判断哪些是用户编辑。
   */
  setBaseline: (fields: DraftFields) => void;
  /** 编辑器数据就绪后调用；初始化前发生的字段变化不会被丢弃。 */
  initialize: (initialFields?: DraftFields) => void;
  /** 用户选择恢复草稿：种子签名与已存时间，显示该草稿的 stored HH:mm。 */
  markRestored: (draft: Draft) => void;
  /**
   * 立即落下最新草稿（并等待进行中的写入）。返回最新状态是否已安全落盘。
   * fieldsOverride：调用方提供的完整最新字段快照（例如刚补完海报的 media），
   * 用于异步回调后 React 状态还没重渲染时，避免把旧快照写进草稿。
   */
  flush: (fieldsOverride?: DraftFields) => Promise<boolean>;
  /** 停止自动保存并等待进行中的写入结束（最终离开/删除草稿前调用）。 */
  suspend: () => Promise<void>;
  /** 恢复自动保存（保存失败或取消离开后调用）。 */
  resume: () => void;
}

const DEFAULT_DEBOUNCE_MS = 2000;
const MAX_WRITE_CHASE_ATTEMPTS = 25;

type WriteOutcome = { ok: true; updatedAt: number } | { ok: false };

export function useDraftAutosave({
  draftId,
  diaryId,
  fields,
  saveDraft,
  debounceMs = DEFAULT_DEBOUNCE_MS,
  now = Date.now,
}: UseDraftAutosaveOptions): DraftAutosave {
  const [status, setStatus] = useState<DraftSaveStatus>({ kind: 'idle' });

  // 可变输入统一放进 ref，保证 memoized 的异步回调永远读取最新值。
  const fieldsRef = useRef(fields);
  fieldsRef.current = fields;
  const draftIdRef = useRef(draftId);
  draftIdRef.current = draftId;
  const diaryIdRef = useRef(diaryId);
  diaryIdRef.current = diaryId;
  const saveDraftRef = useRef(saveDraft);
  saveDraftRef.current = saveDraft;
  const debounceRef = useRef(debounceMs);
  debounceRef.current = debounceMs;
  const nowRef = useRef(now);
  nowRef.current = now;

  const initializedRef = useRef(false);
  const suspendedRef = useRef(false);
  const observedSignatureRef = useRef(getDraftSignature(fields));
  // 加载基线（旧日记值 / 新日记的初始空值），与「上次成功写入」分开记录。
  const baselineSignatureRef = useRef(getDraftSignature(fields));
  const lastSavedSignatureRef = useRef<string | null>(null);
  const lastSavedAtRef = useRef<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // 串行化所有 saveDraft 调用：同一时刻至多一个写入在途。
  const chainRef = useRef<Promise<void>>(Promise.resolve());

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const enqueueTask = useCallback((task: () => Promise<boolean>): Promise<boolean> => {
    const run = chainRef.current.then(task);
    chainRef.current = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }, []);

  const writeSnapshot = useCallback(
    async (snapshot: DraftFields, signature: string): Promise<WriteOutcome> => {
      // 时间戳即这次写入的 drafts.updatedAt，也是「草稿已存 HH:mm」的来源。
      const updatedAt = nowRef.current();
      setStatus({ kind: 'saving' });
      try {
        await saveDraftRef.current(
          buildDraft({
            id: draftIdRef.current,
            diaryId: diaryIdRef.current,
            fields: snapshot,
            updatedAt,
          }),
        );
        lastSavedSignatureRef.current = signature;
        lastSavedAtRef.current = updatedAt;
        return { ok: true, updatedAt };
      } catch (error) {
        console.error('Failed to auto-save draft:', error);
        return { ok: false };
      }
    },
    [],
  );

  /**
   * 根据当前签名决定展示状态。返回 true 表示相对基线有实际未保存修改。
   * - 无内容 → idle
   * - 等于上次成功写入（含恢复草稿）→ saved
   * - 等于加载基线 → idle（用户改回了原值，不算 dirty）
   * - 其他 → dirty
   */
  const reconcileCurrentSignature = useCallback(
    (signature: string): boolean => {
      const current = fieldsRef.current;
      if (!hasDraftContent(current)) {
        clearTimer();
        setStatus({ kind: 'idle' });
        return false;
      }
      if (signature === lastSavedSignatureRef.current) {
        clearTimer();
        setStatus({ kind: 'saved', savedAt: lastSavedAtRef.current ?? 0 });
        return false;
      }
      if (signature === baselineSignatureRef.current) {
        clearTimer();
        setStatus({ kind: 'idle' });
        return false;
      }
      setStatus({ kind: 'dirty' });
      return true;
    },
    [clearTimer],
  );

  /**
   * 串行执行「写入最新草稿」：
   * - 空内容 / 等于加载基线 / 等于上次成功写入 → 不写；
   * - 写入期间字段又变化 → 当前写入 settle 后继续追写最新快照（latest-wins）；
   * - 失败 → 草稿未存，不把失败伪装成已存。
   * - 初始化之前（草稿检查/加载尚未完成）也允许按基线与内容判断写入，
   *   兜底触发不能在没有真正落盘时返回成功。
   */
  const flushLatest = useCallback(
    async (mode: 'manual' | 'automatic', fieldsOverride?: DraftFields): Promise<boolean> => {
      clearTimer();
      return enqueueTask(async () => {
        if (mode === 'automatic' && suspendedRef.current) return true;

        for (let attempt = 0; attempt < MAX_WRITE_CHASE_ATTEMPTS; attempt += 1) {
          const snapshot = fieldsOverride ?? fieldsRef.current;
          const signature = getDraftSignature(snapshot);

          if (!hasDraftContent(snapshot)) {
            setStatus({ kind: 'idle' });
            return true;
          }
          if (signature === lastSavedSignatureRef.current) {
            setStatus({
              kind: 'saved',
              savedAt: lastSavedAtRef.current ?? nowRef.current(),
            });
            return true;
          }
          if (signature === baselineSignatureRef.current) {
            // 改回加载基线（旧日记原值 / 新日记初始态）：不算 dirty，绝不写草稿。
            setStatus({ kind: 'idle' });
            return true;
          }

          const outcome = await writeSnapshot(snapshot, signature);
          if (!outcome.ok) {
            const current = fieldsOverride ?? fieldsRef.current;
            const currentSignature = getDraftSignature(current);
            if (!hasDraftContent(current)) {
              setStatus({ kind: 'idle' });
              return true;
            }
            // 写入失败时若用户已退回到此前成功保存过的内容，那份内容仍在库里。
            if (currentSignature === lastSavedSignatureRef.current && hasDraftContent(current)) {
              setStatus({ kind: 'saved', savedAt: lastSavedAtRef.current ?? 0 });
              return true;
            }
            // 失败时用户已改回加载基线：当前没有需要落盘的未保存修改。
            if (currentSignature === baselineSignatureRef.current) {
              setStatus({ kind: 'idle' });
              return true;
            }
            setStatus({ kind: 'error' });
            return false;
          }

          if (fieldsOverride) {
            // 显式快照即本次要落盘的最新值；不能回读可能尚未重渲染的 fieldsRef，
            // 否则会把刚补完的海报缩略图又追写掉。
            setStatus(
              hasDraftContent(snapshot)
                ? { kind: 'saved', savedAt: lastSavedAtRef.current ?? outcome.updatedAt }
                : { kind: 'idle' },
            );
            return true;
          }

          const latest = fieldsRef.current;
          const latestSignature = getDraftSignature(latest);
          if (latestSignature === lastSavedSignatureRef.current) {
            setStatus(
              hasDraftContent(latest)
                ? { kind: 'saved', savedAt: lastSavedAtRef.current ?? outcome.updatedAt }
                : { kind: 'idle' },
            );
            return true;
          }
          if (!hasDraftContent(latest) || latestSignature === baselineSignatureRef.current) {
            setStatus({ kind: 'idle' });
            return true;
          }
          // 写入期间字段又变了：旧写入的成功不能覆盖「正在写…」，继续落最新快照。
          setStatus({ kind: 'dirty' });
        }

        setStatus({ kind: 'error' });
        return false;
      });
    },
    [clearTimer, enqueueTask, writeSnapshot],
  );

  const scheduleDebounce = useCallback(() => {
    clearTimer();
    if (!initializedRef.current || suspendedRef.current) return;
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      void flushLatest('automatic');
    }, debounceRef.current);
  }, [clearTimer, flushLatest]);

  // 每次字段签名变化：进入「正在写…」并重排 2 秒防抖。
  const signature = getDraftSignature(fields);
  useEffect(() => {
    if (signature === observedSignatureRef.current) return;
    observedSignatureRef.current = signature;
    if (suspendedRef.current) return;
    // 初始化前只更新诚实状态、不排防抖；兜底 flush 仍会按基线写盘。
    // initialize 会用基线重新判断，避免「加载完成前输入过」被当成没编辑。
    const dirty = reconcileCurrentSignature(signature);
    if (dirty && initializedRef.current) scheduleDebounce();
  }, [signature, reconcileCurrentSignature, scheduleDebounce]);

  const flush = useCallback(
    (fieldsOverride?: DraftFields) => flushLatest('manual', fieldsOverride),
    [flushLatest],
  );

  const setBaseline = useCallback((baselineFields: DraftFields) => {
    baselineSignatureRef.current = getDraftSignature(baselineFields);
  }, []);

  const initialize = useCallback(
    (baselineFields?: DraftFields) => {
      clearTimer();
      if (baselineFields) {
        baselineSignatureRef.current = getDraftSignature(baselineFields);
      }
      const current = fieldsRef.current;
      const currentSignature = getDraftSignature(current);
      initializedRef.current = true;
      observedSignatureRef.current = currentSignature;

      // 以「当前字段 vs 加载基线」判断 pre-init 期间是否真的编辑过；
      // 不依赖字段变化 effect 是否已经跑过，也不依赖 pending 标记。
      if (!hasDraftContent(current)) {
        setStatus({ kind: 'idle' });
        return;
      }
      if (currentSignature === lastSavedSignatureRef.current) {
        // pre-init 兜底已写入最新内容：保持已存，不再降级为正在写…。
        setStatus({ kind: 'saved', savedAt: lastSavedAtRef.current ?? 0 });
        return;
      }
      if (currentSignature === baselineSignatureRef.current) {
        setStatus({ kind: 'idle' });
        return;
      }
      setStatus({ kind: 'dirty' });
      scheduleDebounce();
    },
    [clearTimer, scheduleDebounce],
  );

  const markRestored = useCallback(
    (draft: Draft) => {
      clearTimer();
      const restoredFields = pickDraftFields(draft);
      fieldsRef.current = restoredFields;
      const restoredSignature = getDraftSignature(restoredFields);
      initializedRef.current = true;
      suspendedRef.current = false;
      baselineSignatureRef.current = restoredSignature;
      observedSignatureRef.current = restoredSignature;
      lastSavedSignatureRef.current = restoredSignature;
      lastSavedAtRef.current = draft.updatedAt;
      setStatus({ kind: 'saved', savedAt: draft.updatedAt });
    },
    [clearTimer],
  );

  const suspend = useCallback(async () => {
    suspendedRef.current = true;
    clearTimer();
    // 等待当前在途/已排队的写入 settle，之后才允许删除草稿或保存日记。
    let current = chainRef.current;
    for (;;) {
      await current;
      if (chainRef.current === current) break;
      current = chainRef.current;
    }
  }, [clearTimer]);

  const resume = useCallback(() => {
    if (!suspendedRef.current) return;
    suspendedRef.current = false;
    if (!initializedRef.current) return;

    const currentSignature = getDraftSignature(fieldsRef.current);
    observedSignatureRef.current = currentSignature;
    const dirty = reconcileCurrentSignature(currentSignature);
    if (dirty) scheduleDebounce();
  }, [reconcileCurrentSignature, scheduleDebounce]);

  // AppState 退后台 / inactive 时立即兜底落盘。
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'background' || nextState === 'inactive') {
        void flushLatest('automatic');
      }
    });
    return () => subscription.remove();
  }, [flushLatest]);

  // 键盘收起时立即兜底落盘。
  useEffect(() => {
    const subscription = Keyboard.addListener('keyboardDidHide', () => {
      void flushLatest('automatic');
    });
    return () => subscription.remove();
  }, [flushLatest]);

  // 卸载后清掉防抖定时器（在途写入由 suspend/flush 负责收尾）。
  useEffect(() => {
    return () => {
      clearTimer();
    };
  }, [clearTimer]);

  return {
    status,
    statusText: getDraftStatusText(status),
    savedAt: status.kind === 'saved' ? status.savedAt : null,
    setBaseline,
    initialize,
    markRestored,
    flush,
    suspend,
    resume,
  };
}
