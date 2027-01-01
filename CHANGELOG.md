# Changelog

## [Unreleased]

## [0.3.0] - 2027-01-01
It works with aibus 0.6.0 and newer; how far a review is needs 0.10.0.
- With aibus 0.10.0 an open PR shows how far its review is (BUS-14), in the list and in the thread, such as `open 0/1`, `in review, 0/1 approved`, `changes requested`,
  `updated, review again` or `approved 1/1`. With an older aibus it shows its state and review places, as before.
- An answered `CHECK IN REQUEST` is under Closed, as in `aibus tui` from 0.10.0. It was in neither list.
- The links to new versions, in the menu and on the screen "Update this app", go to the new address of the project. The old one still works.

## [0.2.0] - 2026-12-30
It works with aibus 0.6.0 and newer; the agents of others need 0.8.0.
- With aibus 0.8.0 you also see the agents of others on a bus with a remote, and your own on another computer: on Agents, on the page of a bus and in
  the counts. The app says so, and that the time is that of their last message. You can ask them to check in.
- An agent that joins again after it left a request to check in unanswered, or answered a later one, can be asked again. It said "Asked to check in" for good.
- An agent of this computer that is not connected at the moment is no longer called one on another computer, and goes from the list when aibus drops it.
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
