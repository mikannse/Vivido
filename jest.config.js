/** @type {import('jest').Config} */
module.exports = {
  // jest-expo 提供 React Native / Expo 的 babel 转译与原生模块 mock 预设，
  // 纯 TS 工具函数无需额外转译配置。
  preset: 'jest-expo',
  roots: ['<rootDir>/tests'],
  testMatch: ['**/__tests__/**/*.test.{ts,tsx}', '**/*.test.{ts,tsx}'],
  collectCoverageFrom: ['src/utils/**/*.ts'],
  coveragePathIgnorePatterns: ['src/utils/index.ts'],
};
