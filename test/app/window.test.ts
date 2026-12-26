import assert from 'node:assert/strict';
import dgram from 'node:dgram';
import fs from 'node:fs';
import http from 'node:http';
import net, { type AddressInfo } from 'node:net';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { after, before, describe, it } from 'node:test';
import electron from 'electron';
import { FakeAibus, temporaryHome } from '../support/fake-aibus.ts';
import { AppUnderTest, eventually } from '../support/page.ts';

const program = electron as unknown as string;

// Opens the real window on a fake aibus, and closes it afterwards. AIBUS_TEST_PICTURES: a folder for pictures of it.
describe('the window', () => {
  const home = temporaryHome();
  const userData = `${home.folder}-app`;
  let aibus = new FakeAibus();
  let app: AppUnderTest;
  let visits = 0;
  const outside = http.createServer((_request, answer) => { visits++; answer.setHeader('access-control-allow-origin', '*'); answer.end('x'); });
  const card = (name: string) => eventually(`the card ${name}`, async () => (await app.evaluate(`[...document.querySelectorAll('[data-state]')].filter((s) => !s.hidden).map((s) => s.dataset.state).join()`)) === name);
  /** The screens are there, and say nothing of a lost connection. */
  const shell = () => eventually('the screens', () => app.evaluate(`!document.getElementById('shell').hidden && document.querySelector('.lost') === null`));
  const picture = async (name: string) => {
    const folder = process.env['AIBUS_TEST_PICTURES'];
    if (folder !== undefined) await app.picture(path.join(folder, `${name}.png`));
  };

  before(async () => {
    await new Promise<void>((resolve) => outside.listen(0, '127.0.0.1', resolve));
    await aibus.listen(home.socket);
    app = new AppUnderTest(program, ['.', '--inspect=0'], { ...process.env, AIBUS_HOME: home.folder }, userData);
    await app.open();
  });
  after(async () => {
    await app.quit();
    await aibus.stop();
    outside.close();
    home.clean();
    fs.rmSync(userData, { recursive: true, force: true });
  });

  it('says it is connected', async () => {
    await shell();
    assert.equal(await app.evaluate(`document.querySelector('#view h1').textContent`), 'Open');
    assert.equal(await app.evaluate(`document.querySelector('.nav a[href="#buses"] .count').textContent`), '1');
    await picture('connected');
  });

  it('stays out of the way of whoever works on this Mac', { skip: process.platform === 'darwin' ? false : 'macOS only' }, async () => {
    const [window, active, dock] = JSON.parse(String(await app.inMain(`JSON.stringify([electron.BrowserWindow.getAllWindows().map((one) => one.isVisible()), electron.app.isActive(), electron.app.dock.isVisible()])`))) as unknown[];
    assert.deepEqual([window, active, dock], [[false], false, false]);
  });

  it('gives the page no Node and no Electron, only the bridge', async () => {
    const found = await app.evaluate(`['require', 'process', 'module', 'Buffer', 'global', 'ipcRenderer', 'electron'].filter((name) => name in window)`);
    assert.deepEqual(found, []);
    assert.deepEqual(await app.evaluate('Object.keys(window.aibus).sort()'), ['call', 'onEvent', 'onMenu', 'onState', 'retry', 'state']);
  });

  it('refuses a call that is not on the list, before aibus sees it', async () => {
    for (const call of [`'service.stop'`, `'message.post', { bus: 'local', type: 'TASK', to: 'claude@tester' }`, `'status', { x: 1 }`, `'constructor'`]) {
      const answer = (await app.evaluate(`window.aibus.call(${call})`)) as { ok: boolean; error: { code: string } };
      assert.equal(answer.ok, false);
      assert.equal(answer.error.code, 'not_allowed');
    }
    assert.deepEqual([...new Set(aibus.asked.map(({ method }) => method))], ['hello', 'subscribe', 'status', 'message.list']);
  });

  it('has no way to the internet, or to another file or page', async () => {
    const url = `http://127.0.0.1:${(outside.address() as AddressInfo).port}/`;
    // The policy stops a page's own request; the same from outside the policy is stopped by the app.
    assert.equal(await app.evaluate(`fetch('${url}').then(() => 'open', () => 'closed')`), 'closed');
    assert.equal(await app.evaluate(`new Promise((done) => { const i = new Image(); i.onload = () => done('open'); i.onerror = () => done('closed'); i.src = '${url}x.png'; })`), 'closed');
    assert.equal(await app.evaluate(`new Promise((done) => { const s = document.createElement('script'); s.textContent = 'window.ran = 1'; document.head.append(s); done(window.ran === undefined ? 'closed' : 'open'); })`), 'closed');
    await app.send('Page.setBypassCSP', { enabled: true });
    await app.send('Page.reload');
    await shell();
    assert.equal(await app.evaluate(`fetch('${url}').then(() => 'open', () => 'closed')`), 'closed');
    await app.send('Page.setBypassCSP', { enabled: false });
    assert.equal(await app.evaluate(`fetch('app://aibus/%2e%2e/main.js').then((r) => r.status, () => 0)`) !== 200, true);
    await app.evaluate(`location.href = '${url}'`);
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.equal(await app.evaluate('location.origin'), 'app://aibus');
    assert.equal(visits, 0);
  });

  it('sends nothing over WebRTC, which knows neither the policy nor the requests of a page', async () => {
    let packets = 0;
    const udp = dgram.createSocket('udp4', () => { packets++; });
    await new Promise<void>((resolve) => { udp.bind(0, '127.0.0.1', () => { resolve(); }); });
    const tcp = net.createServer((socket) => { packets++; socket.destroy(); });
    await new Promise<void>((resolve) => { tcp.listen(0, '127.0.0.1', () => { resolve(); }); });
    const servers = JSON.stringify([
      { urls: `stun:127.0.0.1:${udp.address().port}` },
      { urls: `turn:127.0.0.1:${udp.address().port}?transport=udp`, username: 'x', credential: 'x' },
      { urls: `turn:127.0.0.1:${(tcp.address() as AddressInfo).port}?transport=tcp`, username: 'x', credential: 'x' },
    ]);
    await app.evaluate(`(async () => {
      if (!('RTCPeerConnection' in window)) return;
      const one = new RTCPeerConnection({ iceServers: ${servers} });
      one.createDataChannel('x');
      await one.setLocalDescription(await one.createOffer());
      await new Promise((resolve) => setTimeout(resolve, 1500));
      one.close();
    })()`);
    udp.close();
    tcp.close();
    assert.equal(packets, 0);
  });

  it('follows an event, loses aibus and comes back', async () => {
    await shell();
    aibus.asked.length = 0;
    aibus.send({ event: 'bus.changed', data: {} });
    await eventually('the change is loaded', () => aibus.asked.some(({ method }) => method === 'message.list'));
    await aibus.stop();
    await eventually('the line that aibus stopped', () => app.evaluate(`document.querySelector('.lost')?.textContent.includes('aibus stopped')`));
    aibus = new FakeAibus();
    await aibus.listen(home.socket);
    await shell();
    assert.deepEqual([...new Set(aibus.asked.map(({ method }) => method))], ['hello', 'subscribe', 'status', 'message.list']);
  });

  it('shows the start screen again when aibus came back too old', async () => {
    await aibus.stop();
    aibus = new FakeAibus();
    aibus.version = '0.4.0';
    await aibus.listen(home.socket);
    await eventually('the start screen', () => app.evaluate(`!document.getElementById('start-screen').hidden`));
    await card('old');
    await picture('old');
  });

  it('fits the smallest window', async () => {
    await app.send('Emulation.setDeviceMetricsOverride', { width: 680, height: 480, deviceScaleFactor: 1, mobile: false });
    assert.equal(await app.evaluate(`[...document.querySelectorAll('[data-state]')].every((shown, _i, all) => { all.forEach((s) => { s.hidden = s !== shown; }); return document.documentElement.scrollWidth <= innerWidth; })`), true);
  });
});

describe('a development build', () => {
  it('does not run without a home of its own', () => {
    // The message is a dialog, which would wait for a click: AIBUS_TEST_QUIET prints it instead.
    // A HOME of its own too: if the guard were broken, this must still not find the user's buses.
    const elsewhere = temporaryHome();
    const { status, stderr } = spawnSync(program, ['.'], { env: { ...process.env, HOME: elsewhere.folder, AIBUS_HOME: '', AIBUS_TEST_QUIET: '1' }, encoding: 'utf8', timeout: 15_000 });
    elsewhere.clean();
    assert.equal(status, 1);
    assert.match(stderr, /development build/);
  });
});
