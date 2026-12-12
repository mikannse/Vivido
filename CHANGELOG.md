# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.0.6] - 2026-12-12

### Added

- Editor: import local audio files (mp3, m4a, wav, ogg, flac) as diary attachments, with playback alongside images and videos
- Docs: Android Studio debugging guide for Expo apps (JS vs. native debugging, Logcat, common problems)

### Changed

- Editor: merge "add media" and "import audio" into one entry with a media-type chooser
- Editor: keep the caret vertically centered while typing over the keyboard
- Audio player: show the imported file name and label playback as "音频"

## [1.0.5] - 2026-10-27

### Fixed

- Editor: keyboard avoidance when inserting newlines in the body text
- Editor: restore home-list scroll position on return

### Changed

- CI: name release APK assets `<app>_<version>.apk` (underscore separator)

## [1.0.4] - 2026-10-27

### Added

- CI: build a signed release APK on every push to `main` and publish it to GitHub Releases

### Changed

- Build `arm64-v8a` only to reduce APK size

## [1.0.3] - 2026-08-01

### Added

- `expo-system-ui` to support the `userInterfaceStyle` setting

## [1.0.2] - 2026-07-12

### Added

- Project README (features, architecture, quick start)

### Fixed

- "Don't save" dialog infinite loop and orphaned database records

## Pre-release (2026-03-17 — 2026-07-11)

The initial development period produced the core application before the first release tag.

### Added

- Diary application core: create, edit, and view entries
- Discovery Hub: full-text search, tag and time-range filters, heatmap
- Media attachments (image, video) with position-based ordering
- Backup export / import (ZIP, schema-versioned, backward compatible)
- Voice memo recording and playback
- Native ZIP engine replacing JSZip (lower memory usage)
- Word cloud with 5-level Chinese word-frequency visualization
- Next-phase iteration (4 epics / 10 stories)

### Fixed

- Drafts table foreign-key associations and indexes
- Backup export producing 0-byte / corrupted ZIP files
