// What the pages and the app share: only types, so the pages need nothing else of core/.

export type Json = Record<string, unknown>;

export interface AibusEvent {
  event: string;
  data: Json;
}

/** Why the app cannot connect; the start screen has a text for each. */
export type Reason = 'missing' | 'php' | 'setup' | 'failed' | 'old' | 'newer';

export type LinkState =
  | { at: 'looking'; step: 'socket' | 'programs' | 'starting' }
  | { at: 'connected'; version: string; times: number }
  | { at: 'lost' }
  | { at: 'problem'; reason: Reason; said?: string; has?: string; needs?: string };

/** What a call gives back. An error keeps its code and problems, which an Error loses on its way to the page. */
export type CallAnswer = { ok: true; result: Json } | { ok: false; error: { code: string; message: string; problems: string[] } };

export type MenuChoice = 'open' | 'closed' | 'agents' | 'history' | 'buses' | 'next-bus' | 'earlier' | 'later' | 'keys' | 'sync' | 'restart' | 'add-bus';

/** All a page gets: `window.aibus`. */
export interface Bridge {
  call: (method: string, params?: Json) => Promise<CallAnswer>;
  state: () => Promise<LinkState>;
  /** Look for aibus again now. */
  retry: () => void;
  onState: (run: (state: LinkState) => void) => void;
  onEvent: (run: (event: AibusEvent) => void) => void;
  /** The user chose something in the app's menu. */
  onMenu: (run: (choice: MenuChoice) => void) => void;
}
