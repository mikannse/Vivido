import React, { useEffect, useMemo } from 'react';
import { Platform, View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { DefaultTheme, NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useFonts } from 'expo-font';
import { FontLibraryProvider } from './src/contexts/FontLibrary';
import { RootStackParamList } from './src/types';
import { HomeScreen } from './src/screens/HomeScreen';
import { EditorScreen } from './src/screens/EditorScreen';
import { DetailScreen } from './src/screens/DetailScreen';
import { SettingsScreen } from './src/screens/SettingsScreen';
import { DiscoveryScreen } from './src/screens/DiscoveryScreen';
import { SharePreviewScreen } from './src/screens/SharePreviewScreen';
import { useIdleDatabaseMaintenance } from './src/hooks/useIdleDatabaseMaintenance';
import { useStartupDatabase } from './src/hooks/useStartupDatabase';
import { AppStartupProvider, AppStartupState } from './src/contexts/AppStartupContext';
import { ThemeProvider } from './src/theme/ThemeProvider';
import { createThemedStyles, useTheme } from './src/theme/ThemeContext';
import { fontSizes, spacing, radius } from './src/theme';

const Stack = createNativeStackNavigator<RootStackParamList>();

function WebNotSupported() {
  const styles = useStyles();
  return (
    <View style={styles.errorContainer}>
      <Text style={styles.errorTitle}>Web 版本暂不可用</Text>
      <Text style={styles.errorText}>请使用 Expo Go 应用扫描二维码访问</Text>
    </View>
  );
}

/**
 * E04.1 — 数据库启动失败 / 8 s 超时后的错误层。
 *
 * 绝对定位盖在已挂载的导航壳之上（不替换 NavigationContainer / 导航状态），
 * 重试成功后就地撤下错误层，首页内容在原挂载实例里出现。加载中不使用这一层。
 */
function StartupErrorView({ message, onRetry }: { message: string; onRetry: () => void }) {
  const styles = useStyles();
  return (
    <View style={styles.startupErrorOverlay} testID="startup-error">
      <Text style={styles.errorTitle}>无法打开日记</Text>
      <Text style={styles.errorText}>{message}</Text>
      <TouchableOpacity
        style={styles.retryButton}
        onPress={onRetry}
        activeOpacity={0.85}
        testID="startup-retry"
      >
        <Text style={styles.retryText}>重新尝试</Text>
      </TouchableOpacity>
    </View>
  );
}

function CrashView() {
  const styles = useStyles();
  return (
    <SafeAreaProvider>
      <View style={styles.errorContainer}>
        <Text style={styles.errorTitle}>应用遇到了问题</Text>
        <Text style={styles.errorText}>请尝试重启应用</Text>
      </View>
      <StatusBar style="auto" />
    </SafeAreaProvider>
  );
}

// Error Boundary to catch render errors gracefully
class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { hasError: boolean }> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('App ErrorBoundary caught error:', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return <CrashView />;
    }
    return this.props.children;
  }
}

export default function App() {
  return Platform.OS === 'web' ? (
    <AppShell />
  ) : (
    <ThemeProvider>
      <AppShell />
    </ThemeProvider>
  );
}

function AppShell() {
  const styles = useStyles();
  const { colors, dark } = useTheme();
  const navigationTheme = useMemo(
    () => ({
      ...DefaultTheme,
      dark,
      colors: {
        background: colors.background,
        card: colors.surface,
        primary: colors.primary,
        border: colors.border,
        text: colors.text,
        notification: colors.danger,
      },
    }),
    [colors, dark],
  );
  // 平台在首次渲染即可确定：Web 仍直接显示「Web 版本暂不可用」，不启动 DB、不挂导航壳。
  const isWeb = Platform.OS === 'web';
  const [fontsLoaded, fontError] = useFonts({
    NotoSerifSC: require('./assets/NotoSerifSC-Regular.ttf'),
    LXGWWenKaiLite: require('./assets/LXGWWenKaiLite-Regular.ttf'),
    PlayfairDisplay: require('./assets/PlayfairDisplay-VariableFont_wght.ttf'),
    SmileySans: require('./assets/SmileySans-Oblique.ttf'),
  });
  const fontsFailed = Boolean(fontError);
  // 字体与 DB 互不等待：useFonts 在渲染阶段启动加载，DB 的 init 在自己的 effect 里启动。
  const { databaseReady, startupError, retryDatabase } = useStartupDatabase(!isWeb);

  // E03.3: 数据库就绪并完成渲染后，交互空闲时再跑完整性 / 孤儿清理。
  // E04 重构启动流程时保留此调用，并传数据库就绪信号（Web 不排期）。
  useIdleDatabaseMaintenance(databaseReady && !isWeb);

  // E04-REQ-12: 字体加载失败只记日志，界面继续用系统字体，不阻塞也不计时。
  useEffect(() => {
    if (fontError) {
      console.error('Failed to load custom fonts, falling back to system fonts:', fontError);
    }
  }, [fontError]);

  const startupValue = useMemo<AppStartupState>(
    () => ({
      databaseReady,
      startupError,
      retryDatabase,
      fontsLoaded: Boolean(fontsLoaded),
      fontsFailed,
    }),
    [databaseReady, startupError, retryDatabase, fontsLoaded, fontsFailed],
  );

  // 保留 `retryInit` 这个名字：旧错误界面 / 既有测试按 onPress.name 查找重试按钮。
  const retryInit = () => {
    retryDatabase();
  };

  if (isWeb) {
    return (
      <SafeAreaProvider>
        <WebNotSupported />
        <StatusBar style="auto" />
      </SafeAreaProvider>
    );
  }

  return (
    <ErrorBoundary>
      <SafeAreaProvider>
        <AppStartupProvider value={startupValue}>
          <FontLibraryProvider>
            <View style={styles.root}>
              <NavigationContainer theme={navigationTheme}>
                <Stack.Navigator
                  screenOptions={{
                    headerShown: false,
                    contentStyle: { backgroundColor: colors.background },
                  }}
                >
                  <Stack.Screen name="Home" component={HomeScreen} />
                  <Stack.Screen
                    name="Editor"
                    component={EditorScreen}
                    options={{ presentation: 'modal' }}
                  />
                  <Stack.Screen name="Detail" component={DetailScreen} />
                  <Stack.Screen name="SharePreview" component={SharePreviewScreen} />
                  <Stack.Screen name="Settings" component={SettingsScreen} />
                  <Stack.Screen name="Discovery" component={DiscoveryScreen} />
                </Stack.Navigator>
              </NavigationContainer>
              {startupError ? (
                <StartupErrorView message={startupError} onRetry={retryInit} />
              ) : null}
            </View>
            <StatusBar style={dark ? 'light' : 'dark'} />
          </FontLibraryProvider>
        </AppStartupProvider>
      </SafeAreaProvider>
    </ErrorBoundary>
  );
}

const useStyles = createThemedStyles(({ colors }) => ({
  root: {
    flex: 1,
  },
  startupErrorOverlay: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.background,
    padding: spacing[40],
  },
  errorContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.background,
    padding: spacing[40],
  },
  errorTitle: {
    fontSize: fontSizes[20],
    fontWeight: '600',
    color: colors.text,
    marginBottom: spacing[12],
  },
  errorText: {
    fontSize: fontSizes[14],
    color: colors.textSecondary,
    textAlign: 'center',
  },
  retryButton: {
    marginTop: spacing[20],
    paddingHorizontal: spacing[20],
    paddingVertical: spacing[12],
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
  },
  retryText: {
    color: colors.onPrimary,
    fontSize: fontSizes[15],
    fontWeight: '600',
  },
}));
