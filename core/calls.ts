import type { Json } from './bridge.ts';
import { AibusError, NOT_ALLOWED } from './errors.ts';

/**
 * The calls the pages may make, with the params each may carry. Everything else is refused before it reaches aibus, so
 * a page that was tricked by the text of a message can do no more than the app itself. A phase adds what it uses.
 */
export const CALLS: Readonly<Record<string, readonly string[]>> = {
  status: [],
  'message.list': ['bus', 'all'],
  'message.get': ['bus', 'id'],
  history: ['bus', 'day', 'limit'],
  'bus.remote': ['bus'],
  'remote.drivers': [],
};

export function checkCall(method: unknown, params: unknown): { method: string; params: Json } {
  const allowed = typeof method === 'string' && Object.hasOwn(CALLS, method) ? CALLS[method] : undefined;
  if (typeof method !== 'string' || allowed === undefined) throw new AibusError(NOT_ALLOWED, 'The app does not make this call.');
  if (typeof params !== 'object' || params === null || Array.isArray(params)) throw new AibusError(NOT_ALLOWED, `The params of ${method} are not an object.`);
  const extra = Object.keys(params).filter((key) => !allowed.includes(key));
  if (extra.length > 0) throw new AibusError(NOT_ALLOWED, `The app does not give ${extra.join(', ')} to ${method}.`);

  return { method, params: { ...params } };
}
