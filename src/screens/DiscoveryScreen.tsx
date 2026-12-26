import React, { useState, useCallback } from 'react';
import { View, FlatList, ScrollView, TouchableOpacity, RefreshControl, Modal } from 'react-native';
import { Text, TextInput } from '../components/FontText';
import type { ListRenderItemInfo } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList, MonthFilter, DiaryEntry } from '../types';
import { useDiscovery } from '../hooks/useDiscovery';
import { FilterChips } from '../components/FilterChips';
import { TagChip } from '../components/TagChip';
import { WordCloud } from '../components/WordCloud';
import { EmptyDiscovery } from '../components/EmptyDiscovery';
import { DiscoveryRow } from '../components/DiscoveryRow';
import { fontSizes, spacing, radius, alpha } from '../theme';
import { createThemedStyles, useTheme } from '../theme/ThemeContext';

type NavigationProp = NativeStackNavigationProp<RootStackParamList, 'Discovery'>;

const TIME_FILTER_LABELS = {
  all: '全部时间',
  week: '最近 7 天',
  month: '最近 1 个月',
} as const;

const MONTHS = [
  '1月',
  '2月',
  '3月',
  '4月',
  '5月',
  '6月',
  '7月',
  '8月',
  '9月',
  '10月',
  '11月',
  '12月',
];

// 长列表按需渲染：首屏只画前 10 行，滚动时按 10 行一批补齐；窗口只保留视口上下各 2 屏。
// 不改变数据集本身（仍是一次查询返回的全部结果，没有分页）。
const INITIAL_ROWS_TO_RENDER = 10;
const ROWS_PER_BATCH = 10;
const LIST_WINDOW_SIZE = 5;

const keyExtractor = (item: DiaryEntry) => item.id;

const RowSeparator = () => {
  const styles = useStyles();
  return <View style={styles.rowSeparator} />;
};

export const DiscoveryScreen: React.FC = () => {
  const styles = useStyles();
  const { colors } = useTheme();
  const navigation = useNavigation<NavigationProp>();
  const [showSearch, setShowSearch] = useState(false);
  const [showMonthPicker, setShowMonthPicker] = useState(false);
  const {
    diaries,
    tags,
    wordCloudData,
    isLoading,
    error,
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
  } = useDiscovery();

  const [tempYear, setTempYear] = useState(new Date().getFullYear());
  const [tempMonth, setTempMonth] = useState(new Date().getMonth() + 1);

  // 回到回顾岛（含首次进入）：重拉标签、结果，并按「数据版本 + 自然日」检查词频缓存。
  // handleFocus 是稳定回调，筛选变化不会重跑这个 effect（不会重拉标签）。
  useFocusEffect(
    useCallback(() => {
      handleFocus();
    }, [handleFocus]),
  );

  const handleBack = () => {
    navigation.goBack();
  };

  const handleTagSearch = (word: string) => {
    setShowSearch(true);
    setSearchQuery(word);
  };

  // 稳定回调：行组件只按 id 回调，避免每次渲染给 memo 行传新的闭包。
  const handleRowPress = useCallback(
    (diaryId: string) => {
      navigation.navigate('Detail', { diaryId });
    },
    [navigation],
  );

  const renderRow = useCallback(
    ({ item }: ListRenderItemInfo<DiaryEntry>) => (
      <View style={styles.rowWrapper}>
        <DiscoveryRow diary={item} onPress={handleRowPress} />
      </View>
    ),
    [handleRowPress, styles],
  );

  const handleMonthFilterPress = () => {
    if (monthFilter) {
      setMonthFilter(null);
    } else {
      setTempYear(new Date().getFullYear());
      setTempMonth(new Date().getMonth() + 1);
      setShowMonthPicker(true);
    }
  };

  const confirmMonthFilter = () => {
    setMonthFilter({ year: tempYear, month: tempMonth });
    setShowMonthPicker(false);
  };

  const hasActiveFilters =
    Boolean(searchQuery.trim()) ||
    selectedTags.length > 0 ||
    timeFilter !== 'all' ||
    Boolean(selectedDate) ||
    Boolean(monthFilter);

  const formatMonthFilter = (filter: MonthFilter) => {
    return `${filter.year}年${filter.month}月`;
  };

  // 除搜索栏外，原来在结果之前的所有内容都随列表滚动：作为 FlatList 的 header。
  // header 用元素（而不是内联函数组件）传给 FlatList，避免每次渲染换组件类型导致重建。
  const listHeader = (
    <>
      <FilterChips selected={timeFilter} onSelect={setTimeFilter} />

      <View style={styles.monthPickerRow}>
        <TouchableOpacity
          style={[styles.monthPickerButton, monthFilter && styles.monthPickerButtonActive]}
          onPress={handleMonthFilterPress}
          activeOpacity={0.7}
        >
          <Text style={[styles.monthPickerText, monthFilter && styles.monthPickerTextActive]}>
            {monthFilter ? formatMonthFilter(monthFilter) : '选择月份'}
          </Text>
        </TouchableOpacity>
      </View>

      {hasActiveFilters && (
        <View style={styles.activeFilters}>
          <View style={styles.filterSummary}>
            {selectedDate ? (
              <TouchableOpacity
                style={styles.filterPill}
                onPress={() => selectDate(null)}
                activeOpacity={0.7}
              >
                <Text style={styles.filterPillText}>日期: {selectedDate}</Text>
                <Text style={styles.filterPillClose}>×</Text>
              </TouchableOpacity>
            ) : null}
            {monthFilter ? (
              <TouchableOpacity
                style={styles.filterPill}
                onPress={handleMonthFilterPress}
                activeOpacity={0.7}
              >
                <Text style={styles.filterPillText}>月份: {formatMonthFilter(monthFilter)}</Text>
                <Text style={styles.filterPillClose}>×</Text>
              </TouchableOpacity>
            ) : null}
            {timeFilter !== 'all' ? (
              <TouchableOpacity
                style={styles.filterPill}
                onPress={() => setTimeFilter('all')}
                activeOpacity={0.7}
              >
                <Text style={styles.filterPillText}>时间: {TIME_FILTER_LABELS[timeFilter]}</Text>
                <Text style={styles.filterPillClose}>×</Text>
              </TouchableOpacity>
            ) : null}
            {searchQuery.trim() ? (
              <TouchableOpacity
                style={styles.filterPill}
                onPress={() => setSearchQuery('')}
                activeOpacity={0.7}
              >
                <Text style={styles.filterPillText}>关键词: {searchQuery.trim()}</Text>
                <Text style={styles.filterPillClose}>×</Text>
              </TouchableOpacity>
            ) : null}
            {selectedTags.length > 0 ? (
              <TouchableOpacity
                style={styles.filterPill}
                onPress={() => clearTags()}
                activeOpacity={0.7}
              >
                <Text style={styles.filterPillText}>
                  标签:{' '}
                  {selectedTags.map((tagId) => tags.find((t) => t.id === tagId)?.name).join(', ')}
                </Text>
                <Text style={styles.filterPillClose}>×</Text>
              </TouchableOpacity>
            ) : null}
          </View>
          <TouchableOpacity onPress={clearFilters} activeOpacity={0.7}>
            <Text style={styles.clearFiltersText}>清空筛选</Text>
          </TouchableOpacity>
        </View>
      )}

      {error ? (
        <View style={styles.errorCard}>
          <Text style={styles.errorText}>回顾岛数据加载失败</Text>
          <TouchableOpacity onPress={refresh} activeOpacity={0.7}>
            <Text style={styles.retryText}>重试</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {tags.length > 0 && (
        <View style={styles.tagsSection}>
          <Text style={styles.sectionTitle}>标签筛选</Text>
          <Text style={styles.sectionHint}>多选时按“命中任一标签”筛选</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.tagsContainer}
          >
            {tags.map((tag) => (
              <TagChip
                key={tag.id}
                tag={tag}
                selected={selectedTags.includes(tag.id)}
                onPress={() => toggleTag(tag.id)}
              />
            ))}
          </ScrollView>
        </View>
      )}

      {wordCloudData.length > 0 && (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>近 30 天关键词</Text>
          <WordCloud data={wordCloudData} onWordPress={handleTagSearch} />
        </View>
      )}

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>日记</Text>
      </View>
    </>
  );

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={handleBack}>
          <Text style={styles.backText}>返回</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle}>回顾岛</Text>
        <TouchableOpacity onPress={() => setShowSearch(!showSearch)}>
          <Text style={styles.searchIcon}>搜索</Text>
        </TouchableOpacity>
      </View>

      {showSearch && (
        <View style={styles.searchContainer}>
          <TextInput
            style={styles.searchInput}
            placeholder="搜索日记..."
            placeholderTextColor={colors.textTertiary}
            value={searchQuery}
            onChangeText={setSearchQuery}
            multiline={false}
            numberOfLines={1}
            scrollEnabled={false}
          />
        </View>
      )}

      <FlatList
        testID="discovery-list"
        style={styles.content}
        contentContainerStyle={styles.listContent}
        data={diaries}
        keyExtractor={keyExtractor}
        renderItem={renderRow}
        ItemSeparatorComponent={RowSeparator}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={
          <View style={styles.emptyWrapper}>
            <EmptyDiscovery type={hasActiveFilters ? 'filter' : 'general'} />
          </View>
        }
        ListFooterComponent={<View style={styles.bottomPadding} />}
        refreshControl={
          <RefreshControl refreshing={isLoading} onRefresh={refresh} tintColor={colors.primary} />
        }
        initialNumToRender={INITIAL_ROWS_TO_RENDER}
        maxToRenderPerBatch={ROWS_PER_BATCH}
        windowSize={LIST_WINDOW_SIZE}
        keyboardShouldPersistTaps="handled"
      />

      <Modal
        visible={showMonthPicker}
        transparent
        animationType="fade"
        onRequestClose={() => setShowMonthPicker(false)}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setShowMonthPicker(false)}
        >
          <View style={styles.monthPickerModal}>
            <Text style={styles.monthPickerTitle}>选择月份</Text>
            <View style={styles.yearRow}>
              <TouchableOpacity onPress={() => setTempYear(tempYear - 1)} style={styles.yearButton}>
                <Text style={styles.yearButtonText}>◀</Text>
              </TouchableOpacity>
              <Text style={styles.yearText}>{tempYear}年</Text>
              <TouchableOpacity onPress={() => setTempYear(tempYear + 1)} style={styles.yearButton}>
                <Text style={styles.yearButtonText}>▶</Text>
              </TouchableOpacity>
            </View>
            <View style={styles.monthGrid}>
              {MONTHS.map((month, index) => (
                <TouchableOpacity
                  key={month}
                  style={[styles.monthButton, tempMonth === index + 1 && styles.monthButtonActive]}
                  onPress={() => setTempMonth(index + 1)}
                >
                  <Text
                    style={[
                      styles.monthButtonText,
                      tempMonth === index + 1 && styles.monthButtonTextActive,
                    ]}
                  >
                    {month}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            <TouchableOpacity style={styles.confirmButton} onPress={confirmMonthFilter}>
              <Text style={styles.confirmButtonText}>确定</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>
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
  searchIcon: {
    fontSize: fontSizes[16],
    color: colors.textSecondary,
    fontWeight: '500',
  },
  searchContainer: {
    paddingHorizontal: spacing[16],
    paddingVertical: spacing[8],
    backgroundColor: colors.background,
  },
  searchInput: {
    backgroundColor: colors.surface,
    borderRadius: radius[10],
    paddingHorizontal: spacing[16],
    paddingVertical: 0,
    height: 44,
    fontSize: fontSizes[16],
    color: colors.text,
    borderWidth: 1,
    borderColor: colors.border,
  },
  content: {
    flex: 1,
  },
  listContent: {
    flexGrow: 1,
  },
  activeFilters: {
    paddingHorizontal: spacing[16],
    paddingTop: spacing[8],
  },
  filterSummary: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing[8],
    marginBottom: spacing[10],
  },
  filterPill: {
    fontSize: fontSizes[12],
    color: colors.textWarmDark,
    backgroundColor: colors.chipSurface,
    paddingHorizontal: spacing[10],
    paddingVertical: spacing[6],
    borderRadius: radius.pill,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[4],
  },
  filterPillText: {
    fontSize: fontSizes[12],
    color: colors.textWarmDark,
  },
  filterPillClose: {
    fontSize: fontSizes[14],
    color: colors.textTertiary,
    fontWeight: '600',
  },
  clearFiltersText: {
    fontSize: fontSizes[13],
    color: colors.primary,
    fontWeight: '600',
  },
  errorCard: {
    marginHorizontal: spacing[16],
    marginTop: spacing[12],
    padding: spacing[14],
    borderRadius: radius[12],
    backgroundColor: colors.errorSurface,
    borderWidth: 1,
    borderColor: alpha(colors.primary, 0.25),
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing[12],
  },
  errorText: {
    flex: 1,
    fontSize: fontSizes[13],
    color: colors.errorText,
  },
  retryText: {
    fontSize: fontSizes[13],
    color: colors.primary,
    fontWeight: '600',
  },
  tagsSection: {
    paddingHorizontal: spacing[16],
    paddingTop: spacing[8],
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
  tagsContainer: {
    paddingVertical: spacing[8],
  },
  sectionHint: {
    fontSize: fontSizes[12],
    color: colors.textTertiary,
    marginBottom: spacing[8],
    paddingHorizontal: spacing[4],
  },
  section: {
    paddingHorizontal: spacing[16],
    paddingTop: spacing[20],
  },
  rowWrapper: {
    paddingHorizontal: spacing[16],
  },
  rowSeparator: {
    height: 12,
  },
  emptyWrapper: {
    paddingHorizontal: spacing[16],
  },
  bottomPadding: {
    height: 40,
  },
  monthPickerRow: {
    paddingHorizontal: spacing[16],
    paddingTop: spacing[8],
  },
  monthPickerButton: {
    alignSelf: 'flex-start',
    paddingHorizontal: spacing[16],
    paddingVertical: spacing[8],
    borderRadius: radius[20],
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  monthPickerButtonActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  monthPickerText: {
    fontSize: fontSizes[14],
    color: colors.text,
  },
  monthPickerTextActive: {
    color: colors.onPrimary,
    fontWeight: '500',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: alpha(colors.black, 0.5),
    justifyContent: 'center',
    alignItems: 'center',
  },
  monthPickerModal: {
    backgroundColor: colors.surface,
    borderRadius: radius[16],
    padding: spacing[24],
    width: 300,
    alignItems: 'center',
  },
  monthPickerTitle: {
    fontSize: fontSizes[18],
    fontWeight: '600',
    color: colors.text,
    marginBottom: spacing[20],
  },
  yearRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: spacing[16],
  },
  yearButton: {
    padding: spacing[8],
  },
  yearButtonText: {
    fontSize: fontSizes[16],
    color: colors.primary,
  },
  yearText: {
    fontSize: fontSizes[18],
    fontWeight: '500',
    color: colors.text,
    marginHorizontal: spacing[20],
  },
  monthGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: spacing[8],
  },
  monthButton: {
    width: 60,
    height: 40,
    borderRadius: radius[8],
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  monthButtonActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  monthButtonText: {
    fontSize: fontSizes[14],
    color: colors.text,
  },
  monthButtonTextActive: {
    color: colors.onPrimary,
    fontWeight: '500',
  },
  confirmButton: {
    marginTop: spacing[20],
    backgroundColor: colors.primary,
    borderRadius: radius[8],
    paddingHorizontal: spacing[40],
    paddingVertical: spacing[12],
  },
  confirmButtonText: {
    color: colors.onPrimary,
    fontSize: fontSizes[16],
    fontWeight: '600',
  },
}));
