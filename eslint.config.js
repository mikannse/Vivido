// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');
const prettierConfig = require('eslint-config-prettier');

module.exports = defineConfig([
  ...expoConfig,
  // 关闭与 Prettier 冲突的格式规则（必须放在最后）
  prettierConfig,
  {
    ignores: ['android/**', 'ios/**', 'node_modules/**', 'dist/**', '.expo/**'],
  },
  {
    rules: {
      // AudioModule 是 expo-audio 的类实例导出（非 namespace），
      // 其 `AudioRecorder` 属性类型由 tsc 校验，此规则在此模式下误报。
      'import/namespace': 'off',
    },
  },
]);
