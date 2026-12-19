import type { Draft } from '../services/database';
import type { MediaItem, Tag } from '../types';

/** 组成一份草稿的字段（与 drafts 表保存的字段形状一致）。 */
export interface DraftFields {
  title: string;
  content: string;
  date: string;
  media: MediaItem[];
  tags: Tag[];
}

/**
 * 草稿保存状态机对外暴露的展示状态。
 * - idle: 尚未编辑或当前为空内容，不显示状态
 * - dirty: 有尚未落盘的编辑（「正在写…」）
 * - saving: 一次 saveDraft 调用正在进行（「保存中…」）
 * - saved: 最近一次真实写入成功（「草稿已存 HH:mm」）
 * - error: 最近一次写入失败（「草稿未存」）
 */
export type DraftSaveStatus =
  | { kind: 'idle' }
  | { kind: 'dirty' }
  | { kind: 'saving' }
  | { kind: 'saved'; savedAt: number }
  | { kind: 'error' };

const normalizeMedia = (media: MediaItem[]): unknown[] =>
  media.map((item) => [
    item.id,
    item.type,
    item.uri,
    item.thumbnail ?? null,
    item.fileName ?? null,
    item.mimeType ?? null,
    item.position ?? null,
  ]);

const normalizeTags = (tags: Tag[]): unknown[] =>
  tags.map((tag) => [tag.id, tag.name, tag.color, tag.createdAt]);

/**
 * 草稿写入身份 = 字段内容的稳定签名。
 * 与上次成功写入（或恢复草稿）的签名相同即视为无变化，不重复写入。
 */
export const getDraftSignature = (fields: DraftFields): string =>
  JSON.stringify([
    fields.title,
    fields.content,
    fields.date,
    normalizeMedia(fields.media),
    normalizeTags(fields.tags),
  ]);

/** 标题、正文（忽略纯空白）与媒体全为空时，永远不写草稿。 */
export const hasDraftContent = (fields: DraftFields): boolean =>
  fields.title.trim().length > 0 || fields.content.trim().length > 0 || fields.media.length > 0;

/** 本地时间 HH:mm（两位补零），与写入 drafts.updatedAt 的时间戳同源。 */
export const formatDraftSavedTime = (updatedAt: number): string => {
  const date = new Date(updatedAt);
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
};

export const getDraftStatusText = (status: DraftSaveStatus): string | null => {
  switch (status.kind) {
    case 'dirty':
      return '正在写…';
    case 'saving':
      return '保存中…';
    case 'saved':
      return `草稿已存 ${formatDraftSavedTime(status.savedAt)}`;
    case 'error':
      return '草稿未存';
    case 'idle':
    default:
      return null;
  }
};

export const pickDraftFields = (draft: Draft): DraftFields => ({
  title: draft.title,
  content: draft.content,
  date: draft.date,
  media: draft.media,
  tags: draft.tags,
});

export const buildDraft = (params: {
  id: string;
  diaryId: string | null;
  fields: DraftFields;
  updatedAt: number;
}): Draft => ({
  id: params.id,
  diaryId: params.diaryId,
  title: params.fields.title,
  content: params.fields.content,
  date: params.fields.date,
  media: params.fields.media.map((item) => ({ ...item })),
  tags: params.fields.tags.map((tag) => ({ ...tag })),
  updatedAt: params.updatedAt,
});
