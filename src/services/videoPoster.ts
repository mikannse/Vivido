// 视频海报（封面）的持久化协调：确定性文件存在性检查 + 按 media id 的并发去重。
//
// 生成本身（expo-video 的 generateThumbnailsAsync → expo-image 显示 → view-shot 截图）
// 需要 React 组件生命周期，留在 VideoPoster.tsx；这里只放与组件无关、可单测的
// 文件检查与 in-flight 注册表，确保同一 media id 并发请求只触发一次生成。
import { getInfoAsync } from 'expo-file-system/legacy';
import { getVideoPosterUri } from './storage';

/**
 * 单次补全任务的整体上限（与 VideoPoster 的 8s onDisplay 闸门同一量级）。
 * 原生 generateThumbnailsAsync / captureRef / 文件复制 / DB 写入任一环节卡住时，
 * 任务必须按时 settle 为 null 并清掉 in-flight 注册表：Editor 的保存 / 存草稿退出 /
 * 放弃都在等这些任务，不能被一个永不返回的 native Promise 永久拖住；清除后下一次
 * 挂载/请求可重新尝试（不永久缓存失败）。
 */
export const VIDEO_POSTER_TASK_TIMEOUT_MS = 10000;

// 进行中的补全任务：media id → 共享 Promise。任务结束（成功或失败）后在 finally
// 清理，失败不会永久缓存，下一次挂载/请求可以重试；成功也不留内存缓存——
// 确定性文件存在与否才是「已有海报」的事实来源（旧 diary 对象也能据此复用）。
const inFlightByMediaId = new Map<string, Promise<string | null>>();

/**
 * 同一 media id 的并发请求共享一次任务；第一个调用方执行 task，其余调用方
 * await 同一个 Promise（因此只会有一次 generateThumbnailsAsync）。
 * 任务抛错/返回 null/超过 timeoutMs 都解析为 null，并清掉注册表（超时后下一次
 * 请求可以重新发起；底层被弃置的 task 由 VideoPoster 的 aborted 标记自行清理）。
 * 没有 media id 时不参与去重。
 */
export const runVideoPosterTask = (
  mediaId: string,
  task: () => Promise<string | null>,
  timeoutMs: number = VIDEO_POSTER_TASK_TIMEOUT_MS,
): Promise<string | null> => {
  if (!mediaId) return Promise.resolve(null);

  const existing = inFlightByMediaId.get(mediaId);
  if (existing) return existing;

  let running!: Promise<string | null>;
  let settled = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let resolve!: (value: string | null) => void;

  const finish = (value: string | null): void => {
    if (settled) return;
    settled = true;
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    if (inFlightByMediaId.get(mediaId) === running) {
      inFlightByMediaId.delete(mediaId);
    }
    resolve(value);
  };

  running = new Promise<string | null>((res) => {
    resolve = res;
  });
  // 同步写注册表：之后 task 若同步抛错 / 同步调用 finish，判断也能命中自己。
  inFlightByMediaId.set(mediaId, running);

  timer = setTimeout(() => {
    timer = null;
    if (settled) return;
    console.warn('Video poster task timed out:', mediaId);
    finish(null);
  }, timeoutMs);

  try {
    Promise.resolve(task()).then(
      (value) => finish(value ?? null),
      (error: unknown) => {
        console.warn('Failed to generate video poster:', error);
        finish(null);
      },
    );
  } catch (error) {
    console.warn('Failed to generate video poster:', error);
    finish(null);
  }

  return running;
};

/** 是否已有该 media id 的海报请求在途（诊断/测试用）。 */
export const isVideoPosterInFlight = (mediaId: string): boolean => inFlightByMediaId.has(mediaId);

/**
 * 给定的 thumbnail URI 是否真的指向一个存在的文件。缺失/检查失败按不可用处理：
 * 调用方应把该 URI 当作「没有海报」→ 走确定性文件查找/重新生成/fallback，
 * 绝不把损坏引用直接渲染成空白。
 */
export const isVideoPosterFileAvailable = async (uri: string): Promise<boolean> => {
  if (!uri) return false;
  try {
    const info = await getInfoAsync(uri);
    return Boolean(info.exists);
  } catch (error) {
    console.warn('Failed to check video poster file:', error);
    return false;
  }
};

/**
 * 确定性海报文件是否已经存在。存在时返回其 URI，可直接复用而无需生成；
 * 检查失败按「不存在」处理（交给生成/回退路径，不阻断显示）。
 */
export const findStoredVideoPoster = async (mediaId: string): Promise<string | null> => {
  if (!mediaId) return null;
  const uri = getVideoPosterUri(mediaId);
  return (await isVideoPosterFileAvailable(uri)) ? uri : null;
};
