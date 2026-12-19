/**
 * E01.1 草稿自动保存状态机测试。
 *
 * 直接渲染真实 useDraftAutosave hook（fake timers + fake AppState/Keyboard
 * listeners + mock saveDraft），覆盖 E01-REQ-01..07、11..13 与状态诚实。
 */
import { act, createElement, useLayoutEffect, useRef, useState } from 'react';
import { create } from 'react-test-renderer';
import type { ReactTestRenderer } from 'react-test-renderer';
import { AppState, Keyboard } from 'react-native';
import { useDraftAutosave, type DraftAutosave } from '../src/hooks/useDraftAutosave';
import {
  buildDraft,
  formatDraftSavedTime,
  getDraftSignature,
  getDraftStatusText,
  hasDraftContent,
  pickDraftFields,
  type DraftFields,
} from '../src/utils/draftAutosave';
import type { Draft } from '../src/services/database';

type SaveDraftMock = jest.MockedFunction<(draft: Draft) => Promise<void>>;

interface HarnessProps {
  initial?: Partial<DraftFields>;
  saveDraft: (draft: Draft) => Promise<void>;
  debounceMs?: number;
  now?: () => number;
  draftId?: string;
  diaryId?: string | null;
}

interface HarnessApi {
  autosave: DraftAutosave;
  setFields: (patch: Partial<DraftFields>) => void;
  setFieldsAndInitialize: (patch: Partial<DraftFields>) => void;
}

let current: HarnessApi | null = null;
let renderer: ReactTestRenderer | null = null;

function Harness({
  initial,
  saveDraft,
  debounceMs,
  now,
  draftId = 'new',
  diaryId = null,
}: HarnessProps) {
  const [fields, setFieldsState] = useState<DraftFields>(() => ({
    title: '',
    content: '',
    date: '2026-01-02',
    media: [],
    tags: [],
    ...initial,
  }));
  const autosave = useDraftAutosave({ draftId, diaryId, fields, saveDraft, debounceMs, now });
  // 用于模拟「字段刚渲染完、被动 effect 尚未运行」时立刻调用 initialize。
  const [layoutInitTick, setLayoutInitTick] = useState(0);
  const lastLayoutInitTick = useRef(0);
  useLayoutEffect(() => {
    if (layoutInitTick > lastLayoutInitTick.current) {
      lastLayoutInitTick.current = layoutInitTick;
      autosave.initialize();
    }
  });
  current = {
    autosave,
    setFields: (patch) => setFieldsState((previous) => ({ ...previous, ...patch })),
    setFieldsAndInitialize: (patch) => {
      setFieldsState((previous) => ({ ...previous, ...patch }));
      setLayoutInitTick((tick) => tick + 1);
    },
  };
  return null;
}

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T | PromiseLike<T>) => void;
  reject: (reason?: unknown) => void;
}

function deferred<T = void>(): Deferred<T> {
  let resolve!: Deferred<T>['resolve'];
  let reject!: Deferred<T>['reject'];
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const appStateListeners: ((state: string) => void)[] = [];
const keyboardListeners: Record<string, (() => void)[]> = {};
let appStateSpy: jest.SpiedFunction<typeof AppState.addEventListener>;
let keyboardSpy: jest.SpiedFunction<typeof Keyboard.addListener>;
let consoleErrorSpy: jest.SpiedFunction<typeof console.error>;

const media = (id = 'media-1') => ({
  id,
  type: 'image' as const,
  uri: `file:///media/${id}.jpg`,
});
const tag = (id = 'tag-1') => ({
  id,
  name: `标签${id}`,
  color: '#c47030',
  createdAt: 1,
});

const autosave = (): DraftAutosave => {
  if (!current) throw new Error('harness not mounted');
  return current.autosave;
};

const statusText = (): string | null => current?.autosave.statusText ?? null;

const mount = async (props: Partial<HarnessProps> = {}): Promise<SaveDraftMock> => {
  const saveDraft = jest.fn(
    props.saveDraft ?? (() => Promise.resolve()),
  ) as unknown as SaveDraftMock;
  await act(async () => {
    renderer = create(createElement(Harness, { ...props, saveDraft }));
  });
  return saveDraft;
};

const initialize = async (fields?: DraftFields): Promise<void> => {
  await act(async () => {
    autosave().initialize(fields);
  });
};

const edit = async (patch: Partial<DraftFields>): Promise<void> => {
  await act(async () => {
    current!.setFields(patch);
  });
};

const advance = async (ms: number): Promise<void> => {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
};

const triggerAppState = async (state: string): Promise<void> => {
  await act(async () => {
    for (const listener of appStateListeners) listener(state);
  });
};

const triggerKeyboard = async (event: string): Promise<void> => {
  await act(async () => {
    for (const listener of keyboardListeners[event] ?? []) listener();
  });
};

const flush = async (): Promise<boolean> => {
  let result = false;
  await act(async () => {
    result = await autosave().flush();
  });
  return result;
};

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date(2026, 0, 2, 9, 5, 0));
  appStateListeners.length = 0;
  for (const key of Object.keys(keyboardListeners)) delete keyboardListeners[key];
  current = null;

  appStateSpy = jest.spyOn(AppState, 'addEventListener').mockImplementation(((
    _type: string,
    handler: (state: string) => void,
  ) => {
    appStateListeners.push(handler);
    return { remove: jest.fn() };
  }) as unknown as typeof AppState.addEventListener);

  keyboardSpy = jest.spyOn(Keyboard, 'addListener').mockImplementation(((
    event: string,
    handler: () => void,
  ) => {
    (keyboardListeners[event] ||= []).push(handler);
    return { remove: jest.fn() };
  }) as unknown as typeof Keyboard.addListener);

  // 失败场景会按预期 console.error，测试里静音以保持输出干净。
  consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(async () => {
  if (renderer) {
    await act(async () => {
      renderer!.unmount();
    });
    renderer = null;
  }
  appStateSpy.mockRestore();
  keyboardSpy.mockRestore();
  consoleErrorSpy.mockRestore();
  jest.useRealTimers();
  current = null;
});

describe('draftAutosave 纯函数', () => {
  it('hasDraftContent 忽略纯空白，媒体单独存在也算有内容', () => {
    const base: DraftFields = {
      title: '',
      content: '',
      date: '2026-01-02',
      media: [],
      tags: [],
    };
    expect(hasDraftContent(base)).toBe(false);
    expect(hasDraftContent({ ...base, title: '   ', content: '\n\t' })).toBe(false);
    expect(hasDraftContent({ ...base, title: '标题' })).toBe(true);
    expect(hasDraftContent({ ...base, content: '正文' })).toBe(true);
    expect(hasDraftContent({ ...base, media: [media()] })).toBe(true);
  });

  it('getDraftSignature 对内容稳定、忽略对象键顺序，且任一字段变化都会改变签名', () => {
    const base: DraftFields = {
      title: '标题',
      content: '正文',
      date: '2026-01-02',
      media: [media()],
      tags: [tag()],
    };
    const reordered: DraftFields = {
      ...base,
      media: [{ uri: base.media[0].uri, type: base.media[0].type, id: base.media[0].id }],
      tags: [
        {
          createdAt: base.tags[0].createdAt,
          color: base.tags[0].color,
          name: base.tags[0].name,
          id: base.tags[0].id,
        },
      ],
    };
    expect(getDraftSignature(reordered)).toBe(getDraftSignature(base));

    expect(getDraftSignature({ ...base, title: '标题2' })).not.toBe(getDraftSignature(base));
    expect(getDraftSignature({ ...base, content: '正文2' })).not.toBe(getDraftSignature(base));
    expect(getDraftSignature({ ...base, date: '2026-01-03' })).not.toBe(getDraftSignature(base));
    expect(getDraftSignature({ ...base, media: [media('media-2')] })).not.toBe(
      getDraftSignature(base),
    );
    expect(getDraftSignature({ ...base, tags: [tag('tag-2')] })).not.toBe(getDraftSignature(base));
  });

  it('formatDraftSavedTime 输出本地时间 HH:mm 并两位补零', () => {
    expect(formatDraftSavedTime(new Date(2026, 0, 2, 9, 5).getTime())).toBe('09:05');
    expect(formatDraftSavedTime(new Date(2026, 0, 2, 0, 0).getTime())).toBe('00:00');
    expect(formatDraftSavedTime(new Date(2026, 0, 2, 23, 59).getTime())).toBe('23:59');
  });

  it('getDraftStatusText 输出约定的中文文案', () => {
    expect(getDraftStatusText({ kind: 'idle' })).toBeNull();
    expect(getDraftStatusText({ kind: 'dirty' })).toBe('正在写…');
    expect(getDraftStatusText({ kind: 'saving' })).toBe('保存中…');
    expect(getDraftStatusText({ kind: 'error' })).toBe('草稿未存');
    expect(
      getDraftStatusText({ kind: 'saved', savedAt: new Date(2026, 0, 2, 9, 5).getTime() }),
    ).toBe('草稿已存 09:05');
  });

  it('buildDraft 带上全部字段并克隆 media/tags，updatedAt 与输入一致', () => {
    const fields: DraftFields = {
      title: '标题',
      content: '正文',
      date: '2026-01-02',
      media: [media()],
      tags: [tag()],
    };
    const draft = buildDraft({ id: 'new', diaryId: null, fields, updatedAt: 1234 });
    expect(draft).toEqual({ id: 'new', diaryId: null, ...fields, updatedAt: 1234 });
    expect(draft.media[0]).not.toBe(fields.media[0]);
    expect(draft.tags[0]).not.toBe(fields.tags[0]);
  });

  it('pickDraftFields 只挑出草稿字段', () => {
    const draft: Draft = {
      id: 'new',
      diaryId: null,
      title: 't',
      content: 'c',
      date: '2026-01-02',
      media: [],
      tags: [],
      updatedAt: 1,
    };
    expect(Object.keys(pickDraftFields(draft)).sort()).toEqual(
      ['content', 'date', 'media', 'tags', 'title'].sort(),
    );
  });
});

describe('useDraftAutosave 状态机', () => {
  it('字段编辑 → 正在写…；停手 1999ms 不写，2000ms 写入 → 保存中… → 草稿已存 HH:mm', async () => {
    const pending = deferred<void>();
    const saveDraft = await mount({ saveDraft: () => pending.promise });
    await initialize();

    expect(statusText()).toBeNull();

    await edit({ content: '第一句' });
    expect(statusText()).toBe('正在写…');

    await advance(1999);
    expect(saveDraft).not.toHaveBeenCalled();

    await advance(1);
    expect(saveDraft).toHaveBeenCalledTimes(1);
    expect(statusText()).toBe('保存中…');

    const written = saveDraft.mock.calls[0][0];
    expect(written).toMatchObject({
      id: 'new',
      diaryId: null,
      title: '',
      content: '第一句',
      date: '2026-01-02',
      media: [],
      tags: [],
    });
    // 该次写入的时间戳就是状态行 HH:mm 的来源。
    expect(written.updatedAt).toBe(new Date(2026, 0, 2, 9, 5, 2).getTime());

    await act(async () => {
      pending.resolve();
      await pending.promise;
    });
    expect(statusText()).toBe('草稿已存 09:05');
    expect(autosave().savedAt).toBe(written.updatedAt);
  });

  it('每次编辑都会重新开始 2 秒防抖', async () => {
    const saveDraft = await mount();
    await initialize();

    await edit({ content: 'a' });
    await advance(1500);
    await edit({ content: 'ab' });
    await advance(1999);
    expect(saveDraft).not.toHaveBeenCalled();

    await advance(1);
    expect(saveDraft).toHaveBeenCalledTimes(1);
    expect(saveDraft.mock.calls[0][0].content).toBe('ab');
  });

  it('任何草稿字段（title/date/media/tags）变化都会触发「正在写…」并写入完整草稿', async () => {
    const saveDraft = await mount();
    await initialize();

    await edit({ title: '标题', date: '2026-02-03', media: [media()], tags: [tag()] });
    expect(statusText()).toBe('正在写…');
    await advance(2000);

    expect(saveDraft).toHaveBeenCalledTimes(1);
    expect(saveDraft.mock.calls[0][0]).toMatchObject({
      title: '标题',
      content: '',
      date: '2026-02-03',
      media: [media()],
      tags: [tag()],
    });

    await edit({ date: '2026-02-04' });
    expect(statusText()).toBe('正在写…');
    await advance(2000);
    expect(saveDraft).toHaveBeenCalledTimes(2);
    expect(saveDraft.mock.calls[1][0].date).toBe('2026-02-04');
  });

  it('写入失败 → 草稿未存（不出现已存），下次兜底触发重试并成功', async () => {
    const saveDraft = (await mount()) as SaveDraftMock;
    saveDraft.mockRejectedValueOnce(new Error('disk full'));
    await initialize();

    await edit({ content: '会失败' });
    await advance(2000);
    expect(saveDraft).toHaveBeenCalledTimes(1);
    expect(statusText()).toBe('草稿未存');
    expect(statusText()).not.toContain('草稿已存');
    expect(autosave().savedAt).toBeNull();

    // 失败后保留编辑状态；下一次兜底触发重试同一份未保存内容。
    await triggerAppState('background');
    expect(saveDraft).toHaveBeenCalledTimes(2);
    expect(saveDraft.mock.calls[1][0].content).toBe('会失败');
    expect(statusText()).toBe('草稿已存 09:05');
  });

  it('AppState background / inactive 立即落盘；active 不触发', async () => {
    const saveDraft = await mount();
    await initialize();

    await edit({ content: '切后台前那句' });
    await triggerAppState('background');
    expect(saveDraft).toHaveBeenCalledTimes(1);
    expect(saveDraft.mock.calls[0][0].content).toBe('切后台前那句');
    expect(statusText()).toBe('草稿已存 09:05');

    await edit({ content: 'inactive 也写' });
    await triggerAppState('inactive');
    expect(saveDraft).toHaveBeenCalledTimes(2);
    expect(saveDraft.mock.calls[1][0].content).toBe('inactive 也写');

    await edit({ content: 'active 不触发' });
    await triggerAppState('active');
    expect(saveDraft).toHaveBeenCalledTimes(2);
    expect(statusText()).toBe('正在写…');
  });

  it('键盘收起（keyboardDidHide）立即落盘；keyboardDidShow 不触发', async () => {
    const saveDraft = await mount();
    await initialize();

    await edit({ content: '收键盘前那句' });
    await triggerKeyboard('keyboardDidShow');
    expect(saveDraft).not.toHaveBeenCalled();

    await triggerKeyboard('keyboardDidHide');
    expect(saveDraft).toHaveBeenCalledTimes(1);
    expect(saveDraft.mock.calls[0][0].content).toBe('收键盘前那句');
    expect(statusText()).toBe('草稿已存 09:05');
  });

  it('键盘收起时写入失败也显示草稿未存', async () => {
    const saveDraft = await mount();
    saveDraft.mockRejectedValueOnce(new Error('write failed'));
    await initialize();

    await edit({ content: '收键盘但失败' });
    await triggerKeyboard('keyboardDidHide');

    expect(saveDraft).toHaveBeenCalledTimes(1);
    expect(statusText()).toBe('草稿未存');
    expect(statusText()).not.toContain('草稿已存');
  });

  it('标题/正文空白且无媒体：任何触发都不写，状态不出现已存', async () => {
    const saveDraft = await mount();
    await initialize();

    await edit({ title: '   ', content: ' \n ' });
    expect(statusText()).toBeNull();

    await advance(2000);
    await triggerAppState('background');
    await triggerKeyboard('keyboardDidHide');
    expect(await flush()).toBe(true);

    expect(saveDraft).not.toHaveBeenCalled();
    expect(statusText()).toBeNull();
  });

  it('写入成功后无变化不重写：background / keyboard / flush 都不再调用 saveDraft', async () => {
    const saveDraft = await mount();
    await initialize();

    await edit({ content: '已存内容' });
    await advance(2000);
    expect(saveDraft).toHaveBeenCalledTimes(1);
    expect(statusText()).toBe('草稿已存 09:05');

    await triggerAppState('background');
    await triggerKeyboard('keyboardDidHide');
    await advance(5000);
    expect(await flush()).toBe(true);

    expect(saveDraft).toHaveBeenCalledTimes(1);
    expect(statusText()).toBe('草稿已存 09:05');
  });

  it('改回上次成功写入的内容：不重复写，状态回到已存', async () => {
    const saveDraft = await mount();
    await initialize();

    await edit({ content: 'A' });
    await advance(2000);
    expect(saveDraft).toHaveBeenCalledTimes(1);

    await edit({ content: 'B' });
    expect(statusText()).toBe('正在写…');
    await edit({ content: 'A' });
    expect(statusText()).toBe('草稿已存 09:05');

    await advance(2000);
    await triggerAppState('background');
    expect(saveDraft).toHaveBeenCalledTimes(1);
  });

  it('刚加载的初始字段不算编辑：initialize 后任何触发都不写，首次编辑才开始防抖', async () => {
    const initial: DraftFields = {
      title: '旧标题',
      content: '旧正文',
      date: '2026-01-02',
      media: [],
      tags: [],
    };
    const saveDraft = await mount({ initial });
    await initialize();

    expect(statusText()).toBeNull();
    await advance(2500);
    await triggerAppState('background');
    await triggerKeyboard('keyboardDidHide');
    expect(await flush()).toBe(true);
    expect(saveDraft).not.toHaveBeenCalled();

    await edit({ content: '旧正文，新一句' });
    expect(statusText()).toBe('正在写…');
    await advance(2000);
    expect(saveDraft).toHaveBeenCalledTimes(1);
    expect(saveDraft.mock.calls[0][0]).toMatchObject({
      title: '旧标题',
      content: '旧正文，新一句',
    });
  });

  it('initialize 之前发生的输入不会丢失：初始化后补上正在写…并防抖落盘', async () => {
    const saveDraft = await mount();
    // 模拟编辑器刚挂载、草稿检查尚未结束时用户已经输入。
    await edit({ content: '抢先输入' });
    expect(statusText()).toBe('正在写…');

    await initialize();
    expect(statusText()).toBe('正在写…');
    await advance(2000);
    expect(saveDraft).toHaveBeenCalledTimes(1);
    expect(saveDraft.mock.calls[0][0].content).toBe('抢先输入');
  });

  it('initialize(loadedFields) 会消化加载期间产生的签名变化，不把加载当成编辑', async () => {
    const saveDraft = await mount();
    const loaded: DraftFields = {
      title: '加载标题',
      content: '加载正文',
      date: '2026-01-02',
      media: [],
      tags: [],
    };
    // 先渲染加载后的字段（effect 会看到签名变化），再以同一份快照初始化。
    await edit(loaded);
    await initialize(loaded);

    expect(statusText()).toBeNull();
    await triggerAppState('background');
    await advance(2000);
    expect(saveDraft).not.toHaveBeenCalled();
  });

  it('初始化前（草稿检查未完成）已有内容：AppState 兜底立即落盘，之后 initialize 不降级为正在写', async () => {
    const saveDraft = await mount();
    await edit({ content: '检查未完成就切后台' });
    expect(statusText()).toBe('正在写…');

    await triggerAppState('background');
    expect(saveDraft).toHaveBeenCalledTimes(1);
    expect(saveDraft.mock.calls[0][0]).toMatchObject({
      id: 'new',
      content: '检查未完成就切后台',
    });
    expect(statusText()).toBe('草稿已存 09:05');

    await initialize();
    expect(statusText()).toBe('草稿已存 09:05');
    await advance(2500);
    await triggerKeyboard('keyboardDidHide');
    await triggerAppState('background');
    expect(saveDraft).toHaveBeenCalledTimes(1);
  });

  it('初始化前已有内容：keyboardDidHide 兜底也立即落盘', async () => {
    const saveDraft = await mount();
    await edit({ content: '检查未完成就收键盘' });
    await triggerKeyboard('keyboardDidHide');
    expect(saveDraft).toHaveBeenCalledTimes(1);
    expect(saveDraft.mock.calls[0][0].content).toBe('检查未完成就收键盘');
    expect(statusText()).toBe('草稿已存 09:05');
  });

  it('初始化前已有内容：flush() 会真正写入并返回成功', async () => {
    const saveDraft = await mount();
    await edit({ content: '检查未完成就离页' });
    expect(await flush()).toBe(true);
    expect(saveDraft).toHaveBeenCalledTimes(1);
    expect(saveDraft.mock.calls[0][0].content).toBe('检查未完成就离页');
    expect(statusText()).toBe('草稿已存 09:05');
  });

  it('初始化前编辑后改回初值：不算 dirty，不写草稿', async () => {
    const saveDraft = await mount();
    await edit({ content: '临时输入' });
    expect(statusText()).toBe('正在写…');
    await edit({ content: '' });
    expect(statusText()).toBeNull();

    expect(await flush()).toBe(true);
    await triggerAppState('background');
    await triggerKeyboard('keyboardDidHide');
    expect(saveDraft).not.toHaveBeenCalled();
  });

  it('initialize 紧跟 pre-init 编辑渲染、在被动 effect 之前调用：仍按基线识别为已编辑', async () => {
    const saveDraft = await mount();
    await act(async () => {
      current!.setFieldsAndInitialize({ content: '被动 effect 跑之前就输入' });
    });
    expect(statusText()).toBe('正在写…');
    await advance(2000);
    expect(saveDraft).toHaveBeenCalledTimes(1);
    expect(saveDraft.mock.calls[0][0].content).toBe('被动 effect 跑之前就输入');
  });

  it('E01-REQ-12 加载基线：旧日记编辑后 2 秒内改回原值不写草稿、不显示已存；再编辑仍保存', async () => {
    const loaded: DraftFields = {
      title: '原题',
      content: '原文',
      date: '2026-01-02',
      media: [],
      tags: [],
    };
    const saveDraft = await mount({ initial: loaded });
    await initialize();

    await edit({ content: '原文X' });
    expect(statusText()).toBe('正在写…');
    await edit({ content: '原文' });
    expect(statusText()).toBeNull();

    await advance(3000);
    await triggerAppState('background');
    await triggerKeyboard('keyboardDidHide');
    expect(await flush()).toBe(true);
    expect(saveDraft).not.toHaveBeenCalled();

    await edit({ content: '原文Y' });
    expect(statusText()).toBe('正在写…');
    await advance(2000);
    expect(saveDraft).toHaveBeenCalledTimes(1);
    expect(saveDraft.mock.calls[0][0].content).toBe('原文Y');
    expect(statusText()).toBe('草稿已存 09:05');

    // 已经成功写过草稿后改回加载值：同样不算 dirty，不再追写/不显示已存。
    await edit({ content: '原文' });
    expect(statusText()).toBeNull();
    await advance(2500);
    await triggerAppState('background');
    expect(saveDraft).toHaveBeenCalledTimes(1);
  });

  it('setBaseline(loadedFields) 后再 initialize：加载值不算编辑，改回加载值也不写', async () => {
    const saveDraft = await mount();
    const loaded: DraftFields = {
      title: '加载标题',
      content: '加载正文',
      date: '2026-01-02',
      media: [],
      tags: [],
    };
    await act(async () => {
      autosave().setBaseline(loaded);
      current!.setFields(loaded);
    });
    await initialize();
    expect(statusText()).toBeNull();

    await edit({ content: '加载正文X' });
    expect(statusText()).toBe('正在写…');
    await edit({ content: '加载正文' });
    expect(statusText()).toBeNull();

    await advance(2500);
    await triggerAppState('background');
    expect(saveDraft).not.toHaveBeenCalled();
  });

  it('写入在途时字段又变化：旧写入成功不显示已存，串行追写最新快照（latest-wins）', async () => {
    const first = deferred<void>();
    const second = deferred<void>();
    const pending = [first, second];
    let index = 0;
    const saveDraft = (await mount({
      saveDraft: () => {
        const next = pending[index];
        index += 1;
        if (!next) throw new Error('unexpected extra write');
        return next.promise;
      },
    })) as SaveDraftMock;
    await initialize();

    await edit({ content: 'A' });
    await advance(2000);
    expect(saveDraft).toHaveBeenCalledTimes(1);
    expect(saveDraft.mock.calls[0][0].content).toBe('A');
    expect(statusText()).toBe('保存中…');

    await edit({ content: 'AB' });
    expect(statusText()).toBe('正在写…');

    // 第一次写入成功，但此时最新内容是 AB：不能显示「草稿已存」。
    await act(async () => {
      first.resolve();
      await first.promise;
    });
    expect(statusText()).not.toContain('草稿已存');
    expect(saveDraft).toHaveBeenCalledTimes(2);
    expect(saveDraft.mock.calls[1][0].content).toBe('AB');
    expect(statusText()).toBe('保存中…');

    await act(async () => {
      second.resolve();
      await second.promise;
    });
    expect(statusText()).toBe('草稿已存 09:05');
    expect(saveDraft).toHaveBeenCalledTimes(2);
  });

  it('并发 flush 调用被串行化：同一内容只写一次，都返回成功', async () => {
    const pending = deferred<void>();
    const saveDraft = await mount({ saveDraft: () => pending.promise });
    await initialize();
    await edit({ content: '同一份' });

    let results: boolean[] = [];
    await act(async () => {
      const first = autosave().flush();
      const second = autosave().flush();
      await Promise.resolve();
      pending.resolve();
      results = await Promise.all([first, second]);
    });

    expect(saveDraft).toHaveBeenCalledTimes(1);
    expect(results).toEqual([true, true]);
    expect(statusText()).toBe('草稿已存 09:05');
  });

  it('flush 失败返回 false 并显示草稿未存', async () => {
    const saveDraft = await mount();
    saveDraft.mockRejectedValueOnce(new Error('nope'));
    await initialize();
    await edit({ content: 'flush 失败' });

    expect(await flush()).toBe(false);
    expect(saveDraft).toHaveBeenCalledTimes(1);
    expect(statusText()).toBe('草稿未存');
  });

  it('suspend 等待在途写入结束，且之后不再自动写入', async () => {
    const pending = deferred<void>();
    const saveDraft = await mount({ saveDraft: () => pending.promise });
    await initialize();
    await edit({ content: '在途内容' });
    await advance(2000);
    expect(saveDraft).toHaveBeenCalledTimes(1);

    let suspendSettled = false;
    let suspendPromise: Promise<void> = Promise.resolve();
    await act(async () => {
      suspendPromise = autosave().suspend();
      void suspendPromise.then(() => {
        suspendSettled = true;
      });
      await Promise.resolve();
    });
    expect(suspendSettled).toBe(false);

    await act(async () => {
      pending.resolve();
      await suspendPromise;
    });
    expect(suspendSettled).toBe(true);
    expect(statusText()).toBe('草稿已存 09:05');

    await triggerAppState('background');
    await triggerKeyboard('keyboardDidHide');
    await advance(2000);
    expect(saveDraft).toHaveBeenCalledTimes(1);
  });

  it('suspend 取消防抖计时；resume 重新排期并落盘', async () => {
    const saveDraft = await mount();
    await initialize();
    await edit({ content: '挂起期间不写' });

    await act(async () => {
      await autosave().suspend();
    });
    await advance(2000);
    await triggerAppState('background');
    expect(saveDraft).not.toHaveBeenCalled();

    await act(async () => {
      autosave().resume();
    });
    expect(statusText()).toBe('正在写…');
    await advance(2000);
    expect(saveDraft).toHaveBeenCalledTimes(1);
    expect(saveDraft.mock.calls[0][0].content).toBe('挂起期间不写');
  });

  it('恢复草稿：用 draft.updatedAt 显示草稿已存 HH:mm，且不重写；之后编辑才再写', async () => {
    const restored: Draft = {
      id: 'new',
      diaryId: null,
      title: '草稿标题',
      content: '草稿正文',
      date: '2026-01-01',
      media: [media()],
      tags: [tag()],
      updatedAt: new Date(2026, 0, 2, 8, 7).getTime(),
    };
    const saveDraft = await mount();
    await act(async () => {
      current!.setFields(pickDraftFields(restored));
      autosave().markRestored(restored);
    });

    expect(statusText()).toBe('草稿已存 08:07');
    expect(autosave().savedAt).toBe(restored.updatedAt);

    await triggerAppState('background');
    await triggerKeyboard('keyboardDidHide');
    await advance(2500);
    expect(await flush()).toBe(true);
    expect(saveDraft).not.toHaveBeenCalled();

    await edit({ content: '草稿正文，续写' });
    expect(statusText()).toBe('正在写…');
    await advance(2000);
    expect(saveDraft).toHaveBeenCalledTimes(1);
    expect(saveDraft.mock.calls[0][0]).toMatchObject({
      title: '草稿标题',
      content: '草稿正文，续写',
      date: '2026-01-01',
      media: [media()],
      tags: [tag()],
    });
  });

  it('恢复草稿后编辑再改回草稿原值：回到草稿已存时间，不重写', async () => {
    const restored: Draft = {
      id: 'new',
      diaryId: null,
      title: '草稿标题',
      content: '草稿正文',
      date: '2026-01-01',
      media: [],
      tags: [],
      updatedAt: new Date(2026, 0, 2, 8, 7).getTime(),
    };
    const saveDraft = await mount();
    await act(async () => {
      current!.setFields(pickDraftFields(restored));
      autosave().markRestored(restored);
    });

    await edit({ content: '草稿正文，改了' });
    expect(statusText()).toBe('正在写…');
    await edit({ content: '草稿正文' });
    expect(statusText()).toBe('草稿已存 08:07');

    await advance(2500);
    await triggerAppState('background');
    await triggerKeyboard('keyboardDidHide');
    expect(saveDraft).not.toHaveBeenCalled();
  });

  it('空内容再编辑：清空后取消防抖，不写空草稿，状态不显示已存', async () => {
    const saveDraft = await mount();
    await initialize();

    await edit({ content: '先写一点' });
    expect(statusText()).toBe('正在写…');
    await edit({ content: '', title: '', media: [] });
    expect(statusText()).toBeNull();

    await advance(2000);
    await triggerAppState('background');
    await triggerKeyboard('keyboardDidHide');
    expect(await flush()).toBe(true);
    expect(saveDraft).not.toHaveBeenCalled();
  });
});
