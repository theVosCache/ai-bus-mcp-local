# CLAUDE.md

## What this is
A desktop app (Electron, TypeScript) on the aibus that runs on this computer. The plan and the user's decisions:
`docs/ai-bus-mcp-local/plan/desktop_app.md` in the workspace; the phases: `docs/ai-bus-mcp-local/build_plan/desktop_app/`. The design is the
OpenDesign project "AI Bus Local". The API: `mcp/ai-bus-mcp/docs/api/v2.md`. Status: phases 1 (connection), 2 (reading) and 3 (acting) are built.

## Never touch the user's own aibus
`~/.ai-bus` holds real buses. **Never run `aibus` without `AIBUS_HOME`, not even `aibus --version`:** it starts up on the user's own folder. A
test home also has a `.env` in it (`AIBUS_SETUP_EXECUTED=true`), or aibus takes the settings of `~/.ai-bus`.
- Tests make a home with `temporaryHome()` and run aibus only through `test/support/aibus.ts`. A test of the guard itself gets a `HOME` of its own.
- A development build and `npm start` / `npm run stop` refuse the user's own aibus (`core/home.ts`, which compares the folders themselves,
  not only their paths). The build also refuses a home without a `.env`.
- Only `scripts/build.ts --release` makes a build that uses the user's own aibus: `npm run pack:own` and `npm run release` (also with `--trial`) run it. Never
  start such a build without `AIBUS_HOME`: that is for the user.

## Never take the focus
The user works on this Mac meanwhile (user, 2026-12-26). No automatic run, and nothing a session tries by script, shows a window or a dialog, or becomes the front app.
- Tests start the app through `AppUnderTest`, which sets `AIBUS_TEST_QUIET=1`; set it yourself for `npm start` in a script. Focus in the page comes from
  `Emulation.setFocusEmulationEnabled`.
- A release build does not know that variable: open it with `open -g -j`, a test home and a `--user-data-dir` of its own.
- `npm run test:shown` does take the focus: only the user runs it, or a session after the user agreed.

## Layout
```
core/      the connection, no Electron: Connection (one socket), Link (find, start, hello, follow, connect again),
           calls.ts (the calls the pages may make), bridge.ts (types the pages share). Without Node, used by the pages: model.ts
           (aibus's answers), message.ts (a message's text), outcome.ts (how an
           action went, and what the standard allows), connect-line.ts, lists.ts (as the TUI's BusData), times.ts, store.ts (what to load when)
app/       Electron: main, window, pages (the app:// address, policy, no internet), bridge and preload
ui/        the pages. They know only `window.aibus`. screens.ts builds what is shown, dom.ts changes only what differs, actions.ts
           has what the user can do, ask.ts the questions and messages, main.ts the keys. styles.css, local.css and fonts are copies of the design's; what the app adds is in screens.css and start.css
scripts/   build (esbuild) and start (a test aibus)
build/     the icon: icon.svg is the source, icon.png made from it (`sips -s format png build/icon.svg --out build/icon.png`)
test/      core (fake aibus), aibus (a real one: AIBUS_PROGRAM, else the workspace's build, else the installed one), app (the real window, over Chromium's debugging port)
```

## Rules
- Commit, push, release and make a repository only when the user asks. Conventional Commit messages.
- **The repository is public** (`theVosCache/mcp-suite-ai-bus-mcp-local`; user, 2026-12-26). No paths with a user's name, and no names of people,
  customers, buses or relays that exist: not in code, sample data, tests or pictures. The design's sample data does have them: do not copy it.
- Test-driven. `npm run check` and `npm test` pass before anything is reported as done; `test:aibus` and `test:app` too when the
  connection or the window changed.
- Strict TypeScript; `any` only with a reason in the code. TypeScript stays on 6 while typescript-eslint does not take 7.
- As few packages as possible, and none at run time: the packaged app holds only our own code and Electron.
- **Texts of messages are written by others.** Pages use `textContent`, never HTML strings (lint refuses `innerHTML`), and no `style=""` or
  `onclick=""`: the content security policy blocks them, and the design does use them.
- A page call that is new goes in `core/calls.ts` with exactly the params it uses, and their values where only some are right: a page that was
  tricked must not be able to hand out a task.
- **A token** goes from its field to aibus and nowhere else: not in an attribute, a draft, a log or a message of the app. A test looks for it.
- After a timeout or a lost connection nobody knows whether an action was done: never say that it was not.
- **No endless animation.** One pulsing dot cost 145 MB and 15% of a core.
- Times of aibus: some have no zone (`2026-12-26 14:00:00`); they are UTC. Everything is shown in `timezone` of `status`.
- `test/support/sample.ts` fills a test aibus with every kind of thread. A new kind goes in there.
