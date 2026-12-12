import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  StyleSheet,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Keyboard,
} from 'react-native';
import type {
  NativeSyntheticEvent,
  TextInputContentSizeChangeEventData,
  TextInputSelectionChangeEventData,
} from 'react-native';
import { useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import { DatePickerModal } from '../components/DatePickerModal';
import { RootStackParamList, DiaryEntry, MediaItem, Tag } from '../types';
import {
  getDiaryById,
  createDiary,
  updateDiary,
  saveDraft,
  getDraft,
  deleteDraft,
  Draft,
} from '../services/database';
import { saveMedia, deleteMedia, deleteDiaryMedia, MEDIA_DIR_PATH } from '../services/storage';
import { generateId } from '../utils/uuid';
import { MediaPicker } from '../components/MediaPicker';
import { TagEditor } from '../components/TagEditor';
import { AudioRecorder } from '../components/AudioRecorder';
import { StyledDialog } from '../components/StyledDialog';
import { assignMediaPositions, getMediaFileExtension, getOrderedMedia } from '../utils/media';
import { formatDateInputValue, getWeekDayLabel, parseDateInputValue } from '../utils/date';
import { computeCaretCenteredScrollOffset } from '../utils/caretScroll';

type NavigationProp = NativeStackNavigationProp<RootStackParamList, 'Editor'>;
type EditorRouteProp = RouteProp<RootStackParamList, 'Editor'>;

const PAPER_BG = '#f5f0e6';
const TEXT_PRIMARY = '#3d2c1e';
const TEXT_SECONDARY = '#7a6250';
const TEXT_MUTED = '#a48a74';
const BRAND_GOLD = '#c47030';

// 与 styles.contentInput 的 paddingVertical / lineHeight 保持一致：
// 光标居中的位置由这两个值推算。
const CONTENT_INPUT_VERTICAL_PADDING = 8;
const CONTENT_LINE_HEIGHT = 30;

const getDraftId = (diaryId?: string): string => diaryId || 'new';

export const EditorScreen: React.FC = () => {
  const navigation = useNavigation<NavigationProp>();
  const route = useRoute<EditorRouteProp>();
  const diaryId = route.params?.diaryId;
  const isEditing = !!diaryId;

  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [date, setDate] = useState(formatDateInputValue(Date.now()));
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [loading, setLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [originalMedia, setOriginalMedia] = useState<MediaItem[]>([]);
  const [initialCreatedAt, setInitialCreatedAt] = useState(Date.now());

  // Dialog states
  const [notFoundDialogVisible, setNotFoundDialogVisible] = useState(false);
  const [loadErrorDialogVisible, setLoadErrorDialogVisible] = useState(false);
  const [emptyContentDialogVisible, setEmptyContentDialogVisible] = useState(false);
  const [invalidDateDialogVisible, setInvalidDateDialogVisible] = useState(false);
  const [saveErrorDialogVisible, setSaveErrorDialogVisible] = useState(false);
  const [libraryPermissionDialogVisible, setLibraryPermissionDialogVisible] = useState(false);
  const [unsavedDialogVisible, setUnsavedDialogVisible] = useState(false);
  const [draftDialogVisible, setDraftDialogVisible] = useState(false);

  // Date picker
  const [showDatePicker, setShowDatePicker] = useState(false);

  // Audio recorder
  const [showAudioRecorder, setShowAudioRecorder] = useState(false);
  const [showMediaTypeDialog, setShowMediaTypeDialog] = useState(false);

  // Track unsaved changes
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [pendingNavigation, setPendingNavigation] = useState<(() => void) | null>(null);
  const draftSaveTimer = useRef<NodeJS.Timeout | null>(null);

  // Store initial values for change detection
  const [initialTitle, setInitialTitle] = useState('');
  const [initialContent, setInitialContent] = useState('');
  const [initialDate, setInitialDate] = useState('');
  const [initialTags, setInitialTags] = useState<Tag[]>([]);

  // Draft data for restore dialog
  const [draftData, setDraftData] = useState<Draft | null>(null);

  // Keyboard avoidance: keep the caret vertically centered while the keyboard is open.
  const scrollRef = useRef<ScrollView>(null);
  const contentInputRef = useRef<TextInput>(null);
  const scrollYRef = useRef(0);
  const contentHeightRef = useRef(0);
  const contentRef = useRef('');
  const selectionRef = useRef({ start: 0, end: 0 });
  const inputFocusedRef = useRef(false);
  const centerCaretFrameRef = useRef<number | null>(null);
  const centerRequestIdRef = useRef(0);
  // 键盘顶部在窗口坐标系中的 y。KeyboardAvoidingView 应用 padding 有一帧延迟，
  // 在此之前 ScrollView 仍报告整屏高度，需要用它作为可见区域下边界兜底。
  const keyboardTopRef = useRef<number | null>(null);

  // 把光标所在行滚动到可视区域垂直中央。
  // 仅在光标位于正文末尾时执行：只有末尾光标能由 contentSize 精确推算位置。
  const centerCaretInViewport = useCallback(() => {
    const input = contentInputRef.current;
    const scroll = scrollRef.current;
    const viewport = scroll?.getNativeScrollRef();
    if (!input || !scroll || !viewport) return;
    if (!inputFocusedRef.current) return;
    if (contentRef.current.length === 0 || contentHeightRef.current <= 0) return;
    const { start, end } = selectionRef.current;
    // 仅在光标折叠且位于正文末尾时居中；拖拽选区时不打扰用户。
    if (start !== end || end !== contentRef.current.length) return;

    const requestId = ++centerRequestIdRef.current;
    viewport.measureInWindow((_vx, viewportTop, _vw, viewportHeight) => {
      if (requestId !== centerRequestIdRef.current || viewportHeight <= 0) return;

      // 键盘弹出时，ScrollView 的实际可见下边界是键盘顶部；
      // min() 让布局更新前后都按同一可见区域居中。
      const keyboardTop = keyboardTopRef.current;
      const visibleViewportHeight =
        keyboardTop === null ? viewportHeight : Math.min(viewportHeight, keyboardTop - viewportTop);
      if (visibleViewportHeight <= 0) return;

      input.measureInWindow((_ix, inputTop) => {
        if (requestId !== centerRequestIdRef.current) return;

        const { correction, targetOffset } = computeCaretCenteredScrollOffset({
          inputTop,
          contentHeight: contentHeightRef.current,
          viewportTop,
          viewportHeight: visibleViewportHeight,
          scrollOffset: scrollYRef.current,
          inputVerticalPadding: CONTENT_INPUT_VERTICAL_PADDING,
          lineHeight: CONTENT_LINE_HEIGHT,
        });
        if (Math.abs(correction) < 1) return;

        scroll.scrollTo({ y: targetOffset, animated: false });
        // onScroll 是异步到达的，先同步记录目标偏移，
        // 避免连续换行时基于旧偏移重复滚动。
        scrollYRef.current = targetOffset;
      });
    });
  }, []);

  const scheduleCaretCenter = useCallback(() => {
    if (centerCaretFrameRef.current !== null) return;
    centerCaretFrameRef.current = requestAnimationFrame(() => {
      centerCaretFrameRef.current = null;
      centerCaretInViewport();
    });
  }, [centerCaretInViewport]);

  useEffect(() => {
    return () => {
      if (centerCaretFrameRef.current !== null) {
        cancelAnimationFrame(centerCaretFrameRef.current);
      }
    };
  }, []);

  // 正文内容变化时同步 ref，供光标位置判断使用。
  useEffect(() => {
    contentRef.current = content;
  }, [content]);

  useEffect(() => {
    if (isEditing && diaryId) {
      loadDiary(diaryId);
    } else {
      checkDraft();
    }
    // 仅在挂载或 diaryId 变化时初始化一次；loadDiary/checkDraft 在每次渲染中
    // 重新创建，若纳入依赖会导致重复拉取，故刻意省略。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [diaryId]);

  // 键盘弹出后视口高度会收缩，作为 onLayout 之外的补充触发重新居中。
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', (e) => {
      const { screenY } = e.endCoordinates;
      keyboardTopRef.current = screenY > 0 ? screenY : null;
      scheduleCaretCenter();
    });
    const hide = Keyboard.addListener('keyboardDidHide', () => {
      keyboardTopRef.current = null;
    });
    return () => {
      show.remove();
      hide.remove();
    };
  }, [scheduleCaretCenter]);

  // iOS 上键盘高度可能在显示期间变化（切换输入法、候选栏展开），需要重新居中。
  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    const changeFrame = Keyboard.addListener('keyboardDidChangeFrame', (e) => {
      const { screenY, height } = e.endCoordinates;
      keyboardTopRef.current = height > 0 && screenY > 0 ? screenY : null;
      scheduleCaretCenter();
    });
    return () => changeFrame.remove();
  }, [scheduleCaretCenter]);

  // Auto-save draft with debounce
  useEffect(() => {
    if (isSaving) return;

    if (draftSaveTimer.current) {
      clearTimeout(draftSaveTimer.current);
    }

    const hasContent = !!(title.trim() || content.trim() || media.length > 0);
    if (hasContent) {
      draftSaveTimer.current = setTimeout(() => {
        autoSaveDraft();
      }, 2000);
    }

    return () => {
      if (draftSaveTimer.current) {
        clearTimeout(draftSaveTimer.current);
      }
    };
    // 仅在编辑内容变化时触发防抖保存；autoSaveDraft/isSaving 每次渲染都会
    // 重建，纳入依赖会破坏防抖节奏（每次渲染都重设定时器），故刻意省略。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title, content, date, media, tags]);

  // Track unsaved changes
  useEffect(() => {
    if (isEditing) {
      const hasChanges =
        title !== initialTitle ||
        content !== initialContent ||
        date !== initialDate ||
        JSON.stringify(media) !== JSON.stringify(originalMedia) ||
        JSON.stringify(tags) !== JSON.stringify(initialTags);
      setHasUnsavedChanges(hasChanges);
    } else {
      const hasContent = !!(title.trim() || content.trim() || media.length > 0);
      setHasUnsavedChanges(hasContent);
    }
  }, [
    title,
    content,
    date,
    media,
    tags,
    originalMedia,
    initialTitle,
    initialContent,
    initialDate,
    initialTags,
    isEditing,
  ]);

  // Listen for navigation events to detect back gesture/button
  useEffect(() => {
    const unsubscribe = navigation.addListener('beforeRemove', (e) => {
      if (isSaving || !hasUnsavedChanges) {
        return;
      }

      e.preventDefault();

      setPendingNavigation(() => () => {
        navigation.dispatch(e.data.action);
      });

      setUnsavedDialogVisible(true);
    });

    return unsubscribe;
  }, [navigation, hasUnsavedChanges, isSaving]);

  const checkDraft = async (compareWith?: {
    title: string;
    content: string;
    date: string;
    media: MediaItem[];
    tags: Tag[];
  }) => {
    try {
      const draftId = getDraftId(diaryId);
      const draft = await getDraft(draftId);
      if (!draft) return;

      if (compareWith) {
        const isIdentical =
          draft.title === compareWith.title &&
          draft.content === compareWith.content &&
          draft.date === compareWith.date &&
          JSON.stringify(draft.media) === JSON.stringify(compareWith.media) &&
          JSON.stringify(draft.tags) === JSON.stringify(compareWith.tags);

        if (isIdentical) {
          await deleteDraft(draftId);
          return;
        }
      }

      setDraftData(draft);
      setDraftDialogVisible(true);
    } catch (error) {
      console.error('Failed to check draft:', error);
    }
  };

  const autoSaveDraft = async () => {
    try {
      const draftId = getDraftId(diaryId);

      const hasChanges = isEditing
        ? title !== initialTitle ||
          content !== initialContent ||
          date !== initialDate ||
          JSON.stringify(media) !== JSON.stringify(originalMedia) ||
          JSON.stringify(tags) !== JSON.stringify(initialTags)
        : !!(title.trim() || content.trim() || media.length > 0);

      if (!hasChanges) return;

      await saveDraft({
        id: draftId,
        diaryId: diaryId || null,
        title,
        content,
        date,
        media,
        tags,
        updatedAt: Date.now(),
      });
    } catch (error) {
      console.error('Failed to auto-save draft:', error);
    }
  };

  const restoreDraft = () => {
    if (!draftData) return;
    setTitle(draftData.title);
    setContent(draftData.content);
    setDate(draftData.date);
    setMedia(draftData.media);
    setTags(draftData.tags);
    setDraftDialogVisible(false);
  };

  const discardDraft = async () => {
    try {
      const draftId = getDraftId(diaryId);
      await deleteDraft(draftId);
    } catch (error) {
      console.error('Failed to delete draft:', error);
    }
    setDraftDialogVisible(false);
  };

  const loadDiary = async (id: string) => {
    try {
      const diary = await getDiaryById(id);
      if (diary) {
        setTitle(diary.title);
        setContent(diary.content);
        setDate(formatDateInputValue(diary.createdAt));
        setInitialCreatedAt(diary.createdAt);
        const orderedMedia = assignMediaPositions(getOrderedMedia(diary.media));
        setMedia(orderedMedia);
        setOriginalMedia(orderedMedia);
        setTags(diary.tags);
        setInitialTitle(diary.title);
        setInitialContent(diary.content);
        setInitialDate(formatDateInputValue(diary.createdAt));
        setInitialTags(diary.tags);

        await checkDraft({
          title: diary.title,
          content: diary.content,
          date: formatDateInputValue(diary.createdAt),
          media: orderedMedia,
          tags: diary.tags,
        });
      } else {
        setNotFoundDialogVisible(true);
      }
    } catch (error) {
      console.error('Failed to load diary:', error);
      setLoadErrorDialogVisible(true);
    }
  };

  const pickImage = async () => {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      setLibraryPermissionDialogVisible(true);
      return;
    }

    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images', 'videos'],
        allowsMultipleSelection: true,
        orderedSelection: true,
        quality: 1,
      });

      if (!result.canceled) {
        const newMedia: MediaItem[] = result.assets.map((asset) => ({
          id: generateId(),
          type: asset.type === 'video' ? 'video' : 'image',
          uri: asset.uri,
          fileName: asset.fileName,
          mimeType: asset.mimeType,
        }));
        setMedia(assignMediaPositions([...media, ...newMedia]));
      }
    } catch (error) {
      console.error('Failed to pick image:', error);
    }
  };

  const pickAudio = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: 'audio/*',
        multiple: true,
        copyToCacheDirectory: true,
      });

      if (!result.canceled) {
        const newMedia: MediaItem[] = result.assets.map((asset) => ({
          id: generateId(),
          type: 'audio',
          uri: asset.uri,
          fileName: asset.name,
          mimeType: asset.mimeType,
        }));
        setMedia(assignMediaPositions([...media, ...newMedia]));
      }
    } catch (error) {
      console.error('Failed to pick audio:', error);
    }
  };

  // 先关闭选择弹窗，等关闭动画结束再拉起系统选择器，
  // 避免 iOS 上 JS Modal 与原生 picker 的呈现冲突。
  const openMediaPicker = (pick: () => void) => {
    setShowMediaTypeDialog(false);
    setTimeout(pick, 300);
  };

  const handleContentChange = (text: string) => {
    contentRef.current = text;
    setContent(text);
    scheduleCaretCenter();
  };

  const handleContentFocus = () => {
    inputFocusedRef.current = true;
    scheduleCaretCenter();
  };

  const handleContentBlur = () => {
    inputFocusedRef.current = false;
  };

  const handleContentSelectionChange = (
    e: NativeSyntheticEvent<TextInputSelectionChangeEventData>,
  ) => {
    selectionRef.current = e.nativeEvent.selection;
    scheduleCaretCenter();
  };

  const handleScroll = (e: { nativeEvent: { contentOffset: { y: number } } }) => {
    scrollYRef.current = e.nativeEvent.contentOffset.y;
  };

  const handleContentSizeChange = (
    e: NativeSyntheticEvent<TextInputContentSizeChangeEventData>,
  ) => {
    contentHeightRef.current = e.nativeEvent.contentSize.height;
    scheduleCaretCenter();
  };

  const handleAudioRecorded = (uri: string) => {
    const newAudio: MediaItem = {
      id: generateId(),
      type: 'audio',
      uri,
      mimeType: 'audio/mp4',
    };
    setMedia(assignMediaPositions([...media, newAudio]));
  };

  const handleSave = async (skipNavigation?: boolean) => {
    if (!title.trim() && !content.trim() && media.length === 0) {
      setEmptyContentDialogVisible(true);
      return false;
    }

    // Clear draft auto-save timer to prevent race after manual save
    if (draftSaveTimer.current) {
      clearTimeout(draftSaveTimer.current);
      draftSaveTimer.current = null;
    }

    setLoading(true);
    setIsSaving(true);
    const newlySavedUris: string[] = [];
    try {
      const parsedCreatedAt = parseDateInputValue(date, isEditing ? initialCreatedAt : Date.now());

      if (parsedCreatedAt === null) {
        setInvalidDateDialogVisible(true);
        setLoading(false);
        setIsSaving(false);
        return false;
      }

      const savedMedia: MediaItem[] = [];
      for (const item of assignMediaPositions(media)) {
        const isInOurStorage = item.uri.startsWith(MEDIA_DIR_PATH);
        const isOriginal = originalMedia.some((m) => m.id === item.id);

        if (isInOurStorage) {
          savedMedia.push(item);
        } else if (isOriginal) {
          savedMedia.push(item);
        } else {
          const fileName = `${generateId()}.${getMediaFileExtension(item)}`;
          const savedUri = await saveMedia(item.uri, fileName);
          savedMedia.push({ ...item, uri: savedUri });
          newlySavedUris.push(savedUri);
        }
      }

      const now = Date.now();
      const entry: DiaryEntry = {
        id: diaryId || generateId(),
        title: title.trim(),
        content: content.trim(),
        media: savedMedia,
        tags: tags,
        createdAt: parsedCreatedAt,
        updatedAt: now,
      };

      if (isEditing) {
        const removedMedia = originalMedia.filter(
          (om) => !savedMedia.some((sm) => sm.id === om.id),
        );
        await updateDiary(entry);
        await deleteDiaryMedia(removedMedia);
      } else {
        await createDiary(entry);
      }

      // Delete draft after successful save
      const draftId = getDraftId(diaryId);
      await deleteDraft(draftId);

      setHasUnsavedChanges(false);
      setIsSaving(false);
      if (isEditing) {
        setInitialTitle(title.trim());
        setInitialContent(content.trim());
        setInitialDate(date);
        setInitialTags(tags);
        setOriginalMedia(savedMedia);
        setInitialCreatedAt(parsedCreatedAt);
      }

      if (!skipNavigation) {
        navigation.goBack();
      }
      return true;
    } catch (error) {
      console.error('Failed to save diary:', error);
      // Clean up newly saved media files on failure to prevent orphans
      for (const uri of newlySavedUris) {
        try {
          await deleteMedia(uri);
        } catch {
          // Ignore cleanup errors
        }
      }
      setSaveErrorDialogVisible(true);
      return false;
    } finally {
      setLoading(false);
      setIsSaving(false);
    }
  };

  const handleDateConfirm = (selectedDate: Date) => {
    setDate(formatDateInputValue(selectedDate.getTime()));
    setShowDatePicker(false);
  };

  const dateObj = parseDateInputValue(date) ? new Date(parseDateInputValue(date)!) : new Date();

  return (
    <SafeAreaView style={styles.mainContainer} edges={['top']}>
      <KeyboardAvoidingView
        style={styles.keyboardView}
        // Expo 应用在 Android 上默认启用 edge-to-edge，系统不再因键盘缩放窗口
        // （adjustResize 失效）。两个平台都必须显式指定 behavior，
        // 否则 Android 上的内容会整个留在键盘后面。
        behavior="padding"
        keyboardVerticalOffset={0}
        enabled
      >
        <View style={styles.contentContainer}>
          <View style={styles.header}>
            <TouchableOpacity style={styles.headerButton} onPress={() => navigation.goBack()}>
              <Text style={styles.cancelText}>取消</Text>
            </TouchableOpacity>
            <Text style={styles.headerTitle}>{isEditing ? '编辑日记' : '写日记'}</Text>
            <TouchableOpacity
              style={[styles.headerButton, styles.saveButton]}
              onPress={() => handleSave()}
              disabled={loading}
            >
              <Text style={[styles.saveText, loading && styles.disabledText]}>
                {loading ? '保存中...' : '保存'}
              </Text>
            </TouchableOpacity>
          </View>

          <ScrollView
            ref={scrollRef}
            style={styles.mediaScroll}
            contentContainerStyle={styles.scrollContentContainer}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            onScroll={handleScroll}
            scrollEventThrottle={16}
            onLayout={scheduleCaretCenter}
          >
            {/* Date selector */}
            <View style={styles.dateRow}>
              <TouchableOpacity onPress={() => setShowDatePicker(true)} activeOpacity={0.7}>
                <Text style={styles.dateText}>
                  {date} {getWeekDayLabel(date)}
                </Text>
              </TouchableOpacity>
              <Text style={styles.charCount}>{content.length} 字</Text>
            </View>

            {/* Title & Content area */}
            <View style={styles.editorArea}>
              <TextInput
                style={styles.titleInput}
                placeholder="标题（选填）"
                placeholderTextColor="#c4b8ae"
                value={title}
                onChangeText={setTitle}
                maxLength={100}
                scrollEnabled={false}
                autoCorrect={false}
                autoCapitalize="none"
                importantForAutofill="no"
                multiline={false}
                numberOfLines={1}
              />
              <View style={styles.divider} />
              <TextInput
                ref={contentInputRef}
                style={styles.contentInput}
                placeholder="写下今天的故事..."
                placeholderTextColor="#c4b8ae"
                value={content}
                onChangeText={handleContentChange}
                multiline
                textAlignVertical="top"
                scrollEnabled={false}
                autoCorrect={false}
                autoCapitalize="none"
                autoFocus={!isEditing}
                onFocus={handleContentFocus}
                onBlur={handleContentBlur}
                onSelectionChange={handleContentSelectionChange}
                onContentSizeChange={handleContentSizeChange}
              />
            </View>

            {/* Media section */}
            <View style={styles.mediaSection}>
              <View style={styles.mediaButtonRow}>
                <TouchableOpacity
                  onPress={() => setShowMediaTypeDialog(true)}
                  activeOpacity={0.7}
                  style={styles.mediaButtonFlex}
                >
                  <Text style={styles.mediaLabel}>添加媒体</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => setShowAudioRecorder(true)}
                  activeOpacity={0.7}
                  style={styles.mediaButtonFlex}
                >
                  <Text style={styles.mediaLabel}>录音</Text>
                </TouchableOpacity>
              </View>
              <MediaPicker media={media} onMediaChange={setMedia} />
            </View>

            <TagEditor selectedTags={tags} onTagsChange={setTags} />

            <View style={styles.bottomPadding} />
          </ScrollView>
        </View>
      </KeyboardAvoidingView>

      {/* Draft restore dialog */}
      <StyledDialog
        visible={draftDialogVisible}
        title="发现草稿"
        message="检测到未保存的草稿，是否恢复？"
        buttons={[
          {
            text: '丢弃',
            style: 'destructive',
            onPress: discardDraft,
          },
          {
            text: '恢复',
            style: 'default',
            onPress: restoreDraft,
          },
        ]}
        onDismiss={() => setDraftDialogVisible(false)}
      />

      {/* Not found dialog */}
      <StyledDialog
        visible={notFoundDialogVisible}
        title="提示"
        message="这篇日记不存在或已被删除"
        buttons={[
          {
            text: '确定',
            style: 'default',
            onPress: () => {
              setNotFoundDialogVisible(false);
              navigation.goBack();
            },
          },
        ]}
        onDismiss={() => {
          setNotFoundDialogVisible(false);
          navigation.goBack();
        }}
      />

      {/* Load error dialog */}
      <StyledDialog
        visible={loadErrorDialogVisible}
        title="错误"
        message="无法加载日记"
        buttons={[
          { text: '确定', style: 'default', onPress: () => setLoadErrorDialogVisible(false) },
        ]}
        onDismiss={() => setLoadErrorDialogVisible(false)}
      />

      {/* Empty content dialog */}
      <StyledDialog
        visible={emptyContentDialogVisible}
        title="提示"
        message="请填写日记内容"
        buttons={[
          { text: '确定', style: 'default', onPress: () => setEmptyContentDialogVisible(false) },
        ]}
        onDismiss={() => setEmptyContentDialogVisible(false)}
      />

      {/* Invalid date dialog */}
      <StyledDialog
        visible={invalidDateDialogVisible}
        title="提示"
        message="请输入有效日期，格式为 YYYY-MM-DD"
        buttons={[
          { text: '确定', style: 'default', onPress: () => setInvalidDateDialogVisible(false) },
        ]}
        onDismiss={() => setInvalidDateDialogVisible(false)}
      />

      {/* Save error dialog */}
      <StyledDialog
        visible={saveErrorDialogVisible}
        title="错误"
        message="保存失败"
        buttons={[
          { text: '确定', style: 'default', onPress: () => setSaveErrorDialogVisible(false) },
        ]}
        onDismiss={() => setSaveErrorDialogVisible(false)}
      />

      {/* Library permission dialog */}
      <StyledDialog
        visible={libraryPermissionDialogVisible}
        title="权限不足"
        message="需要访问相册权限才能选择图片"
        buttons={[
          {
            text: '确定',
            style: 'default',
            onPress: () => setLibraryPermissionDialogVisible(false),
          },
        ]}
        onDismiss={() => setLibraryPermissionDialogVisible(false)}
      />

      {/* Unsaved changes dialog */}
      <StyledDialog
        visible={unsavedDialogVisible}
        title="有未保存的更改"
        message="确定要退出吗？退出后将丢失未保存的内容。"
        buttons={[
          {
            text: '取消',
            style: 'cancel',
            onPress: () => {
              setUnsavedDialogVisible(false);
              setPendingNavigation(null);
            },
          },
          {
            text: '不保存',
            style: 'destructive',
            onPress: async () => {
              setUnsavedDialogVisible(false);
              try {
                const draftId = getDraftId(diaryId);
                await deleteDraft(draftId);
              } catch (error) {
                console.error('Failed to delete draft on discard:', error);
              }
              // Reset unsaved changes BEFORE dispatching navigation to prevent
              // the beforeRemove listener from re-triggering the dialog loop (#12).
              setHasUnsavedChanges(false);
              if (pendingNavigation) {
                pendingNavigation();
                setPendingNavigation(null);
              }
            },
          },
          {
            text: '保存',
            style: 'default',
            onPress: async () => {
              setUnsavedDialogVisible(false);
              const success = await handleSave(true);
              if (success && pendingNavigation) {
                pendingNavigation();
                setPendingNavigation(null);
              }
            },
          },
        ]}
        onDismiss={() => {
          setUnsavedDialogVisible(false);
          setPendingNavigation(null);
        }}
      />

      <DatePickerModal
        visible={showDatePicker}
        date={dateObj}
        onConfirm={handleDateConfirm}
        onCancel={() => setShowDatePicker(false)}
      />

      <StyledDialog
        visible={showMediaTypeDialog}
        title="添加媒体"
        message="选择要添加的媒体类型"
        buttons={[
          {
            text: '图片/视频',
            style: 'default',
            onPress: () => openMediaPicker(pickImage),
          },
          {
            text: '音频文件',
            style: 'default',
            onPress: () => openMediaPicker(pickAudio),
          },
          {
            text: '取消',
            style: 'cancel',
            onPress: () => setShowMediaTypeDialog(false),
          },
        ]}
        onDismiss={() => setShowMediaTypeDialog(false)}
      />

      {showAudioRecorder && (
        <AudioRecorder
          onClose={() => setShowAudioRecorder(false)}
          onRecorded={handleAudioRecorded}
        />
      )}
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  mainContainer: {
    flex: 1,
    backgroundColor: PAPER_BG,
  },
  contentContainer: {
    flex: 1,
  },
  mediaScroll: {
    flex: 1,
  },
  keyboardView: {
    flex: 1,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: PAPER_BG,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(196, 112, 48, 0.1)',
  },
  headerButton: {
    minWidth: 50,
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '600',
    color: TEXT_PRIMARY,
    fontFamily: 'LXGWWenKaiLite',
  },
  cancelText: {
    fontSize: 16,
    color: TEXT_SECONDARY,
    fontFamily: 'LXGWWenKaiLite',
  },
  saveButton: {
    alignItems: 'flex-end',
  },
  saveText: {
    fontSize: 16,
    color: BRAND_GOLD,
    fontWeight: '600',
    fontFamily: 'LXGWWenKaiLite',
  },
  disabledText: {
    color: '#c4b8ae',
  },
  scrollContentContainer: {
    paddingBottom: 32,
  },
  dateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 12,
    backgroundColor: PAPER_BG,
    marginTop: 8,
  },
  dateText: {
    fontSize: 15,
    color: BRAND_GOLD,
    fontWeight: '500',
    fontFamily: 'LXGWWenKaiLite',
  },
  charCount: {
    fontSize: 12,
    color: TEXT_MUTED,
    fontFamily: 'LXGWWenKaiLite',
  },
  editorArea: {
    marginHorizontal: 16,
    padding: 20,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: 'rgba(196, 112, 48, 0.12)',
  },
  titleInput: {
    fontSize: 22,
    fontWeight: '600',
    color: TEXT_PRIMARY,
    paddingVertical: 0,
    paddingHorizontal: 4,
    borderWidth: 0,
    backgroundColor: 'transparent',
    height: 40,
    fontFamily: 'LXGWWenKaiLite',
    letterSpacing: 0.5,
  },
  divider: {
    height: 1,
    backgroundColor: 'rgba(196, 112, 48, 0.15)',
    marginVertical: 12,
  },
  contentInput: {
    fontSize: 17,
    color: TEXT_PRIMARY,
    lineHeight: 30,
    paddingVertical: 8,
    paddingHorizontal: 4,
    minHeight: 220,
    borderWidth: 0,
    backgroundColor: 'transparent',
    fontFamily: 'LXGWWenKaiLite',
    letterSpacing: 0.3,
  },
  mediaSection: {
    paddingHorizontal: 16,
    paddingTop: 20,
  },
  mediaButtonRow: {
    flexDirection: 'row',
    gap: 12,
  },
  mediaButtonFlex: {
    flex: 1,
  },
  mediaLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: BRAND_GOLD,
    marginBottom: 12,
    paddingVertical: 10,
    paddingHorizontal: 16,
    backgroundColor: 'rgba(196, 112, 48, 0.08)',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(196, 112, 48, 0.15)',
    overflow: 'hidden',
    textAlign: 'center',
    fontFamily: 'LXGWWenKaiLite',
  },
  bottomPadding: {
    height: 40,
  },
});
