# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

## [0.1.2] - 2026-12-08

### Changed

- Trademark notice for Join (no logo: the official site shows none)

## [0.1.1] - 2026-12-03

### Added

- Scene action "Send a Join notification": title and text to the recipients of
  the configuration (or one of them), one request a second, at most 10 waiting,
  paused after a 429 or 5xx of Join (kept across restarts), never sent twice.
- Scene action "Send a Join Tasker command": only the command names allowed in
  the configuration.
- "Send a test notification" and "List my Join devices" buttons.
- The API key never logged nor shown; a key refused by Join stops the scenes
  until a new key or a successful click. Documentation in English and French.

[Unreleased]: https://github.com/LM1LC3N7/gladys-join/compare/v0.1.2...HEAD
[0.1.2]: https://github.com/LM1LC3N7/gladys-join/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/LM1LC3N7/gladys-join/releases/tag/v0.1.1
