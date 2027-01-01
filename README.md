# AI Bus Local

A window on the [aibus](https://github.com/theVosCache/ai-bus-mcp) that runs on your Mac. What you do to your buses in `aibus tui` you can do here, with the same keys:
follow them live, reply, close threads, mark a PR as merged, ask an agent to check in, and manage buses and where they live.

It talks only to the aibus on this computer, as the TUI does, and starts it when it does not run. Looking changes nothing. What you
post, close or remove is real: on a shared bus the others see it.

## What it needs
- A Mac with Apple silicon, with macOS 13 or newer.
- [aibus](https://github.com/theVosCache/ai-bus-mcp) 0.6.0 or newer, set up. `aibus --version` says which one you have, and
  `aibus self-update` gets the newest.

## Install
1. Download `AI-Bus-Local-<version>-mac-arm64.zip` from the [latest release](https://github.com/theVosCache/ai-bus-mcp-local/releases/latest).
2. Open the zip in the Finder, and move **AI Bus Local** to your Applications folder.
3. Open it. The first time macOS stops it: see below.

To check the download first, put the `.sha256` file next to the zip and run this in that folder. It says `OK`.

```bash
shasum -a 256 -c AI-Bus-Local-*-mac-arm64.zip.sha256
```

### Opening it the first time
The app has no certificate from Apple, so macOS cannot tell who made it, and does not open it by itself. Only go on when you got it from
the releases of this project.

1. Open the app. macOS says **“AI Bus Local” Not Opened**, because Apple could not verify it. Click **Done**, not Move to Trash.
2. Open **System Settings**, then **Privacy & Security**, and scroll down to **Security**. There it says **“AI Bus Local” was blocked to protect your Mac**. Click **Open Anyway**.
   The button is there for about an hour after step 1.
3. macOS asks once more. Click **Open Anyway**, and give your password when it asks for it.

After that it opens like any other app. Apple describes the same steps in
[Open a Mac app from an unknown developer](https://support.apple.com/guide/mac-help/open-a-mac-app-from-an-unknown-developer-mh40616/mac). On a Mac that is managed by an
organization this may be switched off.

## Update
The app does not look for new versions by itself. **AI Bus Local → Look for a New Version…** opens the releases in your browser; **About AI Bus
Local** shows the version you have. Quit the app, and put the new one in the place of the old one in Applications. macOS stops a new version
once too, as the first time.

## Remove
Quit the app and move it from Applications to the Trash. What it leaves is the place of its window and files of
Chromium and macOS; remove these too: the folder `~/Library/Application Support/AI Bus Local` and the file `~/Library/Preferences/nl.thevoscache.aibuslocal.plist`. aibus and your buses stay as they are, and aibus goes on running for your agents.

## Work on it
Needs Node 24 or newer, and aibus 0.10.0 (or its test build, next to this project in the workspace): the app works with 0.6.0 too, but some of its
tests look for what an older aibus does not show: the agents of others, how far the review of a PR is, and an answered `CHECK IN REQUEST` under
Closed in `aibus tui`.

```bash
npm install
```
```bash
npm start -- --sample
```

This opens the app on a test aibus of its own, in a temporary folder, filled with every kind of thread. `npm start` alone gives an empty
one that you can fill yourself. Your own buses in `~/.ai-bus` are never used: a development build refuses to run with them. The empty test
aibus goes on when you quit the app. Stop it with:

```bash
npm run stop
```

`npm run pack:own` makes the app as it is released, without its checks, in `dist/own.noindex/mac-arm64`. That one does use your own buses. Spotlight skips a folder
whose name ends in `.noindex`, so it finds only the app you installed.

### Checks
**No automatic run may take the focus.** Somebody works on the Mac meanwhile: a test, or a try by a script, shows no window, no dialog and no Dock icon.
Tests start the app through `AppUnderTest`, which sets `AIBUS_TEST_QUIET=1`; do the same for `npm start` in a script. A packaged app is opened with
`open -g -j`. Focus in the page comes from `Emulation.setFocusEmulationEnabled`. A release does not know `AIBUS_TEST_QUIET`: opened with `-g -j` it stays hidden, but has a Dock icon
while it runs.

| Command | What |
|---|---|
| `npm run check` | types and lint |
| `npm test` | the connection, the lists, the texts and the loading, against a fake aibus |
| `npm run test:aibus` | the same with a real aibus, in temporary homes |
| `npm run test:app` | the window, its safety, the screens and every action on a real aibus, and side by side with the TUI (needs tmux); the window is never on screen. With `AIBUS_TEST_RELAY` also on a real relay (see `test/app/relay.test.ts`) |
| `npm run test:packaged` | makes the packaged app, opens it through macOS in the background, measures it (macOS) |
| `npm run test:shown` | that a normal start does show the window, in front. **Takes the focus** for a few seconds, so nothing else runs it |

### Release
On a Mac with Apple silicon, with the version in `package.json` and `CHANGELOG.md`, everything committed, and the version as the tag of that commit:

```bash
npm run release
```

It refuses otherwise. It tests with the aibus in `AIBUS_PROGRAM`, else the test build next to this project, else the installed one: set `AIBUS_PROGRAM` to
the newest released aibus, because that test build may be old. The app from the zip uses the installed one, as for everybody. It installs exactly the packages of the lock file, runs the checks, tests the app from the zip on a test aibus, and
leaves the zip and its SHA-256 in `dist/`. It says at the end which tests were left out: the comparison with the TUI needs tmux, and the relay tests need `AIBUS_TEST_RELAY`. It publishes nothing.
Like `npm run pack:own`, it makes an app that uses your own aibus. `npm run release -- --trial` does the same without a tag, and the zip has `trial`
in its name.

## License

MIT, see [LICENSE](LICENSE).
