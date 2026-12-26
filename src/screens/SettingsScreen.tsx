import React, { useState } from 'react';
import {
  View,
  TouchableOpacity,
  ActivityIndicator,
  ScrollView,
  Image,
  Linking,
  Alert,
  Platform,
  Text as NativeText,
} from 'react-native';
import { Text } from '../components/FontText';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { SafeAreaView } from 'react-native-safe-area-context';
import { RootStackParamList } from '../types';
import {
  BackupCancelledError,
  exportBackup,
  importBackup,
  estimateBackupSize,
  formatBytes,
  formatDuration,
  BackupEstimate,
} from '../services/backup';
import { getAllDiaries } from '../services/database';
import { APP_VERSION } from '../constants';
import { StyledDialog } from '../components/StyledDialog';
import { fontFamilies, fontSizes, spacing, radius, alpha } from '../theme';
import { createThemedStyles, useTheme } from '../theme/ThemeContext';

import { themeOptions, themes } from '../theme/palettes';
import { useThemeSelection } from '../theme/ThemeProvider';
import { useFontLibrary } from '../contexts/FontLibrary';
import { useAppStartup } from '../contexts/AppStartupContext';

const LARGE_BACKUP_THRESHOLD_BYTES = 50 * 1024 * 1024;

type NavigationProp = NativeStackNavigationProp<RootStackParamList, 'Settings'>;

export const SettingsScreen: React.FC = () => {
  const styles = useStyles();
  const { colors } = useTheme();
  const { selected, select } = useThemeSelection();
  const fonts = useFontLibrary();
  const { fontsLoaded, fontsFailed } = useAppStartup();
  const fontError = (error: unknown) =>
    Alert.alert(
      '无法应用字体',
      error instanceof Error && error.message.startsWith('请选择')
        ? error.message
        : '请检查字体文件是否完整，并重试。',
    );
  const navigation = useNavigation<NavigationProp>();
  const [exporting, setExporting] = useState(false);
  const [restoring, setRestoring] = useState(false);

  // Dialog states
  const [noDiariesDialogVisible, setNoDiariesDialogVisible] = useState(false);
  const [exportSuccessDialogVisible, setExportSuccessDialogVisible] = useState(false);
  const [exportErrorDialogVisible, setExportErrorDialogVisible] = useState(false);
  const [importSuccessDialogVisible, setImportSuccessDialogVisible] = useState(false);
  const [importErrorDialogVisible, setImportErrorDialogVisible] = useState(false);
  const [importConfirmDialogVisible, setImportConfirmDialogVisible] = useState(false);
  const [exportConfirmDialogVisible, setExportConfirmDialogVisible] = useState(false);
  const [lastExportResult, setLastExportResult] = useState({ diaryCount: 0, mediaCount: 0 });
  const [lastImportResult, setLastImportResult] = useState({ diaryCount: 0, mediaCount: 0 });
  const [exportProgress, setExportProgress] = useState<{
    current: number;
    total: number;
    stage: string;
  } | null>(null);
  const [exportErrorMessage, setExportErrorMessage] = useState('');
  const [exportEstimate, setExportEstimate] = useState<BackupEstimate | null>(null);
  const [estimating, setEstimating] = useState(false);

  const proceedWithExport = async () => {
    setExportConfirmDialogVisible(false);
    setExportErrorMessage('');
    try {
      setExporting(true);
      const result = await exportBackup((current, total, stage) => {
        setExportProgress({ current, total, stage });
      });
      setLastExportResult(result);
      setExportSuccessDialogVisible(true);
    } catch (error) {
      if (error instanceof BackupCancelledError) {
        return;
      }

      console.error('Export failed:', error);
      setExportErrorMessage(error instanceof Error ? error.message : '导出失败');
      setExportErrorDialogVisible(true);
    } finally {
      setExporting(false);
      setExportProgress(null);
    }
  };

  const handleExport = async () => {
    try {
      const diaries = await getAllDiaries();
      if (diaries.length === 0) {
        setNoDiariesDialogVisible(true);
        return;
      }

      setEstimating(true);
      const estimate = await estimateBackupSize();
      setExportEstimate(estimate);
      setEstimating(false);

      if (estimate.mediaBytes >= LARGE_BACKUP_THRESHOLD_BYTES) {
        setExportConfirmDialogVisible(true);
        return;
      }

      await proceedWithExport();
    } catch (error) {
      setEstimating(false);
      console.error('Estimate failed:', error);
      setExportErrorMessage(error instanceof Error ? error.message : '估算失败');
      setExportErrorDialogVisible(true);
    }
  };

  const runImport = async () => {
    setImportConfirmDialogVisible(false);
    try {
      setRestoring(true);
      const result = await importBackup();
      setLastImportResult(result);
      setImportSuccessDialogVisible(true);
    } catch (error) {
      if (error instanceof BackupCancelledError) {
        setRestoring(false);
        return;
      }

      console.error('Import failed:', error);
      setImportErrorDialogVisible(true);
    } finally {
      setRestoring(false);
    }
  };

  const handleImport = () => {
    setImportConfirmDialogVisible(true);
  };

  const openGitHubRepo = async () => {
    const url = 'https://github.com/mikannse/Vivido';
    try {
      const supported = await Linking.canOpenURL(url);
      if (supported) {
        await Linking.openURL(url);
      } else {
        Alert.alert('无法打开链接', `请在浏览器中访问：${url}`);
      }
    } catch (error) {
      Alert.alert('打开失败', error instanceof Error ? error.message : '未知错误');
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Text style={styles.backText}>返回</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle}>设置</Text>
        <View style={styles.placeholder} />
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>界面主题</Text>
          <View accessibilityRole="radiogroup" style={styles.themeRow}>
            {themeOptions.map(({ id, label }) => {
              const palette = themes[id].colors;
              const checked = selected === id;
              return (
                <TouchableOpacity
                  key={id}
                  accessibilityRole="radio"
                  accessibilityLabel={label}
                  accessibilityState={{ checked }}
                  activeOpacity={0.8}
                  onPress={() => select(id)}
                  style={[
                    styles.themeOption,
                    {
                      backgroundColor: palette.paper,
                      borderColor: checked ? colors.primary : colors.border,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.previewPage,
                      { backgroundColor: palette.surface, borderColor: palette.border },
                    ]}
                  >
                    <View style={[styles.previewDate, { backgroundColor: palette.primary }]} />
                    <View style={[styles.previewTitle, { backgroundColor: palette.text }]} />
                    <View
                      style={[styles.previewBody, { backgroundColor: palette.textSecondary }]}
                    />
                  </View>
                  <View style={styles.themeLabel}>
                    <Text style={[styles.themeName, { color: palette.text }]}>{label}</Text>
                    <View style={[styles.radio, { borderColor: palette.primary }]}>
                      {checked && (
                        <View style={[styles.radioDot, { backgroundColor: palette.primary }]} />
                      )}
                    </View>
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>正文字体</Text>
          {fonts.choices.map((font) => (
            <TouchableOpacity
              key={font.id}
              style={styles.item}
              accessibilityRole="radio"
              accessibilityState={{ checked: fonts.selected === font.id, disabled: fonts.busy }}
              disabled={fonts.busy}
              onPress={() => fonts.select(font.id).catch(fontError)}
            >
              <Text style={[styles.itemText, styles.itemLeft]} numberOfLines={1}>
                {font.name}
              </Text>
              {font.previewAvailable !== false &&
              (font.id === 'systemSans' ||
                font.previewAvailable ||
                (fontsLoaded && !fontsFailed)) ? (
                <NativeText
                  style={[
                    styles.fontPreview,
                    {
                      fontFamily:
                        font.id === 'systemSans'
                          ? Platform.select({ ios: 'PingFangSC-Regular', default: 'sans-serif' })
                          : font.id,
                    },
                  ]}
                  numberOfLines={1}
                  accessibilityLabel={`${font.name} 字体预览，记录生活`}
                >
                  记录生活
                </NativeText>
              ) : (
                <Text style={styles.fontPreview}>预览不可用</Text>
              )}
              {fonts.selected === font.id && <Text style={styles.itemValue}>已选</Text>}
            </TouchableOpacity>
          ))}
          <TouchableOpacity
            style={styles.item}
            disabled={fonts.busy}
            onPress={() => fonts.importFont().catch(fontError)}
          >
            <View style={styles.itemLeft}>
              <Text style={styles.itemText}>导入字体文件</Text>
              <Text style={styles.itemDescription}>支持 .ttf 和 .otf，导入后立即应用</Text>
            </View>
            {fonts.busy ? <ActivityIndicator /> : <Text style={styles.arrow}>{'>'}</Text>}
          </TouchableOpacity>
        </View>
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>数据备份</Text>
          <TouchableOpacity
            style={styles.item}
            onPress={handleExport}
            disabled={exporting || estimating}
            activeOpacity={0.7}
          >
            <View style={styles.itemLeft}>
              <Text style={styles.itemText}>导出日记备份</Text>
              <Text style={styles.itemDescription}>导出为 ZIP 文件，包含 JSON 和所有媒体文件</Text>
            </View>
            {estimating ? (
              <View style={styles.progressContainer}>
                <ActivityIndicator size="small" color={colors.primary} />
                <Text style={styles.progressText}>正在估算大小...</Text>
              </View>
            ) : exporting ? (
              <View style={styles.progressContainer}>
                <ActivityIndicator size="small" color={colors.primary} />
                {exportProgress && (
                  <Text style={styles.progressText}>
                    正在导出 {exportProgress.current}/{exportProgress.total}...
                  </Text>
                )}
              </View>
            ) : (
              <Text style={styles.arrow}>{'>'}</Text>
            )}
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.item, styles.lastItem]}
            onPress={handleImport}
            disabled={restoring}
            activeOpacity={0.7}
          >
            <View style={styles.itemLeft}>
              <Text style={styles.itemText}>导入完整备份</Text>
              <Text style={styles.itemDescription}>
                选择导出的 .zip 备份文件，恢复日记和全部媒体文件
              </Text>
            </View>
            {restoring ? (
              <ActivityIndicator size="small" color={colors.primary} />
            ) : (
              <Text style={styles.arrow}>{'>'}</Text>
            )}
          </TouchableOpacity>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>关于</Text>
          <View style={styles.item}>
            <Text style={styles.itemText}>版本</Text>
            <Text style={styles.itemValue}>{APP_VERSION}</Text>
          </View>
          <View style={styles.item}>
            <Text style={styles.itemText}>应用名称</Text>
            <Text style={styles.itemValue}>Vivido</Text>
          </View>
          <TouchableOpacity
            style={[styles.item, styles.lastItem, styles.githubItem]}
            onPress={openGitHubRepo}
            activeOpacity={0.7}
          >
            <Image source={require('../../assets/github-mark.png')} style={styles.githubIcon} />
            <View style={styles.githubTextContainer}>
              <Text style={styles.itemText}>mikannse/Vivido</Text>
              <Text style={styles.itemDescription}>开源软件 · 在 GitHub 上查看</Text>
            </View>
            <Text style={styles.arrow}>{'>'}</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>

      {/* No diaries to export dialog */}
      <StyledDialog
        visible={noDiariesDialogVisible}
        title="提示"
        message="没有日记可导出"
        buttons={[
          { text: '确定', style: 'default', onPress: () => setNoDiariesDialogVisible(false) },
        ]}
        onDismiss={() => setNoDiariesDialogVisible(false)}
      />

      {/* Large backup confirm dialog */}
      {exportEstimate && (
        <StyledDialog
          visible={exportConfirmDialogVisible}
          title="备份较大"
          message={
            `即将导出 ${exportEstimate.diaryCount} 篇日记和 ${exportEstimate.mediaCount} 个媒体文件。\n\n` +
            `预估大小：${formatBytes(exportEstimate.mediaBytes)}\n` +
            `预计耗时：${formatDuration(exportEstimate.estimatedDurationMs)}\n\n` +
            `建议预留至少 ${formatBytes(Math.ceil(exportEstimate.mediaBytes * 1.5))} 的可用空间，导出过程中请保持应用在前台。`
          }
          buttons={[
            { text: '取消', style: 'cancel', onPress: () => setExportConfirmDialogVisible(false) },
            { text: '继续导出', style: 'default', onPress: proceedWithExport },
          ]}
          onDismiss={() => setExportConfirmDialogVisible(false)}
        />
      )}

      {/* Export success dialog */}
      <StyledDialog
        visible={exportSuccessDialogVisible}
        title="导出完成"
        message={`已导出 ${lastExportResult.diaryCount} 篇日记和 ${lastExportResult.mediaCount} 个媒体文件。\n\n请选择你刚保存的备份文件夹，在另一台设备上通过"导入备份"恢复。`}
        buttons={[
          { text: '确定', style: 'default', onPress: () => setExportSuccessDialogVisible(false) },
        ]}
        onDismiss={() => setExportSuccessDialogVisible(false)}
      />

      {/* Export error dialog */}
      <StyledDialog
        visible={exportErrorDialogVisible}
        title="导出失败"
        message={exportErrorMessage || '导出过程中发生错误'}
        buttons={[
          { text: '确定', style: 'default', onPress: () => setExportErrorDialogVisible(false) },
        ]}
        onDismiss={() => setExportErrorDialogVisible(false)}
      />

      {/* Import success dialog */}
      <StyledDialog
        visible={importSuccessDialogVisible}
        title="导入完成"
        message={`已恢复 ${lastImportResult.diaryCount} 篇日记和 ${lastImportResult.mediaCount} 个媒体文件。`}
        buttons={[
          { text: '确定', style: 'default', onPress: () => setImportSuccessDialogVisible(false) },
        ]}
        onDismiss={() => setImportSuccessDialogVisible(false)}
      />

      {/* Import error dialog */}
      <StyledDialog
        visible={importErrorDialogVisible}
        title="错误"
        message="导入失败"
        buttons={[
          { text: '确定', style: 'default', onPress: () => setImportErrorDialogVisible(false) },
        ]}
        onDismiss={() => setImportErrorDialogVisible(false)}
      />

      {/* Import confirm dialog */}
      <StyledDialog
        visible={importConfirmDialogVisible}
        title="导入备份（覆盖）"
        message="导入将删除当前所有日记和媒体文件，替换为备份内容。此操作不可逆，建议先导出当前数据。"
        buttons={[
          { text: '取消', style: 'cancel', onPress: () => setImportConfirmDialogVisible(false) },
          { text: '确认导入', style: 'destructive', onPress: runImport },
        ]}
        onDismiss={() => setImportConfirmDialogVisible(false)}
      />
    </SafeAreaView>
  );
};

const useStyles = createThemedStyles(({ colors }) => ({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: spacing[16],
    paddingVertical: spacing[12],
    backgroundColor: colors.background,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  backText: {
    fontSize: fontSizes[16],
    color: colors.primary,
  },
  headerTitle: {
    fontSize: fontSizes[17],
    fontWeight: '600',
    color: colors.text,
  },
  placeholder: {
    width: 40,
  },
  scroll: {
    flex: 1,
  },
  content: {
    padding: spacing[20],
  },
  themeRow: { flexDirection: 'row', gap: spacing[8], flexWrap: 'wrap' },
  themeOption: {
    flex: 1,
    minWidth: 84,
    padding: spacing[8],
    gap: spacing[8],
    borderWidth: 2,
    borderRadius: radius[12],
  },
  previewPage: {
    minHeight: 56,
    padding: spacing[8],
    borderWidth: 1,
    borderRadius: radius[6],
    justifyContent: 'center',
  },
  previewDate: { width: '26%', height: 4, borderRadius: radius[2], marginBottom: spacing[6] },
  previewTitle: { width: '76%', height: 3, borderRadius: radius[2], marginBottom: spacing[4] },
  previewBody: { width: '53%', height: 2, borderRadius: radius[2] },
  themeLabel: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing[4],
  },
  themeName: { fontSize: fontSizes[14], flexShrink: 1, fontWeight: '600' },
  radio: {
    width: 14,
    height: 14,
    borderRadius: radius.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioDot: { width: 8, height: 8, borderRadius: radius.pill },
  section: {
    marginBottom: spacing[32],
  },
  sectionTitle: {
    fontSize: fontSizes[13],
    fontWeight: '600',
    color: colors.textSecondary,
    marginBottom: spacing[10],
    paddingHorizontal: spacing[4],
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  item: {
    backgroundColor: colors.surface,
    paddingVertical: spacing[16],
    paddingHorizontal: spacing[16],
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderRadius: radius[12],
    borderWidth: 1,
    borderColor: alpha(colors.borderWarm, 0.4),
  },
  lastItem: {
    marginTop: spacing[2],
    borderTopLeftRadius: 0,
    borderTopRightRadius: 0,
  },
  itemLeft: {
    flex: 1,
  },
  fontPreview: {
    color: colors.textSecondary,
    fontSize: fontSizes[14],
    marginHorizontal: spacing[12],
  },
  itemText: {
    fontSize: fontSizes[16],
    color: colors.text,
  },
  itemDescription: {
    fontSize: fontSizes[12],
    color: colors.textSecondary,
    marginTop: spacing[4],
  },
  itemValue: {
    fontSize: fontSizes[16],
    color: colors.textSecondary,
  },
  arrow: {
    fontSize: fontSizes[18],
    color: colors.textDisabled,
    fontWeight: '300',
  },
  progressContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[8],
  },
  progressText: {
    fontSize: fontSizes[13],
    color: colors.primary,
    fontFamily: fontFamilies.body,
  },
  githubItem: {
    justifyContent: 'flex-start',
    gap: spacing[12],
  },
  githubIcon: {
    width: 28,
    height: 28,
    tintColor: colors.text,
    borderRadius: radius[14],
  },
  githubTextContainer: {
    flex: 1,
  },
}));
