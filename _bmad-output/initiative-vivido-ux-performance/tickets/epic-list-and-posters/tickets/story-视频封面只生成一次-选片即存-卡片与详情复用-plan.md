---
title: '视频封面只生成一次：选片即存，卡片与详情复用'
type: feature
ticket: 2
created: '2026-12-19'
status: in-progress
baseline_revision: '9274c03315de30ddec950a181d73cb1c06d4c403'
route: full
route_source: auto
risk: medium
review: ''
review_source: ''
lenses_ran: []
review_loop_iteration: 0
context:
  - src/components/VideoPoster.tsx
  - src/components/TimelineCard.tsx
  - src/components/CarouselCard.tsx
  - src/screens/DetailScreen.tsx
  - src/screens/EditorScreen.tsx
  - src/services/storage.ts
  - src/services/database.ts
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E05-REQ-06, E05-REQ-07, E05-REQ-08, E05-REQ-09, E05-REQ-10, E05-REQ-11, E05-REQ-12, INV-1, INV-5, INV-6, OKR-5

**Problem:** Newly selected videos carry no `thumbnail`; every video card or Detail mount then creates a player and runs `generateThumbnailsAsync([0.1])` just to show an in-memory image, so returning to a page regenerates the cover again. Old videos without thumbnails also regenerate each time. Selected/abandoned videos leave no managed cover lifecycle.

**Approach:** Generate a poster once, persist it as a JPEG in the existing media directory, and store its URI in the existing `media.thumbnail` field: at selection time for new videos, and on first card/Detail display for old videos without one. Reuse the stored thumbnail without creating a generating player; fall back gracefully on failure; delete poster files with removed videos/diaries or abandoned selection; dedupe concurrent requests by media id.

## Boundaries & Constraints

**Always:** INV-1 — old diaries/videos without a thumbnail remain usable and openable. INV-5 — record before/after generation counts and show they drop. INV-6 — typecheck and tests green. Persist via existing `media.thumbnail` only (no new columns); poster files live in the app media directory; backup export/import of `media.thumbnail` keeps working. Generation happens only for video. Failure must keep video usable with the existing 「视频 / 点击播放」 fallback and never block opening/playback. Delete the stored poster when a diary or video is deleted (along with the existing `deleteDiaryMedia` path). Delete temporary posters when a newly selected video is removed or the edit is discarded; keep them while a draft is kept/restored. Concurrent requests for the same missing poster (e.g. card + detail, or two cards) cause exactly one `generateThumbnailsAsync` call.

**Never:** No image thumbnails/resizing, no video transcoding, no layout redesign, no accessibility work. Do not change media ordering, playback, diary save/delete/backup semantics. Do not add native dependencies or require a rebuild beyond already installed `react-native-view-shot`/`expo-video`/`expo-image`; do not add a new DB column/schema. Do not generate posters in `MediaViewer` or `MediaPicker` display (they only consume the stored thumbnail); "first show" generation is only where `enableGeneratedThumbnail` is already enabled (TimelineCard, CarouselCard, Detail). Selection-time generation is a separate Editor responsibility.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E05-REQ-06 | video selected | user picks a video in Editor | one poster is generated and attached as `media.thumbnail`; after saving it is persisted on the media row and is a real file path under the media dir; survives app restart | generation failure leaves no thumbnail, video still selectable/savable |
| E05-REQ-07 | old video first shown | `media.thumbnail` absent, card/Detail mounts | generate once, persist file + update `media.thumbnail`; later mounts reuse it | failure returns to fallback, no crash |
| E05-REQ-08 | stored poster | card/Detail mounts with `thumbnail` | no generating player / zero `generateThumbnailsAsync`; shows stored URI | — |
| E05-REQ-09 | generation failure | `generateThumbnailsAsync` rejects or capture fails | fallback poster shown; video still opens/plays; no corrupt DB state | catch and log; retry allowed on a later mount |
| E05-REQ-10 | delete diary / remove video + save | diary deleted; existing media removed via edit | all deleted video poster files are removed (via `deleteDiaryMedia` / removedMedia) | failures already swallowed by deleteMedia |
| E05-REQ-11 | unsaved poster | remove newly selected video, or 放弃/丢弃 the diary/draft | its temporary poster file is deleted; no leftover file; original saved posters NOT deleted | safe if file already gone |
| E05-REQ-12 | concurrent first show | two views request the same missing poster simultaneously | one generation attempt; both settle to same stored URI | failure shared; registry clears for retry |
| INV-1 | legacy data | existing diary/video, no thumbnail, or backup import with/without thumbnail | still readable; thumbnail round-trips; old videos work | fallback |
| INV-5 | measurement | before → after harness | before: every mount generates (2 mounts = 2 calls). After: first show 1 call, subsequent mounts 0; record counts | — |
| INV-6 | checks | done | typecheck + tests pass | — |
| OKR-5 | outcome | repeated card/detail mounts | generation count drops; stored poster reused; cleanup works | — |

</frozen-after-approval>

## Code Map

- `src/components/VideoPoster.tsx` — current `shouldGenerateThumbnail` / `useVideoPlayer` / `generateThumbnailsAsync` / generated SharedRef state / fallback UI. This is the natural owner for "missing poster → generate → persist → display" and for reuse short-circuit. Add optional `mediaId` and a persisted-thumbnail callback; allow capture of the generated image with `captureRef` (or a dedicated helper) without including the play overlay in the poster.
- `src/components/TimelineCard.tsx` (single-video card, ~169-174) & `CarouselCard.tsx` (~50-55) — pass the video `id` (and any callback) into `VideoPoster` so old videos can persist by media id. Keep `enableGeneratedThumbnail` only on these and Detail. Do not enable it in MediaPicker/MediaViewer.
- `src/screens/DetailScreen.tsx` — video media item (~around 255 after E02.2); pass `mediaId={item.id}`; on a generated/persisted poster, update the displayed diary's media thumbnail (and/or rely on the local VideoPoster state + DB). Keep delete using current media so poster is removed.
- `src/screens/EditorScreen.tsx` — `pickImage` (~413-441) creates new MediaItems with no thumbnail. Start selection-time poster generation for **new video picks** (only), update the `media` state's thumbnail when persisted. Add cleanup for removed newly selected videos and for 放弃/丢弃 paths; keep 存草稿退出 and restored drafts (do not delete their poster). Existing `handleSave` copies media, writes thumbnail, and calls `deleteDiaryMedia(removedMedia)` on edit; existing `Discard` path deletes draft. Keep E01's autosave/status behavior intact.
- `src/services/storage.ts` — existing `saveMedia`, `deleteMedia`, `deleteDiaryMedia`; add poster path/save helper if useful (e.g. `savePoster`, `getVideoPosterFileName`); `deleteDiaryMedia` already deletes `thumbnail` files.
- `src/services/database.ts` — add a small media thumbnail update helper (e.g. `updateMediaThumbnail(mediaId, thumbnailUri)`); no schema change. Verify whether it should bump E02.1's diary-data revision (a media thumbnail change is a diary write; ensure no regeneration loop). Keep draft save/delete semantics unchanged.
- New `src/services/videoPoster.ts` (suggested) — media-id-keyed in-flight registry (dedupe concurrent requests), deterministic poster filename (`video-poster-${mediaId}.jpg`), persist captured image to media dir, optional failure/cleanup helpers. No React hooks here so dedupe can be unit tested.
- `react-native-view-shot` is already installed (used by `src/services/share.ts`) and is the likely way to persist the generated `VideoThumbnail` shared image (capture an `expo-image` Image view → move/copy temp file into `media/`). No new native deps.
- Tests — new `tests/video-poster*.test.tsx`/`.ts`. Mock `expo-video`, `expo-image`, `react-native-view-shot`, storage/database. Cover matrix rows; measurement is call counts, not device timing.

## Tasks & Acceptance

**Execution:**
- [ ] `src/services/videoPoster.ts` (new) — dedupe registry keyed by media id; poster path/persistence helpers (JPEG in media dir); failure resolution and cleanup so a failed request can be retried; no successful re-generation when a stored URI exists. Keep temp vs committed cleanup derivable from media ids/thumbnails.
- [ ] `src/services/database.ts` — add media thumbnail persistence helper (only update the media row); consider revision bump tied to E02.1; no schema change. `src/services/storage.ts` — any poster save/delete helpers. Ensure backup thumbnail paths remain untouched.
- [ ] `src/components/VideoPoster.tsx` — when a stored thumbnail exists, display it and never create a generating player/call generateThumbnailsAsync. When missing + enabled, generate once via the registry, persist to file + DB/callback, then display; on any failure fall back. Undo/suppress duplicate effects; handle unmount/cancellation safely; expose stable testIDs/state for tests. Capture only the image layer if view-shot is used.
- [ ] `TimelineCard.tsx`, `CarouselCard.tsx`, `DetailScreen.tsx`, `MediaPicker`/`MediaViewer` — pass media ids / callbacks for generation where enabled; ensure MediaPicker/MediaViewer do NOT enable generation; update displayed state after persistence; no regression to E02.2 progress/content.
- [ ] `EditorScreen.tsx` — generate+persist poster at video selection for new picks; wire `onPosterGenerated` into media state; cleanup temp posters for removed new videos and 放弃/丢弃 paths matched against `originalMedia`; keep draft (存草稿退出/restore) and successful save/delete intact; preserve E01 behavior/tests.
- [ ] Tests — cover all matrix rows: selected video generates+persists; old missing poster first-show once; stored thumbnail zero calls; concurrent dedupe (one generate); failure fallback; cleanup on delete/remove/放弃; draft keep doesn't delete; backup thumbnail roundtrip unchanged; DB thumbnail helper updates row; verify `deleteDiaryMedia` includes poster thumbnail.
- [ ] Record baseline 2 mounts → 2 calls and after (1 first + 0 remount) in Implementation Notes.

**Acceptance Criteria:**
- E05-REQ-06..12 / INV-1: all matrix rows pass via unit/component tests + code inspection.
- OKR-5 / INV-5: first missing-poster mount causes exactly one generation, subsequent mounts zero; record before/after counts and file/DB evidence in the notes.
- INV-6: `npm run typecheck`, full `npm test -- --ci`, lint and Prettier pass.

## Implementation Notes

## Plan Change Log

## Review Triage Log

## Design Notes

- **Persisting a native thumbnail.** `generateThumbnailsAsync` returns a `VideoThumbnail` shared ref, not a file. `react-native-view-shot`'s `captureRef` is already available; render the generated image in an `expo-image` `Image` (inside a simple capture wrapper with `collapsable={false}`), wait for its `onLoad`, capture JPEG to a temp file, then copy it into the media directory with a deterministic name derived from the media id (`video-poster-${mediaId}.jpg`) and store that URI in `thumbnail`. Do not capture the play-button overlay. Clean the temp capture file. Failure at any step returns null, leaves no thumbnail, and shows fallback.
- **Dedupe.** Module-level `Map<mediaId, Promise<string|null>>`; the first caller performs generate → capture → persist → update DB; other concurrent callers await the same promise and then adopt the URI. Delete the map entry in `finally` (failures must be retryable). After success, a local state URI + DB `thumbnail` ensures subsequent mounts short-circuit. `mediaId` should be required for persistence; keep old prop-only callers working gracefully.
- **Selection path.** When `pickImage` produces new video assets, Editor must own poster generation for them (e.g. an offscreen `VideoPoster`/generator host with `enableGeneratedThumbnail`, or a dedicated selection generator) — MediaPicker display itself must remain pass-through. When each poster is saved, update that media item's `thumbnail` in Editor state (use the media id, not index, to avoid races). New items have UUID ids.
- **Temporary cleanup rule.** Temporary posters are video thumbnails for media ids not present in `originalMedia` (for a new diary `originalMedia = []`). Remove-on-unselect and discard paths delete those files only; committed originals must never be deleted by an unsaved edit. `放弃`/`丢弃` also clear the draft; `存草稿退出`/auto-saved drafts keep their posters. On successful save, all current media become committed; on editing save, `removedMedia` (use the current/original item including its thumbnail) passes to `deleteDiaryMedia`.
- **Revision interaction.** Weigh whether `updateMediaThumbnail` should bump E02.1's diary revision: bumping makes Home reload and see the persisted field; without bumping, local VideoPoster state handles current mount but a remount of Home without reload could still carry an old diary object. If bumping, ensure no loop (after reload the thumbnail is present → no generation). Avoid bumping for ordinary draft writes.
- **Tests & mocks.** `expo-video` useVideoPlayer returns a fake with `generateThumbnailsAsync`, `release`; `expo-image` can be a simple host; `react-native-view-shot.captureRef` mocked to resolve a tmp URI; `expo-file-system/legacy` memory mock can assert file copies/deletes. Keep assertions on calls and stored state rather than native rendering.

## Verification

**Commands:**
- `npx jest tests/video-poster --runInBand` — expected: all pass
- `npm run typecheck` — expected: exit 0
- `npm test -- --ci` — expected: all suites pass
- `npm run lint -- --max-warnings=0` — expected: exit 0 on touched files

**Manual checks (if no CLI):**
- Select a video → a poster appears and is written to media; save and relaunch → same poster reused, no generation. An old uncached video opens correctly and gets one poster; repeated navigation uses it. Force generation failure → fallback 「视频 / 点击播放」 still opens playback; delete diary/video removes poster; remove/discard new video removes its temp poster.
