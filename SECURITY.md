# Security Policy

## Reporting a Vulnerability

Please report security vulnerabilities privately rather than opening a public
issue, so we can address them before they are disclosed.

- **Preferred:** use GitHub's
  [private vulnerability reporting](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability)
  on the repository's **Security** tab.
- **Alternative:** email `mikan12025@outlook.com`.

Please include as much detail as you can: a description of the issue, steps to
reproduce, and (if you have it) a suggested fix. We will acknowledge receipt
and aim to respond within a reasonable timeframe.

## Security Model

This is a **local-first, offline-only** application:

- All diary data lives in a local SQLite database and the app's sandboxed
  file system. There is no backend, no network layer, and no cloud sync.
- The main security surface is therefore the device itself: media files,
  backups, and any exported data are only as protected as the device.

Please keep this in mind when evaluating impact: a vulnerability here generally
affects the local user's own data, not a shared service.

## Supported Versions

| Version | Supported |
|---|---|
| latest (`main`) | :white_check_mark: |
| older releases | :x: |
