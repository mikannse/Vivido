import React, { createContext, useContext } from 'react';

export type AppStartupState = {
  /** 数据库初始化成功；在此之前 Home 不得发起列表查询。 */
  databaseReady: boolean;
  /** 启动错误提示文案（DB 失败 / 8 s 超时）；null 表示没有错误。 */
  startupError: string | null;
  /** 重试数据库初始化（仅在错误态生效）。 */
  retryDatabase: () => void;
  /** 三款自定义字体已加载完成；为 false 时壳文本使用系统字体。 */
  fontsLoaded: boolean;
  /** 字体加载失败（非阻塞，回退系统字体）。 */
  fontsFailed: boolean;
};

/**
 * 无 Provider 时的默认值（如独立的 HomeScreen 测试 / 组件预览）：
 * 视为启动已完成，保持 E02.1 首页测试与既有调用方行为不变。
 */
export const defaultAppStartupState: AppStartupState = {
  databaseReady: true,
  startupError: null,
  retryDatabase: () => undefined,
  fontsLoaded: true,
  fontsFailed: false,
};

export const AppStartupContext = createContext<AppStartupState>(defaultAppStartupState);

export const AppStartupProvider: React.FC<{
  value: AppStartupState;
  children?: React.ReactNode;
}> = ({ value, children }) => (
  <AppStartupContext.Provider value={value}>{children}</AppStartupContext.Provider>
);

/** 读取启动状态；没有 Provider 时返回「已就绪」默认值。 */
export function useAppStartup(): AppStartupState {
  return useContext(AppStartupContext);
}
