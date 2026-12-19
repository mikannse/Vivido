---
title: '视频封面只生成一次：选片即存，卡片与详情复用'
type: feature
ticket: 2
created: '2026-12-19'
status: in-review
baseline_revision: '9274c03315de30ddec950a181d73cb1c06d4c403'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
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
- [x] `src/services/videoPoster.ts` (new) — dedupe registry keyed by media id; poster path/persistence helpers (JPEG in media dir); failure resolution and cleanup so a failed request can be retried; no successful re-generation when a stored URI exists. Keep temp vs committed cleanup derivable from media ids/thumbnails.
- [x] `src/services/database.ts` — add media thumbnail persistence helper (only update the media row); consider revision bump tied to E02.1; no schema change. `src/services/storage.ts` — any poster save/delete helpers. Ensure backup thumbnail paths remain untouched.
- [x] `src/components/VideoPoster.tsx` — when a stored thumbnail exists, display it and never create a generating player/call generateThumbnailsAsync. When missing + enabled, generate once via the registry, persist to file + DB/callback, then display; on any failure fall back. Undo/suppress duplicate effects; handle unmount/cancellation safely; expose stable testIDs/state for tests. Capture only the image layer if view-shot is used.
- [x] `TimelineCard.tsx`, `CarouselCard.tsx`, `DetailScreen.tsx`, `MediaPicker`/`MediaViewer` — pass media ids / callbacks for generation where enabled; ensure MediaPicker/MediaViewer do NOT enable generation; update displayed state after persistence; no regression to E02.2 progress/content.
- [x] `EditorScreen.tsx` — generate+persist poster at video selection for new picks; wire `onPosterGenerated` into media state; cleanup temp posters for removed new videos and 放弃/丢弃 paths matched against `originalMedia`; keep draft (存草稿退出/restore) and successful save/delete intact; preserve E01 behavior/tests.
- [x] Tests — cover all matrix rows: selected video generates+persists; old missing poster first-show once; stored thumbnail zero calls; concurrent dedupe (one generate); failure fallback; cleanup on delete/remove/放弃; draft keep doesn't delete; backup thumbnail roundtrip unchanged; DB thumbnail helper updates row; verify `deleteDiaryMedia` includes poster thumbnail.
- [x] Record baseline 2 mounts → 2 calls and after (1 first + 0 remount) in Implementation Notes.

**Acceptance Criteria:**
- E05-REQ-06..12 / INV-1: all matrix rows pass via unit/component tests + code inspection.
- OKR-5 / INV-5: first missing-poster mount causes exactly one generation, subsequent mounts zero; record before/after counts and file/DB evidence in the notes.
- INV-6: `npm run typecheck`, full `npm test -- --ci`, lint and Prettier pass.

## Implementation Notes

Implemented 2026-12-19 on the working tree (plan baseline `9274c03`; HEAD at implementation start `dc65165`). Touched: `src/components/VideoPoster.tsx`, `src/components/TimelineCard.tsx`, `src/components/CarouselCard.tsx`, `src/screens/DetailScreen.tsx`, `src/screens/EditorScreen.tsx`, `src/services/storage.ts`, `src/services/database.ts` (`updateMediaThumbnail` helper only), new `src/services/videoPoster.ts`, `src/hooks/useDraftAutosave.ts` (optional explicit flush snapshot), new tests, this plan. No new dependencies, no new DB column/schema, no changes to App/Home/Discovery; `MediaPicker`/`MediaViewer` were left untouched because they already consume `thumbnail` and never enable generation.

### Changes

- **`src/services/storage.ts`** — deterministic poster path: `getVideoPosterFileName(mediaId)` → `video-poster-<sanitized mediaId>.jpg`, `getVideoPosterUri(mediaId)` → `MEDIA_DIR + name` (safe chars `[A-Za-z0-9._-]`, others → `_`). `saveVideoPoster(mediaId, sourceUri)` ensures the media dir, copies the view-shot temp file to the deterministic path, and always deletes the temp file in `finally` (copy failure still rejects for fallback). `deleteVideoPoster(mediaId)` uses the existing error-swallowing `deleteMedia`. `deleteDiaryMedia` now also deletes the deterministic poster for every `video` item (deduped by URI so a `thumbnail` equal to that path is deleted once); existing `uri` + `thumbnail` deletion is unchanged.
- **`src/services/videoPoster.ts` (new)** — React-free coordination: `runVideoPosterTask(mediaId, task)` keeps a module-level `Map<mediaId, Promise<string|null>>`; first caller starts the task synchronously, concurrent callers await the same Promise, errors resolve to `null` (logged), and `.finally` removes the entry so a failure/cancel is retryable and success is not permanently cached. `findStoredVideoPoster(mediaId)` checks the deterministic file via `getInfoAsync` (error → `null`); the file is the source of truth for stale diary objects. `isVideoPosterInFlight` for diagnostics/tests.
- **`src/services/database.ts`** — `updateMediaThumbnail(mediaId, thumbnailUri): Promise<boolean>`: `UPDATE media SET thumbnail = ? WHERE id = ? AND (thumbnail IS NULL OR thumbnail != ?)`; returns `changes > 0` and only then bumps E02.1's `diaryDataVersion` (one Home reload, then the reloaded diary carries `thumbnail` so no loop; unchanged value / unknown id → no bump). No change to create/update/delete/draft/backup SQL. Editor's unpublished new media has no media row, so Editor passes `persistThumbnailToDatabase={false}` and never calls this helper.
- **`src/components/VideoPoster.tsx`** — split into two layers. Outer `VideoPoster` handles display + stored-file lookup + local state and **does not call `useVideoPlayer` at all** unless generation is actually needed: `thumbnailUri` present → static `expo-image` (zero player/generate/capture); missing + enabled + `mediaId` → `findStoredVideoPoster` first (found → show deterministic URI, write DB if enabled, callbacks); still missing → mount inner `GeneratingVideoPoster`. Inner (only there `useVideoPlayer(videoUri)` runs) does: `generateThumbnailsAsync([0.1], {maxWidth:1200,maxHeight:1200})` → `setGeneratedThumbnail(sharedRef)` inside a `collapsable={false}` capture `View` whose **only** child is an `expo-image` with `transition={0}`/`onDisplay` → wait for `onDisplay` (8 s timeout) → `captureRef(captureNodeRef, {format:'jpg', quality:0.9, result:'tmpfile'})` → `saveVideoPoster` → optionally `updateMediaThumbnail` → callbacks. Play overlay is a sibling outside the capture node. Props added: `mediaId`, `persistThumbnailToDatabase` (default true), `onPosterPersisted(uri)`, `onPosterSettled(uri|null)`; legacy no-`mediaId` callers keep the old in-memory SharedRef display (no capture, no file). New `testID`s: `video-poster`, `video-poster-image`, `video-poster-generated-image`, `video-poster-capture`, `video-poster-fallback`, `video-poster-overlay`. Cancellation is a per-effect flag: unmount/`mediaId` change resolves the `onDisplay` gate, releases the SharedRef, settles the shared task as `null` (followers don't hang); a poster persisted after cancellation is deleted; `.finally` clears the in-flight entry. Local poster state is keyed by `mediaId|videoUri`, so a reused instance never shows a previous video's poster.
- **`TimelineCard` / `CarouselCard`** — pass `mediaId` (the actual `MediaItem.id`) into their existing `enableGeneratedThumbnail` `VideoPoster`; no markup/layout change; `enableGeneratedThumbnail` remains only on these two + Detail (never in MediaPicker/MediaViewer).
- **`EditorScreen`** — selection-time path: after `pickImage` builds new items, only new `video` items are queued as `PosterJob {mediaId, videoUri}`; the queue renders a 320×240 offscreen `VideoPoster` host (`position:absolute; left:-1000; top:0`, `pointerEvents="none"`, real non-zero size, no `opacity:0`/0×0) as a sibling of `KeyboardAvoidingView` (which clips overflow). Success updates `media` by id (`onPosterPersisted`) and removes the job (`onPosterSettled`); failure leaves no thumbnail. `mediaRef`/`originalMediaRef` are kept in sync for async callbacks. `handleMediaChange`: removing a new (not in `originalMedia`) video removes its job, resolves its wait, deletes its deterministic poster; original saved videos' posters are never deleted by an unsaved edit. 放弃 (`handleDiscardAndLeave`): after draft deletion succeeds, waits pending poster tasks (bounded by the 8 s gate), then deletes only temp videos not in `originalMedia`; draft deletion failure still stays/retries as before. 发现草稿→丢弃 (`discardDraft`): deletes `draftData.media` temp-video posters after successful draft deletion. 存草稿退出 (`handleSaveDraftAndLeave`): awaits pending posters, then flushes with the explicit latest fields so the draft carries `media.thumbnail`; draft/restore keep poster files. `handleSave`: after `suspendDraft` awaits pending posters and uses `mediaRef.current` for saved/removed media (fast save keeps the poster; `removedMedia` still goes through `deleteDiaryMedia`). E01 autosave/status and all leave-dialog paths are unchanged. Added testIDs only: `editor-add-media`, `media-type-images-videos`, `media-type-audio`, `media-type-cancel`, `video-poster-host`.
- **`DetailScreen`** — video `VideoPoster` gets `mediaId={item.id}` and `onPosterPersisted` maps the generated URI into `diary.media` by media id (so FullScreenGallery and subsequent renders see it). A `useEffect([diary])` keeps `pendingDeleteRef` in sync when the diary state gains a thumbnail while the delete dialog is already open, so `confirmDelete` passes media with the new `thumbnail` to `deleteDiaryMedia`. E02.2 progress/previous-frame/retry/guards untouched.
- **`src/hooks/useDraftAutosave.ts`** — `flush(fieldsOverride?)`: optional complete snapshot used for the write and its post-write status decision (does not re-read possibly-not-yet-rendered `fieldsRef` after the write). Existing no-arg callers and the 2 s debounce/fallback logic are unchanged.
- **Tests (new)** — `tests/video-poster-service.test.ts` (10): deterministic path/sanitize, `findStoredVideoPoster`, in-flight dedupe/shared Promise/retry/sync-throw/different ids; `tests/video-poster-database.test.ts` (5): `node:sqlite` real-SQL harness — update row, bump only on change, unknown id, failure rollback; `tests/video-poster.test.tsx` (12): stored → zero player/generate, stale-object deterministic reuse, first-show full chain (generate count/args, capture target+options, tmp cleanup, DB URI, callbacks, capture node excludes overlay), INV-5 remount counts, 2-view concurrent dedupe, generate reject/capture reject/empty-array fallbacks + retry, unmount-cancel with follower, legacy no-mediaId, disabled generation (MediaPicker/MediaViewer path), reused-instance media switch; `tests/video-poster-editor.test.tsx` (12): selection-time generate → media.thumbnail → save/createDiary, failure still savable, fast save waits, remove new video deletes temp poster, edit-mode 放弃 deletes only new poster, draft 丢弃 cleanup, 存草稿退出 (pending and settled) keeps poster + thumbnail in draft, removing an unsaved original video then 放弃 keeps original files, draft restore keeps poster and save persists thumbnail, edit remove+save deletes original poster files, edit save persists new thumbnail; `tests/video-poster-detail.test.tsx` (4): first-show + state update + delete removes files, delete dialog opened before persistence still deletes poster (pendingDelete sync), stored poster zero generation, failure fallback still opens gallery; `tests/video-poster-backup.test.ts` (2): real export→import roundtrip keeps `thumbnailRelativePath` + `_thumb.jpg` content, legacy backup without thumbnail imports fine. Updated: `tests/storage.test.ts` (9→13: deleteDiaryMedia now includes deterministic poster + dedupe + 4 new helper tests), `tests/editor-draft.test.tsx` (adds `jest.mock('expo-video')` because jest-expo's ExpoVideo mock has no usable `VideoPlayer` class and Editor now statically imports the poster host; suite's 40 E01 tests unchanged and green).

### Measurement (INV-5 / OKR-5) — before → after `generateThumbnailsAsync` counts

Same-method call counting, not device timing. Counted `generateThumbnailsAsync` invocations on the mocked `expo-video` player; "mount" = one `VideoPoster` render with `enableGeneratedThumbnail` for a video without `thumbnail`.

| Scenario | Before (HEAD `dc65165` `VideoPoster`, throwaway probe) | After (`tests/video-poster.test.tsx`) |
| --- | --- | --- |
| 2 sequential mounts of a missing-poster video | **2** calls (1 per mount) | **1** call (first mount) + **0** on remount (stale diary object, deterministic file reused; no player created) |
| 2 concurrent mounts of the same missing-poster video | **2** calls | **1** call, **1** capture, **1** `updateMediaThumbnail`; both views show the same URI |
| Remount with stored `thumbnail` | 0 (baseline code path skipped generation when thumbnail was passed) | **0** calls and no `useVideoPlayer` call (generator not mounted) |
| 3rd mount (diary from DB with thumbnail) after first-show write | — | **0** calls |

Before probe: `git show HEAD:src/components/VideoPoster.tsx` copied to `tests/__baseline_video_poster__.tsx` with a counting `useVideoPlayer` mock; two tests passed with `mockGenerateCount === 2` (sequential and concurrent), then both temp files were deleted. After numbers are asserted permanently in the `INV-5 / OKR-5 同口径计数` and `并发去重` tests above. Net: 2 mounts 2→1; repeated shows 1→0 per mount; concurrent pair 2→1.

### Verification evidence (2026-12-19)

- `npm run typecheck` → exit 0.
- `npm test -- --ci` → **31 suites / 343 tests passed** (final run; the suite also includes other in-flight stories' tests — at this story's start it was 21 suites / 246 tests. This story adds 6 poster test files = 45 tests + 5 new `storage.test.ts` assertions; 1 expo-video mock added in `editor-draft.test.tsx`). Re-ran the 9 relevant suites together → 9 suites / 102 tests passed: video-poster-service 10, -database 5, -component 12, -editor 12, -detail 4, -backup 2, storage 13, editor-draft 29, detail-continuity 15.
- `npm run lint -- --max-warnings=0` → exit 0 (project-wide, after other in-flight work settled); `npx prettier --check .` → all matched.
- `npx jest tests/video-poster --runInBand` (new suites) → all pass (see per-file counts above).
- No simulator/device manual walkthrough was run in this session; native capture behaviour is covered by mocked view-shot tests plus the code inspection notes below.

### Matrix → evidence

| ID | Primary evidence |
| --- | --- |
| E05-REQ-06 | editor test 1 (select video → 1 generate → deterministic file → `media.thumbnail` → `createDiary` media has thumbnail), fresh-mount unchanged file survives (FS map); `storage` tests for deterministic path. |
| E05-REQ-07 | component first-show test (generate 1 → persist → DB write → display); detail test 1 (state + DB + file); stale-object reuse test. |
| E05-REQ-08 | component stored-thumbnail test (`useVideoPlayer` never called) + detail stored test + INV-5 remount test (0 calls). |
| E05-REQ-09 | component generate-reject / capture-reject / empty-array tests (fallback visible, no DB/file, retry later succeeds); detail failure test opens FullScreenGallery; editor failure test still saves video without thumbnail. |
| E05-REQ-10 | detail delete test (poster + video files deleted, media passed with thumbnail); detail pending-dialog sync test; editor edit-remove+save test; `deleteDiaryMedia` storage tests. |
| E05-REQ-11 | editor remove-new-video test, edit-mode 放弃 test (new poster deleted, original untouched), draft 丢弃 test, 存草稿退出 tests (kept), discard draft delete-failure guard untouched. |
| E05-REQ-12 | component concurrent-2-views test (1 generate/1 capture/1 DB update, both show URI); service `runVideoPosterTask` unit tests (shared Promise, retry after failure/null, sync throw cleanup). |
| INV-1 | backup roundtrip + legacy-no-thumbnail import tests; detail stored/pending tests; editor original-video tests; existing detail-continuity/editor-draft suites pass. |
| INV-5 | measurement table above. |
| INV-6 | evidence list above. |

### Risks / not verified on device

- **Native capture path not device-tested.** `captureRef` of the offscreen `expo-image` (SharedRef source) is mocked in Jest. The Editor host is laid out at real 320×240, `left:-1000` (not `display:none`/0×0/`opacity:0`) specifically so `view.draw` (Android) / `drawViewHierarchyInRect` (iOS) sees a real hierarchy; `onDisplay` must fire for the offscreen image. If a platform/GPU (e.g. Android Glide hardware bitmap) fails to capture or `onDisplay` never fires, the 8 s gate aborts to the existing 「视频 / 点击播放」 fallback and is retryable on a later mount (E05-REQ-09). A manual device walkthrough (select video → save → relaunch → card/detail reuse; delete cleanup) is still recommended as the final acceptance check.
- **8 s `onDisplay` timeout** is per attempt; a pending selection-time poster makes an immediate save / 存草稿退出 / 放弃 wait up to that timeout in the worst case (normal path settles in one render+capture).
- **Version bump is conditional.** `updateMediaThumbnail` bumps E02.1's revision only when the stored value changes, so Home reloads once per newly persisted thumbnail and then short-circuits by file/`thumbnail`; no regeneration loop (DB test + remount tests). Editor's unpublished media never calls it (`persistThumbnailToDatabase=false`).
- **Backup naming quirk (existing, unchanged).** Export names the thumbnail `media/<id>_thumb.<video-ext>` and import restores it as `*_thumb.jpg`; the backup roundtrip test locks that current behaviour. The deterministic `video-poster-*.jpg` file is not itself referenced by backups; only `media.thumbnail` (existing semantics) is exported/restored.
- **Test-environment note.** jest-expo's ExpoVideo mock has no `VideoPlayer` class; any test that statically imports `EditorScreen`/`VideoPoster` must `jest.mock('expo-video')`. Added to `editor-draft.test.tsx`; other existing screen tests already mock `VideoPoster` or the screen. `react-native-view-shot` imports fine without a mock but is mocked where capture is asserted.
- **Shared-file coordination.** Other stories were in flight on `HomeScreen.tsx`/`DiscoveryScreen.tsx`/`src/components`/`tests`; this story only touched the files listed above (no Home/Discovery edits), and project-wide typecheck/tests/lint/prettier were green at the recorded run.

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
