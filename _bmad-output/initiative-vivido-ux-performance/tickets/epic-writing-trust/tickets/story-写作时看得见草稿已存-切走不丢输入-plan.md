---
title: '写作时看得见草稿已存，切走不丢输入'
type: feature
ticket: 1
created: '2026-12-19'
status: built
baseline_revision: '9274c03315de30ddec950a181d73cb1c06d4c403'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - src/screens/EditorScreen.tsx
  - src/services/database.ts
  - src/components/StyledDialog.tsx
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E01-REQ-01, E01-REQ-02, E01-REQ-03, E01-REQ-04, E01-REQ-05, E01-REQ-06, E01-REQ-07, E01-REQ-08, E01-REQ-09, E01-REQ-10, E01-REQ-11, E01-REQ-12, E01-REQ-13, E01-REQ-14, INV-2, INV-6, OKR-1

**Problem:** The editor exposes no honest draft-save state, only debounces a write for 2 seconds, and clears its timer on leave. A user who backgrounds the app, dismisses the keyboard, or presses back can lose the last sentence before it reaches the drafts table.

**Approach:** Show a status row driven by the real draft write ("正在写…" / "保存中…" / "草稿已存 HH:mm" / "草稿未存"), and flush the latest non-empty draft immediately on background, keyboard hide, and before the leave dialog appears. Add 「存草稿退出」 to the leave dialog, rename 「不保存」 to 「放弃」, and keep the existing 「保存」 path deleting the draft without recreating it.

## Boundaries & Constraints

**Always:** INV-2 — show 「草稿已存」 only after the write actually succeeds (or when a restored draft's stored write is displayed); on failure show 「草稿未存」 and never 已存. INV-6 — typecheck and tests stay green. Keep the existing drafts table and its `id = diaryId || 'new'`; keep the existing draft restore dialog flow; keep all fields (`title`, `content`, `date`, `media`, `tags`) unchanged in shape. Never write a draft when title, content, and media are all empty; never rewrite when the current field values equal the last successful draft write.

**Never:** Do not implement the draft recovery bar, undo-delete, or accessibility work (non-goals). Do not change the diary-save semantics or the drafts schema. Do not add network/AI. Do not let an in-flight/debounced write resurrect a discarded or diary-saved draft. Do not write before the leave dialog when the leave has no unsaved changes.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E01-REQ-01 | field edited | user changes any draft field | top status becomes 「正在写…」 | — |
| E01-REQ-02 | write starts | debounce/fallback triggers a draft write | status 「保存中…」 until it settles | — |
| E01-REQ-03 | write succeeds | saveDraft resolves | 「草稿已存 HH:mm」 using that write's local time = drafts.updatedAt | — |
| E01-REQ-04 | write fails | saveDraft rejects | 「草稿未存」; no 已存 | keep edit state, allow retry |
| E01-REQ-05 | debounce | editing stops for 2 s | latest draft is written | — |
| E01-REQ-06 | app backgrounds | unsaved edits, AppState → background/inactive | write latest draft immediately | failure shows 草稿未存 |
| E01-REQ-07 | keyboard hides | unsaved edits, keyboard hide event | write latest draft immediately | failure shows 草稿未存 |
| E01-REQ-08 | leave requested | unsaved editor, beforeRemove | latest draft written before dialog appears | if write fails, dialog still shown with 草稿未存 so retry/discard is possible |
| E01-REQ-09 | discard | choose 「放弃」 | draft deleted, leave; no autosave later re-creates it | — |
| E01-REQ-10 | diary saved | save succeeds | draft deleted and not recreated on leave | — |
| E01-REQ-11 | empty | title/content blank and media empty | no draft write at any trigger | — |
| E01-REQ-12 | no change | current fields equal last successful write | no duplicate write on background/keyboard/leave | — |
| E01-REQ-13 | restored draft | user chooses 恢复 | 「草稿已存 HH:mm」 from draft.updatedAt (local) | — |
| E01-REQ-14 | save draft & exit | choose 「存草稿退出」 | latest draft kept, then leave; can restore on re-entry | if latest write fails, stay with 草稿未存 |
| INV-2 | honest status | failed write / restored draft | 已存 only after success or stored draft | as above |
| INV-6 | checks | completed | `npm run typecheck` and `npm test` pass | — |

</frozen-after-approval>

## Code Map

- `src/screens/EditorScreen.tsx` — owns all editor state and the existing 2s debounce (lines ~226-249), `beforeRemove` guard (~279-296), `checkDraft`/`autoSaveDraft`/`restoreDraft` (~298-378), `handleSave` (~516-614), and the leave dialog (~836-887). It already imports `AppState`? No — add from `react-native`; `Keyboard` is already imported and has listeners (~200-224). `hasUnsavedChanges` is state; use a ref alongside it so `beforeRemove` and async save handlers see the current value without stale closures.
- `src/services/database.ts` — existing `Draft`, `saveDraft`, `getDraft`, `deleteDraft` are the only persistence needed. Do not add columns. `saveDraft` accepts a full draft including `updatedAt`; use one timestamp for both the DB row and the displayed HH:mm.
- `src/components/StyledDialog.tsx` — currently lays every button in one horizontal row. The unsaved dialog now needs 4 buttons with readable labels (e.g. stack buttons when >3, or a 2×2 grid); do not alter dialogs with ≤3 buttons. Optionally add a `testID` passthrough on dialog buttons for deterministic tests.
- New helper under `src/hooks/` or `src/utils/` — recommended `src/hooks/useDraftAutosave.ts` (plus pure helpers in `src/utils/draftAutosave.ts` if useful): status formatting, draft signature, content check, debounce, serialized in-flight writes, signature dedupe, AppState + Keyboard listeners, `flush()` / `suspend()` / `resume()` / `initialize` / `markRestored`. Import `Draft` as a type from database only.
- `tests/` — new automated tests; `jest.config.js` now matches `.test.ts` and `.test.tsx`. Do not modify existing test expectations.

## Tasks & Acceptance

**Execution:**
- [x] `src/hooks/useDraftAutosave.ts` (and optional pure helper) — implement the draft autosave state machine with a 2s debounce, serialized latest-wins writes, no-op signature dedupe, honest status, and AppState/keyboard flush; expose a `flush()` returning success so leave/cancel paths can await it. Rationale: three fallback triggers and failure honesty must be deterministic and testable.
- [x] `src/screens/EditorScreen.tsx` — replace the old timer/autoSaveDraft with the hook; render the status text at the top of the editor; add `beforeRemove` flow that `preventDefault`s and awaits `flush()` before showing the unsaved dialog; wire 取消/放弃/存草稿退出/保存; make restore show the stored time; ensure discard and successful diary save suppress future autosave; set the pending navigation before dispatching it.
- [x] `src/components/StyledDialog.tsx` — keep 4-button dialog legible and preserve existing 2/3-button layout; add test hooks if helpful.
- [x] `tests/draftAutosave.test.ts` + `tests/editor-draft.test.tsx` (or equivalent) — cover status transitions and all matrix rows, including: debounce at 1999/2000 ms; background; keyboard hide; leave flush before dialog; failure status; empty/no-change; restore time; discard does not resurrect (including in-flight race); successful save deletes draft and does not recreate on leave; 存草稿退出 keeps latest draft. Prefer injecting fake timers, fake AppState/Keyboard listeners, and mock `saveDraft` so the real Editor wiring is exercised.
- [x] Run checks and record evidence in this plan's Implementation Notes.

**Acceptance Criteria:**
- E01-REQ-01..14: all matrix rows pass via tests (plus manual inspection where only UI appearance applies).
- OKR-1: the three fallback triggers (AppState background, keyboard hide, leave request) have automated tests and persist the latest input; the status is derived from real `saveDraft`/`getDraft` results.
- INV-2: no test or code path can show 「草稿已存」 after a failed write or before a successful write/restore.
- INV-6: `npm run typecheck` and `npm test -- --ci` pass; `npm run lint -- --max-warnings=0` and Prettier pass on touched files.

## Implementation Notes

- **2026-12-19 — implementation (e01-implementer)**
  - `src/utils/draftAutosave.ts` — pure helpers: `DraftFields` / `DraftSaveStatus`, canonical `getDraftSignature` (title/content/date/media/tags; key-order tolerant), `hasDraftContent` (trim-aware, media counts), `formatDraftSavedTime` (local `HH:mm`, zero-padded), status text mapping, `pickDraftFields`, `buildDraft` (clones media/tags and carries `updatedAt`).
  - `src/hooks/useDraftAutosave.ts` — 2 s debounce; serialized `saveDraft` queue (single in-flight, latest-wins chase when fields change mid-write); signature dedupe against last successful write/restored draft; honest status driven only by real `saveDraft` resolve/reject and the exact `updatedAt` sent to the DB; AppState `background`/`inactive` + `keyboardDidHide` immediate flush; `initialize` (with loaded-baseline handling and pre-init typing capture), `markRestored`, `flush(): Promise<boolean>`, `suspend(): Promise<void>` (waits in-flight), `resume()`. `Draft` is imported as a type only; persistence is injected from EditorScreen.
  - `src/screens/EditorScreen.tsx` — removed the old timer/`autoSaveDraft`; renders a top status row (`testID="draft-status"`) above the date row; `beforeRemove` calls `preventDefault()`, captures the pending action, awaits `flush()`, then opens the dialog (still opens on failure so retry/放弃 are possible; dialog message includes 「草稿未存」); 取消/放弃/存草稿退出/保存 wired; 放弃 awaits `suspend()` (in-flight write) before `deleteDraft` then dispatches captured action; successful diary save suspends, deletes the draft, sets allow-leave, and does not recreate it; 存草稿退出 flushes, keeps draft, and only leaves on success; restore calls `markRestored(draft)` so stored `updatedAt` HH:mm is displayed; draft-discard/dismiss paths call `initialize`; a ref alongside `hasUnsavedChanges` keeps async/beforeRemove reads fresh.
  - `src/components/StyledDialog.tsx` — dialogs with >3 buttons stack vertically (full-width rows, bottom separators) so 「存草稿退出」 stays readable; 2/3-button dialogs keep the existing horizontal single-row layout. Added optional `button.testID` passthrough and `testID="styled-dialog-buttons"` on the button container; Editor buttons use `draft-*` / `unsaved-*` testIDs plus editor input/header testIDs.
  - Tests: `tests/draftAutosave.test.ts` (6 pure-helper + 28 hook tests, fake timers + fake AppState/Keyboard listeners + mock `saveDraft`), `tests/editor-draft.test.tsx` (29 real-Editor wiring tests with real hook + real StyledDialog and mocked DB/storage/navigation/native children), `tests/styledDialog.test.tsx` (4-button stack + 2/3-button row regression). `tests/react-test-renderer.d.ts` is E02.2's shared ambient type declaration required by these TS tests — it is staged/committed with E02.2, not duplicated here.
  - **Matrix coverage:** E01-REQ-01/02/03/05 → debounce transitions test (1999/2000 ms, 保存中… while pending, 草稿已存 09:05 with `updatedAt===09:05:02`); E01-REQ-04 → failed write shows 草稿未存 only (hook + Editor beforeRemove failure); E01-REQ-06/07 → AppState background/inactive and keyboardDidHide flush tests; E01-REQ-08 → leave await-before-dialog test + flush-failure-still-dialog test; E01-REQ-09 → discard deletes + no resurrection via timers/background/keyboard, plus in-flight retry-write race await-before-delete; E01-REQ-10 → save-from-dialog & header-save success (create→delete→leave, no recreate after timers/background); E01-REQ-11 → empty/whitespace no-write at all triggers; E01-REQ-12 → after-success background/keyboard/leave no duplicate, and edit-back-to-saved no write; E01-REQ-13 → restore shows stored 08:07 (new + edit draft); E01-REQ-14 → 存草稿退出 keeps latest, re-entry restores both lines, failure stays with 草稿未存; latest-wins/serialization + concurrent flush + suspend/resume + loaded-baseline/pre-init typing tests included.
  - **Commands run (all green):**
    - `npx jest tests/draftAutosave.test.ts tests/editor-draft.test.tsx --runInBand` → 2 suites, 63 tests passed (plus `tests/styledDialog.test.tsx` → 3 passed; 66 total).
    - `npm run typecheck` → exit 0.
    - `npm test -- --ci` → 14 suites, 184 tests passed (whole tree at final run; E01 contributes 66).
    - `npm run lint -- --max-warnings=0` → exit 0.
    - `npx prettier --check` on the 7 touched/new source+test files → all matched files use Prettier code style.
  - **Notes / limits:** No schema or `database.ts` change was needed (existing `saveDraft`/`getDraft`/`deleteDraft` only). AppState/Keyboard listeners live in the hook (per the task's helper scope) rather than in EditorScreen. No physical-device manual walkthrough was possible in this environment; UI behavior is verified through real-component React Test Renderer integration tests plus code inspection. Plan file only; ticket markdown untouched; no commit made.

- **2026-12-19 — review fixes (e01-implementer)**
  - **Pre-init window (E01-REQ-06/07/08/14):** The hook now keeps a `baselineSignatureRef` separate from `lastSavedSignatureRef`: captured at first render for a new diary and replaced via the new `setBaseline(fields)` from `loadDiary` (called before `checkDraft`, so edit-mode load values are known early). `flushLatest` no longer returns early on `!initializedRef`; it writes when there is content and the current signature differs from both baseline and last-saved, and only returns success after a real write / already-saved / no-dirty state. `initialize` now decides dirty/saved/idle from `current signature vs baseline and lastSaved`, not from the passive-effect `pendingEditRef` (removed, along with `hasEditedRef`). Pre-init field changes show the honest 「正在写…」 state but do not schedule the 2 s debounce; fallback flush still writes them. Added hook tests (pre-init AppState/keyboard/flush, pre-init revert, `useLayoutEffect`-driven `initialize` immediately after the pre-init edit render and before the passive effect, `setBaseline` + initialize) and real-Editor tests with a deferred `getDraft` for background, keyboard, beforeRemove → 存草稿退出, write-failure retry, and edit-mode pre-init baseline.
  - **Edit-mode transient revert (E01-REQ-12):** `reconcileCurrentSignature` now checks last-saved first (→ saved, e.g. restored draft) then baseline (→ idle) and never schedules/writes when the current fields equal the loaded diary baseline (empty initial baseline for a new diary). `loadDiary` records the loaded baseline via `setDraftBaseline(loadedFields)`; `markRestored` re-seeds the baseline to the restored draft. Added hook tests (revert within/after 2 s, restored revert) and an Editor test: edit one char → revert within 2 s → no `saveDraft`, no 「草稿已存」, leave does not prompt; a subsequent real edit still writes. Residual: if a draft for other content was already persisted before the user reverts to baseline, the old draft row is left as-is (same behavior as before this fix; not part of this patch).
  - **Edits while a diary save is in progress:** while `isSaving`, the scroll/editor body is wrapped in a View with `pointerEvents="none"` (`testID="editor-body"`), both TextInputs get `editable={false}`, date/media/record/header-cancel controls are `disabled`, and title/content/media/tags/date/audio handlers early-return while `isSavingRef.current` is true; `handleSave` also guards re-entry. Added tests asserting mid-save `editable=false` / `pointerEvents=none`, direct `onChangeText` is rejected (saved content and title unchanged), and that a failed save restores editable inputs/autosave so the user can continue writing.
  - **放弃 `deleteDraft` failure (E01-REQ-09):** no longer swallowed. On rejection the editor stays mounted, `resumeDraft()` re-enables autosave, the pending navigation action is retained, and a new StyledDialog 「无法放弃草稿」 (`discard-error-cancel` / `discard-error-retry`) offers 重试 or 取消. 重试 re-runs discard (success → delete → dispatch); 取消 clears the pending action and leaves the editor + autosave usable. Added tests for both paths. A diary-save `deleteDraft` rejection remains inside `handleSave`'s existing catch (pre-existing/deferred edge: retry after `createDiary` success could be messy; documented, not over-engineered in this story).
  - **Shared type file / ownership:** `tests/react-test-renderer.d.ts` (from E02.2) is required by E01's TypeScript tests; it is a shared ambient declaration and should be staged/committed with E02.2 (not duplicated by E01).
  - **Fresh checks after review fixes (all green):** `npx jest tests/draftAutosave.test.ts tests/editor-draft.test.tsx --runInBand` → 2 suites, 63 passed (with `tests/styledDialog.test.tsx` → 66 passed); `npm run typecheck` → exit 0; `npm test -- --ci` → 14 suites, 184 tests passed (whole tree at final run; E01 contributes 66); `npm run lint -- --max-warnings=0` → exit 0; `npx prettier --check` on the 7 touched/new source+test files → all matched. Frozen intent block, ticket markdown, and Review Triage Log were not modified; no commit made.

## Plan Change Log

## Review Triage Log

- **2026-12-19 review pass (quick):** verdict counts — 6 valid (2 high, 3 medium, 1 low documentation), 0 false; all code findings patched in the implementer session. One pre-existing diary-save `deleteDraft` failure edge deferred (below).
  - `high / patch` — pre-init fallback triggers could return success without writing and leave without a draft. Fixed: baseline signature is tracked separately; pre-init fallback flushes write real content; `initialize` now compares signatures instead of relying on a passive effect; Editor sets the loaded baseline before draft check. Hook + real-Editor deferred-getDraft tests added (background, keyboard, beforeRemove→存草稿退出, failure retry, edit baseline).
  - `high / patch` — a pre-init edit could be classified not-edited if `initialize` ran before the signature effect. Fixed by the baseline comparison and signature-only dirty derivation; tests cover initialize before the passive effect.
  - `medium / patch` — edit-mode transient edit-revert wrote a spurious draft / 草稿已存. Fixed: current signature equal to loaded/empty baseline is idle, no schedule/write; revert-to-restored and Editor revert tests added.
  - `medium / patch` — fields remained editable while manual diary save suspended autosave (old status, lost keystrokes). Fixed: inputs `editable=false`, editor body pointerEvents none, other controls disabled/handlers guarded while saving; mid-save test asserts field/status behavior and recovery after failure.
  - `medium / patch` — 放弃 swallowed `deleteDraft` rejection and left with draft intact. Fixed: stays mounted, resumes autosave, shows 「无法放弃草稿」 with cancel/retry; retry/cancel tests added.
  - `low / patch (docs)` — tests rely on `react-test-renderer` ambient typings owned by E02.2 and on E01's jest.config `.tsx` change. Plan records this ownership; both files are staged in the shared commit bundle.
  - `low / patch (tests)` — expanded E01 coverage for pre-init triggers, edit⇒revert, mid-save, delete failure, restore/leave paths.
  - `low / defer` — diary-save path: draft deletion after a successful diary write is still inside the pre-existing save catch, so a deleteDraft rejection reports 保存失败 after the diary transaction already committed. Pre-existing baseline behavior, not introduced by this change; logged in `deferred-work.md` for a future save/draft atomicity pass.

## Design Notes

- Save identity is the field content: a stable signature over `title`, `content`, `date`, `media`, `tags`. Compare the current signature with the last successful draft signature before writing. A restored draft seeds both the signature and `savedAt`.
- Writes must be serialized. If fields change while a write is in flight, the stale success must not overwrite the newer 「正在写…」 with 已存; after it settles, the latest snapshot is written (or flushed immediately by a fallback trigger). Never let two `saveDraft` calls race to overwrite newer data with older content.
- `beforeRemove` is synchronous: call `e.preventDefault()`, retain the navigation action, await the flush, then show the dialog. The status row can show 「保存中…」 while that wait happens.
- Final exits (successful diary save, 放弃, 存草稿退出) must set a suppression/allow-leave ref before dispatching navigation, so `beforeRemove` does not reopen the dialog and no late autosave can recreate a deleted draft.
- On 放弃, wait for any in-flight draft write before `deleteDraft` (and suppress afterward), otherwise the in-flight write can resurrect the deleted draft. Use the captured pending navigation action, not an extra `goBack()`.
- HH:mm uses the local device clock, padded two digits; reuse the exact `updatedAt` timestamp sent to `saveDraft`.

## Verification

**Commands:**
- `npx jest tests/draftAutosave.test.ts tests/editor-draft.test.tsx --runInBand` — expected: all pass
- `npm run typecheck` — expected: exit 0
- `npm test -- --ci` — expected: all suites pass
- `npm run lint -- --max-warnings=0` — expected: exit 0 for touched files

**Manual checks (if no CLI):**
- Type in a new diary: top status moves 正在写… → 保存中… → 草稿已存 HH:mm; background app / hide keyboard and re-enter: latest text is restored.
- Press back: dialog shows after the draft is written; 放弃 deletes it; 存草稿退出 keeps it; 保存 saves the diary and does not leave a draft; 取消 returns to the editor.
