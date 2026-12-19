# Vivido

> A warm, offline-first diary app built with Expo and React Native — featuring rich media support, voice memos, tag organization, and a Chinese-language discovery engine with word cloud visualization.

[![Expo SDK](https://img.shields.io/badge/Expo_SDK-55-blueviolet?logo=expo)](https://docs.expo.dev/)
[![React Native](https://img.shields.io/badge/React_Native-0.83-61DAFB?logo=react)](https://reactnative.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript)](https://www.typescriptlang.org/)
[![SQLite](https://img.shields.io/badge/SQLite-003B57?logo=sqlite)](https://www.sqlite.org/)
[![License](https://img.shields.io/badge/License-MIT-yellow)](LICENSE)

---

## Features

- **📝 Rich diary entries** — Title, body content, and inline paragraph rendering
- **🖼️ Media attachments** — Images, videos, and voice recordings per entry
- **🏷️ Tag organization** — Create colored tags, assign and filter by tags
- **🎙️ Voice memos** — Record and play back audio directly in entries
- **🔍 Discovery engine** — Full-text search, tag and time-range filters, monthly heatmap
- **☁️ Word cloud** — Auto-generated 5-level word frequency visualization from recent entries
- **💾 Local-first & offline** — All data stored in SQLite; no internet required
- **📦 Backup & restore** — ZIP export with all media embedded; import with validation
- **🎨 Warm vintage theme** — Cream backgrounds, brown text, orange accents across 3 custom fonts
- **📱 Multiple layouts** — Timeline or carousel home view, customizable per preference
- **✏️ Auto-save drafts** — In-progress entries are saved automatically
- **🖼️ Share long image** — Render a diary as a shareable image (title, date, body, photos, tags, watermark) to save or share

## Tech Stack

| Layer          | Technology                                                                      |
| -------------- | ------------------------------------------------------------------------------- |
| **Framework**  | [Expo SDK 55](https://docs.expo.dev/)                                           |
| **UI**         | [React Native 0.83](https://reactnative.dev/)                                   |
| **Navigation** | [React Navigation 7](https://reactnavigation.org/) (native-stack)               |
| **Language**   | [TypeScript 5.9](https://www.typescriptlang.org/) (strict mode)                 |
| **Database**   | [expo-sqlite](https://docs.expo.dev/versions/latest/sdk/sqlite/) (local SQLite) |
| **Media**      | expo-image, expo-video, expo-audio, expo-image-picker                           |
| **Storage**    | expo-file-system                                                                |
| **Backup**     | jszip + react-native-zip-archive                                                |

## Getting Started

### Prerequisites

- [Node.js](https://nodejs.org/) (LTS, ≥22.13.0 for the SQLite-backed tests)
- [Expo Go](https://expo.dev/client) on your mobile device, or a development build
- For Android builds: Android SDK (see [Building](#building))
- For iOS builds: macOS with Xcode (or EAS cloud build)

### Installation

```bash
# Clone the repository
git clone https://github.com/mikannse/vivido.git
cd vivido

# Install dependencies
npm install

# Start the development server
npm start
```

> **Note:** Vivido uses native modules that Expo Go does not ship. Build and install a development client first (see [Local Debugging](#local-debugging)), then scan the QR code with that client, or connect via [LAN mode](https://docs.expo.dev/guides/lan/):

```bash
npm run start:lan
```

If you're on a different network, use tunnel mode:

```bash
npm run start:tunnel
```

## Local Debugging

Vivido ships native modules (`react-native-view-shot`, `expo-media-library`) that **do not run in Expo Go**. To debug on a device or emulator, build a development client first, then start Metro.

### Prerequisites

- [Android Studio](https://developer.android.com/studio) with an Android SDK (or an Android device with a development build installed)
- An emulator running (`emulator -list-avds` / Android Studio's Device Manager), or a USB-connected device visible to `adb devices`

### Option A — Command line (fastest)

```bash
# (First time / after adding native modules) regenerate the native project
npx expo prebuild --platform android --clean

# Build the dev client, install it on the running emulator, and start Metro
npx expo run:android
```

> `npx expo run:android` targets the running emulator (`emulator-5554`) or connected device automatically. The first native build downloads Gradle dependencies and can take several minutes.

### Option B — Android Studio

1. Generate the native project once:
   ```bash
   npx expo prebuild --platform android --clean
   ```
2. Open **Android Studio** → **Open** → select the `android/` folder (not the repo root).
3. Wait for the Gradle sync to finish (progress bar in the bottom-right).
4. Pick your device in the toolbar's device selector (the running emulator appears there).
5. In a separate terminal, start Metro:
   ```bash
   npx expo start -c
   ```
6. Back in Android Studio, press **Run ▶** (or press `a` in the Metro terminal to open on Android).

> Use `-c` to clear the Metro cache — especially after touching native dependencies or SQL, to avoid serving a stale bundle.

### Debugging an Expo app in Android Studio

An Expo app has two runtimes, and Android Studio can only debug one of them:

| Layer                                               | Debugger                                                          |
| --------------------------------------------------- | ----------------------------------------------------------------- |
| JavaScript / TypeScript (screens, hooks, services)  | **React Native DevTools** — press `j` in the Expo CLI terminal    |
| Kotlin / Java (native modules, `MainActivity`, JNI) | **Android Studio debugger** — Debug ▶ with the `android/` project |
| Native logs and crash stack traces                  | **Logcat** — Android Studio window or `adb logcat`                |

> JS breakpoints do **not** work in Android Studio's JVM debugger — your TypeScript runs in Hermes, not in the JVM. Run both debuggers side by side: Android Studio for native code and Logcat, React Native DevTools for JS.

> Expo Go cannot run this app — it depends on native modules Expo Go doesn't ship. Everything below assumes a **development build** (see [Local Debugging](#local-debugging)).

#### Setup (once)

```bash
npx expo prebuild --platform android
open -a "/Applications/Android Studio.app" ./android   # or: File → Open → android/
```

Open the `android/` folder itself, not the repo root, then wait for Gradle sync to finish. The `android/` folder is generated and git-ignored — keep native configuration in `app.json` / config plugins and regenerate it with `prebuild`, rather than editing it as the source of truth.

#### Debug workflow

1. **Start Metro** in a terminal and leave it running:
   ```bash
   npx expo start
   ```
2. **Forward Metro's port** so the emulator/device can reach it. `npx expo run:android` does this automatically; launching from Android Studio does not:
   ```bash
   adb reverse tcp:8081 tcp:8081
   ```
3. **Launch with the debugger attached**: in Android Studio choose the **app** run configuration and your device, then click **Debug** (`Shift+F9`, or the bug icon) instead of Run. This builds the debug variant, installs it, and attaches the JVM debugger.
4. **Connect the app to Metro**: the development build loads its bundle from Metro. If the Expo dev launcher appears instead of your app, select the project from the list or enter `http://localhost:8081`.
5. **Debug JS**: press `j` in the Expo CLI terminal to open **React Native DevTools**. Set breakpoints in the **Sources** tab (or add `debugger;` statements); the **Console** tab is a live JS REPL, and **Network**, **Components**, and **Profiler** are also available.
6. **Debug native code**: set breakpoints in Kotlin/Java files (e.g. `MainActivity.kt` or a custom native module) before or after launching — execution pauses in Android Studio's Debug tool window. To attach to an app that is already running: **Run → Attach Debugger to Android Process** and select `com.vivido.diary`.
7. **Read logs**: JS logs appear in the Metro terminal and in React Native DevTools; native logs and crashes appear in **Logcat** (**View → Tool Windows → Logcat**) or via `adb logcat`.

Both debuggers can stay attached at the same time. Only debug builds are debuggable and include the developer tools; release builds strip JS dev support.

#### Logcat filters

In Android Studio's Logcat window:

- `package:com.vivido.diary` — everything from the app (`package:mine` also works in recent versions)
- `tag:ReactNativeJS` — `console.log` / `console.warn` output from JavaScript
- `tag:AndroidRuntime` — uncaught native exceptions and crash stack traces
- `level:error` — errors and above only

From the terminal:

```bash
adb logcat --pid=$(adb shell pidof -s com.vivido.diary)
```

If `pidof` is unavailable on the device, fall back to `adb logcat | grep -E "ReactNativeJS|AndroidRuntime"`.

#### Common problems

**The dev build cannot reach Metro (blank launcher, "Unable to load script", connection error)**

Run `adb reverse tcp:8081 tcp:8081` again — it is lost when the emulator restarts or the device reconnects. Then reload the app (or press `r` in the Expo CLI terminal).

**TypeScript breakpoints are never hit**

Set them in React Native DevTools (`j`), not in Android Studio. Native breakpoints require the **Debug** run configuration (not Run) and a debug build.

**"Native module not found" or the app crashes on a module call**

The installed development build was compiled without that native module. Rebuild it after adding an `expo-*` dependency or changing `app.json`:

```bash
npx expo run:android
```

**Native changes are not picked up**

Rebuild the debug variant (**Build → Rebuild Project**, or `npx expo run:android`). JS-only changes just need a reload (`r` in the Metro terminal) or are applied by Fast Refresh on save.

### Daily workflow (after the dev client is built)

Once the development client is built and installed, you rarely need to rebuild it. Most changes live in JS/TS and pick up via Metro's Fast Refresh:

```bash
# 1. Start Metro (dev client on the emulator/device connects to it)
npx expo start          # or: npm run start:lan  if the QR/URL picks the wrong IP

# 2. Open the installed dev client, then edit code and save —
#    the app hot-reloads in 1–2 s. Press `r` in the Metro terminal to force a full reload.
```

**Only rebuild the native client** (`npx expo run:android`) when you changed:

- `app.json` (new plugin, permission, icon, etc.)
- a native dependency (any `expo-*` module with native code)
- files under `android/`

If a change isn't reflecting, clear Metro's cache:

```bash
npx expo start -c
```

### Troubleshooting

**`SDK location not found` / `ANDROID_HOME` is empty**

Gradle resolves the SDK from `android/local.properties` (`sdk.dir=...`) or the `ANDROID_HOME` env var. `prebuild --clean` regenerates `android/` and drops this git-ignored file. Recreate it:

```bash
echo "sdk.dir=$HOME/Library/Android/sdk" > android/local.properties
```

Adjust the path to your SDK (common locations: `~/Library/Android/sdk` on macOS, `~/Android/Sdk` on Linux, `%LOCALAPPDATA%\Android\Sdk` on Windows).

**Stale bundle after changing native code / SQL**

Clear Metro's cache and rebuild the dev client:

```bash
npx expo start -c
npx expo prebuild --platform android --clean
npx expo run:android
```

## Building

### Android

```bash
# Local build (requires Android SDK)
npx expo prebuild --platform android
cd android && ./gradlew assembleRelease

# Cloud build (recommended)
eas build --platform android --profile preview
```

### iOS

Cloud build is recommended (requires an Apple Developer account):

```bash
eas build --platform ios --profile production
```

### Automatic Android APK via GitHub Actions

Pushing to `main` builds a signed release APK and attaches it to a GitHub Release
(no EAS account required). The workflow lives in `.github/workflows/build-apk.yml`.

One-time setup:

1. **Generate a release keystore** (keep the passwords and alias safe — they can't be recovered):

   ```bash
   keytool -genkeypair -v \
     -keystore release.keystore \
     -alias mydiary \
     -keyalg RSA -keysize 2048 -validity 10000
   ```

   > Never commit `release.keystore` (it's already git-ignored via `*.keystore`).

2. **Add four repository secrets** (GitHub → Settings → Secrets and variables → Actions → New repository secret):

   | Secret              | Value                                      |
   | ------------------- | ------------------------------------------ |
   | `KEYSTORE_BASE64`   | `base64 -i release.keystore \| tr -d '\n'` |
   | `KEYSTORE_PASSWORD` | keystore password                          |
   | `KEY_ALIAS`         | key alias (e.g. `mydiary`)                 |
   | `KEY_PASSWORD`      | key password                               |

3. **Push to `main`** (or run the workflow manually from the Actions tab). The APK
   appears under GitHub **Releases**, tagged `v<version>` from `package.json`.

Notes:

- `versionCode` is injected from the GitHub Actions run number, so every build can
  overwrite-install over the previous one.
- A release APK and a local debug build use different signatures and won't
  overwrite each other — uninstall one before installing the other.

### Build Cache

If you encounter stale behavior after modifying source files, clear the Metro bundler cache:

```bash
npx expo start -c
```

For EAS cloud builds with cache issues:

```bash
eas build --platform android --profile preview --clear-cache
```

## Project Structure

```
src/
├── components/     # Reusable UI components
│   ├── AudioRecorder / AudioPlayer  # Voice memo recording and playback
│   ├── MediaPicker / MediaViewer    # Image and video handling
│   ├── TagEditor / TagChip          # Tag creation and selection
│   ├── DiaryCard / CarouselCard / TimelineCard  # Home screen layouts
│   ├── WordCloud                     # 5-level word frequency visualization
│   ├── FullScreenGallery            # Swipeable media viewer with zoom
│   └── ...
├── hooks/          # Custom React hooks
│   ├── useDiscovery.ts      # Search/filter/wordcloud orchestration
│   └── usePreference.ts     # Typed preference hook with sync init
├── screens/        # Main screens
│   ├── HomeScreen.tsx       # Diary feed with multiple layouts
│   ├── EditorScreen.tsx     # Create/edit diary with auto-save drafts
│   ├── DetailScreen.tsx     # Diary detail view
│   ├── DiscoveryScreen.tsx  # Search, filters, word cloud
│   ├── SettingsScreen.tsx   # Backup export/import
│   └── SharePreviewScreen.tsx  # Shareable long-image preview
├── services/       # Business logic layer
│   ├── database.ts         # SQLite CRUD and schema migrations
│   ├── storage.ts          # Media file management
│   ├── backup.ts           # ZIP backup/restore
│   ├── preferences.ts      # kv-store UI preferences
│   └── share.ts            # Long-image capture, save, and system share
├── theme/          # Design tokens
│   └── index.ts            # Typography and color palette
├── types/          # TypeScript interfaces
├── utils/          # Helpers (UUID, dates, media, word cloud)
└── constants.ts    # App version
```

## Architecture Overview

### Data Flow

- **SQLite is the single source of truth** — No external state management (Redux, Zustand, etc.)
- Screens reload data via `useFocusEffect` from React Navigation, ensuring fresh reads
- UI preferences are stored in a separate `expo-sqlite/kv-store` to avoid backup pollution and schema migration coupling

### Database Schema

- **diaries** — Core entries with title, content, timestamps
- **media** — Image/video/audio attachments with position-based ordering
- **tags** — Colored labels with unique names
- **diary_tags** — Many-to-many relationship
- **drafts** — Auto-saved in-progress entries (JSON-serialized media/tags)
- **schema_version** — Migration tracking

### Media Pipeline

1. User picks media via `expo-image-picker`
2. File is copied to app's document directory (`media/` folder)
3. URI is stored in SQLite database
4. On diary deletion, all associated media files are cleaned up

### Backup Format

Backup exports produce a ZIP file containing:

- `backup-manifest.json` — Versioned metadata (schema v3, backward-compatible with v1/v2)
- `media/` folder — Base64-encoded image, video, and audio files
- Import validates schema version before restoring and cleans up on error

## Fonts

Vivido uses three custom fonts for a distinctive visual identity:

| Font                | Usage                        |
| ------------------- | ---------------------------- |
| **PlayfairDisplay** | App name / branding headings |
| **LXGWWenKaiLite**  | Diary body content           |
| **SmileySans**      | Diary titles                 |

## Development Notes

- TypeScript strict mode is enabled — run `npx tsc --noEmit` to check for type errors
- The `postinstall` script runs `patch-package` — manual `node_modules` fixes should be persisted via `npx patch-package <package-name>`
- Android `TextInput` components can exhibit internal scrolling behavior; use `scrollEnabled={false}` and `numberOfLines={1}` for single-line inputs
- For LAN connection troubleshooting on phone hotspots, Expo's auto-detection may pick the wrong network interface — use `npm run start:lan` to force LAN mode

### Code Quality

Quality checks are enforced in CI (see [`.github/workflows/build-apk.yml`](.github/workflows/build-apk.yml)) and can be run locally:

```bash
npm run typecheck     # TypeScript type check
npm run lint          # ESLint (eslint-config-expo + Prettier)
npm run lint:fix      # Auto-fix lint issues
npm run format        # Format all files with Prettier
npm run format:check  # Verify formatting
```

Formatting is handled by [Prettier](https://prettier.io/) (see [`.prettierrc`](.prettierrc)).

## Contributing

Contributions are welcome! Please read [CONTRIBUTING.md](CONTRIBUTING.md) for
guidelines on reporting issues and opening pull requests, and our
[Code of Conduct](CODE_OF_CONDUCT.md). See [SECURITY.md](SECURITY.md) for how to
report security vulnerabilities.

## License

[MIT](LICENSE)
