# Changelog

## [Unreleased]
- Everything you can do in `aibus tui`: reply, close a thread, mark a PR as merged, ask an agent to check in, clean up closed threads, add and
  remove buses, choose the default, put a bus on a remote, change, check and sync it, make it local again, and restart aibus. With the same keys.
- A refusal is shown in the words of aibus, and what you typed stays.
- The screens, for reading: Open and Closed with their threads, Agents, History per day, Buses and the page of one bus. They follow aibus
  live, with the keys of `aibus tui` and the app's menu. It needs aibus 0.6.0.
- The app finds aibus through your login shell, starts it when it does not run, and connects again when it stopped.
- An icon: the mark of the sidebar.
- A start screen for each reason it cannot connect: aibus is not found, PHP is missing, aibus is not set up, does not start or is too
  old, or the app itself is too old.
