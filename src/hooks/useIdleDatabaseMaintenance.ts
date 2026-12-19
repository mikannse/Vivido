import { useEffect, useRef } from 'react';
import { InteractionManager } from 'react-native';
import { runDatabaseMaintenance } from '../services/database';

/** 空闲维护最长等待：交互一直忙时，超时后仍会排期执行（不阻塞当前交互）。 */
export const IDLE_MAINTENANCE_TIMEOUT_MS = 2000;

type RequestIdleCallback = (
  callback: (deadline: { didTimeout: boolean; timeRemaining: () => number }) => void,
  options?: { timeout?: number },
) => number;

type IdleCallbackHost = {
  requestIdleCallback?: RequestIdleCallback;
  cancelIdleCallback?: (handle: number) => void;
};

/**
 * E03.3 — 数据库就绪并完成一次渲染后，等交互空闲再跑数据库完整性 / 孤儿清理。
 *
 * 顺序：initDatabase 成功 → isReady=true → 本次 render 提交 → 本 effect 执行 →
 * requestIdleCallback(..., { timeout: 2000 }) 等到交互空闲 → runDatabaseMaintenance()。
 * 不阻塞启动与首帧；每次组件挂载（即每次冷启动）最多执行一次维护，重渲染不会
 * 重复排期；卸载时取消尚未触发的空闲任务。
 *
 * 调度器：RN 0.83 的 `InteractionManager.runAfterInteractions` 是弃用 stub（内部就是
 * setImmediate，不再等交互队列），所以首选 RN 全局的 `requestIdleCallback`
 * （InitializeCore 提供；交互忙时由 timeout 兜底）。只有在它不可用的环境（旧运行时 /
 * Jest 默认环境）才退回 `InteractionManager.runAfterInteractions`。
 *
 * E04 重构启动界面 / 字体与数据库并行时，仍须保留本 hook 的调用（传数据库就绪信号）。
 */
export function useIdleDatabaseMaintenance(isReady: boolean): void {
  const hasRunRef = useRef(false);

  useEffect(() => {
    if (!isReady || hasRunRef.current) return;

    let cancelled = false;
    const run = (): void => {
      if (cancelled || hasRunRef.current) return;
      hasRunRef.current = true;
      void runDatabaseMaintenance();
    };

    const host = globalThis as unknown as IdleCallbackHost;
    let cancelScheduled: () => void;

    if (typeof host.requestIdleCallback === 'function') {
      const handle = host.requestIdleCallback(run, { timeout: IDLE_MAINTENANCE_TIMEOUT_MS });
      cancelScheduled = () => host.cancelIdleCallback?.(handle);
    } else {
      // 兜底：requestIdleCallback 不可用。RN 的 InteractionManager 返回可取消句柄。
      const task = InteractionManager.runAfterInteractions(run);
      cancelScheduled = () => task.cancel();
    }

    return () => {
      cancelled = true;
      cancelScheduled();
    };
  }, [isReady]);
}
