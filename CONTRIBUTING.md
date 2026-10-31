# Contributing

Thanks for your interest in contributing! This project is a local-first diary
app, and we welcome bug reports, feature suggestions, and pull requests.

Please read our [Code of Conduct](CODE_OF_CONDUCT.md) before participating.

## Getting started

See the [README](README.md) for prerequisites and how to run the app locally.
In short:

```bash
npm install
npm start
```

The app uses native modules that Expo Go does not ship, so you will need a
development build (`npx expo run:android` / `npx expo run:ios`) — see the
README's "Local Debugging" section.

## Reporting issues

- Search [existing issues](../../issues) first to avoid duplicates.
- Use the issue templates when available (bug report / feature request).
- Include steps to reproduce, expected vs. actual behavior, and device /
  environment details.

## Making changes

1. Fork the repository and create a branch off `main`.
2. Keep changes focused on a single concern.
3. Follow the existing code style — TypeScript in strict mode.
4. Run the type check before opening a pull request:

   ```bash
   npx tsc --noEmit
   ```

5. Write a clear, descriptive pull request using the PR template.

## Commit messages

This project uses [Conventional Commits](https://www.conventionalcommits.org/)
with a short English or Chinese subject, for example:

```
feat: 支持语音日记
fix: editor keyboard avoidance
docs: add contributing guide
```

## Style

- TypeScript strict mode is enabled — avoid `any` unless necessary.
- UI text and themes live in `src/theme/`; reuse the tokens there.
- Database access goes through `src/services/database.ts` — do not inline SQL
  in screens.
- Native-module patches are persisted via `patch-package` (see README).

## Getting help

If you are unsure whether an idea fits the project, open an issue to discuss it
before investing in a large change.
