# AI Bus Local

A window on the [aibus](https://github.com/theVosCache/ai-bus-mcp) that runs on this computer: a desktop app that will do what
`aibus tui` does. Built with Electron and TypeScript.

**Now:** it does what the TUI does. Follow your buses live, reply, close threads, mark a PR as merged, ask an agent to check in, and manage
buses and where they live. It needs aibus 0.6.0.

## Try it
Needs Node 24 or newer, and aibus 0.6.0 (or its test build, next to this project in the workspace).

```bash
npm install
```
```bash
npm start -- --sample
```


This opens the app on a test aibus of its own, in a temporary folder, filled with every kind of thread. `npm start` alone gives an empty
one that you can fill yourself. Your own buses in `~/.ai-bus` are never used: a development build
refuses to run with them. The empty test aibus goes on when you quit the app. Stop it with:

```bash
npm run stop
```

## Use it with your own buses
There is no release yet. This makes the app for your own aibus, on this Mac only, in `dist/own/mac-arm64`:

```bash
npm run pack:own
```

It talks to the aibus that runs for you, as `aibus tui` does, and starts it when it does not run. Looking changes nothing. What you post,
close or remove is real: on a shared bus the others see it.

## Checks
| Command | What |
|---|---|
| `npm run check` | types and lint |
| `npm test` | the connection, the lists, the texts and the loading, against a fake aibus |
| `npm run test:aibus` | the same with a real aibus, in temporary homes |
| `npm run test:app` | the window, its safety, the screens and every action on a real aibus, and side by side with the TUI (needs tmux); opens the app and closes it. With `AIBUS_TEST_RELAY` also on a real relay (see `test/app/relay.test.ts`) |
| `npm run test:packaged` | makes the packaged app, opens it as the Finder does, measures it (macOS) |
