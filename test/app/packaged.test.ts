import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { aibus, program } from '../support/aibus.ts';
import { temporaryHome } from '../support/fake-aibus.ts';
import { AppUnderTest, eventually } from '../support/page.ts';

// AIBUS_TEST_BUNDLE: another one, such as the release. That one has its own folder for settings, so it is told to use the one of the test.
const given = process.env['AIBUS_TEST_BUNDLE'];
const bundle = path.resolve(given ?? 'dist/dev.noindex/mac-arm64/AI Bus Local.app');
const { version } = JSON.parse(fs.readFileSync('package.json', 'utf8')) as { version: string };
const text = (command: string, args: string[]) => spawnSync(command, args, { encoding: 'utf8' }).stdout;

// The packaged app, opened through macOS as the Finder does it, with the installed aibus in a home of its own.
describe('the packaged app', { skip: process.platform === 'darwin' && fs.existsSync(bundle) ? false : 'run npm run pack first, on a Mac' }, () => {
  const home = temporaryHome();
  const userData = `${home.folder}-app`;
  let app: AppUnderTest;
  let begin: number;

  const processes = () => text('ps', ['-axo', 'pid=,ppid=,rss=,command=']).split('\n').filter((line) => line.includes(userData) || line.trim().endsWith('/AI Bus Local --remote-debugging-port=0')).map((line) => {
    const [pid, parent, rss] = line.trim().split(/\s+/).map(Number);
    return { pid: pid ?? 0, parent: parent ?? 0, rss: rss ?? 0 };
  });
  const running = () => aibus(home, 'serve:status');

  before(async () => {
    begin = Date.now();
    // In the background and hidden (-g -j): it does not take the focus. `open -W` waits for the app. An almost empty environment: nothing of this terminal may help the app.
    app = new AppUnderTest('/usr/bin/open', ['-W', '-n', '-g', '-j', '--env', 'AIBUS_TEST_QUIET=1', '--env', `AIBUS_HOME=${home.folder}`, ...(program === null ? [] : ['--env', `AIBUS_PROGRAM=${program}`]), bundle, '--args', ...(given === undefined ? [] : [`--user-data-dir=${userData}`])], { HOME: process.env['HOME'], PATH: '/usr/bin:/bin' }, userData);
    await app.open();
  });
  after(async () => {
    await app.quit();
    aibus(home, 'serve:stop');
    home.clean();
    fs.rmSync(userData, { recursive: true, force: true });
  });

  it('finds aibus, starts it and connects', async (test) => {
    await eventually('the connection', () => app.evaluate(`!document.getElementById('shell').hidden`));
    assert.equal(text('plutil', ['-extract', 'CFBundleShortVersionString', 'raw', path.join(bundle, 'Contents/Info.plist')]).trim(), version);
    test.diagnostic(`connected after ${Date.now() - begin} ms, with aibus and the shell to wait for`);
    const main = processes().find(({ parent }) => parent === 1);
    assert.ok(main, 'the app is a child of launchd, as from the Finder');
    assert.match(running(), /runs \(pid \d+/);
  });

  it('is as small as agreed', async (test) => {
    await new Promise((resolve) => setTimeout(resolve, 5000));
    const all = processes();
    const megabytes = Number(text('du', ['-sm', bundle]).split('\t')[0]);
    // What macOS's Activity Monitor calls memory, one process at a time.
    const memory = all.map(({ pid }) => {
      const [, size, unit] = /phys_footprint: ([\d.]+) (KB|MB|GB)/.exec(text('footprint', ['-p', String(pid)])) ?? [];
      return Number(size) * (unit === 'KB' ? 1 / 1024 : unit === 'GB' ? 1024 : 1);
    });
    test.diagnostic(`${megabytes} MB on disk; ${all.length} processes, ${Math.round(all.reduce((sum, { rss }) => sum + rss, 0) / 1024)} MB resident with what they share counted each time; ${memory.map(Math.round).join(' + ')} = ${Math.round(memory.reduce((sum, size) => sum + size, 0))} MB of their own`);
    assert.ok(megabytes <= 260, `${megabytes} MB`);
  });

  it('leaves aibus running when it quits, and nothing of itself', async () => {
    const pid = /pid (\d+)/.exec(running())?.[1];
    await app.quit();
    assert.equal(/pid (\d+)/.exec(running())?.[1], pid);
    assert.deepEqual(processes(), []);
  });
});
