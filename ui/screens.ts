import { agentRows, closedItems, isFinished, openItems } from '../core/lists.ts';
import { firstLine, shown } from '../core/message.ts';
import type { Bus, Driver, Item, Message, Status, Sync, Thread } from '../core/model.ts';
import { may } from '../core/outcome.ts';
import type { Data } from '../core/store.ts';
import { age, ago, clock, clockWithSeconds, dayBack, dayName, when } from '../core/times.ts';
import { field } from './ask.ts';
import { h, icon, type Child } from './dom.ts';

export type Screen = 'open' | 'closed' | 'agents' | 'history' | 'buses' | 'bus' | 'new-bus';

/** The form for where a bus lives. What is typed is only in its fields: one of them is a token. */
export interface RemoteForm {
  bus: string;
  /** A bus that is not there yet: it is added when the remote accepted the connection. */
  isNew: boolean;
  /** The kinds of remotes to choose from; for a bus that has one, only that. */
  drivers: Driver[];
  driver: Driver;
  /** The settings it has now, without the secrets; null when the bus has no remote yet. */
  before: Record<string, string> | null;
  /** What the saved secrets end in. */
  saved: Record<string, string>;
  busy: boolean;
  problem: string;
  hint: string;
}

export interface Picked {
  key: string | null;
  index: number;
}

/** Everything the screens are drawn from, besides what aibus said. */
export interface Shown {
  screen: Screen;
  /** The bus of the page of one bus. */
  arg: string;
  /** The bus chosen in the sidebar, or null for all of them. */
  filter: string | null;
  /** The thread chosen on Open and on Closed, as `bus/id`. */
  chosen: { open: string | null; closed: string | null };
  /** The marked row on Agents and on Buses: its key, and where it was, for when it is gone. */
  picked: { agents: Picked; buses: Picked };
  /** In a narrow window: the thread is shown in place of the list. */
  reading: boolean;
  /** How many days before today. */
  back: number;
  lost: boolean;
  /** The user asked for it, so aibus is back in a moment. */
  restarting: boolean;
  /** The thread with the reply form, as `bus/id`. */
  replying: string | null;
  /** Per thread: its reply is on its way, or what was wrong with it. */
  replies: Map<string, { busy: boolean; problem: string }>;
  form: RemoteForm | null;
  now: number;
}

export const NAMES: Readonly<Record<Screen, string>> = { open: 'Open', closed: 'Closed', agents: 'Agents', history: 'History', buses: 'Buses', bus: 'Bus', 'new-bus': 'New bus' };
export const keyOf = (item: Pick<Item, 'bus' | 'id'>): string => `${item.bus}/${item.id}`;

/** The keys of the rows of Agents or Buses, in the order they are shown. */
export const rowKeys = (data: Data, screen: 'agents' | 'buses', filter: string | null): string[] =>
  data.status === null ? [] : screen === 'buses' ? data.status.buses.map(({ name }) => name) : data.status.watchers.filter(({ bus }) => filter === null || bus === filter).map(({ agent: name, bus }) => `${name} ${bus}`);

export const itemsOf = (data: Data, screen: 'open' | 'closed', filter: string | null): Item[] => (data.status === null ? [] : (screen === 'open' ? openItems : closedItems)(data.items, data.status, filter));

/** The thread to show: the chosen one, else the first. One that left the list while it was read, because it was closed, stays on screen. */
export function chosenItem(items: Item[], chosen: string | null, read: Thread | null, filter: string | null): Item | null {
  const stays = read !== null && keyOf(read) === chosen && (filter === null || read.bus === filter) ? read : null;
  return items.find((item) => keyOf(item) === chosen) ?? stays ?? items[0] ?? null;
}

const plural = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`;
const isUser = (writer: string): boolean => writer.startsWith('user@');
const agent = (name: string): HTMLElement => h('span', { class: 'agent' }, icon(isUser(name) ? 'user' : 'bot', true), name);
const type = (name: string): HTMLElement => h('span', { class: 'type' }, name);

const STATES: Readonly<Record<string, string>> = { claimed: 's-claimed', open: 's-open', done: 's-done', merged: 's-merged', answered: 's-answered' };
const REVIEWS: Readonly<Record<string, string>> = { in_review: 's-claimed', changes_requested: 's-failed', updated: 's-answered', approved: 's-approved' };
/** For an open PR how far its review is, in the words of aibus. */
const state = (item: Item): HTMLElement => h('span', { class: `pill ${item.review === null ? STATES[item.state] ?? 's-cancelled' : REVIEWS[item.review.status] ?? 's-open'}`, title: item.review === null || item.reviewers === null ? null : taken(item) }, h('span', { class: 'dot' }), item.review?.label ?? item.state);
const taken = (item: Item): string => `${item.places.length} of ${item.reviewers ?? 0} review places taken`;
const pageHead = (title: string, text: string, action: Child = null): HTMLElement => h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, title), h('p', {}, text)), action);
const button = (action: string, text: string, kind = '', more: Record<string, string | null> = {}): HTMLElement => h('button', { class: `btn ${kind}`.trim(), type: 'button', 'data-a': action, ...more }, text);
const small = (action: string, text: string, kind = ''): HTMLElement => button(action, text, `sm ${kind}`.trim());
const empty = (title: string, text: string): HTMLElement => h('div', { class: 'card empty' }, h('b', {}, title), text);

/* ---- the sidebar ---- */

export function sidebar(data: Data, view: Shown): HTMLElement {
  const { status } = data;
  const at = view.screen === 'bus' || view.screen === 'new-bus' ? 'buses' : view.screen;
  const count = (screen: Screen): string => {
    if (status === null) return '';
    if (screen === 'open' || screen === 'closed') return String(itemsOf(data, screen, view.filter).length);
    if (screen === 'agents') return String(status.watchers.filter(({ bus }) => view.filter === null || bus === view.filter).length);
    return screen === 'buses' ? String(status.buses.length) : '';
  };
  const entry = (screen: Screen, symbol: string): HTMLElement => {
    const number = count(screen);
    return h('a', { href: `#${screen}`, 'data-key': screen, class: screen === at ? 'on' : null, 'aria-current': screen === at ? 'page' : null }, icon(symbol), h('span', {}, NAMES[screen]), number !== '' && h('span', { class: 'count' }, number));
  };
  const names = status?.buses.map(({ name }) => name) ?? [];

  return h('aside', { class: 'side', id: 'side' },
    h('div', { class: 'titlebar' }),
    h('div', { class: 'brand' }, h('span', { class: 'mark' }, icon('bus')), h('span', {}, 'aibus local')),
    h('div', { class: 'which' }, h('label', { class: 'sr', for: 'which' }, 'Show'), icon('layers'), h('span', { class: 'which-name', 'aria-hidden': 'true' }, view.filter ?? 'All buses'),
      h('select', { class: 'input', id: 'which' }, h('option', { value: '', 'data-key': '' }, 'All buses'), names.map((name) => h('option', { value: name, 'data-key': `bus ${name}` }, name)))),
    h('nav', { class: 'nav', 'aria-label': 'Main' }, h('div', { class: 'nav-group' }, entry('open', 'inbox'), entry('closed', 'archive'), entry('agents', 'bot'), entry('history', 'clock'), entry('buses', 'bus'), h('button', { 'data-a': 'keys', 'data-key': 'keys' }, icon('info'), h('span', {}, 'Keyboard')))),
    h('div', { class: view.lost ? 'service off' : 'service' }, service(data, view)),
    h('button', { class: view.lost ? 'service-tile off' : 'service-tile', 'data-a': 'service', title: `${isRunning(view)}. ${upToDate(data, view)}` }, h('span', { class: 'live' }, h('span', { class: 'dot' })), h('span', {}, 'aibus')));
}

const isRunning = (view: Shown): string => (view.restarting ? 'Restarting aibus' : view.lost ? 'aibus stopped' : 'aibus is running');

/** How aibus is doing, in the sidebar and, in a narrow window, in a dialog. */
export const service = (data: Data, view: Shown): HTMLElement[] => {
  const off = view.lost || view.restarting ? { 'aria-disabled': 'true' } : {};
  return [
    h('span', { class: 'live' }, h('span', { class: 'dot' }), isRunning(view)),
    h('p', {}, upToDate(data, view)),
    h('div', { class: 'row' }, button('sync', 'Sync now', 'sm', off), button('restart', 'Restart', 'sm', off)),
  ];
};

const upToDate = (data: Data, view: Shown): string => (view.restarting ? 'Your agents reconnect by themselves' : view.lost ? 'Connecting again' : data.syncedAt === null ? 'Loading' : `Up to date at ${clockWithSeconds(data.syncedAt, data.status?.timezone ?? null)}`);

/* ---- Open and Closed ---- */

function itemButton(item: Item, chosen: boolean, data: Data, view: Shown): HTMLElement {
  const time = view.screen === 'closed' ? item.updatedAt : item.createdAt;
  return h('button', { class: chosen ? 'it on' : 'it', 'data-a': 'read', 'data-id': keyOf(item), 'data-key': keyOf(item), 'aria-current': chosen ? 'true' : null },
    h('span', { class: 'row' }, type(item.type), state(item), places(item),
      data.unsent.has(keyOf(item)) && h('span', { class: 'places wait', title: 'Not sent to the remote yet' }, icon('clock', true), 'not sent'),
      h('time', { datetime: time, title: when(time, view.now, data.status?.timezone ?? null) }, age(time, view.now))),
    h('b', {}, item.tldr === '' ? item.type : item.tldr),
    h('small', {}, `${item.poster} → ${item.addressedTo ?? 'anyone'}`));
}

/** The review of a newer aibus has the number already. Only for who cannot see the screen it still says what `open 0/1` counts. */
const places = (item: Item): Child => {
  if (item.reviewers === null) return null;
  const words = taken(item);
  if (item.review !== null) return item.review.status === 'open' && h('span', { class: 'sr' }, words);
  return h('span', { class: 'places', title: words }, icon('eye', true), h('span', { 'aria-hidden': 'true' }, `${item.places.length}/${item.reviewers}`), h('span', { class: 'sr' }, words));
};

function facts(item: Item): Child {
  if (item.reviewers !== null) {
    const free = item.reviewers - item.places.length;
    return h('div', { class: 'facts' }, h('span', {}, 'Reviewers ', h('b', {}, `${item.places.length} of ${item.reviewers}`)), item.places.map(agent), free > 0 && item.state === 'open' && h('span', { class: 'free' }, `${plural(free, 'place', 'places')} free`));
  }
  return item.holder !== null && h('div', { class: 'facts' }, h('span', {}, 'Held by'), agent(item.holder));
}

const flag = (kind: 'bad' | 'wait', title: string, text: string): HTMLElement => h('div', { class: `flag ${kind}` }, icon(kind === 'bad' ? 'alert' : 'clock', true), h('span', {}, h('b', {}, title), ` ${text}`));

function flags(message: Message): Child {
  if (message.problems.length > 0) return flag('bad', 'Does not count: it breaks the message standard.', message.problems.join(' '));
  if (message.remote === 'refused') return flag('bad', 'Does not count: the remote refused it.', message.remoteProblems.join(' '));
  return message.remote === 'pending' && flag('wait', 'Not sent yet.', 'aibus sends it as soon as the remote answers.');
}

function messageHtml(message: Message, item: Item, first: boolean, view: Shown, status: Status | null): HTMLElement {
  // One that breaks the standard is shown as it is: what it means is not certain.
  const { tldr, body, refs } = message.problems.length > 0 ? { tldr: '', body: message.text, refs: [] } : shown(message, item.project);
  const isVoid = message.problems.length > 0 || message.remote === 'refused';
  // The title of the thread is the first line of its first message.
  const line = first && tldr === item.tldr ? '' : tldr;
  return h('div', { class: `msg${isUser(message.writer) ? ' mine' : ''}${isVoid ? ' void' : ''}`, 'data-key': `event ${message.event}` },
    h('div', { class: 'rail' }),
    h('div', { class: 'body' },
      h('div', { class: 'head' }, agent(message.writer), type(message.type), !first && message.addressedTo !== null && h('span', { class: 'to' }, `to ${message.addressedTo}`), h('time', { datetime: message.createdAt }, when(message.createdAt, view.now, status?.timezone ?? null))),
      flags(message),
      line !== '' && h('div', { class: 'text' }, line),
      body !== '' && h('div', { class: line === '' ? 'text' : 'text more' }, body),
      refs.length > 0 && h('div', { class: 'refs' }, refs.map(({ text, link }) => (link === null ? h('span', {}, text) : h('a', { href: link, target: '_blank', rel: 'noreferrer' }, text))))));
}

/** What the user can do in a thread on Open, or the reply being written. */
function actions(item: Item, view: Shown, status: Status): Child {
  if (view.replying === keyOf(item)) {
    const draft = `${keyOf(item)} `;
    const { busy, problem } = view.replies.get(keyOf(item)) ?? { busy: false, problem: '' };
    return h('form', { class: 'reply stack', id: 'reply', 'data-key': `reply ${keyOf(item)}`, novalidate: true },
      field('reply-line', 'Your reply, in one line', h('input', { class: 'input', maxlength: 200, autocomplete: 'off', 'data-draft': `${draft}line`, readonly: busy, 'aria-invalid': problem !== '' ? 'true' : null })),
      field('reply-more', 'More (optional)', h('textarea', { class: 'input', rows: 3, 'data-draft': `${draft}more`, readonly: busy }), `Posted as user@${status.person}, type FYI. Agents read it as information, not as an instruction.`),
      h('span', { class: 'err', role: 'alert' }, problem),
      h('div', { class: 'row' }, h('button', { class: 'btn primary', disabled: busy }, busy ? 'Posting' : 'Post reply'), button('unreply', 'Cancel', 'ghost')));
  }
  const can = may(item, status);
  if (isFinished(item)) return null;
  const note = item.type === 'CHECK IN REQUEST' ? `This ends when ${item.addressedTo ?? 'the agent'} answers. Nobody closes it.`
    : item.type === 'PR' ? (can.close ? 'Remarks about a PR go on the pull request itself.' : `Only ${item.poster} or its user closes this. A reviewer with a place can mark it as merged. Remarks go on the pull request itself.`)
      : can.close ? '' : `Only ${item.poster} or its user closes this.`;
  return h('div', { class: 'thread-acts', 'data-key': 'acts' }, can.merge && button('merge', 'Mark as merged'), can.reply && button('reply', 'Reply'), can.close && button('close', 'Close thread'), note !== '' && h('span', { class: 'faint small' }, note));
}

function thread(item: Item, loaded: Thread | null, view: Shown, status: Status | null): Child[] {
  const messages = loaded !== null && keyOf(loaded) === keyOf(item) ? loaded.messages : null;
  return [
    h('button', { class: 'btn ghost sm back', 'data-a': 'list', 'data-key': 'back' }, '← Back to the list'),
    h('article', { class: 'card thread', 'data-key': `thread ${keyOf(item)}`, 'aria-label': item.tldr },
      h('div', { class: 'thread-top' },
        h('div', { class: 'ids' }, h('span', { class: 'tid' }, item.id), type(item.type), state(item), item.project !== null && h('span', { class: 'chip' }, item.project), h('span', { class: 'chip' }, item.bus)),
        h('h2', { class: 'sum' }, item.tldr === '' ? item.type : item.tldr),
        facts(item)),
      messages === null ? h('p', { class: 'card-pad muted' }, 'Loading') : messages.map((message, index) => messageHtml(message, item, index === 0, view, status)),
      view.screen === 'open' && status !== null && actions(item, view, status)),
  ];
}

function threadsPage(data: Data, view: Shown, screen: 'open' | 'closed'): Child[] {
  const items = itemsOf(data, screen, view.filter);
  const chosen = chosenItem(items, view.chosen[screen], data.thread, view.filter);
  const days = data.status?.keepDays ?? null;
  const head = screen === 'open' ? pageHead('Open', 'What your agents are working on and waiting for.') : pageHead('Closed', `Finished threads.${days === null ? '' : ` They are removed after ${plural(days, 'day', 'days')}.`}`);
  if (chosen === null) return [head, screen === 'open' ? empty('Nothing is open', 'Ask one of your agents to post a task on the bus.') : empty('Nothing is closed yet', 'Threads come here when they are done.')];
  return [
    head,
    h('div', { class: view.reading ? 'split reading' : 'split' },
      h('div', { class: 'card items', 'data-key': `items ${screen}`, role: 'group', 'aria-label': `${NAMES[screen]} threads` }, items.map((item) => itemButton(item, item === chosen, data, view))),
      h('div', { class: 'thread-col', 'data-key': `thread-col ${keyOf(chosen)}`, id: 'thread', tabindex: 0, role: 'region', 'aria-label': 'Thread' }, thread(chosen, data.thread, view, data.status))),
  ];
}

/* ---- Agents and History ---- */

// In a narrow window a row is a card, which takes the meaning of a table away: the roles give it back.
const cell = (label: string, attributes: Record<string, string>, ...children: Child[]): HTMLElement => h('td', { role: 'cell', 'data-label': label, ...attributes }, h('div', {}, ...children));
const table = (name: string, heads: string[], rows: HTMLElement[], none: string): HTMLElement => h('div', { class: 'card table-wrap' },
  h('table', { class: `cards ${name}`, role: 'table' }, h('thead', { role: 'rowgroup' }, h('tr', { role: 'row' }, heads.map((head) => h('th', { role: 'columnheader', scope: 'col' }, head)))),
    h('tbody', { role: 'rowgroup' }, rows.length > 0 ? rows : h('tr', { role: 'row', 'data-key': 'none' }, h('td', { role: 'cell', colspan: heads.length, class: 'muted' }, none)))));

const ELSEWHERE = 'on another computer';
const AWAY = 'not connected now';

function agentsPage(data: Data, view: Shown): Child[] {
  const rows = data.status === null ? [] : agentRows(data.items, data.status, view.filter);
  const ids = (all: string[]): Child => (all.length === 0 ? '–' : all.map((id) => h('span', { class: 'id' }, id)));
  return [
    pageHead('Agents', `Who is watching which bus, and what they hold.${rows.some(({ elsewhere }) => elsewhere) ? ' Agents on another computer are known only by their messages: one that is silent for 2 hours, or does not answer a request to check in within 15 minutes, is no longer shown.' : ''}`),
    table('agents', ['Agent', 'Bus', 'Last sign of life', 'Holds', 'Waits for it', 'Ask'], rows.map((row) => {
      const key = `${row.agent} ${row.bus}`;
      const on = key === view.picked.agents.key;
      return h('tr', { role: 'row', class: on ? 'pick on' : 'pick', 'data-a': 'pick', 'data-key': key, tabindex: on ? 0 : -1, 'aria-current': on ? 'true' : null },
        cell('Agent', {}, agent(row.agent), h('small', { class: 'session' }, row.elsewhere ? ELSEWHERE : row.session ?? AWAY)),
        cell('Bus', { class: 'mono' }, row.bus),
        cell('Last sign of life', { class: 'muted' }, row.lastSeenAt === null ? '–' : ago(row.lastSeenAt, view.now), row.elsewhere && h('small', { class: 'under' }, 'its last message')),
        cell('Holds', { class: 'mono' }, ids(row.holds)),
        cell('Waits for it', { class: 'mono' }, ids(row.waits)),
        cell('Ask', { class: 'act' }, row.isAsked ? h('span', { class: 'faint small' }, 'Asked to check in') : h('button', { class: 'btn sm', 'data-a': 'check-in', 'data-id': key, 'aria-label': `Ask ${row.agent} to check in on ${row.bus}` }, 'Ask to check in')));
    }), view.filter === null ? 'No agent watches a bus.' : 'No agent watches this bus.'),
  ];
}

/** What the thread says in words, short. */
function mark(message: Message): Child {
  const why = [...message.problems, ...(message.remote === 'refused' ? message.remoteProblems : [])];
  if (why.length > 0 || message.remote === 'refused') return [h('span', { class: 'pill s-failed', title: why.join(' ') }, 'does not count'), ' '];
  return message.remote === 'pending' && [h('span', { class: 'pill s-claimed' }, 'not sent'), ' '];
}

function historyPage(data: Data, view: Shown): Child[] {
  const zone = data.status?.timezone ?? null;
  const day = dayBack(view.now, view.back, zone);
  const loaded = data.history?.day === day && data.history.key.startsWith(`${view.filter ?? ''}|`) ? data.history.events : null;
  return [
    pageHead('History', 'Everything that happened, one day at a time.', button('prune', 'Clean up closed threads')),
    h('div', { class: 'day' }, h('button', { class: 'btn sm', 'data-a': 'earlier' }, '← Earlier'), h('h2', { 'aria-live': 'polite' }, view.back === 0 ? 'Today' : dayName(day, view.now, zone)), h('button', { class: 'btn sm', 'data-a': 'later', 'aria-disabled': view.back === 0 ? 'true' : null }, 'Later →')),
    table('history', ['Time', 'Bus', 'Type', 'Agent', 'Message'], (loaded ?? []).map((message) => h('tr', { role: 'row', 'data-key': `event ${message.event}` },
      cell('Time', { class: 'muted' }, clock(Date.parse(message.createdAt), zone)),
      cell('Bus', { class: 'mono' }, message.bus),
      cell('Type', {}, type(message.type)),
      cell('Agent', {}, agent(message.writer)),
      cell('Message', { class: 'what' }, mark(message), message.id !== null && [h('span', { class: 'mono' }, message.id), ' '], h('span', { class: 'sum' }, firstLine(message.text))))),
    loaded === null ? 'Loading' : 'Nothing happened on this day.'),
  ];
}

/* ---- Buses ---- */

export function syncWords(sync: Sync, now: number): { text: string; bad: boolean } {
  const waiting = sync.pending > 0 ? plural(sync.pending, 'message waits', 'messages wait') : '';
  if (sync.error !== null) return { text: [waiting, sync.error].filter(Boolean).join(': '), bad: true };
  if (waiting !== '') return { text: waiting, bad: true };
  return { text: sync.syncedAt === null ? 'Not synced yet' : `Synced ${ago(sync.syncedAt, now)}`, bad: false };
}

/** aibus puts the driver before it: `relay: https://...`. */
const place = (bus: Bus): string => { const where = bus.where ?? bus.remote ?? ''; return where.startsWith(`${bus.remote ?? ''}: `) ? where.slice((bus.remote ?? '').length + 2) : where; };

function busesPage(data: Data, view: Shown): Child[] {
  const buses = data.status?.buses ?? [];
  const watching = (bus: Bus): string => {
    const count = data.status?.watchers.filter((watcher) => watcher.bus === bus.name).length ?? 0;
    return count === 0 ? 'no agents watch' : count === 1 ? '1 agent watches' : `${count} agents watch`;
  };
  return [
    pageHead('Buses', 'Where each bus lives, and whether it is in sync.', h('button', { class: 'btn primary', 'data-a': 'add-bus' }, icon('plus', true), 'Add a bus')),
    h('div', { class: 'card' }, buses.map((bus) => {
      const on = bus.name === view.picked.buses.key;
      const sync = bus.sync === null ? null : syncWords(bus.sync, view.now);
      return h('a', { class: on ? 'list-row pick on' : 'list-row pick', href: `#bus/${encodeURIComponent(bus.name)}`, 'data-key': bus.name, 'aria-current': on ? 'true' : null },
        h('span', { class: 'ico' }, icon(bus.remote === null ? 'monitor' : 'globe')),
        h('div', { class: 'grow' }, h('span', { class: 'busline' }, h('b', { class: 'mono' }, bus.name), bus.isDefault && h('span', { class: 'pill s-done' }, 'default'), h('span', { class: 'chip' }, `standard ${bus.standard}`)), h('span', { class: 'muted small' }, `${bus.remote === null ? 'On this computer' : `On ${place(bus)}`}, ${watching(bus)}`)),
        sync !== null && h('span', { class: sync.bad ? 'small sync bad' : 'small sync' }, sync.text));
    })),
  ];
}

const row = (symbol: string, title: Child, text: Child, bad = false, action: Child = null): HTMLElement => h('div', { class: 'list-row' }, h('span', { class: bad ? 'ico bad' : 'ico' }, icon(symbol)), h('div', { class: 'grow' }, h('b', {}, title), h('span', { class: 'muted small' }, text)), action);
const section = (title: string, text: string, ...body: Child[]): HTMLElement => h('div', { class: 'set' }, h('div', { class: 'lead' }, h('h2', {}, title), text !== '' && h('p', {}, text)), h('div', { class: 'card' }, ...body));

function whereItLives(bus: Bus, data: Data, view: Shown): Child[] {
  if (bus.remote === null) {
    const has = (data.items.get(bus.name) ?? []).length > 0;
    return [row('monitor', 'On this computer', has ? 'It already has messages, so it stays here.' : 'It has no threads yet. An empty bus can move to a remote.', false, has ? null : small('edit', 'Put on a remote'))];
  }
  const sync = bus.sync === null ? null : syncWords(bus.sync, view.now);
  const known = data.remote?.bus === bus.name ? data.remote : null;
  // Its address is above it already.
  const settings = (known?.remote?.settings ?? []).filter(({ value }) => !place(bus).includes(value));
  return [
    row('globe', h('span', { class: 'mono' }, place(bus)), settings.length === 0 ? `Remote: ${bus.remote}` : settings.map(({ label, value }) => h('span', { class: 'setting' }, `${label} `, h('span', { class: 'mono' }, value))), false, small('edit', 'Edit')),
    known?.remote?.waiting === true ? row('key', 'This bus waits for your token', 'An agent added it, and an agent never gets your token. Nothing is synced or posted until you fill it in.', true, small('edit', 'Fill in token', 'primary'))
    : known === null ? row('user', 'Asking the remote who you are', 'This can take a few seconds.')
      : known.remote === null ? row('alert', 'The remote could not be asked', known.error ?? '', true, small('check', 'Check'))
        : known.remote.handle !== '' && row('user', `The remote knows you as ${known.remote.name}`, ['Agents here sign as ', h('span', { class: 'mono' }, `claude@${known.remote.handle}`)], false, small('check', 'Check')),
    known?.remote?.warnings.map((warning) => h('div', { class: 'list-row warning' }, icon('alert'), h('div', { class: 'grow small' }, warning))) ?? null,
    sync !== null && known?.remote?.waiting !== true && row('refresh', sync.text, 'aibus syncs it by itself.', sync.bad, small('sync-bus', 'Sync now')),
    row('monitor', 'Back to this computer only', 'The messages you have stay here. Nothing new is sent.', false, small('make-local', 'Make local')),
  ];
}

/** What an empty field says of a setting that aibus has. While the remote does not answer, aibus does not say what it has. */
function saved(form: RemoteForm, key: string, secret: boolean, required: boolean): string | null {
  if (form.before === null) return null;
  if (!secret) return required && form.before[key] === undefined ? 'Saved' : null;
  const end = form.saved[key]?.replace('…', '') ?? '';
  return end === '' ? 'Saved' : `Saved, ends in ${end}`;
}

function remoteForm(form: RemoteForm): HTMLElement {
  return h('form', { class: 'card card-pad stack', id: 'remote', 'data-key': `remote ${form.bus} ${form.driver.name}`, novalidate: true },
    form.drivers.length > 1 && field('remote-kind', 'Kind of remote', h('select', { class: 'input' }, form.drivers.map(({ name }) => h('option', { value: name, selected: name === form.driver.name }, name))), form.driver.description),
    field('remote-line', 'Connect line', h('input', { class: 'input mono', type: 'password', autocomplete: 'off', placeholder: `aibus-remote:${form.driver.name}:…` }), form.hint),
    form.driver.settings.map(({ key, label, description, required, secret }) => field(`remote-${key}`, required ? label : `${label} (optional)`,
      h('input', { class: 'input mono', type: secret ? 'password' : 'text', autocomplete: 'off', spellcheck: 'false', 'data-setting': key, 'data-fill': secret ? null : (form.before?.[key] ?? null), placeholder: saved(form, key, secret, required) }),
      `${description.charAt(0).toUpperCase()}${description.slice(1)}${/[.!)]$/.test(description) ? '' : '.'}${form.before !== null && secret ? ' Leave it empty to keep the saved one.' : ''}`)),
    h('span', { class: 'err', role: 'alert' }, form.problem),
    h('div', { class: 'row' }, h('button', { class: 'btn primary', disabled: form.busy }, form.busy ? 'Asking the remote' : 'Check and save'), button('unedit', 'Cancel', 'ghost')));
}

const formSection = (form: RemoteForm): HTMLElement => h('div', { class: 'set', 'data-key': 'where' }, h('div', { class: 'lead' }, h('h2', {}, 'Where it lives'), h('p', {}, form.isNew ? 'aibus asks the remote first, and adds the bus when it accepts the connection.' : 'aibus asks the remote first, and saves nothing when it refuses.')), remoteForm(form));

const newBusPage = (form: RemoteForm): Child[] => [
  h('div', { class: 'crumbs' }, h('a', { href: '#buses' }, 'Buses'), ' / new'),
  pageHead(form.bus, 'A new bus on a remote. Its messages are shared with everyone on that bus.'),
  formSection(form),
];

function busPage(bus: Bus, data: Data, view: Shown): Child[] {
  const watchers = data.status === null ? [] : agentRows(data.items, data.status, bus.name);
  return [
    h('div', { class: 'crumbs' }, h('a', { href: '#buses' }, 'Buses'), ` / ${bus.name}`),
    pageHead(bus.name, bus.isDefault ? 'This is the default bus: agents use it when they name no other.' : bus.remote === null ? 'Only on this computer.' : 'Shared through a remote.', bus.isDefault ? null : button('default', 'Make default')),
    view.form !== null && view.form.bus === bus.name ? formSection(view.form) : h('div', { 'data-key': 'where' }, section('Where it lives', '', ...whereItLives(bus, data, view))),
    section('Message standard', 'The rules every message on this bus follows.', row('book', `Version ${bus.standard}`, bus.standard > 1 ? 'The newest one. A PR says how many reviewers it wants.' : 'It moves to version 2 by itself once its remote does. Until then a PR has no review places.')),
    section('Who is watching', '', watchers.length === 0 ? h('p', { class: 'card-pad muted' }, 'No agent yet. Ask one to watch this bus.')
      : watchers.map((watcher) => h('div', { class: 'list-row', 'data-key': watcher.agent }, h('div', { class: 'grow' }, agent(watcher.agent), (watcher.elsewhere || watcher.session === null) && h('small', { class: 'session' }, watcher.elsewhere ? ELSEWHERE : AWAY)), h('span', { class: 'faint small' }, watcher.elsewhere && 'last message ', ago(watcher.lastSeenAt, view.now))))),
    section('Remove', '', h('div', { class: 'list-row' }, h('div', { class: 'grow' }, h('b', {}, 'Remove this bus from aibus'), h('span', { class: 'muted small' }, bus.isDefault ? 'Not while it is the default bus. Make another bus the default first.' : `With its messages on this computer.${bus.remote === null ? '' : ' The bus on the remote stays.'}`)), button('remove-bus', 'Remove bus', 'danger sm', bus.isDefault ? { 'aria-disabled': 'true' } : {}))),
  ];
}

/* ---- the page ---- */

export function page(data: Data, view: Shown): HTMLElement {
  const bus = view.screen === 'bus' ? data.status?.buses.find(({ name }) => name === view.arg) : undefined;
  const content = data.status === null ? [pageHead(NAMES[view.screen], 'Loading')]
    : view.screen === 'open' || view.screen === 'closed' ? threadsPage(data, view, view.screen)
      : view.screen === 'agents' ? agentsPage(data, view) : view.screen === 'history' ? historyPage(data, view)
        : view.screen === 'new-bus' && view.form !== null ? newBusPage(view.form) : bus !== undefined ? busPage(bus, data, view) : busesPage(data, view);
  const from = data.syncedAt === null ? '' : ` What you see is from ${clock(data.syncedAt, data.status?.timezone ?? null)}.`;
  return h('div', { class: view.screen === 'open' || view.screen === 'closed' ? 'page local panes' : 'page local', id: 'view' },
    view.lost && h('div', { class: 'callout warn lost', role: 'status', 'data-key': 'lost' }, icon('refresh'), h('span', {}, h('b', {}, view.restarting ? 'Restarting aibus.' : 'aibus stopped.'), view.restarting ? ` Your agents reconnect by themselves.${from}` : ` The app starts it again and then loads everything.${from}`)),
    data.error !== null && !view.lost && h('div', { class: 'callout danger lost', role: 'alert', 'data-key': 'error' }, icon('alert'), h('span', {}, h('b', {}, 'Not everything is up to date.'), ` ${data.error} The app tries again by itself.`)),
    h('div', { class: 'screen', 'data-key': `${view.screen} ${view.arg}` }, content));
}
