import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import electron from 'electron';
import { readConnectLine } from '../../core/connect-line.ts';
import { Connection } from '../../core/connection.ts';
import { aibus, environment, program } from '../support/aibus.ts';
import { temporaryHome, until } from '../support/fake-aibus.ts';
import { AppUnderTest, eventually } from '../support/page.ts';

// With a real relay on this computer, and somebody else on it with an aibus of their own. AIBUS_TEST_RELAY: the folder with the connect lines
// that `docker/local-relay.sh start 0.6.0 --people=tester,anna --standard=2` of the relay makes.
const lines = process.env['AIBUS_TEST_RELAY'] ?? '';

describe('the actions with a real relay', { skip: program === null || !fs.existsSync(path.join(lines, 'tester.line')) ? 'this needs aibus and AIBUS_TEST_RELAY' : false }, () => {
  const [mine, hers] = [temporaryHome(), temporaryHome()];
  const line = (person: string) => fs.readFileSync(path.join(lines, `${person}.line`), 'utf8').trim();
  let app: AppUnderTest;
  let anna: Connection;
  let codex: Connection;
  let claude: Connection;
  let token: string;
  const js = (expression: string) => app.evaluate(expression);
  const text = async (selector: string) => String(await js(`document.querySelector(${JSON.stringify(selector)})?.textContent ?? ''`));
  const see = (words: string, selector = '#view') => eventually(`${words} in ${selector}`, async () => (await text(selector)).includes(words), 15_000);
  const click = (selector: string) => js(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const type = async (selector: string, words: string) => { await js(`document.querySelector(${JSON.stringify(selector)}).focus()`); await app.send('Input.insertText', { text: words }); };
  const go = async (hash: string) => { await js(`location.hash = '${hash}'`); await new Promise((resolve) => setTimeout(resolve, 200)); };
  const serve = async (home: typeof mine) => { spawn(program ?? '', ['serve:start'], { env: environment(home), detached: true, stdio: 'ignore' }).unref(); await until('aibus runs', () => fs.existsSync(home.socket), 10_000); };
  const connect = async (home: typeof mine, client: string, agent?: string) => { const one = await Connection.open(home.socket); await one.call('hello', { api: 2, client, name: 'test' }); if (agent !== undefined) await one.call('session.open', { agent }); return one; };
  /** What Anna sees of a thread, after her aibus asked the relay. */
  const hersOf = async (id: string) => { await anna.call('bus.sync', { bus: 'team' }, 30_000); return (await anna.call('message.get', { bus: 'team', id })) as { state: string; thread: { writer: string; type: string; text: string }[] }; };

  before(async () => {
    fs.writeFileSync(path.join(hers.folder, '.env'), 'AIBUS_PERSON=anna\nAIBUS_SETUP_EXECUTED=true\n');
    await Promise.all([serve(mine), serve(hers)]);
    anna = await connect(hers, 'gui');
    const { driver, settings } = readConnectLine(line('anna'));
    await anna.call('bus.add', { name: 'team', remote: driver, settings }, 30_000);
    codex = await connect(hers, 'mcp', 'codex@anna');
    claude = await connect(mine, 'mcp', 'claude@tester');
    token = readConnectLine(line('tester')).settings['token'] ?? '';
    app = new AppUnderTest(electron as unknown as string, ['.'], environment(mine), `${mine.folder}-app`);
    await app.open();
    await app.send('Emulation.setFocusEmulationEnabled', { enabled: true });
    await eventually('the screens', () => js(`!document.getElementById('shell').hidden`));
  });
  after(async () => {
    await app.quit();
    for (const one of [anna, codex, claude]) one.close();
    for (const home of [mine, hers]) {
      aibus(home, 'serve:stop');
      home.clean();
      fs.rmSync(`${home.folder}-app`, { recursive: true, force: true });
    }
  });

  it('puts a bus on the relay with a connect line', async () => {
    await go('buses');
    await click('[data-a=add-bus]');
    await type('#bus-name', 'team');
    await click('#ask input[value=remote]');
    await click('#ask .primary');
    await eventually('the form', () => js(`document.activeElement.id === 'remote-line'`));
    await type('#remote-line', line('tester'));
    await see('Filled in: URL, Token');
    await click('#remote .primary');
    await see('The remote knows you as', '#toast');
    await see('claude@tester');
    // Known after the first sync.
    await see('Version 2');
  });

  it('shows what somebody else posts, and sends a reply and a merge to them', async () => {
    const { id } = (await codex.call('message.post', { bus: 'team', type: 'TASK', project: 'shop', tldr: 'From Anna', body: 'Please look.' }, 30_000)) as { id: string };
    await go('open');
    await click('[data-a=sync]');
    await eventually('her task', () => js(`document.querySelector('[data-id="team/${id}"]') !== null`), 20_000);
    await click(`[data-id="team/${id}"]`);
    await see('Only codex@anna or its user closes this.');
    await click('#view [data-a=reply]');
    await type('#reply-line', 'Seen, thank you');
    await click('#reply .primary');
    await see('Reply posted', '#toast');
    assert.equal(await js(`document.getElementById('notice').hidden`), true);
    const last = (await hersOf(id)).thread.at(-1);
    assert.equal(last?.writer, 'user@tester');
    assert.match(last.text, /Seen, thank you/);

    const pr = ((await claude.call('message.post', { bus: 'team', type: 'PR', project: 'shop', tldr: 'Merge me', body: 'x', refs: ['https://example.com/1'] }, 30_000)) as { id: string }).id;
    await eventually('the PR', () => js(`document.querySelector('[data-id="team/${pr}"]') !== null`));
    await click(`[data-id="team/${pr}"]`);
    await eventually('its thread', async () => (await text('.tid')) === pr);
    await click('#view [data-a=merge]');
    await click('#ask .primary');
    await see('Marked as merged', '#toast');
    assert.equal((await hersOf(pr)).state, 'merged');
  });

  it('shows an agent of somebody else that watches, and asks it to check in', async () => {
    const row = '[data-key="codex@anna team"]';
    const synced = async () => { await anna.call('bus.sync', { bus: 'team' }, 30_000); await click('[data-a=sync]'); };
    await codex.call('watch', { bus: 'team' }, 30_000);
    await go('agents');
    await synced();
    await see('on another computer', row);
    await see('its last message', row);
    await click(`${row} [data-a=check-in]`);
    await see('Asked codex@anna to check in on team', '#toast');
    await see('Asked to check in', row);
    // Her aibus answers for it.
    await synced();
    await see('Ask to check in', row);
    await codex.call('unwatch', { bus: 'team' }, 30_000);
    await synced();
    await eventually('it to leave', () => js(`document.querySelector('${row}') === null`), 15_000);
  });

  it('keeps the settings when the relay refuses a token, and makes the bus local', async () => {
    await go('bus/team');
    await click('[data-a=edit]');
    await eventually('the form', () => js(`document.querySelector('#remote-token') !== null`));
    await type('#remote-token', 'not-a-token-of-this-relay');
    await click('#remote .primary');
    await see('does not accept the token', '#remote');
    await click('[data-a=unedit]');
    await click('[data-a=check]');
    await see('The remote accepts the token.', '#toast');
    await click('[data-a=make-local]');
    await click('#ask .btn:not(.ghost)');
    await see('It already has messages, so it stays here.');
  });

  it('kept the token out of its files and its page', async () => {
    assert.ok(token.length > 20);
    assert.equal(spawnSync('grep', ['-rlaF', token, `${mine.folder}-app`], { encoding: 'utf8' }).stdout, '');
    assert.ok(!app.output.includes(token));
    assert.equal(await js(`document.documentElement.outerHTML.includes(${JSON.stringify(token)})`), false);
  });
});
