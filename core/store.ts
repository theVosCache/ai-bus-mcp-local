import type { AibusEvent, Json } from './bridge.ts';
import { isGone } from './errors.ts';
import { sessionOf } from './lists.ts';
import { list, readDrivers, readItem, readMessage, readRemote, readStatus, readThread, type Driver, type Item, type Message, type Remote, type Status, type Thread } from './model.ts';
import { dayBack } from './times.ts';

/** A call to aibus; it rejects with an error that has aibus's `code`. */
export type Call = (method: string, params: Json) => Promise<Json>;

/** What is on screen, so only that is loaded. */
export interface View {
  thread: { bus: string; id: string } | null;
  /** `back`: how many days before today. */
  history: { bus: string | null; back: number } | null;
  remote: string | null;
}

export interface Data {
  status: Status | null;
  /** Every item per bus, finished ones too. */
  items: Map<string, Item[]>;
  /** `bus/id` of the threads with a message that was not sent to the remote yet. */
  unsent: Set<string>;
  thread: Thread | null;
  history: { key: string; day: string; events: Message[] } | null;
  remote: { bus: string; remote: Remote | null; error: string | null } | null;
  /** When everything was last up to date. */
  syncedAt: number | null;
  error: string | null;
}

interface Wanted {
  status: boolean;
  lists: Set<string>;
  items: Map<string, Set<string>>;
  thread: boolean;
  history: boolean;
  remote: boolean;
  /** Buses that were synced: what still waited there may be sent now. */
  synced: Set<string>;
}

/** More changed items than this on one bus: its whole list is one call. */
const MANY = 10;
/** How far back a message is looked for that still waits for the remote. */
const RECENT = 500;
/** How old the status may be, in milliseconds, while somebody watches without a session here. Less than two ticks of the page: one a minute. */
const LOOK = 45_000;

const nothing = (): Wanted => ({ status: false, lists: new Set(), items: new Map(), thread: false, history: false, remote: false, synced: new Set() });
const codeOf = (error: unknown): string => (typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : '');
const said = (error: unknown): string => (error instanceof Error ? error.message : String(error));
export const historyKey = (bus: string | null, back: number, now: number, zone: string | null): string => `${bus ?? ''}|${dayBack(now, back, zone)}`;

/**
 * What the screens show, kept up to date with aibus. An event loads only what it changes; events that come while something loads are taken
 * together. It knows neither Electron nor the page.
 */
export class Store {
  readonly data: Data = { status: null, items: new Map(), unsent: new Set(), thread: null, history: null, remote: null, syncedAt: null, error: null };
  onChange: () => void = () => undefined;

  readonly #call: Call;
  readonly #now: () => number;
  readonly #settle: number;
  readonly #retryAfter: number;
  #view: View = { thread: null, history: null, remote: null };
  #wanted = nothing();
  #timer: ReturnType<typeof setTimeout> | null = null;
  #busy = false;
  #connected = false;
  /** Counts the connections: what fails on an old one says nothing about the new one. */
  #times = 0;
  #drivers: Json | null = null;
  #statusAt = 0;
  #refreshed: (() => void)[] = [];

  constructor(call: Call, { now = Date.now, settle = 20, retryAfter = 5000 }: { now?: () => number; settle?: number; retryAfter?: number } = {}) {
    this.#call = call;
    this.#now = now;
    this.#settle = settle;
    this.#retryAfter = retryAfter;
  }

  /** Connected, for the first time or again: nobody told what was missed, so everything is loaded. */
  connected(): void {
    this.#connected = true;
    this.#times++;
    this.#drivers = null;
    this.#wanted = { status: true, lists: new Set(this.data.items.keys()), items: new Map(), thread: true, history: true, remote: true, synced: new Set() };
    this.#soon(0);
  }

  disconnected(): void {
    this.#connected = false;
    this.#wanted = nothing();
    if (this.#timer !== null) clearTimeout(this.#timer);
    this.#timer = null;
    this.#tellRefreshed();
  }

  #tellRefreshed(): void {
    for (const done of this.#refreshed.splice(0)) done();
  }

  /** What is on screen changed. */
  show(view: View): void {
    const before = this.#view;
    this.#view = view;
    const zone = this.data.status?.timezone ?? null;
    // Also when it was shown before: nothing kept it up to date meanwhile.
    if (view.thread !== null && (view.thread.bus !== before.thread?.bus || view.thread.id !== before.thread.id)) this.#wanted.thread = true;
    if (view.history !== null && this.data.status !== null && (before.history === null || this.data.history?.key !== historyKey(view.history.bus, view.history.back, this.#now(), zone))) this.#wanted.history = true;
    if (view.remote !== null && view.remote !== before.remote) {
      // What was known of this bus stays until the remote answered again.
      if (this.data.remote?.bus !== view.remote) this.data.remote = null;
      this.#wanted.remote = true;
    }
    if (this.#isWanted()) this.#soon(0);
  }

  event({ event, data }: AibusEvent): void {
    const bus = typeof data['bus'] === 'string' ? data['bus'] : null;
    const id = typeof data['id'] === 'string' && data['id'] !== '' ? data['id'] : null;
    this.#wanted.status = true;

    if (event === 'message.posted' && bus !== null) {
      if (id !== null) this.#wantItem(bus, id);
      this.#wantHistory(bus);
    } else if (event === 'remote.refused' && bus !== null) {
      if (id !== null) this.#wantItem(bus, id);
      this.#wantHistory(bus);
    } else if ((event === 'remote.synced' || event === 'remote.failed') && bus !== null) {
      this.#wanted.synced.add(bus);
    } else if (event === 'remote.removed' || event === 'remote.version') {
      if (bus !== null) this.#wanted.lists.add(bus);
      this.#wanted.thread = this.#wanted.history = true;
    } else if (event === 'bus.changed') {
      // A bus was added, removed or changed, or old threads were cleaned up.
      for (const name of this.data.items.keys()) this.#wanted.lists.add(name);
      this.#wanted.thread = this.#wanted.history = this.#wanted.remote = true;
    }
    this.#soon(this.#settle);
  }

  /** Time passed. An agent without a session here that is silent too long is gone without an event, and at midnight the history of today is another one. */
  tick(): void {
    const { status } = this.data;
    if (status?.watchers.some((watcher) => sessionOf(status, watcher) === null) === true && this.#now() - this.#statusAt >= LOOK) {
      this.#wanted.status = true;
      this.#soon(0);
    }
    const { history } = this.#view;
    if (history !== null && this.data.history !== null && this.data.history.key !== historyKey(history.bus, history.back, this.#now(), this.data.status?.timezone ?? null)) {
      this.#wanted.history = true;
      this.#soon(0);
    }
  }

  #wantItem(bus: string, id: string): void {
    const ids = this.#wanted.items.get(bus) ?? new Set();
    this.#wanted.items.set(bus, ids.add(id));
  }

  #wantHistory(bus: string): void {
    const shownBus = this.#view.history?.bus;
    if (this.#view.history !== null && (shownBus === null || shownBus === bus)) this.#wanted.history = true;
  }

  #soon(ms: number): void {
    if (!this.#connected || this.#busy || this.#timer !== null) return;
    this.#timer = setTimeout(() => {
      this.#timer = null;
      void this.#load();
    }, ms);
  }

  async #load(): Promise<void> {
    this.#busy = true;
    const wanted = this.#wanted;
    const times = this.#times;
    this.#wanted = nothing();
    const refreshed = this.#refreshed;
    this.#refreshed = [];
    // Only what is on screen and shows a message that waited; looked at now, because it may have been loading when aibus said it.
    for (const bus of wanted.synced) {
      const waits = (messages: Message[] | undefined): boolean => messages?.some((message) => message.bus === bus && message.remote === 'pending') === true;
      if (waits(this.data.thread?.messages)) wanted.thread = true;
      if (waits(this.data.history?.events)) wanted.history = true;
    }
    const failed: unknown[] = [];
    // One that failed is wanted again, and does not keep the others back.
    const attempt = async (work: () => Promise<void>, again: () => void): Promise<void> => {
      try {
        await work();
      } catch (error) {
        if (times !== this.#times) return; // connected again meanwhile: everything is wanted already
        failed.push(error);
        again();
      }
    };

    if (wanted.status || this.data.status === null) {
      await attempt(() => this.#loadStatus(wanted), () => { this.#wanted.status = true; });
    }
    for (const [bus, ids] of wanted.items) {
      if (ids.size > MANY) wanted.lists.add(bus);
    }
    const known = new Set(this.data.status?.buses.map(({ name }) => name));
    const { thread, history, remote } = this.#view;
    const threadIsAnItem = thread !== null && wanted.items.get(thread.bus)?.has(thread.id) === true && !wanted.lists.has(thread.bus);
    // The remote may take seconds to answer; nothing else waits for that.
    if (remote !== null && wanted.remote) void this.#loadRemote(remote);
    await Promise.all([
      ...[...wanted.lists].filter((bus) => known.has(bus)).map((bus) => attempt(() => this.#loadList(bus), () => { this.#wanted.lists.add(bus); })),
      ...[...wanted.items].filter(([bus]) => known.has(bus) && !wanted.lists.has(bus)).flatMap(([bus, ids]) => [...ids].map((id) => attempt(() => this.#loadItem(bus, id), () => { this.#wantItem(bus, id); }))),
      ...(thread !== null && (wanted.thread || wanted.items.get(thread.bus)?.has(thread.id) === true) && !threadIsAnItem ? [attempt(() => this.#loadItem(thread.bus, thread.id), () => { this.#wanted.thread = true; })] : []),
      ...(history !== null && wanted.history && this.data.status !== null ? [attempt(() => this.#loadHistory(history.bus, history.back), () => { this.#wanted.history = true; })] : []),
    ]);

    this.#busy = false;
    // After the page is drawn again, or when there is nothing to wait for anymore.
    queueMicrotask(() => { for (const done of refreshed) done(); });
    if (times !== this.#times) {
      // Connected again while this ran: what went wrong is of the old connection, and everything is wanted already.
      this.#soon(0);
      return;
    }
    if (failed.some((error) => isGone(codeOf(error)))) {
      // The link says when it is back; then everything is loaded.
      this.#wanted = nothing();
      return;
    }
    this.data.error = failed.length > 0 ? said(failed[0]) : null;
    if (failed.length === 0) this.data.syncedAt = this.#now();
    this.onChange();
    if (failed.length > 0) this.#soon(this.#retryAfter);
    else if (this.#isWanted()) this.#soon(this.#settle);
  }

  /** Loads the status and the buses again now, and is done when that is done. */
  async refresh(): Promise<void> {
    if (!this.#connected) return;
    this.#wanted.status = true;
    for (const name of this.data.items.keys()) this.#wanted.lists.add(name);
    this.#wanted.thread = this.#wanted.history = true;
    const done = new Promise<void>((resolve) => { this.#refreshed.push(resolve); });
    this.#soon(0);
    await done;
  }

  /** The kinds of remotes there are, with what they ask for. */
  async drivers(): Promise<Driver[]> {
    this.#drivers ??= await this.#call('remote.drivers', {});
    return readDrivers(this.#drivers);
  }

  /** Asks a bus's remote again who the user is there; null when nobody looks at that bus anymore. */
  async checkRemote(bus: string): Promise<Data['remote']> {
    await this.#loadRemote(bus);
    return this.data.remote?.bus === bus ? this.data.remote : null;
  }

  #isWanted(): boolean {
    const { status, lists, items, thread, history, remote, synced } = this.#wanted;
    return status || lists.size > 0 || items.size > 0 || thread || history || remote || synced.size > 0;
  }

  async #loadStatus(wanted: Wanted): Promise<void> {
    const answer = await this.#call('status', {});
    const status = readStatus(answer);
    this.data.status = status;
    this.#statusAt = this.#now();
    const names = new Set(status.buses.map(({ name }) => name));
    for (const name of this.data.items.keys()) {
      if (!names.has(name)) this.data.items.delete(name);
    }
    for (const name of names) {
      if (!this.data.items.has(name)) wanted.lists.add(name);
    }

    // `message.list` does not say what still waits for the remote; the history does.
    const unsent = new Set<string>();
    await Promise.all(status.buses.filter(({ sync }) => (sync?.pending ?? 0) > 0).map(async ({ name }) => {
      const { events } = await this.#call('history', { bus: name, limit: RECENT });
      for (const message of list(events).map(readMessage)) {
        if (message.remote === 'pending' && message.id !== null) unsent.add(`${name}/${message.id}`);
      }
    }));
    this.data.unsent = unsent;
  }

  async #loadList(bus: string): Promise<void> {
    const answer = await this.#call('message.list', { bus, all: true });
    this.data.items.set(bus, list(answer['items']).map(readItem));
  }

  /** One item with its thread: it takes its place in the list, and is the open thread when that is the one. */
  async #loadItem(bus: string, id: string): Promise<void> {
    const isShown = (): boolean => this.#view.thread?.bus === bus && this.#view.thread.id === id;
    if (this.data.status?.buses.some(({ name }) => name === bus) !== true) {
      if (isShown()) this.data.thread = null; // its bus was removed
      return;
    }
    try {
      const thread = readThread(await this.#call('message.get', { bus, id }));
      const { messages, ...item } = thread;
      const others = (this.data.items.get(bus) ?? []).filter((one) => one.id !== item.id);
      this.data.items.set(bus, [...others, item].sort((a, b) => b.lastEvent - a.lastEvent));
      if (isShown()) this.data.thread = { ...item, messages };
    } catch (error) {
      if (codeOf(error) !== 'not_found') throw error;
      this.data.items.set(bus, (this.data.items.get(bus) ?? []).filter((one) => one.id !== id));
      if (isShown()) this.data.thread = null;
    }
  }

  async #loadHistory(bus: string | null, back: number): Promise<void> {
    const zone = this.data.status?.timezone ?? null;
    const day = dayBack(this.#now(), back, zone);
    const key = historyKey(bus, back, this.#now(), zone);
    const answer = await this.#call('history', { ...(bus === null ? {} : { bus }), day });
    // Another day may have been chosen meanwhile.
    if (this.#view.history?.bus === bus && this.#view.history.back === back) this.data.history = { key, day, events: list(answer['events']).map(readMessage) };
  }

  /** aibus asks the remote itself, which may take seconds or fail: that is shown on the page of the bus, not as a problem of the app. */
  async #loadRemote(bus: string): Promise<void> {
    const driver = this.data.status?.buses.find(({ name }) => name === bus)?.remote ?? null;
    if (driver === null) return;
    let found: Data['remote'];
    try {
      this.#drivers ??= await this.#call('remote.drivers', {});
      found = { bus, remote: readRemote(await this.#call('bus.remote', { bus }), driver, this.#drivers), error: null };
    } catch (error) {
      if (isGone(codeOf(error))) return;
      found = { bus, remote: null, error: said(error) };
    }
    if (this.#view.remote !== bus) return;
    this.data.remote = found;
    this.onChange();
  }
}
