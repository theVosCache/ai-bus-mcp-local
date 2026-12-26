import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/** The app with its page, driven through Chromium's own debugging port (nothing in the app itself is for tests). */
export class AppUnderTest {
  readonly process: ChildProcess;
  readonly #folder: string;
  output = '';
  #socket: WebSocket | null = null;
  #id = 0;
  readonly #waiting = new Map<number, (message: Record<string, unknown>) => void>();

  /** The app stays out of the way of whoever works on this Mac: no focus, no Dock icon, no window. `shown`: only for the test of that itself. */
  constructor(program: string, args: string[], env: NodeJS.ProcessEnv, userData: string, shown = false) {
    this.#folder = userData;
    this.process = spawn(program, [...args, '--remote-debugging-port=0'], { env: { ...env, AIBUS_TEST_QUIET: shown ? '0' : '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
    for (const stream of [this.process.stdout, this.process.stderr]) stream?.on('data', (text: Buffer) => { this.output += text.toString(); });
  }

  async open(): Promise<void> {
    const file = path.join(this.#folder, 'DevToolsActivePort');
    const port = await eventually('the debugging port', () => fs.readFileSync(file, 'utf8').split('\n')[0]);
    const target = await eventually('the page', async () => {
      const list = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()) as { type: string; url: string; webSocketDebuggerUrl: string }[];
      return list.find(({ type, url }) => type === 'page' && url.startsWith('app://'));
    });
    const socket = new WebSocket(target.webSocketDebuggerUrl);
    this.#socket = socket;
    socket.addEventListener('message', ({ data }) => {
      const message = JSON.parse(String(data)) as Record<string, unknown>;
      this.#waiting.get(Number(message['id']))?.(message);
    });
    await new Promise((resolve) => { socket.addEventListener('open', resolve); });
  }

  async send(method: string, params: object = {}): Promise<Record<string, unknown>> {
    const id = ++this.#id;
    const answer = await new Promise<Record<string, unknown>>((resolve) => {
      this.#waiting.set(id, resolve);
      this.#socket?.send(JSON.stringify({ id, method, params }));
    });
    this.#waiting.delete(id);
    return answer['result'] as Record<string, unknown>;
  }

  /** The value of an expression in the page. */
  async evaluate(expression: string): Promise<unknown> {
    const { result, exceptionDetails } = (await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true })) as { result: { value?: unknown }; exceptionDetails?: unknown };
    if (exceptionDetails !== undefined) throw new Error(JSON.stringify(exceptionDetails));
    return result.value;
  }

  async picture(file: string): Promise<void> {
    const { data } = await this.send('Page.captureScreenshot');
    fs.writeFileSync(file, Buffer.from(String(data), 'base64'));
  }

  /** The value of an expression in the main process, with `electron` in reach. Only for an app started with `--inspect=0`. */
  async inMain(expression: string): Promise<unknown> {
    const url = await eventually('the inspector', () => /ws:\/\/127\.0\.0\.1:\d+\/[0-9a-f-]{30,}/.exec(this.output)?.[0]);
    const socket = new WebSocket(url);
    await new Promise((resolve) => { socket.addEventListener('open', resolve); });
    const answer = new Promise<unknown>((resolve) => {
      socket.addEventListener('message', ({ data }) => { resolve((JSON.parse(String(data)) as { result?: { result?: { value?: unknown } } }).result?.result?.value); });
    });
    const text = `(() => { const electron = process.getBuiltinModule('module').createRequire(process.cwd() + '/x.js')('electron'); return ${expression}; })()`;
    socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: text, returnByValue: true } }));
    const value = await answer;
    socket.close();
    return value;
  }

  /** Quits as the user does, and waits until the app is gone. */
  async quit(): Promise<void> {
    if (this.process.exitCode !== null) return;
    const gone = new Promise((resolve) => this.process.once('exit', resolve));
    if (this.#socket !== null) void this.send('Browser.close');
    else this.process.kill('SIGTERM');
    const timer = setTimeout(() => this.process.kill('SIGKILL'), 5000);
    await gone;
    clearTimeout(timer);
    this.#socket?.close();
  }
}

/** Tries until it gives something. */
export async function eventually<T>(what: string, find: () => T | undefined | Promise<T | undefined>, ms = 15_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    try {
      const found = await find();
      if (found !== undefined && found !== false) return found;
    } catch {
      // not yet
    }
    if (Date.now() > end) throw new Error(`Waited too long for ${what}.`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}
