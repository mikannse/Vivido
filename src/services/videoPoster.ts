// 视频海报（封面）的持久化协调：确定性文件存在性检查 + 按 media id 的并发去重。
//
// 生成本身（expo-video 的 generateThumbnailsAsync → expo-image 显示 → view-shot 截图）
// 需要 React 组件生命周期，留在 VideoPoster.tsx；这里只放与组件无关、可单测的
// 文件检查与 in-flight 注册表，确保同一 media id 并发请求只触发一次生成。
import { getInfoAsync } from 'expo-file-system/legacy';
import { getVideoPosterUri } from './storage';

// 进行中的补全任务：media id → 共享 Promise。任务结束（成功或失败）后在 finally
// 清理，失败不会永久缓存，下一次挂载/请求可以重试；成功也不留内存缓存——
// 确定性文件存在与否才是「已有海报」的事实来源（旧 diary 对象也能据此复用）。
const inFlightByMediaId = new Map<string, Promise<string | null>>();

/**
 * 同一 media id 的并发请求共享一次任务；第一个调用方执行 task，其余调用方
 * await 同一个 Promise（因此只会有一次 generateThumbnailsAsync）。
 * 任务抛错/返回 null 都解析为 null，并清掉注册表。没有 media id 时不参与去重。
 */
export const runVideoPosterTask = (
  mediaId: string,
  task: () => Promise<string | null>,
): Promise<string | null> => {
  if (!mediaId) return Promise.resolve(null);

  const existing = inFlightByMediaId.get(mediaId);
  if (existing) return existing;

  let running: Promise<string | null>;
  try {
    // 同步启动 task（调用方发出请求即开始生成）；.finally 在 microtask 里执行，
    // 届时注册表已经写入，不会出现「先清理后写入」导致条目泄漏。
    running = Promise.resolve(task())
      .catch((error: unknown) => {
        console.warn('Failed to generate video poster:', error);
        return null;
      })
      .finally(() => {
        if (inFlightByMediaId.get(mediaId) === running) {
          inFlightByMediaId.delete(mediaId);
        }
      });
  } catch (error) {
    console.warn('Failed to generate video poster:', error);
    return Promise.resolve(null);
  }
  inFlightByMediaId.set(mediaId, running);
  return running;
};

/** 是否已有该 media id 的海报请求在途（诊断/测试用）。 */
export const isVideoPosterInFlight = (mediaId: string): boolean => inFlightByMediaId.has(mediaId);

/**
 * 确定性海报文件是否已经存在。存在时返回其 URI，可直接复用而无需生成；
 * 检查失败按「不存在」处理（交给生成/回退路径，不阻断显示）。
 */
export const findStoredVideoPoster = async (mediaId: string): Promise<string | null> => {
  if (!mediaId) return null;
  const uri = getVideoPosterUri(mediaId);
  try {
    const info = await getInfoAsync(uri);
    return info.exists ? uri : null;
  } catch (error) {
    console.warn('Failed to check stored video poster:', error);
    return null;
  }
};
