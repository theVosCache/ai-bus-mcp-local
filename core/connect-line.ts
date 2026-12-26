/** A remote's settings in one line to paste: `aibus-remote:<driver>:` and base64url of a JSON object of texts (`ConnectLine` in aibus). It can hold a token. */
export interface ConnectLine {
  driver: string;
  settings: Record<string, string>;
}

const PREFIX = 'aibus-remote:';
const INCOMPLETE = 'That connect line is not complete: copy the whole line again.';

/** Reads a connect line; throws an Error with a sentence for people, which never holds a part of the line. */
export function readConnectLine(line: string): ConnectLine {
  // A terminal may wrap a long line when it is copied: whitespace is never part of it.
  const whole = line.replace(/\s+/g, '');
  if (!whole.startsWith(PREFIX)) throw new Error(`That is not a connect line: it starts with ${PREFIX}.`);
  const [, driver, payload] = /^aibus-remote:([a-z][a-z0-9_-]*):([A-Za-z0-9_-]+)$/.exec(whole) ?? [];
  if (driver === undefined || payload === undefined) throw new Error(INCOMPLETE);

  let read: unknown;
  try {
    const bytes = Uint8Array.from(atob(payload.replace(/-/g, '+').replace(/_/g, '/')), (one) => one.charCodeAt(0));
    read = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw new Error(INCOMPLETE);
  }
  if (typeof read !== 'object' || read === null || (Array.isArray(read) && read.length > 0)) throw new Error(INCOMPLETE);
  const entries = Object.entries(read);
  if (!entries.every((one): one is [string, string] => typeof one[1] === 'string')) throw new Error(INCOMPLETE);
  const settings = Object.fromEntries(entries.map(([key, value]) => [key, value.trim()] as const).filter(([, value]) => value !== ''));
  if (Object.keys(settings).length === 0) throw new Error('That connect line has no settings in it.');

  return { driver, settings };
}

/** The settings for a driver, checked against what it knows. */
export function settingsFor(line: ConnectLine, driver: string, keys: readonly string[]): Record<string, string> {
  if (line.driver !== driver) throw new Error(`That connect line is for a ${line.driver} remote, not ${driver}.`);
  const unknown = Object.keys(line.settings).filter((key) => !keys.includes(key));
  if (unknown.length > 0) throw new Error(`That connect line has a setting ${driver} does not know: ${unknown.join(', ')}.`);
  return line.settings;
}
