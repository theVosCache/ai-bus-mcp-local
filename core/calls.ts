import type { Json } from './bridge.ts';
import { AibusError, NOT_ALLOWED } from './errors.ts';

type Check = (value: unknown) => boolean;

interface Allowed {
  /** Every param the call may carry, and what it may be. */
  params: Readonly<Record<string, Check>>;
  /** Params it cannot go without: what a call does must not depend on one that was left out. */
  needs?: readonly string[];
  /** How long aibus gets, in milliseconds. A remote gets ten seconds from aibus, and there may be two questions to it. */
  timeout?: number;
  /** What is wrong with these params together. */
  refuse?: (params: Json) => string | null;
}

const text: Check = (value) => typeof value === 'string';
const name: Check = (value) => typeof value === 'string' && value !== '';
const flag: Check = (value) => typeof value === 'boolean';
const count: Check = (value) => Number.isInteger(value) && Number(value) >= 0;
const only = (...values: string[]): Check => (value) => typeof value === 'string' && values.includes(value);
const settings: Check = (value) => typeof value === 'object' && value !== null && !Array.isArray(value) && Object.values(value).every(text);
const REMOTE = 30_000;

/** aibus sends the token it has to the address it is given: a new address needs the token again (the settings of the relay, the only kind there is). */
function newAddress({ settings }: Json): string | null {
  const given = settings as Record<string, string>;
  return Object.hasOwn(given, 'url') && (given['token'] ?? '') === '' ? 'A new address needs the token again.' : null;
}

/**
 * The calls the pages may make, with the params each may carry. Everything else is refused before it reaches aibus, so a page that was
 * tricked by the text of a message can do little more than the app itself: it can post a remark, but not hand out a task, and it can remove a bus,
 * but not send a saved token to another address. The policy of the pages comes first: it runs no script but the app's own.
 */
export const CALLS: Readonly<Record<string, Allowed>> = {
  status: { params: {} },
  'message.list': { params: { bus: name, all: flag }, needs: ['bus'] },
  'message.get': { params: { bus: name, id: name }, needs: ['bus', 'id'] },
  history: { params: { bus: name, day: name, limit: count } },
  'bus.remote': { params: { bus: name }, needs: ['bus'], timeout: REMOTE },
  'remote.drivers': { params: {} },

  'message.reply': { params: { bus: name, id: name, type: only('FYI'), project: name, tldr: name, body: text }, needs: ['bus', 'id', 'type', 'tldr'], timeout: REMOTE },
  'message.close': { params: { bus: name, id: name, tldr: name, body: text }, needs: ['bus', 'id'], timeout: REMOTE },
  'message.merge': { params: { bus: name, id: name, tldr: name }, needs: ['bus', 'id'], timeout: REMOTE },
  'message.post': { params: { bus: name, type: only('CHECK IN REQUEST'), to: name }, needs: ['bus', 'type', 'to'], timeout: REMOTE },
  // Without a number of days: aibus knows how long threads are kept.
  prune: { params: { dry_run: flag }, needs: ['dry_run'] },

  'bus.add': { params: { name, remote: name, settings }, needs: ['name'], timeout: REMOTE },
  'bus.default': { params: { name }, needs: ['name'] },
  'bus.remove': { params: { name }, needs: ['name'] },
  'bus.remote.set': { params: { bus: name, remote: name, settings }, needs: ['bus', 'settings'], timeout: REMOTE, refuse: newAddress },
  'bus.remote.remove': { params: { bus: name }, needs: ['bus'] },
  'bus.sync': { params: { bus: name }, timeout: REMOTE },
  'server.stop': { params: {} },
};

export function checkCall(method: unknown, params: unknown): { method: string; params: Json; timeout: number } {
  const allowed = typeof method === 'string' && Object.hasOwn(CALLS, method) ? CALLS[method] : undefined;
  if (typeof method !== 'string' || allowed === undefined) throw new AibusError(NOT_ALLOWED, 'The app does not make this call.');
  if (typeof params !== 'object' || params === null || Array.isArray(params)) throw new AibusError(NOT_ALLOWED, `The params of ${method} are not an object.`);
  const given = Object.entries(params);
  // The names only, never a value: one can be a token.
  const wrong = given.filter(([key, value]) => !Object.hasOwn(allowed.params, key) || allowed.params[key]?.(value) !== true).map(([key]) => key);
  if (wrong.length > 0) throw new AibusError(NOT_ALLOWED, `The app does not give this ${wrong.join(', ')} to ${method}.`);
  const missing = (allowed.needs ?? []).filter((key) => !Object.hasOwn(params, key));
  if (missing.length > 0) throw new AibusError(NOT_ALLOWED, `${method} needs ${missing.join(', ')}.`);
  const refused = allowed.refuse?.(params as Json) ?? null;
  if (refused !== null) throw new AibusError(NOT_ALLOWED, refused);

  return { method, params: Object.fromEntries(given), timeout: allowed.timeout ?? 15_000 };
}
