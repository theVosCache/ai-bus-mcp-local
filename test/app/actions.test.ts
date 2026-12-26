import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, describe, it } from 'node:test';
import { Connection } from '../../core/connection.ts';
import { program } from '../support/aibus.ts';
import { eventually } from '../support/page.ts';
import { openOnSample, type RealApp } from '../support/real.ts';

const TOKEN = 'typed-token-that-stays-nowhere-91b7';

// Every action, done in the real window on a real aibus. AIBUS_TEST_PICTURES: a folder for pictures.
describe('the actions', { skip: program === null ? 'there is no aibus' : false }, () => {
  let real: RealApp;
  const js = (expression: string) => real.app.evaluate(expression);
  const text = async (selector: string) => String(await js(`document.querySelector(${JSON.stringify(selector)})?.textContent ?? ''`));
  const see = (words: string, selector = '#view') => eventually(`${words} in ${selector}`, async () => (await text(selector)).includes(words), 5000);
  const toast = (words: string) => eventually(`the message ${words}`, async () => (await js(`document.getElementById('toast').hidden`)) === false && (await text('#toast')).includes(words), 5000);
  const notice = (words: string) => eventually(`the notice ${words}`, async () => (await js(`document.getElementById('notice').hidden`)) === false && (await text('#notice')).includes(words), 5000);
  const click = async (selector: string) => { assert.equal(await js(`(() => { const one = document.querySelector(${JSON.stringify(selector)}); if (!one || one.offsetParent === null) return false; one.click(); return true; })()`), true, `there is no ${selector}`); };
  const act = (name: string) => click(`#view [data-a="${name}"]`);
  const go = async (hash: string, title: string) => { await js(`location.hash = '${hash}'`); await eventually(title, async () => (await text('#view h1')) === title); };
  const type = async (selector: string, words: string) => { await js(`document.querySelector(${JSON.stringify(selector)}).focus()`); await real.app.send('Input.insertText', { text: words }); };
  const press = async (key: string) => { await real.app.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key, windowsVirtualKeyCode: key === 'Escape' ? 27 : key.toUpperCase().charCodeAt(0), ...(key.length === 1 ? { text: key } : {}) }); await real.app.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key }); };
  const yes = () => click('#ask .btn:not(.ghost)');
  const asked = () => js(`document.getElementById('ask').open`);
  const done = () => eventually('the question to go', async () => !(await asked()));
  const post = async (params: object, who: Connection = real.sample.agents.claude) => {
    const { bus, id } = (await who.call('message.post', { project: 'shop-api', body: 'x', ...params })) as { bus: string; id: string };
    await eventually(id, () => js(`document.querySelector('[data-id="${bus}/${id}"]') !== null`));
    await click(`[data-id="${bus}/${id}"]`);
    await eventually(`the thread ${id}`, async () => (await text('.tid')) === id && Number(await js(`document.querySelectorAll('.msg').length`)) > 0);
    return id;
  };
  const get = (id: string, bus = 'local') => real.sample.user.call('message.get', { bus, id }) as Promise<{ state: string; thread: { type: string; writer: string; text: string }[] }>;
  const buses = async () => ((await real.sample.user.call('bus.list'))['buses'] as { name: string; default: boolean; remote: string | null }[]);
  const picture = async (name: string) => { const folder = process.env['AIBUS_TEST_PICTURES']; if (folder !== undefined) await real.app.picture(path.join(folder, `${name}.png`)); };

  before(async () => {
    real = await openOnSample();
    await real.app.open();
    await real.app.send('Emulation.setFocusEmulationEnabled', { enabled: true });
    await real.app.send('Emulation.setDeviceMetricsOverride', { width: 1240, height: 800, deviceScaleFactor: 1, mobile: false });
    await eventually('the screens', () => js(`!document.getElementById('shell').hidden`));
  });
  after(async () => { await real.stop(); });

  it('replies with an FYI, and keeps the draft whatever happens on the bus', async () => {
    const id = await post({ type: 'TASK', tldr: 'Reply to this' });
    await press('r');
    await eventually('the form', () => js(`document.activeElement.id === 'reply-line'`));
    await type('#reply-line', 'ok');
    await click('#reply .primary');
    await see('Write at least 3 characters.');
    await type('#reply-line', ', deploy on Thursday');
    assert.doesNotMatch(await text('#reply'), /at least 3/);
    await type('#reply-more', 'After lunch.');
    await js(`document.getElementById('reply-line').focus(); document.getElementById('reply-line').setSelectionRange(3, 3)`);
    await real.sample.agents.codex.call('message.reply', { id, type: 'CLAIM', project: 'shop-api', tldr: 'Mine' });
    await see('claimed', '.thread-top');
    assert.deepEqual(await js(`[document.getElementById('reply-line').value, document.getElementById('reply-more').value, document.activeElement.id, document.activeElement.selectionStart]`), ['ok, deploy on Thursday', 'After lunch.', 'reply-line', 3]);
    await go('buses', 'Buses');
    await go('open', 'Open');
    await click(`[data-id="local/${id}"]`);
    assert.equal(await js(`document.getElementById('reply-line').value`), 'ok, deploy on Thursday');
    await picture('c3-reply');
    await js(`(() => { const one = document.querySelector('#reply .primary'); one.click(); one.click(); })()`);
    await toast('Reply posted');
    const { thread } = await get(id);
    assert.equal(thread.filter((one) => one.type === 'FYI').length, 1, 'pressed twice, posted once');
    const last = thread.at(-1);
    assert.equal(last?.type, 'FYI');
    assert.equal(last.writer, 'user@tester');
    assert.match(last.text, /ok, deploy on Thursday\nAfter lunch\./);
    await act('reply');
    assert.equal(await js(`document.getElementById('reply-line').value`), '');
    await press('Escape');
    assert.equal(await js(`document.getElementById('reply')`), null);
  });

  it('shows a refusal in the words of aibus, and keeps what was typed', async () => {
    const id = await post({ type: 'TASK', tldr: 'This refuses' });
    await act('reply');
    await type('#reply-line', 'My key is ghp_abcdefghijklmnopqrstuvwxyz0123456789');
    await click('#reply .primary');
    await see('Nothing was posted: This looks like it contains a secret');
    assert.match(String(await js(`document.getElementById('reply-line').value`)), /^My key is/);
    await act('unreply');

    // Somebody was first: aibus says so, and the question stays with the reason in it.
    await act('close');
    await type('#close-reason', 'Not needed');
    await real.sample.agents.claude.call('message.close', { id, tldr: 'Gone' });
    await yes();
    await eventually('the refusal', async () => (await text('#ask-error')) !== '');
    assert.match(await text('#ask-error'), /Nothing was posted: .*(cancelled|closed|finished)/);
    assert.equal(await js(`document.getElementById('close-reason').value`), 'Not needed');
    await press('Escape');
    assert.equal(await asked(), false);
    await go('buses', 'Buses');
    await go('open', 'Open');
  });

  it('closes a thread, and an ASK nobody answered only with a reason', async () => {
    const task = await post({ type: 'TASK', tldr: 'Close this' });
    await press('c');
    await eventually('the question', asked);
    await yes();
    await toast('Thread closed');
    assert.equal((await get(task)).state, 'cancelled');

    const question = await post({ type: 'ASK', tldr: 'Which one?' });
    await act('close');
    await yes();
    await see('Write a reason or the answer.', '#ask-error');
    assert.equal((await get(question)).state, 'open');
    await type('#close-reason', 'The second one.');
    assert.equal(await text('#ask-error'), '');
    assert.equal(await js(`(() => { const { top, bottom } = document.getElementById('ask').getBoundingClientRect(); return Math.abs(top - (innerHeight - bottom)) < 2; })()`), true, 'in the middle');
    await picture('c3-close');
    await yes();
    await done();
    const { state, thread } = await get(question);
    assert.equal(state, 'closed');
    assert.match(thread.at(-1)?.text ?? '', /The second one\./);
  });

  it('marks a PR as merged, and offers only what the standard allows', async () => {
    const pr = await post({ type: 'PR', tldr: 'Merge this', refs: ['https://example.com/1'] });
    assert.equal(await js(`document.querySelector('#view [data-a=reply]')`), null);
    await press('m');
    await eventually('the question', asked);
    await press('Escape');
    assert.equal((await get(pr)).state, 'open');
    await act('merge');
    await yes();
    await toast('Marked as merged');
    assert.equal((await get(pr)).state, 'merged');
    await click('[data-id="team/AS-AAAAA2"]');
    await see('Only codex@anna or its user closes this.');
    assert.equal(await js(`document.querySelector('#view [data-a=close], #view [data-a=merge]')`), null);
  });

  it('asks an agent to check in, once', async () => {
    await go('agents', 'Agents');
    // codex is watched by nobody who answers: the sample's connection does not.
    await js(`document.querySelector('[data-key="codex@tester local"]').focus()`);
    await press('k');
    await toast('Asked codex@tester to check in on local');
    const { events } = (await real.sample.user.call('history', { bus: 'local', limit: 3 })) as { events: { type: string; addressed_to: string }[] };
    assert.ok(events.some((one) => one.type === 'CHECK IN REQUEST' && one.addressed_to === 'codex@tester'));
  });

  it('cleans up only after it said how much', async () => {
    await go('history', 'History');
    await act('prune');
    await toast('Nothing to remove: no closed thread is older than 30 days');
    const { done: old, cancelled } = real.sample.ids;
    const database = new DatabaseSync(path.join(real.home.folder, 'aibus.sqlite'));
    database.prepare(`update items set finished_at = '2026-01-01 12:00:00' where id in (?, ?)`).run(old ?? '', cancelled ?? '');
    database.close();
    await press('p');
    await see('Removes 2 threads finished more than 30 days ago, with their messages. This cannot be undone.', '#ask');
    await press('Escape');
    assert.ok(await get(old ?? ''));
    await act('prune');
    await eventually('the question', asked);
    await yes();
    await toast('Removed 2 closed threads');
    await assert.rejects(get(old ?? ''), { code: 'not_found' });
  });

  it('adds a bus, makes it the default and removes it', async () => {
    await go('buses', 'Buses');
    await press('a');
    await eventually('the question', asked);
    await type('#bus-name', 'Bad Name');
    await yes();
    await see('Use lowercase letters', '#ask-error');
    await js(`document.getElementById('bus-name').value = 'local'`);
    await yes();
    await see('You already have a bus with this name.', '#ask-error');
    await js(`document.getElementById('bus-name').value = 'second'`);
    await yes();
    await eventually('its page', async () => (await text('#view h1')) === 'second');
    await act('default');
    await toast('second is now the default bus');
    assert.equal((await buses()).find((bus) => bus.default)?.name, 'second');
    await see('Not while it is the default bus.');
    assert.equal(await js(`document.querySelector('[data-a=remove-bus]').getAttribute('aria-disabled')`), 'true');
    await go('bus/local', 'local');
    await act('default');
    await toast('local is now the default bus');
    await go('bus/second', 'second');
    await act('remove-bus');
    assert.equal(await js(`document.activeElement.dataset.a`), 'cancel', 'Enter does not remove it');
    await yes();
    await toast('Removed second');
    await eventually('the buses', async () => (await text('#view h1')) === 'Buses');
    assert.ok(!(await buses()).some(({ name }) => name === 'second'));
  });

  it('adds a bus on a remote only when the remote accepts it', async () => {
    const { relay } = real.sample;
    relay.standards.set('extra', 2);
    const { url } = (await real.sample.user.call('bus.remote', { bus: 'team' }))['settings'] as { url: string };
    await go('buses', 'Buses');
    await act('add-bus');
    await type('#bus-name', 'extra');
    await click('#ask input[value=remote]');
    await yes();
    await eventually('the form', () => js(`document.activeElement.id === 'remote-line'`));
    await click('#remote .primary');
    await see('URL is needed.');
    await type('#remote-url', url);
    await type('#remote-token', 'wrong-token');
    await picture('c3-remote');
    await click('#remote .primary');
    await see('does not accept the token');
    assert.equal(await js(`document.getElementById('remote-token').value`), 'wrong-token');
    assert.ok(!(await buses()).some(({ name }) => name === 'extra'), 'nothing was added');
    await act('unedit');
    await eventually('the buses', async () => (await text('#view h1')) === 'Buses');

    // The same with a connect line, which is gone from its field when it was read.
    await act('add-bus');
    await type('#bus-name', 'extra');
    await click('#ask input[value=remote]');
    await yes();
    await eventually('the form', () => js(`document.activeElement.id === 'remote-line'`));
    assert.equal(await js(`document.getElementById('remote-token').value`), '', 'nothing of the form before is left');
    await type('#remote-line', 'aibus-remote:relay:broken');
    await see('That connect line is not complete');
    await js(`document.getElementById('remote-line').value = ''`);
    await type('#remote-line', `aibus-remote:relay:${Buffer.from(JSON.stringify({ url, token: relay.token, bus: 'extra' })).toString('base64url')}`);
    await see('Filled in: URL, Token, Bus on the relay.');
    assert.equal(await js(`document.getElementById('remote-line').value`), '');
    await click('#remote .primary');
    await toast('extra is on relay now. The remote knows you as Tester');
    await eventually('its page', async () => (await text('#view h1')) === 'extra');
    assert.equal((await buses()).find(({ name }) => name === 'extra')?.remote, 'relay');
  });

  it('checks, changes and syncs a remote, and makes the bus local again', async () => {
    await go('bus/extra', 'extra');
    await see('The remote knows you as Tester');
    await act('check');
    await toast('The remote accepts the token. You are Tester (tester)');
    await act('sync-bus');
    await toast('Synced extra');
    await press('e');
    await eventually('the form', () => js(`document.activeElement.id === 'remote-line'`));
    assert.match(String(await js(`document.getElementById('remote-token').placeholder`)), /^Saved, ends in 1234$/);
    await click('#remote .primary');
    await toast('Nothing was changed');
    await act('edit');
    await eventually('the form', () => js(`document.querySelector('#remote-token') !== null`));
    await js(`document.getElementById('remote-bus').value = ''`);
    await type('#remote-bus', 'another');
    await real.sample.agents.hermes.call('message.post', { type: 'FYI', project: 'infra', tldr: 'Meanwhile' });
    await type('#remote-token', TOKEN);
    await click('#remote .primary');
    await see('does not accept the token');
    assert.equal(await js(`document.getElementById('remote-bus').value`), 'another', 'what was typed stays, whatever is drawn again');
    await act('unedit');
    real.sample.relay.silent.add('extra');
    await act('sync-bus');
    await notice('extra is not in sync: The relay is being updated.');
    real.sample.relay.silent.delete('extra');
    await act('make-local');
    await yes();
    await toast('extra is a local bus again');
    await see('On this computer');
    assert.equal((await buses()).find(({ name }) => name === 'extra')?.remote, null);
    // It is empty, so it can go back.
    await press('r');
    await eventually('the form', () => js(`document.activeElement.id === 'remote-line'`));
    await press('Escape');
    await see('On this computer');
  });

  it('says that a message waits for a remote, and that it is never sent when the bus is made local', async () => {
    await go('open', 'Open');
    await click(`[data-id="old/${real.sample.ids['pending'] ?? ''}"]`);
    await act('reply');
    await type('#reply-line', 'Still needed');
    await click('#reply .primary');
    await notice('Reply posted, but not sent yet');
    await see('Not sent yet.');
    await go('bus/old', 'old');
    await act('make-local');
    await see('2 messages were not sent to the remote yet, and will never be sent.', '#ask');
    await press('Escape');
  });

  it('says that the remote refused a message', async () => {
    real.sample.relay.refuse = 'This thread is closed.';
    await go('open', 'Open');
    await click('[data-id="team/AS-AAAAA2"]');
    await act('reply');
    await type('#reply-line', 'Too late');
    await click('#reply .primary');
    await see('The remote refused it, so it does not count. This thread is closed.', '#reply');
    assert.equal(await js(`document.getElementById('reply-line').value`), 'Too late');
    real.sample.relay.refuse = null;
    await act('unreply');
  });

  it('fills in the token of a bus that an agent added', async () => {
    const { relay, agents, user } = real.sample;
    relay.standards.set('waits', 2);
    const { url } = (await user.call('bus.remote', { bus: 'team' }))['settings'] as { url: string };
    await agents.claude.call('bus.add', { name: 'waits', remote: 'relay', settings: { url } });
    await eventually('the bus', async () => { await go('buses', 'Buses'); return (await text('#view')).includes('waits'); });
    await go('bus/waits', 'waits');
    await see('This bus waits for your token');
    assert.doesNotMatch(await text('#view'), /Ask your user/);
    await act('edit');
    await eventually('the form', () => js(`document.querySelector('#remote-token') !== null`));
    assert.equal(await js(`document.getElementById('remote-url').value`), url);
    await type('#remote-token', relay.token);
    await click('#remote .primary');
    await toast('The remote knows you as Tester');
    await see('Agents here sign as');
  });

  it('gives a screen reader a name for every field, button and question', async () => {
    const nodes = async () => ((await real.app.send('Accessibility.getFullAXTree')) as { nodes: { ignored: boolean; role?: { value: string }; name?: { value: string }; description?: { value: string } }[] }).nodes.filter(({ ignored }) => !ignored);
    const nameless = async () => (await nodes()).filter(({ role, name }) => ['button', 'textbox', 'radio', 'combobox', 'link', 'dialog'].includes(role?.value ?? '') && (name?.value ?? '') === '');
    await go('agents', 'Agents');
    assert.ok((await nodes()).some(({ role, name }) => role?.value === 'button' && /^Ask codex@tester to check in on local$|^Ask claude@tester to check in on local$/.test(name?.value ?? '')));
    assert.deepEqual(await nameless(), []);
    await go('open', 'Open');
    await act('reply');
    assert.ok((await nodes()).some(({ role, name, description }) => role?.value === 'textbox' && name?.value === 'More (optional)' && (description?.value ?? '').startsWith('Posted as user@tester')));
    assert.deepEqual(await nameless(), []);
    await act('unreply');
    await go('buses', 'Buses');
    await act('add-bus');
    assert.ok((await nodes()).some(({ role, name }) => role?.value === 'dialog' && name?.value === 'Add a bus'));
    assert.deepEqual(await nameless(), []);
    await press('Escape');
  });

  it('syncs everything and restarts aibus, which it starts again', async () => {
    await go('open', 'Open');
    await press('R');
    await notice('old is not in sync: The relay is being updated.');
    const pid = async () => { const one = await Connection.open(real.home.socket); const { service } = (await one.call('hello', { api: 2, client: 'cli', name: 'test' })) as { service: { pid: number } }; one.close(); return service.pid; };
    const before = await pid();
    await press('S');
    await eventually('the question', asked);
    await yes();
    await eventually('that it restarts', async () => (await text('#side')).includes('Restarting aibus'));
    await eventually('that it runs again', async () => (await text('#toast')).includes('aibus is running again'), 15_000);
    assert.notEqual(await pid(), before);
    assert.equal(await js(`document.querySelector('.lost')`), null);
  });

  it('keeps a reply when aibus stops in the middle of it, and does not say that it was not done', async () => {
    await go('open', 'Open');
    const mine = await Connection.open(real.home.socket);
    await mine.call('hello', { api: 2, client: 'cli', name: 'test' });
    const id = await post({ type: 'TASK', tldr: 'aibus stops here' }, mine);
    await act('reply');
    await type('#reply-line', 'Half way');
    const { pid } = (await mine.call('status')) as { pid: number };
    process.kill(pid, 'SIGSTOP');
    await click('#reply .primary');
    await eventually('that it is posting', async () => (await text('#reply .primary')) === 'Posting');
    process.kill(pid, 'SIGKILL');
    await see('It may still have been done, so look before you try again.', '#reply');
    await eventually('aibus again', () => js(`document.querySelector('.lost') === null`), 15_000);
    assert.equal(await js(`document.getElementById('reply-line').value`), 'Half way');
    await click('#reply .primary');
    await toast('Reply posted');
    const again = await Connection.open(real.home.socket);
    await again.call('hello', { api: 2, client: 'gui', name: 'test' });
    assert.match(((await again.call('message.get', { bus: 'local', id }))['thread'] as { text: string }[]).at(-1)?.text ?? '', /Half way/);
    again.close();
  });

  it('kept the token out of every file and out of the page', async () => {
    const found = spawnSync('grep', ['-rlaE', `${TOKEN}|${real.sample.relay.token}|${Buffer.from(TOKEN).toString('base64').slice(0, 30)}`, `${real.home.folder}-app`], { encoding: 'utf8' });
    assert.equal(found.stdout, '');
    assert.ok(!real.app.output.includes(TOKEN) && !real.app.output.includes(real.sample.relay.token));
    assert.equal(await js(`document.documentElement.outerHTML.includes('${TOKEN}') || document.documentElement.outerHTML.includes('${real.sample.relay.token}')`), false);
    assert.equal(await js(`JSON.stringify([{ ...localStorage }, { ...sessionStorage }])`), '[{},{}]');
  });
});
