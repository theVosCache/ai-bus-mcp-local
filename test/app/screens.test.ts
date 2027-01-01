import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { Connection } from '../../core/connection.ts';
import { aibus, program } from '../support/aibus.ts';
import { eventually } from '../support/page.ts';
import { openOnSample, type RealApp } from '../support/real.ts';

// The screens on a real aibus, filled with every kind of thread, in the real window. AIBUS_TEST_PICTURES: a folder for pictures.
describe('the screens', { skip: program === null ? 'there is no aibus' : false }, () => {
  let real: RealApp;
  const js = (expression: string) => real.app.evaluate(expression);
  // Not innerText: that leaves out the rows that are scrolled out of the window.
  const text = async (selector: string) => String(await js(`(() => { const all = []; const walk = document.createTreeWalker(document.querySelector(${JSON.stringify(selector)}) ?? new Text(), NodeFilter.SHOW_TEXT); while (walk.nextNode()) all.push(walk.currentNode.data); return all.join(' '); })()`)).replace(/\s+/g, ' ');
  const has = (what: string, selector: string, words: string) => eventually(what, async () => (await text(selector)).includes(words));
  const go = async (hash: string, title: string) => { await js(`location.hash = '${hash}'`); await eventually(title, async () => (await text('#view h1')) === title); };
  const open = async (key: string) => { await js(`document.querySelector('[data-id="${key}"]').click()`); await eventually(key, async () => (await js(`document.querySelector('.tid').textContent`)) === key.split('/')[1] && Number(await js(`document.querySelectorAll('.msg').length`)) > 0); };
  const local = (name: string) => `local/${real.sample.ids[name] ?? ''}`;
  const KEYS: Record<string, number> = { ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39, Enter: 13, Escape: 27, Tab: 9, End: 35 };
  const press = async (key: string, modifiers = 0) => {
    const same = { key, code: key, modifiers, windowsVirtualKeyCode: KEYS[key] ?? key.toUpperCase().charCodeAt(0), ...(key.length === 1 ? { text: key } : key === 'Enter' ? { text: '\r' } : {}) };
    await real.app.send('Input.dispatchKeyEvent', { type: same.text === undefined ? 'rawKeyDown' : 'keyDown', ...same });
    await real.app.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, modifiers });
  };
  const picture = async (name: string) => {
    const folder = process.env['AIBUS_TEST_PICTURES'];
    if (folder !== undefined) await real.app.picture(path.join(folder, `${name}.png`));
  };
  const size = (width: number, height: number) => real.app.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });

  before(async () => {
    real = await openOnSample();
    await real.app.open();
    await real.app.send('Emulation.setFocusEmulationEnabled', { enabled: true });
    await size(1240, 800);
    await eventually('the screens', () => js(`!document.getElementById('shell').hidden`));
  });
  after(async () => { await real.stop(); });

  it('shows each kind of thread as it is', async () => {
    await open(local('pr'));
    assert.match(await text('.thread'), /1 of 2[\s\S]*codex@tester[\s\S]*1 place free[\s\S]*REQUEST CHANGES[\s\S]*to claude@tester[\s\S]*It is cleared too late/);
    assert.equal(await js(`document.querySelector('.refs a').href`), 'https://github.com/example/shop-api/pull/212');
    assert.doesNotMatch(await text('.thread'), /SIGNED BY|REVIEWERS:|REFS:/);
    assert.match(await text('.thread-top'), /changes requested/);
    await open('team/TK-AAAAA1');
    assert.match(await text('.thread'), /Held by[\s\S]*codex@anna[\s\S]*breaks the message standard[\s\S]*🤖 STATUS - shop - Half way[\s\S]*SIGNED BY[\s\S]*the remote refused it\. This task is already claimed by codex@anna\./);
    await open(`old/${real.sample.ids['pending'] ?? ''}`);
    assert.match(await text('.thread'), /Not sent yet/);
    assert.match(await text('.it.on'), /not sent/);
    await go('closed', 'Closed');
    assert.match(await text('.items'), /merged[\s\S]*cancelled[\s\S]*done/);
    await open(local('checked in'));
    assert.match(await text('.thread'), /answered[\s\S]*CHECK IN REQUEST[\s\S]*claude@tester/);
    assert.match(await text('.page-head'), /removed after 30 days/);
  });

  it('shows who watches, what happened and where the buses are', async () => {
    await go('agents', 'Agents');
    assert.match(await text('table.agents'), /codex@tester[\s\S]*just now[\s\S]*PR-[\s\S]*TK-/);
    assert.match(await text('[data-key="claude@anna team"]'), /on another computer.*2\d min ago.*its last message.*Ask to check in/);
    await go('history', 'History');
    await has('the history', 'table.history', 'does not count');
    assert.match(await text('table.history'), /JOINED/);
    await go('buses', 'Buses');
    assert.match(await text('#view'), /local\s+default\s+standard 2[\s\S]*old\s+standard 1[\s\S]*1 message waits: The relay is being updated\./);
    await go('bus/team', 'team');
    await has('who the remote knows', '#view', 'The remote knows you as Tester');
    assert.match(await text('#view'), /Token …1234[\s\S]*claude@tester/);
    assert.doesNotMatch(await text('#view'), /fake-token/);
  });

  it('has a new message on screen within a second, without a jump', async (test) => {
    await go('open', 'Open');
    await open(local('claimed'));
    const { claude, codex } = real.sample.agents;
    for (let n = 0; n < 12; n++) await codex.call('message.reply', { id: real.sample.ids['claimed'], type: 'UPDATE', project: 'shop-api', tldr: `Step ${n}`, body: 'One line.\nAnother line.' });
    await has('the last step', '.thread', 'Step 11');
    await js(`(() => { const t = document.getElementById('thread'); t.focus(); t.scrollTop = 300; window.mark = document.querySelectorAll('.msg')[5]; const l = document.querySelector('.items'); l.scrollTop = 40; })()`);
    const at = async () => js(`[document.getElementById('thread').scrollTop, document.querySelector('.items').scrollTop, document.activeElement.id, window.mark === document.querySelectorAll('.msg')[5], window.mark.isConnected, document.querySelector('.tid').textContent].join()`);
    const before = await at();

    const times: number[] = [];
    for (const [who, params, words] of [[codex, { id: real.sample.ids['claimed'], type: 'UPDATE' }, 'In this thread'], [claude, { type: 'FYI' }, 'In another thread']] as const) {
      const begin = Date.now();
      await who.call('id' in params ? 'message.reply' : 'message.post', { ...params, project: 'shop-api', tldr: words });
      await has(words, '#view', words);
      times.push(Date.now() - begin);
    }
    test.diagnostic(`on screen after ${times.join(' and ')} ms`);
    assert.ok(times.every((ms) => ms < 1000));
    assert.equal(await at(), before);
  });

  it('keeps the thread on screen when it is closed while the user reads it', async () => {
    const id = String((await real.sample.agents.claude.call('message.post', { type: 'TASK', project: 'shop-api', tldr: 'Closed while it is read', body: 'x' }))['id']);
    await eventually('the thread', () => js(`document.querySelector('[data-id="local/${id}"]') !== null`));
    await open(`local/${id}`);
    await real.sample.agents.claude.call('message.close', { id, tldr: 'Not needed' });
    await has('its new state', '.thread-top', 'cancelled');
    assert.equal(await js(`document.querySelector('[data-id="local/${id}"]')`), null);
    await go('buses', 'Buses');
    await go('open', 'Open');
    assert.notEqual(await js(`document.querySelector('.tid').textContent`), id);
  });

  it('says that a message was sent as soon as it is, whatever else happens', async () => {
    const { claude, hermes } = real.sample.agents;
    await go('open', 'Open');
    await open('team/AS-AAAAA2');
    real.sample.relay.delay = 200;
    try {
      const answered = claude.call('message.reply', { bus: 'team', id: 'AS-AAAAA2', type: 'ANSWER', project: 'shop', tldr: 'Yes, since Monday', body: 'Every 15 minutes.' }, 30_000);
      for (let n = 0; n < 12; n++) {
        await hermes.call('message.post', { type: 'FYI', project: 'infra', tldr: `Meanwhile ${n}` });
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      assert.equal(((await answered)['remote'] as { state: string }).state, 'sent');
    } finally {
      real.sample.relay.delay = 0;
    }
    await has('the answer', '.thread', 'Yes, since Monday');
    await eventually('that it was sent', async () => !(await text('.thread')).includes('Not sent yet'), 3000);
  });

  it('keeps the focus and the mark on their row when rows move, come or go', async () => {
    const { claude, codex } = real.sample.agents;
    const focused = () => js(`document.activeElement.dataset.key ?? document.activeElement.tagName`);
    const post = async (tldr: string) => { const id = `local/${String((await claude.call('message.post', { type: 'TASK', project: 'shop-api', tldr, body: 'x' }))['id'])}`; await eventually(tldr, () => js(`document.querySelector('[data-id="${id}"]') !== null`)); return id; };
    await go('open', 'Open');
    const moves = await post('This one moves');
    await js(`(() => { const one = document.querySelector('[data-id="${moves}"]'); one.click(); one.focus(); })()`);
    const place = () => js(`[...document.querySelectorAll('.it')].findIndex((one) => one.dataset.id === '${moves}')`);
    const before = Number(await place());
    await codex.call('message.reply', { id: moves.slice(6), type: 'CLAIM', project: 'shop-api', tldr: 'Mine' });
    await eventually('it to move up', async () => Number(await place()) < before);
    assert.equal(await focused(), moves);

    const goes = await post('This one goes');
    await js(`(() => { const one = document.querySelector('[data-id="${goes}"]'); one.click(); one.focus(); })()`);
    const [above, , below] = (await js(`(() => { const all = [...document.querySelectorAll('.it')].map((one) => one.dataset.id); const at = all.indexOf('${goes}'); return all.slice(at - 1, at + 2); })()`)) as string[];
    await claude.call('message.close', { id: goes.slice(6), tldr: 'Gone' });
    await eventually('it to go', () => js(`document.querySelector('[data-id="${goes}"]') === null`));
    assert.equal(await focused(), below, JSON.stringify([goes, above, below, await js(`[...document.querySelectorAll('.it')].map((one) => one.dataset.id + ' ' + one.querySelector('.pill').textContent)`)]));
    await press('ArrowDown');
    assert.equal(await js(`document.querySelector('.it.on').dataset.id`), below);
    await press('ArrowUp');
    assert.equal(await js(`document.querySelector('.it.on').dataset.id`), above);

    await go('agents', 'Agents');
    await js(`document.querySelector('[data-key="codex@tester local"]').focus()`);
    const other = await Connection.open(real.home.socket);
    await other.call('hello', { api: 2, client: 'mcp', name: 'other' });
    await other.call('session.open', { agent: 'aaa@tester' });
    await other.call('watch', { bus: 'local' });
    await eventually('the new agent', () => js(`document.querySelector('[data-key="aaa@tester local"]') !== null`));
    assert.equal(await focused(), 'codex@tester local');
    assert.equal(await js(`document.querySelector('.pick.on').dataset.key`), 'codex@tester local');
    await js(`document.querySelector('[data-key="aaa@tester local"]').focus()`);
    other.close();
    await eventually('it to leave', () => js(`document.querySelector('[data-key="aaa@tester local"]') === null`));
    assert.equal(await focused(), await js(`document.querySelector('.pick.on').dataset.key`));

    await go('history', 'History');
    await js(`document.querySelector('[data-a=earlier]').click(); document.querySelector('[data-a=later]').focus()`);
    await press('Enter');
    assert.equal(await text('.day h2'), 'Today');
    await new Promise((resolve) => setTimeout(resolve, 200)); // a button that is disabled loses the focus only a moment later
    assert.equal(await js(`document.activeElement.dataset.a`), 'later');
    await press('ArrowLeft');
    assert.notEqual(await text('.day h2'), 'Today');
    await press('ArrowRight');
  });

  it('shows HTML, a script, a very long line and strange links as text, and does nothing with them', async () => {
    const nasty = '<img src=x onerror="window.pwned=1"><script>window.pwned=1</script><style>*{display:none}</style>&lt;b&gt;';
    const long = 'x'.repeat(20_000);
    const add = (header: string, body: string, refs: string[], id: string) => { real.sample.relay.add('team', `🤖 ${header}\n${body}${refs.length === 0 ? '' : `\nREFS:\n${refs.map((ref) => `- ${ref}`).join('\n')}`}\n\nSIGNED BY: <i>X</i> (codex@anna) - ${id} - ABMS V2`); };
    // One the standard allows, with one in its thread that it does not: aibus keeps that one with its problems.
    add(`TASK - shop - ${nasty}`, `${nasty}\n${long}\n[click](javascript:window.pwned=1)\n\u202Ereversed\u202C`, ['https://example.com/<script>', 'https://example.com/"onclick="window.pwned=1'], 'TK-NASTY1');
    add(`<img src=x onerror="window.pwned=1"> - ${nasty}`, `${nasty}\n${long}`, ['javascript:window.pwned=1', 'file:///etc/passwd'], 'TK-NASTY1');
    add(`ASK - shop - ${long.slice(0, 200)}`, long, [], 'AS-NASTY2');
    await real.sample.user.call('bus.sync', { bus: 'team' }, 30_000);
    await go('open', 'Open');
    await eventually('the messages', () => js(`document.querySelectorAll('[data-id*="NASTY"]').length === 2`));
    for (const width of [1240, 690]) {
      await size(width, 800);
      for (const key of (await js(`[...document.querySelectorAll('[data-id^="team/"]')].map((one) => one.dataset.id)`)) as string[]) {
        await open(key);
        assert.equal(await js(`document.querySelectorAll('#view img, #view script, #view style, #view iframe, #view [onclick], #view [onerror], #view [style]').length`), 0, key);
        assert.equal(await js(`[...document.querySelectorAll('#view a[target]')].every((a) => /^https?:$/.test(a.protocol))`), true);
        assert.equal(await js(`document.documentElement.scrollWidth <= innerWidth && document.getElementById('thread').scrollWidth <= document.getElementById('thread').clientWidth && document.querySelector('.items').scrollWidth <= document.querySelector('.items').clientWidth`), true, `${key} at ${width}`);
        if (key.includes('NASTY')) await picture(`nasty-${key.slice(-1)}-${width}`);
        if (key.endsWith('NASTY1')) {
          // Every word of it is there to read, in both messages.
          assert.equal((await text('.thread')).split(nasty).length - 1, 4);
          assert.match(await text('.thread'), /breaks the message standard[\s\S]*- javascript:window\.pwned=1 - file:\/\/\/etc\/passwd/);
          assert.deepEqual(await js(`[...document.querySelectorAll('.refs a')].map((a) => a.getAttribute('href'))`), ['https://example.com/<script>', 'https://example.com/"onclick="window.pwned=1']);
        }
        if (width === 690) await js(`document.querySelector('.back').click()`);
      }
      await go('history', 'History');
      await has('the history', 'table.history', 'NASTY1');
      assert.equal(await js(`document.documentElement.scrollWidth <= innerWidth && document.querySelector('.table-wrap').scrollWidth <= document.querySelector('.table-wrap').clientWidth`), true, `history at ${width}`);
      await go('open', 'Open');
    }
    assert.equal(await js('window.pwned === undefined'), true);
    await size(1240, 800);
  });

  it('can be used with only the keyboard', async () => {
    await go('buses', 'Buses');
    await go('open', 'Open');
    await js(`document.querySelector('.it').click()`);
    await js('document.activeElement.blur()');
    const chosen = () => js(`document.querySelector('.it.on').dataset.id`);
    const ids = (await js(`[...document.querySelectorAll('.it')].map((one) => one.dataset.id)`)) as string[];
    await press('ArrowDown');
    assert.equal(await js(`document.activeElement.dataset.id`), await chosen());
    const from = ids.indexOf(String(await chosen()));
    await press('ArrowDown');
    await press('ArrowDown');
    assert.equal(await chosen(), ids[from + 2]);
    await press('ArrowUp');
    assert.equal(await chosen(), ids[from + 1]);
    await press('Enter');
    assert.equal(await js(`document.activeElement.id`), 'thread');
    await press('ArrowDown');
    assert.equal(await chosen(), ids[from + 1], 'in the thread the arrows scroll');
    await press('Escape');
    assert.equal(await js(`document.activeElement.dataset.id`), ids[from + 1]);
    await press('b');
    assert.equal(await js(`document.getElementById('which').value`), 'empty');
    assert.match(await text('#view'), /Nothing is open/);
    for (let n = 0; n < 4; n++) await press('b');
    assert.equal(await js(`document.getElementById('which').value`), '');
    await go('history', 'History');
    await press('ArrowLeft');
    assert.notEqual(await text('.day h2'), 'Today');
    await has('an empty day', 'table.history', 'Nothing happened on this day.');
    await press('ArrowRight');
    await press('ArrowRight');
    assert.equal(await text('.day h2'), 'Today');
    await go('buses', 'Buses');
    await js('document.activeElement.blur()');
    await press('ArrowDown');
    await press('ArrowDown');
    await press('Enter');
    await eventually('the page of a bus', async () => (await text('#view h1')) === 'local');
    await press('Escape');
    await eventually('the buses', async () => (await text('#view h1')) === 'Buses');
    await js(`document.querySelector('[data-a=keys]').click()`);
    await press('b');
    assert.equal(await js(`document.getElementById('which').value`), '', 'a key does nothing behind the dialog');
    await press('Escape');
    assert.equal(await js(`document.querySelector('dialog').open`), false);
    await press('Tab');
    assert.notEqual(await js(`document.activeElement.tagName`), 'BODY');
  });

  it('has its own name in its menu, and opens the releases in the browser only when it is asked', async () => {
    const stub = `(() => { electron.shell.openExternal = (url) => { (globalThis.opened ??= []).push(url); return Promise.resolve(); }; return true; })()`;
    assert.equal(await real.app.inMain(stub), true);
    const menu = `electron.Menu.getApplicationMenu().items[0].submenu.items`;
    assert.deepEqual(JSON.parse(String(await real.app.inMain(`JSON.stringify([electron.app.name, electron.app.getVersion(), ${menu}.filter((item) => item.type !== 'separator').map((item) => item.label).slice(0, 2)])`))), ['AI Bus Local', (JSON.parse(fs.readFileSync('package.json', 'utf8')) as { version: string }).version, ['About AI Bus Local', 'Look for a New Version…']]);
    await real.app.inMain(`${menu}.find((item) => item.label === 'Look for a New Version…').click()`);
    assert.equal(await real.app.inMain(`JSON.stringify(globalThis.opened)`), '["https://github.com/theVosCache/mcp-suite-ai-bus-mcp-local/releases"]');
  });

  it('has the screens, the next bus and the days in its menu', async () => {
    const choose = (menu: string, label: string) => real.app.inMain(`(() => { const one = electron.Menu.getApplicationMenu().items.find((item) => item.label === '${menu}' || item.role === '${menu}').submenu.items.find((item) => item.label === '${label}'); one.click(); return one.accelerator ?? null; })()`);
    for (const [label, accelerator] of [['Closed', 'CmdOrCtrl+2'], ['Agents', 'CmdOrCtrl+3'], ['Buses', 'CmdOrCtrl+5'], ['Open', 'CmdOrCtrl+1'], ['History', 'CmdOrCtrl+4']] as const) {
      assert.equal(await choose('Go', label), accelerator);
      await eventually(label, async () => (await text('#view h1')) === label);
    }
    await choose('Go', 'Earlier Day');
    await eventually('yesterday', async () => (await text('.day h2')) !== 'Today');
    await choose('Go', 'Later Day');
    await eventually('today', async () => (await text('.day h2')) === 'Today');
    await choose('Go', 'Next Bus, or All');
    await eventually('one bus', async () => (await js(`document.getElementById('which').value`)) !== '');
    for (let n = 0; n < 4; n++) await choose('Go', 'Next Bus, or All');
    await eventually('all buses', async () => (await js(`document.getElementById('which').value`)) === '');
    await choose('help', 'Keyboard');
    await eventually('the keys', () => js(`document.querySelector('dialog').open`));
    await press('Escape');
  });

  it('tells a screen reader what is there', async () => {
    const names = async () => {
      const { nodes } = (await real.app.send('Accessibility.getFullAXTree')) as { nodes: { ignored: boolean; role?: { value: string }; name?: { value: string } }[] };
      return nodes.filter(({ ignored }) => !ignored).map(({ role, name }) => `${role?.value ?? ''}: ${name?.value ?? ''}`);
    };
    await go('open', 'Open');
    await open(local('pr'));
    let tree = await names();
    for (const one of [/^navigation: Main/, /^link: Open/, /^heading: Open/, /^group: Open threads/, /^button: PR changes requested .*Cache the price list/, /^button: PR open 0\/1 .*0 of 1 review places taken.*A PR that is unreviewed/, /^region: Thread/, /^heading: Cache the price list/, /^combobox: Show/]) assert.ok(tree.some((node) => one.test(node)), String(one));
    for (const width of [1240, 690]) {
      await size(width, 800);
      await go('agents', 'Agents');
      tree = await names();
      for (const one of [/^table:/, /^columnheader: Holds|^cell: .*TK-/, /^row:/, /^cell: .*codex@tester/]) assert.ok(tree.some((node) => one.test(node)), `${String(one)} at ${width}`);
    }
    await size(1240, 800);
  });

  it('stays quick on a bus with 1000 threads', async (test) => {
    for (let n = 0; n < 1000; n++) real.sample.relay.add('team', `🤖 TASK - shop - Task number ${n}\nBody ${n}\n\nSIGNED BY: X (codex@anna) - TK-B${String(n).padStart(5, '0')} - ABMS V2`);
    await go('open', 'Open');
    const begin = Date.now();
    await real.sample.user.call('bus.sync', { bus: 'team' }, 60_000);
    const synced = Date.now() - begin;
    await eventually('all of them', () => js(`document.querySelectorAll('.it').length > 1000`), 30_000);
    const shown = Date.now() - begin;
    const { nodes } = (await real.app.send('Accessibility.getFullAXTree')) as { nodes: { ignored: boolean; role?: { value: string }; name?: { value: string } }[] };
    const buttons = nodes.filter(({ ignored, role }) => !ignored && role?.value === 'button');
    assert.ok(buttons.length > 1000);
    assert.equal(buttons.filter(({ name }) => (name?.value ?? '') === '').length, 0, 'also a row outside the window has its name');
    const once = async () => {
      const start = Date.now();
      const words = `Quick ${start}`;
      await real.sample.agents.hermes.call('message.post', { type: 'FYI', project: 'infra', tldr: words });
      await eventually(words, () => js(`document.querySelector('.items').textContent.includes('${words}')`));
      return Date.now() - start;
    };
    const message = Math.max(await once(), await once(), await once());
    const inPage = (what: string) => js(`(async () => { const s = performance.now(); ${what}; document.body.offsetHeight; await new Promise((r) => requestAnimationFrame(() => setTimeout(r))); return Math.round(performance.now() - s); })()`);
    const key = Number(await inPage(`document.querySelectorAll('.it')[500].focus(); document.querySelectorAll('.it')[500].click()`));
    await js(`document.querySelectorAll('.it')[500].focus()`);
    const arrow = Number(await inPage(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }))`));
    await go('history', 'History');
    await eventually('the whole day', () => js(`document.querySelectorAll('table.history tbody tr').length > 1000`));
    const back = Number(await inPage(`location.hash = 'open'; await new Promise((r) => addEventListener('hashchange', r, { once: true }))`));
    test.diagnostic(`aibus took ${synced} ms to fetch them, on screen after ${shown} ms; a new message ${message} ms, choosing one ${key} ms, an arrow key ${arrow} ms, back from History ${back} ms`);
    assert.ok(message < 1000 && key < 200 && arrow < 200 && back < 500);
    assert.match(aibus(real.home, 'serve:status'), /runs/);
  });
});
