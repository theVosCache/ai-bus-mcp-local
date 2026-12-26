import { setTimeout as sleep } from 'node:timers/promises';
import type { AibusEvent, Json, LinkState } from './bridge.ts';
import { Connection } from './connection.ts';
import { AibusError, NOT_CONNECTED } from './errors.ts';
import type { Home } from './home.ts';
import { findPrograms, type Programs } from './programs.ts';
import { startAibus, type Started } from './starter.ts';

export const API = 2;

/** The oldest aibus the app works with: `history` with a `day`, and who the user is. */
export const MIN_VERSION = '0.6.0';

export interface LinkOptions {
  /** Another aibus than the one on the search path. */
  program?: string;
  home: Home;
  env: NodeJS.ProcessEnv;
  minVersion?: string;
  /** How long a lost aibus gets to come back by itself (a restart, an update) before the app starts it. */
  grace?: number;
  /** How long aibus gets to start. */
  startTimeout?: number;
  /** How often a problem is looked at again: the socket every time, everything every fifth time. */
  retryEvery?: number;
  /** For tests. */
  find?: (env: NodeJS.ProcessEnv, signal: AbortSignal) => Promise<Programs>;
  start?: typeof startAibus;
}

class Problem extends Error {
  readonly state: LinkState;
  constructor(state: LinkState & { at: 'problem' }) {
    super(state.reason);
    this.state = state;
  }
}

const numbers = (version: string): number[] => (/^\D*(\d+)\.(\d+)\.(\d+)/.exec(version) ?? []).slice(1).map(Number);

/** Whether a version is older than another; a development version counts as the version it is named after. */
export function isOlder(version: string, than: string): boolean {
  const [a, b] = [numbers(version), numbers(than)];
  for (let i = 0; i < 3; i++) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) < (b[i] ?? 0);
  }
  return false;
}

/**
 * The app's link to aibus, for as long as the app runs: finds the service, starts it when needed, says hello as `gui`,
 * follows its events, and connects again when it was lost.
 */
export class Link {
  onState: (state: LinkState) => void = () => undefined;
  onEvent: (event: AibusEvent) => void = () => undefined;

  readonly #options: Required<Omit<LinkOptions, 'program'>> & Pick<LinkOptions, 'program'>;
  readonly #stop = new AbortController();
  #state: LinkState = { at: 'looking', step: 'socket' };
  #connection: Connection | null = null;
  /** One that still says hello. */
  #opening: Connection | null = null;
  #times = 0;
  #wake: () => void = () => undefined;
  #running: Promise<void> | null = null;

  constructor(options: LinkOptions) {
    this.#options = { minVersion: MIN_VERSION, grace: 1000, startTimeout: 10_000, retryEvery: 2000, find: findPrograms, start: startAibus, ...options };
  }

  get state(): LinkState {
    return this.#state;
  }

  start(): void {
    this.#running ??= this.#run();
  }

  /** Ends the link. aibus itself goes on. */
  async stop(): Promise<void> {
    this.#stop.abort();
    this.#wake();
    this.#connection?.close();
    this.#opening?.close();
    await this.#running;
  }

  /** The user asks to look again now. */
  retry(): void {
    if (this.#state.at !== 'problem') return;
    this.#set({ at: 'looking', step: 'socket' });
    this.#wake();
  }

  call(method: string, params: Json = {}, timeout?: number): Promise<Json> {
    return this.#connection?.call(method, params, timeout) ?? Promise.reject(new AibusError(NOT_CONNECTED, 'There is no connection to aibus now.'));
  }

  async #run(): Promise<void> {
    let round = 0;
    let short = 0;
    while (!this.#stopped()) {
      try {
        const connection = await this.#connect(round % 5 === 0 || this.#state.at !== 'problem');
        round = 0;
        const begin = Date.now();
        await this.#follow(connection);
        // An aibus that hangs up at once is not asked again at once, but after longer and longer.
        short = Date.now() - begin < 1000 ? short + 1 : 0;
        if (short > 0) await this.#pause(Math.min(50 * 2 ** short, this.#options.retryEvery));
      } catch (error) {
        if (this.#stopped()) return;
        this.#set(error instanceof Problem ? error.state : { at: 'problem', reason: 'failed', said: error instanceof Error ? error.message : String(error) });
        round++;
        await this.#pause(this.#options.retryEvery);
      }
    }
  }

  #stopped(): boolean {
    return this.#stop.signal.aborted;
  }

  /** Connected: tells so, and waits until the connection is gone. */
  async #follow({ connection, version }: { connection: Connection; version: string }): Promise<void> {
    const gone = new Promise<void>((resolve) => {
      connection.onClose = resolve;
    });
    if (connection.closed) return;
    this.#connection = connection;
    this.#set({ at: 'connected', version, times: ++this.#times });
    await gone;
    this.#connection = null;
    if (!this.#stop.signal.aborted) this.#set({ at: 'lost' });
  }

  async #connect(everything: boolean): Promise<{ connection: Connection; version: string }> {
    // After a loss the service may be restarting: whoever does that goes first.
    const until = Date.now() + (this.#state.at === 'lost' ? this.#options.grace : 0);
    do {
      const found = await this.#open();
      if (found !== null) return found;
      if (Date.now() < until) await this.#pause(100);
    } while (Date.now() < until && !this.#stop.signal.aborted);
    // While the user updates aibus or the app, aibus stays as they left it: they stop it to copy its data. It is started again when
    // they ask to look now; one that somebody else starts is found by itself.
    if (this.#state.at === 'problem' && (!everything || this.#state.reason === 'old' || this.#state.reason === 'newer')) throw new Problem(this.#state);

    return this.#startAndOpen();
  }

  async #startAndOpen(): Promise<{ connection: Connection; version: string }> {
    this.#stop.signal.throwIfAborted();
    this.#step('programs');
    const { home, env, find, start, startTimeout } = this.#options;
    const programs = await find(env, this.#stop.signal);
    const aibus = this.#options.program ?? programs.aibus;
    if (aibus === null) throw new Problem({ at: 'problem', reason: 'missing' });
    if (programs.php === null) throw new Problem({ at: 'problem', reason: 'php' });

    this.#stop.signal.throwIfAborted();
    this.#step('starting');
    const started = start(aibus, programs, home, env);
    try {
      const until = Date.now() + startTimeout;
      while (Date.now() < until) {
        this.#stop.signal.throwIfAborted();
        const found = await this.#open();
        if (found !== null) return found;
        this.#checkExit(started);
        await this.#pause(100);
      }
      throw new Problem({ at: 'problem', reason: 'failed', said: started.said() || `aibus did not answer within ${startTimeout / 1000} seconds.` });
    } finally {
      started.forget();
    }
  }

  /** aibus ended while it started. When another one runs already, that one is about to answer. */
  #checkExit(started: Started): void {
    const code = started.code();
    if (code === null) return;
    const said = started.said();
    if (/already runs/i.test(said)) return;
    throw new Problem(/not set up/i.test(said) ? { at: 'problem', reason: 'setup' } : { at: 'problem', reason: 'failed', said: said || `aibus stopped with code ${code}.` });
  }

  /** A connection that said hello and subscribed; null when nothing listens. */
  async #open(): Promise<{ connection: Connection; version: string } | null> {
    let connection: Connection;
    try {
      connection = await Connection.open(this.#options.home.socket);
    } catch {
      return null;
    }
    this.#opening = connection;
    if (this.#stopped()) connection.close();
    try {
      const hello = await connection.call('hello', { api: API, client: 'gui', name: 'aibus local' }, 10_000);
      const version = typeof hello['version'] === 'string' ? hello['version'] : '';
      const { minVersion } = this.#options;
      if (isOlder(version, minVersion)) throw new Problem({ at: 'problem', reason: 'old', has: version, needs: minVersion });
      connection.onEvent = (event) => {
        this.onEvent(event);
      };
      await connection.call('subscribe', {}, 10_000);
      return { connection, version };
    } catch (error) {
      connection.close();
      if (error instanceof AibusError && error.code === NOT_CONNECTED) return null; // it stopped just now
      if (error instanceof AibusError && error.code === 'invalid') {
        const speaks = Number(/speaks API version (\d+)/.exec(error.message)?.[1] ?? 0);
        throw new Problem(speaks > API ? { at: 'problem', reason: 'newer' } : { at: 'problem', reason: 'old', needs: this.#options.minVersion });
      }
      throw error;
    } finally {
      this.#opening = null;
    }
  }

  /** Says how far looking is, but keeps a problem on screen while it is looked at again. */
  #step(step: 'programs' | 'starting'): void {
    if (this.#state.at === 'looking') this.#set({ at: 'looking', step });
  }

  #set(state: LinkState): void {
    if (JSON.stringify(state) === JSON.stringify(this.#state)) return;
    this.#state = state;
    this.onState(state);
  }

  async #pause(ms: number): Promise<void> {
    if (this.#stop.signal.aborted) return;
    const wake = new AbortController();
    this.#wake = () => {
      wake.abort();
    };
    await sleep(ms, undefined, { signal: wake.signal }).catch(() => undefined);
  }
}
