import { useCallback, useEffect, useRef, useState } from 'react';
import { initDatabase } from '../services/database';

/** E04.1 — 数据库初始化超时阈值（只针对 DB；字体加载不计时）。 */
export const DB_INIT_TIMEOUT_MS = 8000;

export const DB_INIT_FAILED_MESSAGE = '数据库初始化失败，请重试。';
export const DB_INIT_TIMEOUT_MESSAGE = '数据库初始化超时，请重试。';

export type DatabaseStartupPhase = 'pending' | 'ready' | 'error';

export type DatabaseStartupState = {
  databaseReady: boolean;
  startupError: string | null;
  retryDatabase: () => void;
};

/**
 * E04.1 启动数据库尝试生命周期。
 *
 * - 每次 attempt 恰好调用一次 `initDatabase()`（初挂一次；每次 retry 一次）。
 * - 只对 DB 计 8 s 超时：成功 / 失败 / 超时都会清掉定时器并结束本次 attempt。
 * - 用单调递增的 runId 丢弃过期结果：超时、失败或卸载后晚到的 promise 结果不能改 state。
 * - retry 只在错误态生效：pending 中重复调用（双击）会被忽略，不会并发跑两次 init。
 * - cleanup 清掉定时器并作废 runId（卸载后晚到的结果不会 setState）。
 */
export function useStartupDatabase(enabled = true): DatabaseStartupState {
  const [attempt, setAttempt] = useState(0);
  const [phase, setPhase] = useState<DatabaseStartupPhase>(enabled ? 'pending' : 'ready');
  const [startupError, setStartupError] = useState<string | null>(null);
  // 用 ref 读当前状态，保证 retry 的「只在错误态生效」判断不受异步 setState 影响。
  const phaseRef = useRef<DatabaseStartupPhase>(phase);
  const runIdRef = useRef(0);
  // 每次 attempt 只创建一次 init promise。React StrictMode 在开发态会「mount → cleanup →
  // mount」重跑同一个 effect；复用 promise 才能保证每次 attempt 只调一次 initDatabase。
  // 真实卸载后重挂是新实例（ref 重新初始化），retry 是新的 attempt，都会重新调用。
  const attemptRef = useRef<{
    attempt: number;
    enabled: boolean;
    promise: Promise<void>;
  } | null>(null);

  useEffect(() => {
    if (!enabled) return undefined;

    const runId = runIdRef.current + 1;
    runIdRef.current = runId;
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    phaseRef.current = 'pending';
    setPhase('pending');
    setStartupError(null);

    let initPromise: Promise<void>;
    if (
      attemptRef.current &&
      attemptRef.current.attempt === attempt &&
      attemptRef.current.enabled === enabled
    ) {
      initPromise = attemptRef.current.promise;
    } else {
      initPromise = initDatabase();
      attemptRef.current = { attempt, enabled, promise: initPromise };
    }

    const finish = (next: DatabaseStartupPhase, message: string | null): void => {
      if (settled || runIdRef.current !== runId) return;
      settled = true;
      if (timer !== undefined) clearTimeout(timer);
      phaseRef.current = next;
      setPhase(next);
      setStartupError(message);
    };

    timer = setTimeout(() => {
      if (settled || runIdRef.current !== runId) return;
      console.error(`Database initialization timed out after ${DB_INIT_TIMEOUT_MS}ms`);
      finish('error', DB_INIT_TIMEOUT_MESSAGE);
    }, DB_INIT_TIMEOUT_MS);

    initPromise.then(
      () => {
        finish('ready', null);
      },
      (error: unknown) => {
        // 过期 attempt 的失败不再记日志，也不能覆盖当前状态。
        if (settled || runIdRef.current !== runId) return;
        console.error('Failed to initialize database:', error);
        finish('error', DB_INIT_FAILED_MESSAGE);
      },
    );

    return () => {
      settled = true;
      if (timer !== undefined) clearTimeout(timer);
      // 作废本次 attempt：之后晚到的回调都过不了 runId / settled 检查。
      runIdRef.current += 1;
    };
  }, [attempt, enabled]);

  const retryDatabase = useCallback(() => {
    // 只在错误态接受重试；pending 中的重复回调（如双击）直接忽略。
    if (phaseRef.current !== 'error') return;
    phaseRef.current = 'pending';
    setPhase('pending');
    setStartupError(null);
    setAttempt((current) => current + 1);
  }, []);

  return {
    databaseReady: phase === 'ready',
    startupError,
    retryDatabase,
  };
}
