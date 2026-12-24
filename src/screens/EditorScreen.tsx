import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  StyleSheet,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Keyboard,
} from 'react-native';
import { Text, TextInput } from '../components/FontText';
import type {
  NativeSyntheticEvent,
  TextInput as NativeTextInput,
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
import {
  saveMedia,
  deleteMedia,
  deleteDiaryMedia,
  deleteVideoPoster,
  MEDIA_DIR_PATH,
} from '../services/storage';
import { generateId } from '../utils/uuid';
import { MediaPicker } from '../components/MediaPicker';
import { VideoPoster } from '../components/VideoPoster';
import { VIDEO_POSTER_TASK_TIMEOUT_MS } from '../services/videoPoster';
import { TagEditor } from '../components/TagEditor';
import { AudioRecorder } from '../components/AudioRecorder';
import { StyledDialog } from '../components/StyledDialog';
import { assignMediaPositions, getMediaFileExtension, getOrderedMedia } from '../utils/media';
import { formatDateInputValue, getWeekDayLabel, parseDateInputValue } from '../utils/date';
import { computeCaretCenteredScrollOffset } from '../utils/caretScroll';
import { useDraftAutosave } from '../hooks/useDraftAutosave';
import { getDraftSignature, pickDraftFields, type DraftFields } from '../utils/draftAutosave';
import { colors, fontFamilies, fontSizes, lineHeights, spacing, radius, alpha } from '../theme';

type NavigationProp = NativeStackNavigationProp<RootStackParamList, 'Editor'>;
type EditorRouteProp = RouteProp<RootStackParamList, 'Editor'>;

const PAPER_BG = colors.paper;
const TEXT_PRIMARY = colors.text;
const TEXT_SECONDARY = colors.textWarm;
const TEXT_MUTED = colors.textMuted;
const BRAND_GOLD = colors.primary;

// 与 styles.contentInput 的 paddingVertical / lineHeight 保持一致：
// 光标居中的位置由这两个值推算。
const CONTENT_INPUT_VERTICAL_PADDING = spacing[8];
const CONTENT_LINE_HEIGHT = lineHeights[30];

const getDraftId = (diaryId?: string): string => diaryId || 'new';

// 选片即存：新选中视频的离屏海报补全任务。
interface PosterJob {
  mediaId: string;
  videoUri: string;
}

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
  const [discardErrorDialogVisible, setDiscardErrorDialogVisible] = useState(false);
  const [draftDialogVisible, setDraftDialogVisible] = useState(false);

  // Date picker
  const [showDatePicker, setShowDatePicker] = useState(false);

  // Audio recorder
  const [showAudioRecorder, setShowAudioRecorder] = useState(false);
  const [showMediaTypeDialog, setShowMediaTypeDialog] = useState(false);

  // Track unsaved changes
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const hasUnsavedChangesRef = useRef(false);
  const isSavingRef = useRef(false);
  // 最终离开（保存成功 / 放弃 / 存草稿退出）时置 true，beforeRemove 直接放行。
  const allowLeaveRef = useRef(false);
  // 捕获触发离开时的导航动作，之后用它放行。
  const pendingNavigationRef = useRef<(() => void) | null>(null);
  const leaveRequestInFlightRef = useRef(false);
  const draftCheckBaselineRef = useRef<DraftFields | null>(null);

  // Store initial values for change detection
  const [initialTitle, setInitialTitle] = useState('');
  const [initialContent, setInitialContent] = useState('');
  const [initialDate, setInitialDate] = useState('');
  const [initialTags, setInitialTags] = useState<Tag[]>([]);

  // Draft data for restore dialog
  const [draftData, setDraftData] = useState<Draft | null>(null);

  // 选片即存海报：新选中视频的补全队列 + 等待表（保存/存草稿退出前 await 它们）。
  const [posterJobs, setPosterJobs] = useState<PosterJob[]>([]);
  const posterJobsRef = useRef<PosterJob[]>([]);
  posterJobsRef.current = posterJobs;
  const posterWaitsRef = useRef(new Map<string, Promise<void>>());
  const posterWaitResolversRef = useRef(new Map<string, () => void>());
  // 已触发但未完成的临时海报删除（移除新视频 / 落盘后才发现已移除）；离开前一并等完。
  const posterCleanupTasksRef = useRef<Set<Promise<void>>>(new Set());
  // 海报回调是异步的；用 ref 同步拿最新媒体/已保存基线，避免闭包快照滞后。
  const mediaRef = useRef<MediaItem[]>(media);
  mediaRef.current = media;
  const originalMediaRef = useRef<MediaItem[]>(originalMedia);
  originalMediaRef.current = originalMedia;

  // Draft autosave state machine: 2s debounce + background/keyboard/leave fallbacks.
  const draftFields: DraftFields = { title, content, date, media, tags };
  const draftAutosave = useDraftAutosave({
    draftId: getDraftId(diaryId),
    diaryId: diaryId ?? null,
    fields: draftFields,
    saveDraft,
  });
  const {
    status: draftSaveStatus,
    statusText: draftStatusText,
    flush: flushDraft,
    suspend: suspendDraft,
    resume: resumeDraft,
    initialize: initializeDraft,
    markRestored: markDraftRestored,
    setBaseline: setDraftBaseline,
  } = draftAutosave;

  // Keyboard avoidance: keep the caret vertically centered while the keyboard is open.
  const scrollRef = useRef<ScrollView>(null);
  const contentInputRef = useRef<NativeTextInput>(null);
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

  // Track unsaved changes
  useEffect(() => {
    let hasChanges: boolean;
    if (isEditing) {
      hasChanges =
        title !== initialTitle ||
        content !== initialContent ||
        date !== initialDate ||
        JSON.stringify(media) !== JSON.stringify(originalMedia) ||
        JSON.stringify(tags) !== JSON.stringify(initialTags);
    } else {
      hasChanges = !!(title.trim() || content.trim() || media.length > 0);
    }
    // beforeRemove 与异步保存回调需要同步读到最新值，不能只依赖 state。
    hasUnsavedChangesRef.current = hasChanges;
    setHasUnsavedChanges(hasChanges);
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
      if (allowLeaveRef.current || (!hasUnsavedChanges && !hasUnsavedChangesRef.current)) {
        return;
      }

      e.preventDefault();

      if (isSaving || isSavingRef.current || leaveRequestInFlightRef.current) {
        return;
      }

      leaveRequestInFlightRef.current = true;
      // 捕获本次导航动作，之后用它放行，不再依赖再次 goBack()。
      const action = e.data.action;
      pendingNavigationRef.current = () => {
        navigation.dispatch(action);
      };

      void (async () => {
        try {
          // 弹窗出现前先把最新草稿落盘；即使失败也弹窗，状态显示「草稿未存」。
          await flushDraft();
        } catch (error) {
          console.error('Failed to flush draft before leaving:', error);
        } finally {
          leaveRequestInFlightRef.current = false;
        }
        // 若等待期间保存流程已启动或最终已放行，不再补弹离页弹窗。
        if (allowLeaveRef.current || isSavingRef.current) return;
        setUnsavedDialogVisible(true);
      })();
    });

    return unsubscribe;
  }, [navigation, flushDraft, hasUnsavedChanges, isSaving]);

  const checkDraft = async (compareWith?: DraftFields) => {
    try {
      const draftId = getDraftId(diaryId);
      const draft = await getDraft(draftId);
      if (!draft) {
        initializeDraft(compareWith);
        return;
      }

      if (
        compareWith &&
        getDraftSignature(pickDraftFields(draft)) === getDraftSignature(compareWith)
      ) {
        await deleteDraft(draftId);
        initializeDraft(compareWith);
        return;
      }

      draftCheckBaselineRef.current = compareWith ?? null;
      setDraftData(draft);
      setDraftDialogVisible(true);
    } catch (error) {
      console.error('Failed to check draft:', error);
      initializeDraft(compareWith);
    }
  };

  const restoreDraft = () => {
    if (!draftData) return;
    setTitle(draftData.title);
    setContent(draftData.content);
    setDate(draftData.date);
    setMedia(draftData.media);
    setTags(draftData.tags);
    draftCheckBaselineRef.current = null;
    // 用草稿自带的 updatedAt 作为「草稿已存 HH:mm」，恢复后不重复写入。
    markDraftRestored(draftData);
    setDraftDialogVisible(false);
  };

  const discardDraft = async () => {
    const discardedDraft = draftData;
    let draftDeleted = false;
    try {
      const draftId = getDraftId(diaryId);
      await deleteDraft(draftId);
      draftDeleted = true;
    } catch (error) {
      console.error('Failed to delete draft:', error);
    }
    if (draftDeleted && discardedDraft) {
      // 丢弃草稿：草稿里「未保存新选视频」的海报一并删除；已保存原视频的海报不动。
      await deleteTemporaryVideoPosters([discardedDraft.media, mediaRef.current]);
    }
    setDraftDialogVisible(false);
    initializeDraft(draftCheckBaselineRef.current ?? undefined);
    draftCheckBaselineRef.current = null;
  };

  const handleDraftDialogDismiss = () => {
    setDraftDialogVisible(false);
    initializeDraft(draftCheckBaselineRef.current ?? undefined);
    draftCheckBaselineRef.current = null;
  };

  const loadDiary = async (id: string) => {
    try {
      const diary = await getDiaryById(id);
      if (diary) {
        const diaryDate = formatDateInputValue(diary.createdAt);
        const orderedMedia = assignMediaPositions(getOrderedMedia(diary.media));
        const loadedFields: DraftFields = {
          title: diary.title,
          content: diary.content,
          date: diaryDate,
          media: orderedMedia,
          tags: diary.tags,
        };
        // 先记录加载基线：即使在 getDraft 尚未返回时用户又编辑、或退后台，
        // 也能区分「日记原值」与「用户实际修改」，pre-init 兜底不会写原值。
        setDraftBaseline(loadedFields);
        setTitle(diary.title);
        setContent(diary.content);
        setDate(diaryDate);
        setInitialCreatedAt(diary.createdAt);
        setMedia(orderedMedia);
        setOriginalMedia(orderedMedia);
        setTags(diary.tags);
        setInitialTitle(diary.title);
        setInitialContent(diary.content);
        setInitialDate(diaryDate);
        setInitialTags(diary.tags);

        await checkDraft(loadedFields);
      } else {
        setNotFoundDialogVisible(true);
      }
    } catch (error) {
      console.error('Failed to load diary:', error);
      setLoadErrorDialogVisible(true);
    }
  };

  const registerPosterWait = useCallback((mediaId: string) => {
    if (posterWaitsRef.current.has(mediaId)) return;
    let resolve!: () => void;
    const promise = new Promise<void>((res) => {
      resolve = res;
    });
    posterWaitsRef.current.set(mediaId, promise);
    posterWaitResolversRef.current.set(mediaId, resolve);
  }, []);

  const resolvePosterWait = useCallback((mediaId: string) => {
    const resolve = posterWaitResolversRef.current.get(mediaId);
    posterWaitResolversRef.current.delete(mediaId);
    posterWaitsRef.current.delete(mediaId);
    resolve?.();
  }, []);

  // 记录一个由回调触发、但无法就地 await 的临时海报删除（移除新视频 / 落盘后
  // 才发现已移除）；保存、存草稿退出、放弃前会等它们结束，不把删除留在身后。
  const trackPosterCleanup = useCallback((task: Promise<void>) => {
    let tracked!: Promise<void>;
    tracked = task
      .catch(() => undefined)
      .finally(() => {
        posterCleanupTasksRef.current.delete(tracked);
      });
    posterCleanupTasksRef.current.add(tracked);
  }, []);

  // 等当前所有选片海报任务 settle（成功、失败、超时都会 settle）以及已触发的
  // 临时海报删除完成；有整体上限，绝不让保存/存草稿退出/放弃被一个卡住的
  // native 调用永久拖住（任务自身也有 10s 超时；这里再兜底强制放行）。
  const waitForPendingPosters = useCallback(async () => {
    const deadline = Date.now() + VIDEO_POSTER_TASK_TIMEOUT_MS;
    while (posterWaitsRef.current.size > 0 || posterCleanupTasksRef.current.size > 0) {
      const pending: Promise<unknown>[] = [
        ...posterWaitsRef.current.values(),
        ...posterCleanupTasksRef.current,
      ];
      const remaining = Math.max(0, deadline - Date.now());
      let timedOut = false;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const timeout = new Promise<void>((resolve) => {
        timer = setTimeout(() => {
          timedOut = true;
          resolve();
        }, remaining);
      });
      await Promise.race([Promise.all(pending).then(() => undefined), timeout]);
      if (timer !== null) clearTimeout(timer);
      if (timedOut) {
        // 兜底放行：清空等待表，后续 wait 不再挂起；任务/清理自身仍会自行收尾。
        for (const pendingMediaId of [...posterWaitsRef.current.keys()]) {
          resolvePosterWait(pendingMediaId);
        }
        posterCleanupTasksRef.current.clear();
        break;
      }
    }
  }, [resolvePosterWait]);

  const handlePosterPersisted = useCallback((mediaId: string, thumbnailUri: string) => {
    const current = mediaRef.current;
    if (!current.some((item) => item.id === mediaId)) return;
    const next = current.map((item) =>
      item.id === mediaId ? { ...item, thumbnail: thumbnailUri } : item,
    );
    // 同步更新 ref，保证 await 之后立刻保存/落草稿也能拿到新 thumbnail。
    mediaRef.current = next;
    setMedia(next);
  }, []);

  const handlePosterSettled = useCallback(
    (mediaId: string, thumbnailUri: string | null) => {
      setPosterJobs((previous) => previous.filter((job) => job.mediaId !== mediaId));
      // 极端竞态：任务完成前该新视频已被移除 → onPosterPersisted 没写状态，
      // 这里补删刚写出的文件，避免留下无主海报。
      const stillSelected = mediaRef.current.some((item) => item.id === mediaId);
      const isOriginal = originalMediaRef.current.some((item) => item.id === mediaId);
      if (thumbnailUri && !stillSelected && !isOriginal) {
        trackPosterCleanup(deleteVideoPoster(mediaId));
      }
      resolvePosterWait(mediaId);
    },
    [resolvePosterWait, trackPosterCleanup],
  );

  // 只删「不在 originalMedia 里的视频」的临时海报；已保存原视频的海报绝不在
  // 未保存编辑/放弃时删除。draftMedia 用于「发现草稿 → 丢弃」时清掉草稿里的海报。
  const deleteTemporaryVideoPosters = useCallback(async (mediaLists: MediaItem[][]) => {
    const originalIds = new Set(originalMediaRef.current.map((item) => item.id));
    const tempVideoIds = new Set<string>();
    for (const list of mediaLists) {
      for (const item of list) {
        if (item.type === 'video' && !originalIds.has(item.id)) {
          tempVideoIds.add(item.id);
        }
      }
    }
    for (const job of posterJobsRef.current) {
      if (!originalIds.has(job.mediaId)) tempVideoIds.add(job.mediaId);
    }
    await Promise.all([...tempVideoIds].map((id) => deleteVideoPoster(id)));
  }, []);

  const cleanupTemporaryPostersOnDiscard = useCallback(
    async (mediaLists: MediaItem[][]) => {
      await waitForPendingPosters();
      await deleteTemporaryVideoPosters(mediaLists);
    },
    [waitForPendingPosters, deleteTemporaryVideoPosters],
  );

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
        // 选片即存：只对新选中的视频入队生成海报；旧视频的首见补全只发生在卡片/详情。
        // web 上 VideoPoster 不生成（Platform 保护），也不入队等待，避免保存空等。
        const newVideos =
          Platform.OS === 'web' ? [] : newMedia.filter((item) => item.type === 'video');
        if (newVideos.length > 0) {
          const jobs: PosterJob[] = newVideos.map((item) => ({
            mediaId: item.id,
            videoUri: item.uri,
          }));
          for (const job of jobs) registerPosterWait(job.mediaId);
          setPosterJobs((previous) => [...previous, ...jobs]);
        }
        handleMediaChange(assignMediaPositions([...mediaRef.current, ...newMedia]));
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
        handleMediaChange(assignMediaPositions([...media, ...newMedia]));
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

  // 日记保存期间锁定所有可变更字段的入口，避免用户在 suspend 窗口继续编辑。
  const handleTitleChange = (text: string) => {
    if (isSavingRef.current) return;
    setTitle(text);
  };

  const handleMediaChange = (nextMedia: MediaItem[]) => {
    if (isSavingRef.current) return;

    const previousMedia = mediaRef.current;
    const nextIds = new Set(nextMedia.map((item) => item.id));
    const originalIds = new Set(originalMediaRef.current.map((item) => item.id));
    const removedNewVideos = previousMedia.filter(
      (item) => item.type === 'video' && !nextIds.has(item.id) && !originalIds.has(item.id),
    );

    if (removedNewVideos.length > 0) {
      const removedIds = new Set(removedNewVideos.map((item) => item.id));
      setPosterJobs((previous) => previous.filter((job) => !removedIds.has(job.mediaId)));
      for (const item of removedNewVideos) {
        resolvePosterWait(item.id);
        // 未保存的新选视频被移除：删它的临时海报；已保存原视频的海报不动
        //（原视频若在保存时被移除，由 deleteDiaryMedia(removedMedia) 负责删海报）。
        // 删除被 track，保存/离开前 waitForPendingPosters 会等它结束。
        trackPosterCleanup(deleteVideoPoster(item.id));
      }
    }

    mediaRef.current = nextMedia;
    setMedia(nextMedia);
  };

  const handleTagsChange = (nextTags: Tag[]) => {
    if (isSavingRef.current) return;
    setTags(nextTags);
  };

  const handleContentChange = (text: string) => {
    if (isSavingRef.current) return;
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
    handleMediaChange(assignMediaPositions([...media, newAudio]));
  };

  const handleSave = async (skipNavigation?: boolean) => {
    if (isSavingRef.current) {
      return false;
    }

    if (!title.trim() && !content.trim() && mediaRef.current.length === 0) {
      setEmptyContentDialogVisible(true);
      return false;
    }

    setLoading(true);
    setIsSaving(true);
    isSavingRef.current = true;
    const newlySavedUris: string[] = [];
    try {
      // Stop autosave and wait for any in-flight draft write so a late write
      // cannot resurrect the draft after the diary save deletes it.
      await suspendDraft();

      // 选片海报可能还在生成：等它们 settle（成功落盘或失败）再拍保存快照，
      // 这样快速保存也能带上 media.thumbnail，且不会在保存后写回旧对象。
      await waitForPendingPosters();

      const parsedCreatedAt = parseDateInputValue(date, isEditing ? initialCreatedAt : Date.now());

      if (parsedCreatedAt === null) {
        setInvalidDateDialogVisible(true);
        resumeDraft();
        return false;
      }

      const savedMedia: MediaItem[] = [];
      // 用 ref 取等待海报后的最新 media（React 状态可能还没重渲染）。
      for (const item of assignMediaPositions(mediaRef.current)) {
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

      allowLeaveRef.current = true;
      hasUnsavedChangesRef.current = false;
      setHasUnsavedChanges(false);
      isSavingRef.current = false;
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
      resumeDraft();
      setSaveErrorDialogVisible(true);
      return false;
    } finally {
      isSavingRef.current = false;
      setLoading(false);
      setIsSaving(false);
    }
  };

  const closeUnsavedDialog = () => {
    setUnsavedDialogVisible(false);
    pendingNavigationRef.current = null;
    leaveRequestInFlightRef.current = false;
  };

  const handleDiscardAndLeave = async () => {
    const pending = pendingNavigationRef.current;
    setUnsavedDialogVisible(false);
    setDiscardErrorDialogVisible(false);
    leaveRequestInFlightRef.current = true;
    try {
      // 先等可能仍在途的草稿写入结束，再删除；之后自动保存保持挂起，防复活。
      await suspendDraft();
      await deleteDraft(getDraftId(diaryId));
    } catch (error) {
      console.error('Failed to delete draft on discard:', error);
      // 删除失败时不能静默离页：草稿还在，恢复自动保存并留在编辑器，
      // 展示可重试的错误弹窗，由用户选择重试或取消。
      resumeDraft();
      leaveRequestInFlightRef.current = false;
      pendingNavigationRef.current = pending;
      setDiscardErrorDialogVisible(true);
      return;
    }
    // 放弃：先等选片海报任务收尾，再删掉「未保存的新选视频」的临时海报；
    // 已保存原视频的海报不动（原视频被移除时由保存路径的 deleteDiaryMedia 删除）。
    try {
      await cleanupTemporaryPostersOnDiscard([mediaRef.current]);
    } catch (error) {
      console.warn('Failed to clean up temporary video posters on discard:', error);
    }
    pendingNavigationRef.current = null;
    leaveRequestInFlightRef.current = false;
    allowLeaveRef.current = true;
    hasUnsavedChangesRef.current = false;
    setHasUnsavedChanges(false);
    if (pending) pending();
  };

  const handleDiscardErrorCancel = () => {
    setDiscardErrorDialogVisible(false);
    pendingNavigationRef.current = null;
  };

  const handleSaveDraftAndLeave = async () => {
    const pending = pendingNavigationRef.current;
    leaveRequestInFlightRef.current = true;
    let flushed = false;
    try {
      // 先等选片海报任务落盘，再把最新 media（含 thumbnail）随草稿一起写入；
      // 否则快速「存草稿退出」会写进没有 thumbnail 的旧 media 快照。
      await waitForPendingPosters();
      const latestFields: DraftFields = {
        title,
        content,
        date,
        media: mediaRef.current,
        tags,
      };
      flushed = await flushDraft(latestFields);
    } catch (error) {
      console.error('Failed to flush draft before saving draft and exiting:', error);
    }
    if (!flushed) {
      // 最新写入失败：留在编辑器，状态显示「草稿未存」，可重试或放弃。
      leaveRequestInFlightRef.current = false;
      setUnsavedDialogVisible(false);
      pendingNavigationRef.current = null;
      return;
    }
    await suspendDraft();
    setUnsavedDialogVisible(false);
    pendingNavigationRef.current = null;
    leaveRequestInFlightRef.current = false;
    allowLeaveRef.current = true;
    hasUnsavedChangesRef.current = false;
    setHasUnsavedChanges(false);
    if (pending) pending();
  };

  const handleSaveFromUnsavedDialog = async () => {
    setUnsavedDialogVisible(false);
    leaveRequestInFlightRef.current = true;
    const success = await handleSave(true);
    leaveRequestInFlightRef.current = false;
    if (!success) {
      pendingNavigationRef.current = null;
      return;
    }
    const pending = pendingNavigationRef.current;
    pendingNavigationRef.current = null;
    allowLeaveRef.current = true;
    hasUnsavedChangesRef.current = false;
    setHasUnsavedChanges(false);
    if (pending) pending();
  };

  const handleDateConfirm = (selectedDate: Date) => {
    if (isSavingRef.current) return;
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
            <TouchableOpacity
              testID="editor-cancel-button"
              style={styles.headerButton}
              onPress={() => navigation.goBack()}
              disabled={loading || isSaving}
            >
              <Text style={styles.cancelText}>取消</Text>
            </TouchableOpacity>
            <Text style={styles.headerTitle}>{isEditing ? '编辑日记' : '写日记'}</Text>
            <TouchableOpacity
              testID="editor-save-button"
              style={[styles.headerButton, styles.saveButton]}
              onPress={() => handleSave()}
              disabled={loading || isSaving}
            >
              <Text style={[styles.saveText, loading && styles.disabledText]}>
                {loading ? '保存中...' : '保存'}
              </Text>
            </TouchableOpacity>
          </View>

          {/* Draft save status: honest, driven only by real saveDraft results */}
          <View style={styles.draftStatusRow}>
            <Text
              testID="draft-status"
              style={[
                styles.draftStatusText,
                draftSaveStatus.kind === 'error' && styles.draftStatusError,
              ]}
            >
              {draftStatusText ?? ''}
            </Text>
          </View>

          {/* 日记保存期间禁止继续编辑（输入框 editable=false + 整块 pointerEvents=none） */}
          <View
            testID="editor-body"
            style={styles.editorBody}
            pointerEvents={isSaving ? 'none' : 'auto'}
          >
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
                <TouchableOpacity
                  onPress={() => setShowDatePicker(true)}
                  activeOpacity={0.7}
                  disabled={isSaving}
                >
                  <Text style={styles.dateText}>
                    {date} {getWeekDayLabel(date)}
                  </Text>
                </TouchableOpacity>
                <Text style={styles.charCount}>{content.length} 字</Text>
              </View>

              {/* Title & Content area */}
              <View style={styles.editorArea}>
                <TextInput
                  testID="editor-title-input"
                  style={styles.titleInput}
                  placeholder="标题（选填）"
                  placeholderTextColor={colors.textDisabled}
                  value={title}
                  onChangeText={handleTitleChange}
                  editable={!isSaving}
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
                  testID="editor-content-input"
                  style={styles.contentInput}
                  placeholder="写下今天的故事..."
                  placeholderTextColor={colors.textDisabled}
                  value={content}
                  onChangeText={handleContentChange}
                  editable={!isSaving}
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
                    testID="editor-add-media"
                    onPress={() => setShowMediaTypeDialog(true)}
                    activeOpacity={0.7}
                    style={styles.mediaButtonFlex}
                    disabled={isSaving}
                  >
                    <Text style={styles.mediaLabel}>添加媒体</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => setShowAudioRecorder(true)}
                    activeOpacity={0.7}
                    style={styles.mediaButtonFlex}
                    disabled={isSaving}
                  >
                    <Text style={styles.mediaLabel}>录音</Text>
                  </TouchableOpacity>
                </View>
                <MediaPicker media={media} onMediaChange={handleMediaChange} />
              </View>

              <TagEditor selectedTags={tags} onTagsChange={handleTagsChange} />

              <View style={styles.bottomPadding} />
            </ScrollView>
          </View>
        </View>
      </KeyboardAvoidingView>

      {/* 选片即存：离屏海报补全宿主（KeyboardAvoidingView 会裁剪，故作为兄弟节点）。
          保持真实非零尺寸（不 display:none / 0×0 / opacity:0），view-shot 才能截到像素；
          位置移出屏幕可视区，用户看不到；pointerEvents=none 不拦截任何操作。 */}
      {posterJobs.length > 0 && (
        <View style={styles.posterHost} pointerEvents="none" testID="video-poster-host">
          {posterJobs.map((job) => (
            <VideoPoster
              key={job.mediaId}
              mediaId={job.mediaId}
              videoUri={job.videoUri}
              enableGeneratedThumbnail
              persistThumbnailToDatabase={false}
              onPosterPersisted={(thumbnailUri) => handlePosterPersisted(job.mediaId, thumbnailUri)}
              onPosterSettled={(thumbnailUri) => handlePosterSettled(job.mediaId, thumbnailUri)}
              style={styles.posterHostItem}
            />
          ))}
        </View>
      )}

      {/* Draft restore dialog */}
      <StyledDialog
        visible={draftDialogVisible}
        title="发现草稿"
        message="检测到未保存的草稿，是否恢复？"
        buttons={[
          {
            text: '丢弃',
            style: 'destructive',
            testID: 'draft-discard',
            onPress: discardDraft,
          },
          {
            text: '恢复',
            style: 'default',
            testID: 'draft-restore',
            onPress: restoreDraft,
          },
        ]}
        onDismiss={handleDraftDialogDismiss}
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
        message={
          draftSaveStatus.kind === 'error'
            ? '草稿未存。确定要退出吗？退出后将丢失未保存的内容。'
            : '确定要退出吗？退出后将丢失未保存的内容。'
        }
        buttons={[
          {
            text: '取消',
            style: 'cancel',
            testID: 'unsaved-cancel',
            onPress: closeUnsavedDialog,
          },
          {
            text: '放弃',
            style: 'destructive',
            testID: 'unsaved-discard',
            onPress: handleDiscardAndLeave,
          },
          {
            text: '存草稿退出',
            style: 'default',
            testID: 'unsaved-save-draft-exit',
            onPress: handleSaveDraftAndLeave,
          },
          {
            text: '保存',
            style: 'default',
            testID: 'unsaved-save',
            onPress: handleSaveFromUnsavedDialog,
          },
        ]}
        onDismiss={closeUnsavedDialog}
      />

      {/* 放弃时删除草稿失败：不静默离页，留在编辑器并可重试 */}
      <StyledDialog
        visible={discardErrorDialogVisible}
        title="无法放弃草稿"
        message="草稿删除失败，内容仍然保留。请重试。"
        buttons={[
          {
            text: '取消',
            style: 'cancel',
            testID: 'discard-error-cancel',
            onPress: handleDiscardErrorCancel,
          },
          {
            text: '重试',
            style: 'default',
            testID: 'discard-error-retry',
            onPress: handleDiscardAndLeave,
          },
        ]}
        onDismiss={handleDiscardErrorCancel}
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
            testID: 'media-type-images-videos',
            onPress: () => openMediaPicker(pickImage),
          },
          {
            text: '音频文件',
            style: 'default',
            testID: 'media-type-audio',
            onPress: () => openMediaPicker(pickAudio),
          },
          {
            text: '取消',
            style: 'cancel',
            testID: 'media-type-cancel',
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
  editorBody: {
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
    paddingHorizontal: spacing[16],
    paddingVertical: spacing[12],
    backgroundColor: PAPER_BG,
    borderBottomWidth: 1,
    borderBottomColor: alpha(colors.primary, 0.1),
  },
  headerButton: {
    minWidth: 50,
  },
  headerTitle: {
    fontSize: fontSizes[17],
    fontWeight: '600',
    color: TEXT_PRIMARY,
    fontFamily: fontFamilies.body,
  },
  cancelText: {
    fontSize: fontSizes[16],
    color: TEXT_SECONDARY,
    fontFamily: fontFamilies.body,
  },
  saveButton: {
    alignItems: 'flex-end',
  },
  saveText: {
    fontSize: fontSizes[16],
    color: BRAND_GOLD,
    fontWeight: '600',
    fontFamily: fontFamilies.body,
  },
  disabledText: {
    color: colors.textDisabled,
  },
  scrollContentContainer: {
    paddingBottom: spacing[32],
  },
  draftStatusRow: {
    paddingHorizontal: spacing[20],
    paddingTop: spacing[6],
    paddingBottom: spacing[2],
    alignItems: 'flex-end',
    backgroundColor: PAPER_BG,
  },
  draftStatusText: {
    fontSize: fontSizes[12],
    color: TEXT_MUTED,
    fontFamily: fontFamilies.body,
  },
  draftStatusError: {
    color: colors.warning,
  },
  dateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing[20],
    paddingTop: spacing[16],
    paddingBottom: spacing[12],
    backgroundColor: PAPER_BG,
    marginTop: spacing[8],
  },
  dateText: {
    fontSize: fontSizes[15],
    color: BRAND_GOLD,
    fontWeight: '500',
    fontFamily: fontFamilies.body,
  },
  charCount: {
    fontSize: fontSizes[12],
    color: TEXT_MUTED,
    fontFamily: fontFamilies.body,
  },
  editorArea: {
    marginHorizontal: spacing[16],
    padding: spacing[20],
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: alpha(colors.primary, 0.12),
  },
  titleInput: {
    fontSize: fontSizes[22],
    fontWeight: '600',
    color: TEXT_PRIMARY,
    paddingVertical: 0,
    paddingHorizontal: spacing[4],
    borderWidth: 0,
    backgroundColor: 'transparent',
    height: 40,
    fontFamily: fontFamilies.body,
    letterSpacing: 0.5,
  },
  divider: {
    height: 1,
    backgroundColor: alpha(colors.primary, 0.15),
    marginVertical: spacing[12],
  },
  contentInput: {
    fontSize: fontSizes[17],
    color: TEXT_PRIMARY,
    lineHeight: lineHeights[30],
    paddingVertical: spacing[8],
    paddingHorizontal: spacing[4],
    minHeight: 220,
    borderWidth: 0,
    backgroundColor: 'transparent',
    fontFamily: fontFamilies.body,
    letterSpacing: 0.3,
  },
  mediaSection: {
    paddingHorizontal: spacing[16],
    paddingTop: spacing[20],
  },
  mediaButtonRow: {
    flexDirection: 'row',
    gap: spacing[12],
  },
  mediaButtonFlex: {
    flex: 1,
  },
  mediaLabel: {
    fontSize: fontSizes[14],
    fontWeight: '600',
    color: BRAND_GOLD,
    marginBottom: spacing[12],
    paddingVertical: spacing[10],
    paddingHorizontal: spacing[16],
    backgroundColor: alpha(colors.primary, 0.08),
    borderRadius: radius[10],
    borderWidth: 1,
    borderColor: alpha(colors.primary, 0.15),
    overflow: 'hidden',
    textAlign: 'center',
    fontFamily: fontFamilies.body,
  },
  bottomPadding: {
    height: 40,
  },
  // 离屏选片海报宿主：真实 320×240，放在屏幕可视区外（不用 opacity:0 / 0×0）。
  posterHost: {
    position: 'absolute',
    top: 0,
    left: -1000,
    width: 320,
    height: 240,
  },
  posterHostItem: {
    width: 320,
    height: 240,
  },
});
