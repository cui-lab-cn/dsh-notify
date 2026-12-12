# Changelog

All notable changes to this bundle are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[semantic versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.1] - 2026-12-12

### Changed

- Package metadata: `repository`, `homepage`, and `bugs` point at the GitHub
  repository, so the npm page links to the source.
- The README gained npm, CI, and license badges.

## [0.1.0] - 2026-12-11

First release.

### Added

- A bundle for the DeepSeek Harness Desktop app that announces a finished turn,
  a failed turn, an approval request, a plan review, a question, and an input
  request with a desktop notification and a chime.
- Seven preference rows in Settings → General, persisted in the profile through
  the Host settings document: master switch, completion timing (never / only
  when unfocused / always), approval requests, pending questions, notification
  sound, privacy mode for conversation titles, and whether the unread card is
  offered.
- The master row carries a disclosure chevron (hover: “More notification
  settings”) that opens its six sub-rows; they start collapsed, and expanded
  they are indented and marked with a leading dash. The chevron is muted while
  the master switch is off. The switch reproduces the shipped General settings
  switch — 36×20 track in the primary label color, a 16-unit base-surface knob —
  so it matches its neighbours.
- A generated two-tone chime, and a custom sound picker that accepts a local
  `wav`, `mp3`, `ogg`, or `m4a` file up to 1 MB and 5 seconds: choosing
  *Custom* opens the file dialog directly (no extra button), and choosing it
  again replaces the file. *Preview* plays the current choice.
- An unread card in `shell.overlay` that counts DSH's own unread replies, lists
  the three newest with a remainder line, and opens the one you click. A tinted
  header band — status dot, semibold summary, close button — sits above a
  divided list, so the summary reads apart from the conversations. It starts
  clear of the composer (20 px from the right, 140 px up), drags by its title,
  and stores the dropped position in the Host settings document, so the spot
  survives a restart and an update; positions are clamped into the window.
  Its close button asks before it acts: a footer explains that the card stays
  hidden for the run, with **Cancel** and **Hide**. **Hide** silences the card
  until a restart, or until the new **Unread replies** switch is turned off and
  on again; **Cancel** — or a second press on the × — withdraws the question.
- Eight interface languages (en, zh, ja, es, fr, de, ru, pt) for the settings
  rows, the notifications, the unread card, and the plugin page.
- One-time migration of the earlier `dsh-reply-notify` browser preferences into
  the Host settings document.
- A Node test suite of 157 checks covering the event state machine, notification
  shape, sound rules, the unread card (contents, placement, drag, dismissal),
  settings rows with their disclosure and child hierarchy, preference migration,
  locale parity, and custom-sound validation.

### Known limitations

- Clicking a notification switches the conversation but cannot raise a window
  that sits behind another app or in the tray: the Desktop shell exposes no
  window-control API to the page, and Windows blocks background processes from
  taking the foreground. Documented in the README; a future DSH release with a
  window-activation bridge would remove it.
- Desktop only. Windows is tested; macOS is expected to work; Linux is not
  supported in this release.
