import type { CallAnswer, Json } from '../core/bridge.ts';
import { isGone } from '../core/errors.ts';
import { readConnectLine, settingsFor } from '../core/connect-line.ts';
import { isAsked } from '../core/lists.ts';
import type { Bus, Driver, Item } from '../core/model.ts';
import { changedSettings, may, outcome, synced, type Outcome } from '../core/outcome.ts';
import type { Store } from '../core/store.ts';
import { ask, choice, field, tell } from './ask.ts';
import { h } from './dom.ts';
import { chosenItem, itemsOf, keyOf, type RemoteForm, type Shown } from './screens.ts';

const LINE_HINT = 'Paste the line the remote gives you. It fills in what it holds. It can hold your token, so it is typed hidden.';
const plural = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`;
const said = (error: unknown): string => (error instanceof Error ? error.message : String(error));
const failed = (text: string): Outcome => ({ kind: 'failed', text });
const value = (form: HTMLFormElement, id: string): string => form.querySelector<HTMLInputElement | HTMLTextAreaElement>(`#${id}`)?.value.trim() ?? '';

export interface Page {
  view: Shown;
  store: Store;
  draw: () => void;
  focus: (selector: string) => void;
  /** Half-typed replies per field: nothing that happens on the bus may empty them. Never a token. */
  drafts: Map<string, string>;
}

/** Everything the user can change. aibus decides; its refusal is shown in its own words, and what was typed stays. */
export function actionsOf({ view, store, draw, focus, drafts }: Page) {
  const call = (method: string, params: Json = {}): Promise<CallAnswer> => window.aibus.call(method, params);
  /** Done is said when the screen shows it. */
  const act = async (method: string, params: Json, done: string): Promise<Outcome> => {
    const result = outcome(await call(method, params), done);
    if (result.kind !== 'failed') await store.refresh();
    return result;
  };
  const status = () => store.data.status;

  /* ---- a thread on Open ---- */

  /** The thread on screen. Null when it is gone while the lists still load: what comes in its place is not what the user looks at. */
  function current(): Item | null {
    if (view.screen !== 'open') return null;
    const item = chosenItem(itemsOf(store.data, 'open', view.filter), view.chosen.open, store.data.thread, view.filter);
    return item !== null && document.querySelector('#view .thread')?.getAttribute('data-key') === `thread ${keyOf(item)}` ? item : null;
  }
  const allowed = (item: Item) => { const now = status(); return now === null ? null : may(item, now); };

  function reply(): void {
    const item = current();
    if (item === null || allowed(item)?.reply !== true) return;
    const key = keyOf(item);
    view.replying = key;
    view.reading = true;
    // One that is still on its way stays that.
    if (view.replies.get(key)?.busy !== true) view.replies.delete(key);
    draw();
    focus('#reply-line');
  }

  function stopReply(): void {
    view.replying = null;
    draw();
    focus('[data-a=reply]');
  }

  /** `key` is the thread the form was opened for. */
  async function postReply(form: HTMLFormElement, key: string): Promise<void> {
    if (view.replies.get(key)?.busy === true) return;
    const item = current();
    if (item === null || keyOf(item) !== key) {
      draw();
      tell(failed('This thread is not on the bus anymore. Nothing was posted.'));
      return;
    }
    const isHere = (): boolean => view.replying === key && current() !== null && view.chosen.open === key;
    const problem = (text: string): void => {
      view.replies.set(key, { busy: false, problem: text });
      draw();
      // The user may be elsewhere by now: then it is said there, and the draft is still in the thread.
      if (isHere()) focus('#reply-line');
      else tell(failed(text));
    };
    const tldr = value(form, 'reply-line');
    if (tldr.length < 3) {
      problem('Write at least 3 characters.');
      return;
    }
    view.replies.set(key, { busy: true, problem: '' });
    draw();
    const result = await act('message.reply', { bus: item.bus, id: item.id, type: 'FYI', ...(item.project === null ? {} : { project: item.project }), tldr, body: value(form, 'reply-more') }, 'Reply posted');
    if (result.kind === 'failed') {
      problem(result.text);
      return;
    }
    view.replies.delete(key);
    drafts.delete(`${key} line`);
    drafts.delete(`${key} more`);
    if (isHere()) stopReply();
    else if (view.replying === key) view.replying = null;
    draw();
    tell(result);
  }

  function close(): void {
    const item = current();
    const can = item === null ? null : allowed(item);
    if (item === null || can?.close !== true) return;
    ask({
      title: `Close “${item.tldr}”?`,
      text: can.reason ? 'Nobody answered this question. Say why you close it, or what the answer is.' : 'The thread moves to Closed. Agents see that you closed it.',
      fields: [field('close-reason', can.reason ? 'Reason or answer' : 'Reason (optional)', h('textarea', { class: 'input', rows: 3, maxlength: 3000 }))],
      button: 'Close thread',
      check: (form) => (can.reason && value(form, 'close-reason') === '' ? 'Write a reason or the answer.' : null),
      run: (form) => act('message.close', { bus: item.bus, id: item.id, tldr: 'Closed by the user', body: value(form, 'close-reason') }, 'Thread closed'),
    });
  }

  function merge(): void {
    const item = current();
    if (item === null || allowed(item)?.merge !== true) return;
    ask({
      title: 'Mark as merged?',
      text: `“${item.tldr}” moves to Closed as merged, and the agents see it. This does not merge the pull request itself: do that where it is.`,
      button: 'Mark as merged',
      run: () => act('message.merge', { bus: item.bus, id: item.id, tldr: 'Merged by the user' }, 'Marked as merged'),
    });
  }

  /* ---- agents and history ---- */

  const busy = new Set<string>();

  /** `key` is the row: the agent and the bus. */
  async function checkIn(key: string | null): Promise<void> {
    const watcher = status()?.watchers.find(({ agent, bus }) => `${agent} ${bus}` === key);
    if (key === null || watcher === undefined || busy.has(key)) return;
    if (isAsked(store.data.items, watcher)) {
      tell({ kind: 'done', text: `${watcher.agent} was asked already, and did not answer yet` });
      return;
    }
    busy.add(key);
    tell(await act('message.post', { bus: watcher.bus, type: 'CHECK IN REQUEST', to: watcher.agent }, `Asked ${watcher.agent} to check in on ${watcher.bus}`));
    busy.delete(key);
  }

  async function prune(): Promise<void> {
    const found = await call('prune', { dry_run: true });
    if (!found.ok) {
      tell(outcome(found, ''));
      return;
    }
    const [days, count] = [Number(found.result['days']), Number(found.result['count'])];
    if (count === 0) {
      tell({ kind: 'done', text: `Nothing to remove: no closed thread is older than ${plural(days, 'day', 'days')}` });
      return;
    }
    ask({
      title: 'Clean up closed threads?',
      text: `Removes ${plural(count, 'thread', 'threads')} finished more than ${plural(days, 'day', 'days')} ago, with ${count === 1 ? 'its' : 'their'} messages. This cannot be undone.`,
      button: 'Remove',
      danger: true,
      run: async () => {
        const answer = await call('prune', { dry_run: false });
        if (answer.ok) await store.refresh();
        return outcome(answer, answer.ok ? `Removed ${plural(Number(answer.result['count']), 'closed thread', 'closed threads')}` : '');
      },
    });
  }

  /* ---- aibus itself ---- */

  async function sync(): Promise<void> {
    if (view.lost || view.restarting) return;
    const answer = await call('bus.sync');
    if (answer.ok) await store.refresh();
    tell(answer.ok ? synced(answer.result) : outcome(answer, ''));
  }

  function restart(): void {
    if (view.lost || view.restarting) return;
    ask({
      title: 'Restart aibus?',
      text: 'Your agents reconnect by themselves. An agent that waits with aibus wait may have to start waiting again.',
      button: 'Restart',
      run: async () => {
        view.restarting = true;
        draw();
        const answer = await call('server.stop');
        // It may be gone before its answer is here: that is what was asked.
        if (answer.ok || isGone(answer.error.code)) return null;
        view.restarting = false;
        draw();
        return outcome(answer, '');
      },
    });
  }

  /* ---- buses ---- */

  const shownBus = (): Bus | null => status()?.buses.find(({ name }) => name === (view.screen === 'bus' ? view.arg : view.screen === 'buses' ? view.picked.buses.key : null)) ?? null;
  const neverSent = ({ sync }: Bus): string => { const count = sync?.pending ?? 0; return count === 0 ? '' : ` ${count === 1 ? '1 message was' : `${count} messages were`} not sent to the remote yet, and will never be sent.`; };
  const go = (hash: string): void => { location.hash = hash; };
  const page = (name: string): string => `bus/${encodeURIComponent(name)}`;

  function addBus(): void {
    ask({
      title: 'Add a bus',
      button: 'Add bus',
      fields: [
        field('bus-name', 'Name', h('input', { class: 'input mono', placeholder: 'lowercase-name', autocomplete: 'off', spellcheck: 'false', maxlength: 40 })),
        h('fieldset', { class: 'field' }, h('legend', {}, 'Where does it live?'),
          choice('where', 'local', 'On this computer', 'Only your own agents', true),
          choice('where', 'remote', 'On a remote', 'Shared with your team. You fill in the connection next', false)),
      ],
      check: (form) => {
        const name = value(form, 'bus-name');
        if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(name)) return 'Use lowercase letters, digits and dashes.';
        return status()?.buses.some((bus) => bus.name === name) === true ? 'You already have a bus with this name.' : null;
      },
      run: async (form) => {
        const name = value(form, 'bus-name');
        if (new FormData(form).get('where') === 'remote') return openForm(name, null);
        const result = await act('bus.add', { name }, `Added ${name}`);
        if (result.kind !== 'failed') go(page(name));
        return result;
      },
    });
  }

  async function makeDefault(): Promise<void> {
    const bus = shownBus();
    if (bus === null || bus.isDefault) return;
    tell(await act('bus.default', { name: bus.name }, `${bus.name} is now the default bus`));
  }

  function removeBus(): void {
    const bus = shownBus();
    if (bus === null) return;
    if (bus.isDefault) {
      tell(failed(`${bus.name} is the default bus. Make another bus the default first.`));
      return;
    }
    const count = store.data.items.get(bus.name)?.length ?? 0;
    ask({
      title: `Remove ${bus.name}?`,
      text: `Removes the bus from this computer with everything on it${count === 0 ? '' : `: ${plural(count, 'thread', 'threads')}`}. This cannot be undone.${neverSent(bus)}${bus.remote === null ? '' : ' The bus on the remote stays.'}`,
      button: 'Remove bus',
      danger: true,
      run: () => act('bus.remove', { name: bus.name }, `Removed ${bus.name}`),
    });
  }

  /** Opens the form for where a bus lives. Null when it is open; a failure when aibus does not know the kinds of remotes. */
  async function openForm(name: string, bus: Bus | null): Promise<Outcome | null> {
    let drivers: Driver[];
    try {
      drivers = await store.drivers();
    } catch (error) {
      return failed(said(error));
    }
    if (bus?.remote != null) drivers = drivers.filter((one) => one.name === bus.remote);
    const [driver] = drivers;
    if (driver === undefined) return failed('aibus knows no kind of remote for this bus.');
    const known = store.data.remote?.bus === name ? (store.data.remote.remote?.settings ?? []) : [];
    const secrets = new Set(driver.settings.filter(({ secret }) => secret).map(({ key }) => key));
    const values = (secret: boolean): Record<string, string> => Object.fromEntries(known.filter(({ key }) => secrets.has(key) === secret).map((one) => [one.key, one.value]));
    view.form = { bus: name, isNew: bus === null, drivers, driver, before: bus?.remote == null ? null : values(false), saved: values(true), busy: false, problem: '', hint: LINE_HINT };
    if (bus === null) go('new-bus');
    else draw();
    // After the page of the new bus is drawn.
    setTimeout(() => { focus('#remote-line'); });
    return null;
  }

  function chooseKind(name: string): void {
    const driver = view.form?.drivers.find((one) => one.name === name);
    if (view.form === null || view.form.busy || driver === undefined) return;
    Object.assign(view.form, { driver, problem: '', hint: LINE_HINT } satisfies Partial<RemoteForm>);
    draw();
    focus('#remote-kind');
  }

  async function edit(): Promise<void> {
    const bus = view.screen === 'bus' ? shownBus() : null;
    if (bus === null || view.form !== null || (bus.remote === null && (store.data.items.get(bus.name)?.length ?? 0) > 0)) return;
    const problem = await openForm(bus.name, bus);
    if (problem !== null) tell(problem);
  }

  function stopEdit(): void {
    const isNew = view.form?.isNew === true;
    view.form = null;
    if (isNew) go('buses');
    else {
      draw();
      focus('[data-a=edit]');
    }
  }

  const setting = (key: string): HTMLInputElement | null => [...document.querySelectorAll<HTMLInputElement>('#remote [data-setting]')].find((one) => one.dataset['setting'] === key) ?? null;

  /** Fills the settings in from the connect line that was pasted. */
  function readLine(input: HTMLInputElement): void {
    const { form } = view;
    if (form === null) return;
    if (input.value.trim() === '') form.hint = LINE_HINT;
    else {
      try {
        const settings = settingsFor(readConnectLine(input.value), form.driver.name, form.driver.settings.map(({ key }) => key));
        for (const [key, text] of Object.entries(settings)) {
          const to = setting(key);
          if (to !== null) to.value = text;
        }
        // It did its work, and it can hold the token.
        input.value = '';
        form.hint = `Filled in: ${form.driver.settings.filter(({ key }) => settings[key] !== undefined).map(({ label }) => label).join(', ')}. Check them, then save.`;
      } catch (error) {
        form.hint = said(error);
      }
    }
    draw();
  }

  async function save(): Promise<void> {
    const { form } = view;
    if (form === null || form.busy) return;
    const isHere = (): boolean => view.form === form;
    const problem = (text: string): void => {
      if (!isHere()) return;
      Object.assign(form, { busy: false, problem: text } satisfies Partial<RemoteForm>);
      draw();
    };
    let settings: Record<string, string>;
    try {
      settings = changedSettings(form.driver, form.before, Object.fromEntries(form.driver.settings.map(({ key }) => [key, setting(key)?.value ?? ''])));
    } catch (error) {
      problem(said(error));
      return;
    }
    if (form.before !== null && Object.keys(settings).length === 0) {
      stopEdit();
      tell({ kind: 'done', text: 'Nothing was changed' });
      return;
    }
    Object.assign(form, { busy: true, problem: '' } satisfies Partial<RemoteForm>);
    draw();
    const remote = form.before === null ? { remote: form.driver.name } : {};
    const answer = await (form.isNew ? call('bus.add', { name: form.bus, ...remote, settings }) : call('bus.remote.set', { bus: form.bus, ...remote, settings }));
    const who = answer.ok && typeof answer.result['name'] === 'string' ? ` The remote knows you as ${answer.result['name']}` : '';
    const result = outcome(answer, `${form.before === null ? `${form.bus} is on ${form.driver.name} now.` : 'Saved.'}${who}`);
    if (result.kind === 'failed') {
      if (isHere()) problem(result.text);
      else tell(result);
      return;
    }
    if (isHere()) {
      view.form = null;
      await store.refresh();
      if (form.isNew) go(page(form.bus));
      else {
        draw();
        focus('[data-a=edit]');
      }
    }
    void store.checkRemote(form.bus);
    tell(result);
  }

  async function check(): Promise<void> {
    const bus = view.screen === 'bus' ? shownBus() : null;
    if (bus?.remote == null || busy.has('check')) return;
    busy.add('check');
    const found = await store.checkRemote(bus.name);
    busy.delete('check');
    if (found === null) return;
    if (found.remote === null) tell(failed(found.error ?? ''));
    else if (found.remote.waiting) tell({ kind: 'warning', text: `${bus.name} waits for your token.` });
    else tell(found.remote.warnings.length > 0 ? { kind: 'warning', text: 'The remote answered; see the warning on this page.' } : { kind: 'done', text: `The remote accepts the token. You are ${found.remote.name} (${found.remote.handle})` });
  }

  async function syncBus(): Promise<void> {
    const bus = view.screen === 'bus' ? shownBus() : null;
    if (bus?.remote == null || busy.has('sync')) return;
    busy.add('sync');
    const answer = await call('bus.sync', { bus: bus.name });
    busy.delete('sync');
    await store.refresh();
    tell(answer.ok ? synced(answer.result, bus.name) : outcome(answer, ''));
  }

  function makeLocal(): void {
    const bus = view.screen === 'bus' ? shownBus() : null;
    if (bus?.remote == null) return;
    ask({
      title: `Make ${bus.name} local?`,
      text: `It stops syncing with the remote. The messages you have stay on this computer, and the remote keeps its own copy.${neverSent(bus)} This cannot be undone: a bus with messages cannot be put on a remote again.`,
      button: 'Make local',
      danger: true,
      run: () => act('bus.remote.remove', { bus: bus.name }, `${bus.name} is a local bus again`),
    });
  }

  return { reply, stopReply, postReply, close, merge, checkIn, prune, sync, restart, addBus, makeDefault, removeBus, edit, stopEdit, chooseKind, readLine, save, check, syncBus, makeLocal };
}
