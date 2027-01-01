import type { Json } from './bridge.ts';

// What aibus's answers hold, read field by field: a field that is missing or of another kind gets an empty value, never a crash.

export interface Item {
  bus: string;
  id: string;
  type: string;
  state: string;
  project: string | null;
  tldr: string;
  poster: string;
  addressedTo: string | null;
  holder: string | null;
  /** How many reviewers a PR asks for, on version 2 of the message standard; null for everything else. */
  reviewers: number | null;
  places: string[];
  /** How far the review of an open PR is, with the text to show for it (aibus 0.10.0 and later); `state` stays open. */
  review: { status: string; label: string } | null;
  createdAt: string;
  updatedAt: string;
  lastEvent: number;
}

export interface Message {
  event: number;
  bus: string;
  id: string | null;
  type: string;
  writer: string;
  addressedTo: string | null;
  text: string;
  createdAt: string;
  /** Why it breaks the message standard; then it does not count. */
  problems: string[];
  /** On a remote bus: pending, sent, received or refused. */
  remote: string | null;
  remoteProblems: string[];
}

export interface Thread extends Item {
  messages: Message[];
}

export interface Sync {
  syncedAt: string | null;
  pending: number;
  error: string | null;
}

export interface Bus {
  name: string;
  isDefault: boolean;
  /** The driver of its remote, or null for a bus on this computer. */
  remote: string | null;
  where: string | null;
  standard: number;
  sync: Sync | null;
}

export interface Watcher {
  agent: string;
  bus: string;
  /**
   * An agent of someone else, or of the user on another computer (aibus 0.8.0 and later). aibus knows it only by its messages: `lastSeenAt` is
   * its last one, and it has no session here.
   */
  elsewhere: boolean;
  joinedAt: string | null;
  lastSeenAt: string | null;
}

export interface Session {
  id: string;
  agent: string;
  watching: string[];
}

export interface Status {
  buses: Bus[];
  watchers: Watcher[];
  sessions: Session[];
  person: string;
  /** The zone a `day` of the history is in. */
  timezone: string | null;
  /** After how many days finished threads are removed. */
  keepDays: number | null;
}

/** A bus's remote, as `bus.remote` gives it after asking the remote itself. */
export interface Remote {
  settings: { key: string; label: string; value: string }[];
  name: string;
  handle: string;
  warnings: string[];
  /** An agent added it, and an agent never gives a secret: it waits for the user's token. */
  waiting: boolean;
}

/** A kind of remote, with the settings it asks for. */
export interface Driver {
  name: string;
  description: string;
  settings: { key: string; label: string; description: string; required: boolean; secret: boolean }[];
}

const text = (value: unknown): string => (typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '');
const textOrNull = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);
/** Some of aibus's times come straight from its database: `2026-12-26 14:00:00`, in UTC but without saying so. */
const timeOrNull = (value: unknown): string | null => {
  const time = textOrNull(value);
  return time !== null && /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(time) ? `${time.replace(' ', 'T')}Z` : time;
};
const number = (value: unknown): number => (typeof value === 'number' ? value : 0);
const texts = (value: unknown): string[] => (Array.isArray(value) ? value.map(text) : []);
const object = (value: unknown): Json => (typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Json) : {});
export const list = (value: unknown): Json[] => (Array.isArray(value) ? value.map(object) : []);

/** Null without a text to show: then the state says it. */
const readReview = (json: Json): Item['review'] => {
  const label = textOrNull(json['label']);
  return label === null ? null : { status: text(json['status']), label };
};

export const readItem = (json: Json): Item => ({
  bus: text(json['bus']),
  id: text(json['id']),
  type: text(json['type']),
  state: text(json['state']),
  project: textOrNull(json['project']),
  tldr: text(json['tldr']),
  poster: text(json['poster']),
  addressedTo: textOrNull(json['addressed_to']),
  holder: textOrNull(json['holder']),
  reviewers: typeof json['reviewers'] === 'number' ? json['reviewers'] : null,
  places: texts(json['places']),
  review: readReview(object(json['review'])),
  createdAt: text(json['created_at']),
  updatedAt: text(json['updated_at']),
  lastEvent: number(json['last_event']),
});

export const readMessage = (json: Json): Message => ({
  event: number(json['event']),
  bus: text(json['bus']),
  id: textOrNull(json['id']),
  type: text(json['type']),
  writer: text(json['writer']),
  addressedTo: textOrNull(json['addressed_to']),
  text: text(json['text']),
  createdAt: text(json['created_at']),
  problems: texts(json['problems']),
  remote: textOrNull(json['remote']),
  remoteProblems: texts(json['remote_problems']),
});

export const readThread = (json: Json): Thread => ({ ...readItem(json), messages: list(json['thread']).map(readMessage) });

const readSync = (json: Json): Sync => ({ syncedAt: timeOrNull(json['synced_at']), pending: number(json['pending']), error: textOrNull(json['error']) });

export function readStatus(json: Json): Status {
  const prune = object(json['prune']);
  return {
    buses: list(json['buses']).map((bus) => ({
      name: text(bus['name']),
      isDefault: bus['default'] === true,
      remote: textOrNull(bus['remote']),
      where: textOrNull(bus['where']),
      standard: typeof bus['standard'] === 'number' ? bus['standard'] : 1,
      sync: bus['sync'] === undefined || bus['sync'] === null ? null : readSync(object(bus['sync'])),
    })),
    watchers: list(json['watchers']).map((watcher) => ({ agent: text(watcher['agent']), bus: text(watcher['bus']), elsewhere: watcher['elsewhere'] === true, joinedAt: timeOrNull(watcher['joined_at']), lastSeenAt: timeOrNull(watcher['last_seen_at']) })),
    sessions: list(json['sessions']).map((session) => ({ id: text(session['id']), agent: text(session['agent']), watching: texts(session['watching']) })),
    person: text(json['person']),
    timezone: textOrNull(json['timezone']),
    keepDays: typeof prune['days'] === 'number' ? prune['days'] : null,
  };
}

export const readDrivers = (json: Json): Driver[] => list(json['drivers']).map((driver) => ({
  name: text(driver['name']),
  description: text(driver['description']),
  settings: list(driver['settings']).map((one) => ({ key: text(one['key']), label: text(one['label']) || text(one['key']), description: text(one['description']), required: one['required'] !== false, secret: one['secret'] === true })),
}));

/** `drivers` is the answer of `remote.drivers`: it has the names of the settings. */
export function readRemote(json: Json, driver: string | null, drivers: Json): Remote {
  const settings = object(json['settings']);
  const known = list(list(drivers['drivers']).find((one) => one['name'] === driver)?.['settings']);
  const labels = new Map(known.map((setting) => [text(setting['key']), text(setting['label']) || text(setting['key'])]));
  return {
    settings: [...new Set([...labels.keys(), ...Object.keys(settings)])].flatMap((key) => {
      const value = text(settings[key]);
      return value === '' ? [] : [{ key, label: labels.get(key) ?? key, value }];
    }),
    name: text(json['name']),
    handle: text(json['handle']),
    // The note of one that waits is written for an agent.
    warnings: json['waiting'] === true ? [] : texts(json['warnings']),
    waiting: json['waiting'] === true,
  };
}
