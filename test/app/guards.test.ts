import assert from 'node:assert/strict';
import fs from 'node:fs';
import { after, before, beforeEach, describe, it } from 'node:test';
import electron from 'electron';
import { FakeAibus, temporaryHome, until } from '../support/fake-aibus.ts';
import { AppUnderTest, eventually } from '../support/page.ts';

// What must not happen, whatever the timing: on an aibus that answers when the test says so.
const settle = (ms = 150) => new Promise((resolve) => setTimeout(resolve, ms));
const DRIVERS = [
  { name: 'relay', description: 'A relay.', settings: [{ key: 'url', label: 'URL', description: 'Where', required: true, secret: false }, { key: 'token', label: 'Token', description: 'Yours', required: true, secret: true }] },
  { name: 'other', description: 'Another kind.', settings: [{ key: 'room', label: 'Room', description: 'Which', required: true, secret: false }] },
];
const item = (bus: string, id: string, more: object = {}) => ({ bus, id, type: 'TASK', state: 'open', project: 'shop', tldr: `About ${id}`, poster: 'claude@tester', created_at: '2026-12-26T10:00:00Z', updated_at: '2026-12-26T10:00:00Z', last_event: 1, ...more });
const BUSES = [{ name: 'local', default: true, standard: 2 }, { name: 'gone', standard: 2 }, { name: 'team', standard: 2, remote: 'relay', sync: { synced_at: '2026-12-26T10:00:00Z', pending: 2 } }];

describe('what the actions never do', () => {
  const home = temporaryHome();
  const aibus = new FakeAibus();
  let app: AppUnderTest;
  let items: ReturnType<typeof item>[] = [];
  let buses = BUSES;
  const WATCHERS: object[] = [{ agent: 'claude@tester', bus: 'local' }, { agent: 'codex@tester', bus: 'local' }];
  let watchers = WATCHERS;
  let usual = new Map(aibus.answers);

  const js = (expression: string) => app.evaluate(expression);
  const text = async (selector: string) => String(await js(`document.querySelector(${JSON.stringify(selector)})?.textContent ?? ''`));
  const see = (words: string, selector = '#view') => eventually(`${words} in ${selector}`, async () => (await text(selector)).includes(words), 5000);
  const click = async (selector: string) => { assert.equal(await js(`(() => { const one = document.querySelector(${JSON.stringify(selector)}); one?.click(); return one !== null; })()`), true, `there is no ${selector}`); };
  const type = async (selector: string, words: string) => { await js(`document.querySelector(${JSON.stringify(selector)}).focus()`); await app.send('Input.insertText', { text: words }); };
  const press = async (key: string, held = false) => {
    const [code, letters] = key === 'Enter' ? [13, '\r'] : key === 'Escape' ? [27, undefined] : [key.toUpperCase().charCodeAt(0), key];
    await app.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key, windowsVirtualKeyCode: code, autoRepeat: held, ...(letters === undefined ? {} : { text: letters }) });
  };
  const go = async (hash: string, title: string) => { await js(`location.hash = '${hash}'`); await eventually(title, async () => (await text('#view h1')) === title, 5000); };
  const read = async (key: string) => { await go('open', 'Open'); await click(`[data-id="${key}"]`); await eventually(key, () => js(`document.querySelector('.thread').dataset.key === 'thread ${key}' && document.querySelector('.msg') !== null`), 5000); };
  const sent = (method: string) => aibus.asked.filter((one) => one.method === method).map(({ params }) => params);
  /** From now on this call waits for `answer`. */
  const hold = (method: string) => aibus.answers.set(method, () => null);
  const answer = (method: string, result: object = {}) => {
    for (const id of aibus.unanswered.get(method) ?? []) aibus.send({ id, result });
    aibus.unanswered.delete(method);
  };
  const changed = () => { aibus.send({ event: 'bus.changed', data: {} }); };
  const focused = () => js(`document.activeElement.dataset.a ?? document.activeElement.textContent`);

  before(async () => {
    aibus.answers.set('status', () => ({ result: { version: aibus.version, person: 'tester', timezone: 'UTC', prune: { days: 30 }, buses, watchers, sessions: [] } }));
    aibus.answers.set('message.list', ({ bus }) => ({ result: { items: items.filter((one) => one.bus === bus) } }));
    aibus.answers.set('message.get', ({ bus, id }) => {
      const found = items.find((one) => one.bus === bus && one.id === id);
      return found === undefined ? { error: { code: 'not_found', message: 'Gone.' } } : { result: { ...found, thread: [{ event: 1, bus, id, type: 'TASK', writer: 'claude@tester', text: 'x', created_at: '2026-12-26T10:00:00Z' }] } };
    });
    aibus.answers.set('remote.drivers', () => ({ result: { drivers: DRIVERS } }));
    aibus.answers.set('bus.remote', () => ({ result: { settings: { url: 'https://relay.example.com', token: '…1234' }, name: 'Tester', handle: 'tester' } }));
    usual = new Map(aibus.answers);
    await aibus.listen(home.socket);
    app = new AppUnderTest(electron as unknown as string, ['.', '--inspect=0'], { ...process.env, AIBUS_HOME: home.folder }, `${home.folder}-app`);
    await app.open();
    await app.send('Emulation.setFocusEmulationEnabled', { enabled: true });
    await eventually('the screens', () => js(`!document.getElementById('shell').hidden`));
  });
  beforeEach(async () => {
    await js(`document.getElementById('ask').close(); document.getElementById('notice').hidden = true; document.getElementById('toast').hidden = true`);
    aibus.answers.clear();
    for (const [method, own] of usual) aibus.answers.set(method, own);
    buses = BUSES;
    watchers = WATCHERS;
    items = [item('gone', 'TK-AAAAA1', { state: 'claimed' }), item('local', 'TK-BBBBB2'), item('local', 'PR-CCCCC3', { type: 'PR' }), item('team', 'TK-DDDDD4')];
    changed();
    await eventually('all threads', () => js(`document.querySelector('.nav a[href="#open"] .count')?.textContent === '4'`), 5000);
    await go('buses', 'Buses');
    aibus.asked.length = 0;
  });
  after(async () => {
    await app.quit();
    await aibus.stop();
    home.clean();
    fs.rmSync(`${home.folder}-app`, { recursive: true, force: true });
  });

  it('posts a reply only in the thread it was written for', async () => {
    await read('gone/TK-AAAAA1');
    await press('r');
    await type('#reply-line', 'For the thread that goes');
    buses = buses.filter(({ name }) => name !== 'gone');
    hold('message.list');
    aibus.asked.length = 0;
    changed();
    await until('the lists load', () => sent('message.list').length > 0);
    assert.equal(await js(`document.querySelector('.thread').dataset.key`), 'thread gone/TK-AAAAA1', 'the old thread is still on screen');
    // The same for a question about it.
    await js(`document.activeElement.blur()`);
    await press('c');
    assert.equal(await js(`document.getElementById('ask').open`), false);
    await js(`document.getElementById('reply').requestSubmit()`);
    await see('This thread is not on the bus anymore. Nothing was posted.', '#notice');
    assert.deepEqual(sent('message.reply'), []);
    // The connection goes on for the next test.
    answer('message.list', { items: [] });
  });

  it('posts a reply once, also when its form is opened again meanwhile', async () => {
    await read('local/TK-BBBBB2');
    hold('message.reply');
    await press('r');
    await type('#reply-line', 'Only once');
    await js(`(() => { const form = document.getElementById('reply'); form.requestSubmit(); form.requestSubmit(); })()`);
    assert.equal(await js(`document.getElementById('reply-line').readOnly && document.getElementById('reply-more').readOnly`), true, 'nothing typed now would be lost');
    await press('Escape');
    await press('r');
    assert.equal(await text('#reply .primary'), 'Posting');
    await js(`document.getElementById('reply').requestSubmit()`);

    // Another thread has a reply of its own.
    await read('team/TK-DDDDD4');
    await press('r');
    assert.equal(await text('#reply .primary'), 'Post reply');
    await type('#reply-line', 'Another one');
    await settle();
    assert.equal(sent('message.reply').length, 1);
    answer('message.reply');
    await see('Reply posted', '#toast');
    assert.deepEqual(await js(`[document.getElementById('reply-line').value, document.querySelector('#reply .primary').disabled]`), ['Another one', false]);
    await click('#view [data-a=unreply]');
    await read('local/TK-BBBBB2');
    await press('r');
    assert.equal(await js(`document.getElementById('reply-line').value`), '', 'what was posted is no draft anymore');
    await press('Escape');
  });

  it('asks aibus once, however often a question is answered', async () => {
    hold('message.close');
    await read('local/TK-BBBBB2');
    await press('c');
    await js(`(() => { const form = document.querySelector('#ask form'); form.requestSubmit(); form.requestSubmit(); })()`);
    await settle();
    assert.equal(sent('message.close').length, 1);
    answer('message.close');
    await see('Thread closed', '#toast');
  });

  it('does not take a key that is held down for an answer', async () => {
    aibus.answers.set('message.merge', () => ({ result: {} }));
    await read('local/PR-CCCCC3');
    await js(`document.querySelector('#view [data-a=merge]').focus()`);
    await press('Enter');
    assert.equal(await js(`document.getElementById('ask').open`), true);
    assert.equal(await focused(), 'Mark as merged');
    for (let times = 0; times < 3; times++) await press('Enter', true);
    await settle();
    assert.equal(await js(`document.getElementById('ask').open`), true);
    assert.deepEqual(sent('message.merge'), []);
    await press('Enter');
    await until('a press of its own', () => sent('message.merge').length === 1);
    await see('Marked as merged', '#toast');
    assert.equal(await js(`document.getElementById('ask').open`), false);

    await go('agents', 'Agents');
    await js(`document.querySelector('[data-key="codex@tester local"]').focus()`);
    for (let times = 0; times < 3; times++) await press('k', true);
    await settle();
    assert.deepEqual(sent('message.post'), []);
  });

  it('says what is lost, and starts on Cancel, before what cannot be undone', async () => {
    await go('bus/team', 'team');
    await press('x');
    await see('2 messages were not sent to the remote yet, and will never be sent.', '#ask');
    await see('This cannot be undone: a bus with messages cannot be put on a remote again.', '#ask');
    assert.equal(await focused(), 'cancel');
    await press('Escape');
    await js(`document.getElementById('ask').close()`);
    await click('#view [data-a=remove-bus]');
    await see('2 messages were not sent to the remote yet, and will never be sent.', '#ask');
    assert.equal(await focused(), 'cancel');
    await js(`document.getElementById('ask').close()`);

    aibus.answers.set('prune', () => ({ result: { days: 30, count: 3 } }));
    await go('history', 'History');
    await press('p');
    await see('Removes 3 threads', '#ask');
    assert.equal(await focused(), 'cancel');
    await click('#ask .danger');
    await see('Removed 3 closed threads', '#toast');
    assert.deepEqual(sent('prune'), [{ dry_run: true }, { dry_run: false }]);
  });

  it('asks an agent to check in once, until it answered', async () => {
    hold('message.post');
    await go('agents', 'Agents');
    await js(`document.querySelector('[data-key="codex@tester local"]').focus()`);
    await press('k');
    await press('k');
    await settle();
    assert.equal(sent('message.post').length, 1);
    items.push(item('local', 'CI-EEEEE5', { type: 'CHECK IN REQUEST', poster: 'user@tester', addressed_to: 'codex@tester' }));
    answer('message.post');
    await see('Asked to check in');
    await press('k');
    await see('codex@tester was asked already', '#toast');
    assert.equal(sent('message.post').length, 1);
  });

  it('says of an agent elsewhere that its time is its last message, and asks it to check in again once it is back', async () => {
    const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
    const anna = { agent: 'claude@anna', bus: 'team', joined_at: minutesAgo(30), last_seen_at: minutesAgo(20), seen: null, elsewhere: true };
    watchers = [...WATCHERS, anna];
    changed();
    await go('agents', 'Agents');
    const row = `[data-key="claude@anna team"]`;
    await see('on another computer', row);
    await see('20 min ago', row);
    await see('its last message', row);
    await see('not connected now', '[data-key="codex@tester local"]');
    assert.doesNotMatch(await text('[data-key="codex@tester local"]'), /last message|another computer/);
    await see('is silent for 2 hours, or does not answer a request to check in within 15 minutes');

    items.push(item('team', 'CK-FFFFF6', { type: 'CHECK IN REQUEST', poster: 'user@tester', addressed_to: 'claude@anna', created_at: minutesAgo(18) }));
    changed();
    await see('Asked to check in', row);
    // It did not answer, was gone, and joined again: aibus leaves the old request open.
    watchers = [...WATCHERS, { ...anna, joined_at: minutesAgo(1), last_seen_at: minutesAgo(1) }];
    changed();
    await see('Ask to check in', row);
    aibus.answers.set('message.post', () => ({ result: { id: 'CK-GGGGG7' } }));
    await click(`${row} [data-a=check-in]`);
    await see('Asked claude@anna to check in on team', '#toast');
    assert.deepEqual(sent('message.post'), [{ bus: 'team', type: 'CHECK IN REQUEST', to: 'claude@anna' }]);

    await go('bus/team', 'team');
    await see('claude@annaon another computer', '#view');
    await see('last message 1 min ago');
    await go('bus/local', 'local');
    await see('codex@testernot connected now');
  });

  it('shows how far the review of a PR is, and its state and places when aibus does not say that', async () => {
    const pr = (more: object) => { items = [item('local', 'PR-CCCCC3', { type: 'PR', reviewers: 2, places: ['codex@tester'], ...more })]; changed(); };
    const shown = (selector: string, words: string) => eventually(`${words} in ${selector}`, async () => (await text(selector)) === words, 5000);
    await read('local/PR-CCCCC3');
    pr({});
    await shown('.it .pill', 'open');
    await shown('.it .places span[aria-hidden]', '1/2');
    await shown('.thread-top .pill', 'open');
    for (const [status, label, color] of [['open', 'open 1/2', 's-open'], ['in_review', 'in review, 0/2 approved', 's-claimed'], ['changes_requested', 'changes requested', 's-failed'], ['updated', 'updated, review again', 's-answered'], ['approved', 'approved 2/2', 's-approved'], ['new_in_a_later_aibus', '<b>on hold</b>', 's-open']] as const) {
      pr({ review: { status, approved: 0, label } });
      await shown('.it .pill', label);
      await shown('.thread-top .pill', label);
      assert.equal(await js(`document.querySelectorAll('.pill.${color}').length`), 2, label);
      assert.equal(await js(`document.querySelector('.it .places')`), null, 'the places are not shown twice');
      await see('1 of 2', '.thread-top .facts');
      assert.equal(await js(`document.querySelector('.it .pill').title`), '1 of 2 review places taken');
    }
    pr({ state: 'merged' });
    await go('closed', 'Closed');
    await shown('.it .pill', 'merged');
  });

  it('moves a CHECK IN REQUEST to Closed when it is answered, and says nothing of waiting then', async () => {
    const request = (state: string) => item('local', 'CK-EEEEE5', { type: 'CHECK IN REQUEST', poster: 'user@tester', addressed_to: 'codex@tester', state });
    items = [request('open')];
    changed();
    await eventually('only the request', () => js(`document.querySelector('.nav a[href="#open"] .count').textContent === '1'`), 5000);
    await read('local/CK-EEEEE5');
    await see('This ends when codex@tester answers', '.thread');
    items = [request('answered')];
    changed();
    await eventually('it is answered', async () => (await text('.thread-top .pill')) === 'answered', 5000);
    assert.doesNotMatch(await text('.thread'), /This ends when/);
    assert.equal(await text('.nav a[href="#open"] .count'), '0');
    await go('closed', 'Closed');
    await see('CHECK IN REQUEST', '.items');
  });

  it('syncs the bus it is asked for, and does not call it synced when it is not', async () => {
    aibus.answers.set('bus.sync', () => ({ result: { remotes: [{ bus: 'team', error: 'The relay is being updated' }] } }));
    await go('bus/team', 'team');
    await press('s');
    await see('team is not in sync: The relay is being updated.', '#notice');
    assert.deepEqual(sent('bus.sync'), [{ bus: 'team' }]);
    await js(`document.getElementById('notice-text').textContent = ''`);
    await click('#side [data-a=sync]');
    await see('team is not in sync: The relay is being updated.', '#notice');
    assert.equal(await js(`document.getElementById('notice').hidden`), false);
    assert.deepEqual(sent('bus.sync').at(-1), {});
  });

  it('forgets a form, with the token in it, when its page is left', async () => {
    await go('bus/team', 'team');
    await see('The remote knows you as');
    await press('e');
    await eventually('the form', () => js(`document.activeElement.id === 'remote-line'`));
    await type('#remote-token', 'half-typed');
    await go('buses', 'Buses');
    await go('bus/team', 'team');
    assert.equal(await js(`document.getElementById('remote')`), null);
  });

  it('sends a saved token to no other address', async () => {
    await go('bus/team', 'team');
    await see('The remote knows you as');
    await press('e');
    await eventually('the form', () => js(`document.activeElement.id === 'remote-line'`));
    assert.equal(await js(`document.getElementById('remote-url').value`), 'https://relay.example.com', 'also right after the page opened');
    await js(`document.getElementById('remote-url').value = ''`);
    await type('#remote-url', 'https://elsewhere.example.com');
    await click('#remote .primary');
    await see('Token is needed again, because the address changed.');
    assert.equal(((await js(`window.aibus.call('bus.remote.set', { bus: 'team', settings: { url: 'https://elsewhere.example.com' } })`)) as { ok: boolean }).ok, false);
    assert.deepEqual(sent('bus.remote.set'), []);
    await type('#remote-token', 'typed-again');
    await click('#remote .primary');
    await until('it is sent', () => sent('bus.remote.set').length === 1);
    assert.deepEqual(sent('bus.remote.set'), [{ bus: 'team', settings: { url: 'https://elsewhere.example.com', token: 'typed-again' } }]);
  });

  it('lets the user choose the kind of remote', async () => {
    await press('a');
    await type('#bus-name', 'extra');
    await click('#ask input[value=remote]');
    await click('#ask .primary');
    await eventually('the form', () => js(`document.getElementById('remote-kind') !== null`));
    await js(`(() => { const one = document.getElementById('remote-kind'); one.value = 'other'; one.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    assert.deepEqual(await js(`[document.getElementById('remote-kind').value, document.getElementById('remote-url'), document.activeElement.id]`), ['other', null, 'remote-kind']);
    await type('#remote-room', 'shop');
    await click('#remote .primary');
    await until('it is sent', () => sent('bus.add').length === 1);
    assert.deepEqual(sent('bus.add'), [{ name: 'extra', remote: 'other', settings: { room: 'shop' } }]);
    await click('[data-a=unedit]');
  });

  // The last one: it ends the app.
  it('quits while it shows a problem', async () => {
    aibus.version = '0.5.0';
    for (const socket of aibus.sockets) socket.destroy();
    await eventually('the problem', () => js(`document.getElementById('shell').hidden && [...document.querySelectorAll('[data-state]')].some((one) => !one.hidden && one.dataset.state !== 'looking')`));
    const gone = new Promise<boolean>((resolve) => { app.process.once('exit', () => { resolve(true); }); });
    void app.inMain(`setTimeout(() => electron.app.quit(), 50) && 1`);
    assert.equal(await Promise.race([gone, settle(4000).then(() => false)]), true);
  });
});
