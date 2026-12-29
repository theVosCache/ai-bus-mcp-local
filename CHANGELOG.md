# Changelog

## [Unreleased]
- The license is MIT, see `LICENSE`. It is also inside the app.

## [0.1.0] - 2026-12-26
The first release, for a Mac with Apple silicon. It needs aibus 0.6.0.
- Everything you can do in `aibus tui`: reply, close a thread, mark a PR as merged, ask an agent to check in, clean up closed threads, add and
  remove buses, choose the default, put a bus on a remote, change, check and sync it, make it local again, and restart aibus. With the same keys.
- A refusal is shown in the words of aibus, and what you typed stays.
- A new address for a remote needs the token again: the saved one is not sent to another address.
- The app quits while it shows that aibus is missing, too old or not set up.
- The screens, for reading: Open and Closed with their threads, Agents, History per day, Buses and the page of one bus. They follow aibus
  live, with the keys of `aibus tui` and the app's menu. It needs aibus 0.6.0.
- The app finds aibus through your login shell, starts it when it does not run, and connects again when it stopped.
- An icon: the mark of the sidebar.
- A start screen for each reason it cannot connect: aibus is not found, PHP is missing, aibus is not set up, does not start or is too
  old, or the app itself is too old.
- Opened hidden, as macOS can do, the app waits with its window until you go to it.
- The version in the About window, and "Look for a New Version" in the menu, which opens the releases in the browser.
