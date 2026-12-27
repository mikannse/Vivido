import type { MediaItem } from '../types';

// 尺寸单位为 dp。预览和导出共用这些尺寸，纸张不跟随系统字体缩放。
export const PAPER = {
  inset: 26,
  frame: 5,
  gap: 9,
  body: 29,
  title: 40,
  header: 64,
  footer: 58,
};

export type Photo = Pick<MediaItem, 'id' | 'uri'> & { ratio: number };
type Row =
  | { type: 'title' | 'body'; text: string }
  | { type: 'photos'; photos: Photo[]; tape: 'hero' | 'corner' | null };
export type PaperRow = Row & { height: number; gap: number };
export type PaperPage = { rows: PaperRow[]; height: number };

// 原生截图先分配 ARGB 位图，再压缩。每页最多约 30 MiB，并限制单边像素。
export function captureLimit(width: number, scale: number) {
  const pixels = Math.ceil(width * scale);
  return Math.floor(Math.min(7800, 7_800_000 / pixels) / scale);
}

export function layoutJournal(
  width: number,
  limit: number,
  title: string[],
  body: string[],
  photos: Photo[],
): PaperPage[] {
  const base = PAPER.header + PAPER.footer;
  const pages: PaperPage[] = [{ rows: [], height: base }];
  let page = pages[0];
  function add(row: Row, height: number, gap: number) {
    if (page.rows.length && page.height + gap + height > limit) {
      page = { rows: [], height: base };
      pages.push(page);
    }
    if (!page.rows.length) gap = 0;
    page.rows.push({ ...row, height, gap });
    page.height += gap + height;
  }
  function album(items: Photo[], tape: 'hero' | 'corner' | null, gap: number) {
    const inner = width - 2 * PAPER.inset - PAPER.gap * (items.length - 1);
    const imageWidth = inner - 2 * items.length * PAPER.frame;
    const height = Math.ceil(imageWidth / items.reduce((sum, p) => sum + p.ratio, 0));
    add(
      { type: 'photos', photos: items, tape },
      Math.min(limit - base, height + 2 * PAPER.frame),
      gap,
    );
  }
  title.forEach((text) => add({ type: 'title', text }, PAPER.title, 0));
  if (photos.length) album([photos[0]], 'hero', 22);
  body.forEach((text, i) => add({ type: 'body', text }, PAPER.body, i ? 0 : 17));
  // 相邻竖图以等高双列展示，横图独占一行，不改变用户的照片顺序。
  for (let i = 1; i < photos.length;) {
    const pair = photos[i].ratio <= 1 && photos[i + 1]?.ratio <= 1;
    const count = pair ? 2 : 1;
    album(photos.slice(i, i + count), i === 1 ? 'corner' : null, i === 1 ? 26 : 12);
    i += count;
  }
  return pages;
}
