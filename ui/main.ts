import type { Bridge, LinkState, MenuChoice } from '../core/bridge.ts';
import { AibusError } from '../core/errors.ts';
import { Store } from '../core/store.ts';
import { actionsOf } from './actions.ts';
import { closeAsk, closeNotice, isAsking, tell } from './ask.ts';
import { update } from './dom.ts';
import { keyList } from './keys.ts';
import { chosenItem, itemsOf, keyOf, NAMES, page, rowKeys, service, sidebar, type Screen, type Shown } from './screens.ts';
import { showStart } from './start.ts';

declare global {
  interface Window {
    readonly aibus: Bridge;
  }
}

const find = (selector: string): HTMLElement | null => document.querySelector<HTMLElement>(selector);
const need = (selector: string): HTMLElement => {
  const found = find(selector);
  if (found === null) throw new Error(`There is no ${selector}.`);
  return found;
};

const view: Shown = { screen: 'open', arg: '', filter: null, chosen: { open: null, closed: null }, picked: { agents: { key: null, index: 0 }, buses: { key: null, index: 0 } }, reading: false, back: 0, lost: false, restarting: false, replying: null, replies: new Map(), form: null, now: Date.now() };
let link: LinkState = { at: 'looking', step: 'socket' };

const store = new Store(async (method, params) => {
  const answer = await window.aibus.call(method, params);
  if (!answer.ok) throw new AibusError(answer.error.code, answer.error.message, answer.error.problems);
  return answer.result;
});
let loaded = false;
store.onChange = () => {
  loaded = true;
  draw();
};

/* ---- what is shown ---- */

function draw(): void {
  // With data on screen a lost connection is only a line above it; a problem that does not go away by itself takes the whole window.
  const isStart = !loaded || link.at === 'problem' || link.at === 'looking';
  need('#start-screen').hidden = !isStart;
  need('#shell').hidden = isStart;
  if (isStart) {
    showStart(link);
    return;
  }

  const { data } = store;
  view.now = Date.now();
  view.lost = link.at === 'lost';
  const names = data.status?.buses.map(({ name }) => name) ?? [];
  if (view.filter !== null && !names.includes(view.filter)) view.filter = null;
  if ((view.screen === 'bus' && data.status !== null && !names.includes(view.arg)) || (view.screen === 'new-bus' && view.form?.isNew !== true)) {
    location.hash = 'buses';
    return;
  }
  if (view.screen === 'open' || view.screen === 'closed') {
    const chosen = chosenItem(itemsOf(data, view.screen, view.filter), view.chosen[view.screen], data.thread, view.filter);
    view.chosen[view.screen] = chosen === null ? null : keyOf(chosen);
    if (chosen === null) view.reading = false;
  }
  for (const screen of ['agents', 'buses'] as const) {
    const keys = rowKeys(data, screen, view.filter);
    const { key, index } = view.picked[screen];
    // One that is gone gives its mark to the row that took its place.
    const at = key !== null && keys.includes(key) ? keys.indexOf(key) : Math.max(0, Math.min(index, keys.length - 1));
    view.picked[screen] = { key: keys[at] ?? null, index: at };
  }

  const focused = document.activeElement;
  const row = focused?.matches('.it') === true ? allItems().findIndex((one) => one === focused) : -1;
  update(need('#side'), sidebar(data, view));
  update(need('#view'), page(data, view));
  need('#service-body').replaceChildren(...service(data, view));
  fillFields();
  // What had the focus was taken away, because it was closed or left: the focus goes to what stands there now.
  if (focused !== null && !focused.isConnected) {
    if (row !== -1) (allItems()[row] ?? allItems().at(-1))?.focus({ preventScroll: true });
    else if (focused.matches('.pick')) find('.pick.on')?.focus({ preventScroll: true });
  }
  const which = find('#which');
  if (which instanceof HTMLSelectElement) which.value = view.filter ?? '';
  document.title = `${view.screen === 'bus' ? view.arg : NAMES[view.screen]} · aibus local`;
  tellStore();
}

const drafts = new Map<string, string>();
const filled = new WeakSet<Element>();

/** A field gets its text once, when it appears: the draft of a reply, or the setting as it is now. After that it is the user's. */
function fillFields(): void {
  for (const one of document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('#view [data-draft], #view [data-fill]')) {
    if (filled.has(one)) continue;
    filled.add(one);
    one.value = drafts.get(one.dataset['draft'] ?? '') ?? one.dataset['fill'] ?? '';
  }
}

const allItems = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('.it')];

/** The store loads only what is on screen. */
function tellStore(): void {
  const chosen = view.screen === 'open' || view.screen === 'closed' ? view.chosen[view.screen] : null;
  const at = chosen?.lastIndexOf('/') ?? -1;
  store.show({
    thread: chosen === null ? null : { bus: chosen.slice(0, at), id: chosen.slice(at + 1) },
    history: view.screen === 'history' ? { bus: view.filter, back: view.back } : null,
    remote: view.screen === 'bus' && store.data.status?.buses.some(({ name, remote }) => name === view.arg && remote !== null) === true ? view.arg : null,
  });
}

function follow(): void {
  const [name = '', arg = ''] = location.hash.slice(1).split('/');
  view.screen = name !== '' && Object.hasOwn(NAMES, name) ? (name as Screen) : 'open';
  try {
    view.arg = decodeURIComponent(arg);
  } catch {
    view.arg = '';
  }
  view.reading = false;
  // A form for another page is gone, with what was typed in it: it can be a token.
  if (view.form !== null && !(view.screen === 'new-bus' && view.form.isNew) && !(view.screen === 'bus' && view.form.bus === view.arg)) view.form = null;
  // A thread that was closed while it was read stays only until the user goes elsewhere.
  for (const screen of ['open', 'closed'] as const) {
    if (!itemsOf(store.data, screen, view.filter).some((item) => keyOf(item) === view.chosen[screen])) view.chosen[screen] = null;
  }
  draw();
  scrollTo(0, 0);
}

/* ---- what the user does ---- */

const focus = (selector: string): void => {
  const element = find(selector);
  element?.focus({ preventScroll: true });
  element?.scrollIntoView({ block: 'nearest' });
};

function read(key: string): void {
  if (view.screen !== 'open' && view.screen !== 'closed') return;
  view.chosen[view.screen] = key;
  view.reading = true;
  draw();
  focus('#thread');
}

function backToList(): void {
  view.reading = false;
  draw();
  focus('.it.on');
  if (document.activeElement?.matches('.it') !== true) focus('.it');
}

function changeDay(by: number): void {
  if (view.screen !== 'history') return;
  view.back = Math.max(0, view.back + by);
  draw();
}

function chooseBus(name: string | null): void {
  view.filter = name;
  view.reading = false;
  view.chosen = { open: null, closed: null };
  draw();
}

function nextBus(): void {
  const all = [null, ...(store.data.status?.buses.map(({ name }) => name) ?? [])];
  chooseBus(all[(all.indexOf(view.filter) + 1) % all.length] ?? null);
}

function move(by: number): void {
  if (view.screen === 'open' || view.screen === 'closed') {
    const items = itemsOf(store.data, view.screen, view.filter);
    const chosen = items.findIndex((item) => keyOf(item) === view.chosen[view.screen as 'open' | 'closed']);
    const focused = document.activeElement === null ? -1 : allItems().findIndex((one) => one === document.activeElement);
    // From the chosen thread to the next. When the focus is on another one, because the chosen thread was closed, that one is the next. And
    // without a focus the first press only shows where the user is.
    const next = focused === -1 && !view.reading ? (items[chosen] ?? items[0]) : focused === chosen || focused === -1 ? items[chosen + by] : items[by > 0 ? focused : focused - 1];
    if (next === undefined) return;
    view.chosen[view.screen] = keyOf(next);
    draw();
    focus('.it.on');
  } else if (view.screen === 'agents' || view.screen === 'buses') {
    const keys = rowKeys(store.data, view.screen, view.filter);
    const key = document.activeElement?.matches('.pick') === true ? keys[keys.indexOf(view.picked[view.screen].key ?? '') + by] : undefined;
    if (key !== undefined) view.picked[view.screen].key = key;
    draw();
    focus('.pick.on');
  }
}

const dialog = (id: 'keys' | 'service'): HTMLDialogElement | null => document.querySelector<HTMLDialogElement>(`dialog#${id}`);
const show = (id: 'keys' | 'service'): void => { if (!isAsking()) dialog(id)?.showModal(); };
const actions = actionsOf({ view, store, draw, focus, drafts });
/** An action that answers later; it says itself how it went. */
const start = (action: () => Promise<unknown>) => (): void => { void action(); };

const ACTIONS: Readonly<Record<string, (from: HTMLElement) => void>> = {
  read: (from) => { read(from.dataset['id'] ?? ''); },
  list: backToList,
  pick: (from) => { view.picked.agents.key = from.dataset['key'] ?? null; draw(); },
  earlier: () => { changeDay(1); },
  later: () => { changeDay(-1); },
  keys: () => { show('keys'); },
  service: () => { show('service'); },
  'close-dialog': (from) => { from.closest('dialog')?.close(); },
  cancel: closeAsk,
  'close-notice': closeNotice,
  reply: actions.reply,
  unreply: actions.stopReply,
  close: actions.close,
  merge: actions.merge,
  'check-in': (from) => { void actions.checkIn(from.dataset['id'] ?? null); },
  prune: start(actions.prune),
  sync: () => { dialog('service')?.close(); void actions.sync(); },
  restart: () => { dialog('service')?.close(); actions.restart(); },
  'add-bus': actions.addBus,
  default: start(actions.makeDefault),
  'remove-bus': actions.removeBus,
  edit: start(actions.edit),
  unedit: actions.stopEdit,
  check: start(actions.check),
  'sync-bus': start(actions.syncBus),
  'make-local': actions.makeLocal,
};

const MENU: Readonly<Record<MenuChoice, () => void>> = {
  open: () => { location.hash = 'open'; },
  closed: () => { location.hash = 'closed'; },
  agents: () => { location.hash = 'agents'; },
  history: () => { location.hash = 'history'; },
  buses: () => { location.hash = 'buses'; },
  'next-bus': nextBus,
  earlier: () => { changeDay(1); },
  later: () => { changeDay(-1); },
  keys: () => { show('keys'); },
  sync: start(actions.sync),
  restart: actions.restart,
  'add-bus': () => { location.hash = 'buses'; actions.addBus(); },
};

/** The keys of the TUI that change something, per screen. */
const KEYS: Readonly<Partial<Record<Screen, Readonly<Record<string, () => void>>>>> = {
  open: { r: actions.reply, c: actions.close, m: actions.merge },
  agents: { k: () => { void actions.checkIn(view.picked.agents.key); } },
  history: { p: start(actions.prune) },
  buses: { a: actions.addBus, s: start(actions.makeDefault), d: actions.removeBus },
  bus: {
    e: () => { if (onRemote()) void actions.edit(); },
    r: () => { if (!onRemote()) void actions.edit(); },
    t: start(actions.check), s: start(actions.syncBus), x: actions.makeLocal,
  },
};
const onRemote = (): boolean => store.data.status?.buses.find(({ name }) => name === view.arg)?.remote != null;

document.addEventListener('click', (event) => {
  const target = event.target instanceof Element ? event.target : null;
  const from = target?.closest<HTMLElement>('[data-a]');
  if (from && from.getAttribute('aria-disabled') !== 'true') ACTIONS[from.dataset['a'] ?? '']?.(from);
  if (target instanceof HTMLDialogElement && target.id !== 'ask') target.close(); // beside the dialog

  const button = target?.closest('button');
  if (button?.dataset['again'] !== undefined) window.aibus.retry();
  const text = button?.dataset['copy'];
  if (button && text !== undefined) {
    void navigator.clipboard.writeText(text).then(() => {
      button.lastChild?.replaceWith('Copied');
    });
  }
});

document.addEventListener('input', (event) => {
  const { target } = event;
  if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) return;
  if (target.dataset['draft'] !== undefined) drafts.set(target.dataset['draft'], target.value);
  if (target.closest('#reply') !== null && view.replying !== null && view.replies.get(view.replying)?.busy === false) {
    view.replies.delete(view.replying);
    draw();
  }
  if (target.closest('#remote') !== null && view.form !== null && view.form.problem !== '') {
    view.form.problem = '';
    draw();
  }
  if (target.id === 'remote-line' && target instanceof HTMLInputElement) actions.readLine(target);
});

document.addEventListener('submit', (event) => {
  if (!(event.target instanceof HTMLFormElement)) return;
  event.preventDefault();
  if (event.target.id === 'reply') void actions.postReply(event.target, event.target.dataset['key']?.replace(/^reply /, '') ?? '');
  if (event.target.id === 'remote') void actions.save();
});

document.addEventListener('change', (event) => {
  if (event.target instanceof HTMLSelectElement && event.target.id === 'which') chooseBus(event.target.value === '' ? null : event.target.value);
  if (event.target instanceof HTMLSelectElement && event.target.id === 'remote-kind') actions.chooseKind(event.target.value);
});

// The marked row follows the focus, so a key never works on another row than the one the user is on.
document.addEventListener('focusin', (event) => {
  const row = event.target instanceof Element ? event.target.closest<HTMLElement>('.pick') : null;
  if (row === null || (view.screen !== 'agents' && view.screen !== 'buses')) return;
  const key = row.dataset['key'] ?? null;
  if (view.picked[view.screen].key === key) return;
  view.picked[view.screen].key = key;
  draw();
});

// Enter that is held down presses once: it must not also answer the question that this press asked.
document.addEventListener('keydown', (event) => {
  if (event.repeat && event.key === 'Enter' && !(event.target instanceof HTMLTextAreaElement)) event.preventDefault();
}, true);

document.addEventListener('keydown', (event) => {
  if (event.metaKey || event.ctrlKey || event.altKey || event.defaultPrevented || isAsking() || need('#shell').hidden) return;
  const target = event.target instanceof Element ? event.target : document.body;
  if (target.closest('input,textarea,select') !== null) {
    if (event.key !== 'Escape') return;
    if (target.closest('#reply') !== null) actions.stopReply();
    else if (target.closest('#remote') !== null) actions.stopEdit();
    return;
  }
  // Held down, a key moves on through a list, but does something only once.
  if (event.repeat && !event.key.startsWith('Arrow')) return;
  const inThread = target.closest('#thread') !== null;

  switch (event.key) {
    case 'ArrowDown':
    case 'ArrowUp':
      if (inThread || view.screen === 'history' || view.screen === 'bus') return; // scrolls
      move(event.key === 'ArrowDown' ? 1 : -1);
      break;
    case 'ArrowLeft':
    case 'ArrowRight':
      if (view.screen !== 'history') return;
      changeDay(event.key === 'ArrowLeft' ? 1 : -1);
      break;
    case 'Enter':
      if (target.closest('button,a') !== null) return; // the browser presses it
      if (view.screen === 'buses') find('.pick.on')?.click();
      else if ((view.screen === 'open' || view.screen === 'closed') && view.chosen[view.screen] !== null && !inThread) read(view.chosen[view.screen] ?? '');
      else return;
      break;
    case 'Escape':
      if (view.screen === 'bus') location.hash = 'buses';
      else if (view.screen === 'new-bus') actions.stopEdit();
      else if (inThread || view.reading) backToList();
      else return;
      break;
    case 'b':
      nextBus();
      break;
    case 'R':
      void actions.sync();
      break;
    case 'S':
      actions.restart();
      break;
    default: {
      const action = KEYS[view.screen]?.[event.key];
      if (action === undefined) return;
      action();
    }
  }
  event.preventDefault();
});

/* ---- aibus ---- */

function linked(state: LinkState): void {
  if (state.at === 'connected' && view.restarting) {
    view.restarting = false;
    tell({ kind: 'done', text: 'aibus is running again' });
  }
  if (state.at === 'problem') view.restarting = false;
  const again = state.at === 'connected' && (link.at !== 'connected' || link.times !== state.times);
  link = state;
  if (again) store.connected();
  else if (state.at !== 'connected') store.disconnected();
  draw();
}

need('#keylist').append(...keyList());
addEventListener('hashchange', follow);
// The ages count on, and at midnight today is another day.
setInterval(() => {
  store.tick();
  if (loaded) draw();
}, 30_000);
window.aibus.onState(linked);
window.aibus.onEvent((event) => { store.event(event); });
window.aibus.onMenu((choice) => { if (!need('#shell').hidden) MENU[choice](); });
follow();
linked(await window.aibus.state());
