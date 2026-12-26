import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { checkCall } from '../../core/calls.ts';
import { findHome, isOwnAibus } from '../../core/home.ts';
import { findPrograms, shellPath } from '../../core/programs.ts';
import { startAibus } from '../../core/starter.ts';
import { temporaryHome, until } from '../support/fake-aibus.ts';

let home: ReturnType<typeof temporaryHome>;
beforeEach(() => { home = temporaryHome(); });
afterEach(() => { home.clean(); });

const script = (name: string, body: string): string => {
  const file = path.join(home.folder, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  return file;
};

describe('findPrograms', () => {
  it('reads only the line with its own mark from the login shell', async () => {
    const bin = path.join(home.folder, 'my bin');
    script('my bin/aibus', '');
    script('my bin/php', '');
    // Runs what it is asked with another PATH, between noise and terminal codes.
    const shell = script('shell', `printf '\\033]0;title\\007Welcome! PATH</wrong>PATH\\n'; PATH='${bin}:/usr/bin' /bin/sh -c "$2"; echo bye`);
    assert.deepEqual(await findPrograms({ SHELL: shell, PATH: '/nowhere' }), { aibus: path.join(bin, 'aibus'), php: path.join(bin, 'php'), searchPath: `${bin}:/usr/bin` });
  });

  it('does not wait longer than the time limit, and then uses its own path', async () => {
    const shell = script('shell', `sleep 20 & echo $! > '${home.folder}/sleeper'; wait`);
    const begin = Date.now();
    assert.equal(await shellPath({ SHELL: shell, PATH: '/usr/bin:/bin' }, 1000), null);
    assert.ok(Date.now() - begin < 3000);
    const running = () => spawnSync('ps', ['-p', fs.readFileSync(path.join(home.folder, 'sleeper'), 'utf8').trim()]).status === 0;
    await until('what the shell started is gone too', () => !running());
    script('aibus', '');
    const found = await findPrograms({ SHELL: '/nowhere/shell', PATH: home.folder }, undefined, 200);
    assert.deepEqual([found.aibus, found.php], [path.join(home.folder, 'aibus'), null]);
  });

  it('stops the shell when the app quits', async () => {
    const shell = script('shell', 'sleep 20');
    const quit = new AbortController();
    const begin = Date.now();
    const asked = shellPath({ SHELL: shell, PATH: '/usr/bin:/bin' }, 10_000, quit.signal);
    setTimeout(() => { quit.abort(); }, 100);
    assert.equal(await asked, null);
    assert.ok(Date.now() - begin < 2000);
  });

  it('skips folders, files that cannot run and paths that are not whole', async () => {
    fs.mkdirSync(path.join(home.folder, 'a', 'aibus'), { recursive: true });
    fs.mkdirSync(path.join(home.folder, 'b'));
    fs.writeFileSync(path.join(home.folder, 'b', 'aibus'), '', { mode: 0o644 });
    const found = await findPrograms({ SHELL: '/nowhere/shell', PATH: `.:${home.folder}/a:${home.folder}/b` }, undefined, 200);
    assert.equal(found.aibus, null);
  });

  it('works with the real login shell of this computer', async () => {
    assert.match((await shellPath({ ...process.env }, 5000)) ?? '', /\/usr\/bin/);
  });
});

describe('findHome', () => {
  it('takes ~/.ai-bus, or AIBUS_HOME', () => {
    assert.deepEqual(findHome({}, false, ['/Users/x']), { folder: '/Users/x/.ai-bus', socket: '/Users/x/.ai-bus/aibus.sock', custom: false });
    assert.equal(findHome({ AIBUS_HOME: '~/other' }, false, ['/Users/x']).folder, '/Users/x/other');
  });

  const refused = (AIBUS_HOME: string | undefined, homes: string[], why: RegExp) => { assert.throws(() => findHome({ AIBUS_HOME }, true, homes), why, String(AIBUS_HOME)); };

  it('keeps a development build away from the user\'s own aibus', () => {
    const own = path.join(home.folder, '.ai-bus');
    const paths = [own, `${own}/`, `${own}/deeper/still`, own.replace('.ai-bus', '.AI-bus'), '~/.ai-bus', `${home.folder}/x/../.ai-bus`, `/System/Volumes/Data${fs.realpathSync(home.folder)}/.ai-bus`];
    // First while it does not exist, then when it does.
    for (const path_ of paths.filter((one) => fs.existsSync(path.dirname(one)) || !one.startsWith('/System'))) refused(path_, [home.folder], /your own aibus/);
    fs.mkdirSync(own);
    fs.writeFileSync(path.join(own, '.env'), '');
    fs.symlinkSync(own, path.join(home.folder, 'link'));
    fs.symlinkSync(home.folder, path.join(home.folder, 'around'));
    for (const path_ of [...paths, path.join(home.folder, 'link'), path.join(home.folder, 'link', 'new'), path.join(home.folder, 'around', '.ai-bus')].filter((one) => fs.existsSync(path.dirname(one)) || !one.startsWith('/System'))) {
      refused(path_, [home.folder], /your own aibus/);
      refused(path_, ['/nowhere', home.folder], /your own aibus/);
    }
    refused(undefined, [home.folder], /needs AIBUS_HOME/);
    refused('', [home.folder], /needs AIBUS_HOME/);
  });

  it('knows it when ~/.ai-bus is a link to a folder elsewhere, by another path to that folder', { skip: process.platform !== 'darwin' }, () => {
    const elsewhere = temporaryHome();
    try {
      fs.symlinkSync(elsewhere.folder, path.join(home.folder, '.ai-bus'));
      refused(elsewhere.folder, [home.folder], /your own aibus/);
      refused(`/System/Volumes/Data${fs.realpathSync(elsewhere.folder)}`, [home.folder], /your own aibus/);
    } finally {
      elsewhere.clean();
    }
  });

  it('looks at the home folder of the account too, whatever HOME says', () => {
    const before = process.env['HOME'];
    process.env['HOME'] = home.folder;
    try {
      assert.equal(isOwnAibus(path.join(os.userInfo().homedir, '.ai-bus')), true);
      assert.equal(isOwnAibus(path.join(home.folder, '.ai-bus')), true);
    } finally {
      process.env['HOME'] = before;
    }
  });

  it('wants settings of its own in a test home, because aibus takes the user\'s otherwise', () => {
    const test = path.join(home.folder, 'test');
    refused(test, [home.folder], /no \.env/);
    fs.mkdirSync(test);
    fs.writeFileSync(path.join(test, '.env'), '');
    assert.equal(findHome({ AIBUS_HOME: test }, true, [home.folder]).custom, true);
  });
});

describe('npm start and npm run stop', () => {
  it('do nothing to the user\'s own aibus', () => {
    // A HOME and an aibus of the test's own: the aibus only writes down that it was called.
    const own = path.join(home.folder, '.ai-bus');
    fs.mkdirSync(own);
    script('bin/aibus', `echo "$@" >> '${home.folder}/called'`);
    for (const command of [[], ['stop']]) {
      const { status, stderr } = spawnSync(process.execPath, ['scripts/start.ts', ...command], { env: { ...process.env, HOME: home.folder, AIBUS_HOME: own, PATH: `${home.folder}/bin:/usr/bin:/bin`, AIBUS_TEST_QUIET: '1' }, encoding: 'utf8', timeout: 10_000 });
      assert.equal(status, 1);
      assert.match(stderr, /your own aibus/);
    }
    assert.deepEqual(fs.readdirSync(own), []);
    assert.equal(fs.existsSync(path.join(home.folder, 'called')), false);
  });
});

describe('startAibus', () => {
  it('starts it in a process group of its own, with its home and the search path it was found on', async () => {
    const file = path.join(home.folder, 'seen');
    const program = script('aibus', `echo "$@ $AIBUS_HOME $PATH $$ $(ps -o pgid= -p $$)" > '${file}.new'; mv '${file}.new' '${file}'; echo said; exit 3`);
    const started = startAibus(program, { aibus: program, php: null, searchPath: '/found:/usr/bin:/bin' }, home, { PATH: '/usr/bin:/bin' });
    await until('it ran', () => fs.existsSync(file) && started.code() !== null);
    const [command, folder, searchPath, pid, group] = fs.readFileSync(file, 'utf8').trim().split(/\s+/);
    assert.deepEqual([command, folder, searchPath], ['serve:start', home.folder, '/found:/usr/bin:/bin']);
    assert.equal(group, pid);
    assert.deepEqual([started.code(), started.said()], [3, 'said']);
    started.forget();
  });
});

describe('checkCall', () => {
  it('lets only the calls on the list through, with only their own params', () => {
    assert.deepEqual(checkCall('status', {}), { method: 'status', params: {}, timeout: 15_000 });
    assert.deepEqual(checkCall('bus.add', { name: 'team', remote: 'relay', settings: { url: 'x' } }), { method: 'bus.add', params: { name: 'team', remote: 'relay', settings: { url: 'x' } }, timeout: 30_000 });
    for (const [method, params] of [
      ['service.stop', {}], ['session.open', { agent: 'claude@tester' }], ['watch', { bus: 'local' }], ['constructor', {}], ['__proto__', {}], [7, {}], ['status', { x: 1 }], ['status', null], ['status', []],
      ['message.list', {}], ['message.list', { bus: 1 }], ['history', { limit: -1 }], ['bus.remove', {}], ['bus.remove', { name: '' }], ['prune', {}], ['prune', { days: 0, dry_run: false }], ['bus.remote.set', { bus: 'team', settings: { url: 'https://x' } }], ['bus.remote.set', { bus: 'team', settings: { url: 'https://x', token: '' } }],
      ['bus.remote.set', { bus: 'team', settings: { token: 1 } }], ['bus.remote.set', { bus: 'team', settings: ['x'] }], ['bus.remote.set', { bus: 'team', constructor: 'x', settings: {} }],
    ] as const) {
      assert.throws(() => checkCall(method, params), { code: 'not_allowed' }, JSON.stringify([method, params]));
    }
  });

  it('lets a page post a remark or ask for a check in, and nothing that hands out work', () => {
    const to = { bus: 'local', id: 'TK-A1B2C3', tldr: 'Hello' };
    assert.equal(checkCall('message.reply', { ...to, type: 'FYI' }).method, 'message.reply');
    assert.equal(checkCall('message.post', { bus: 'local', type: 'CHECK IN REQUEST', to: 'claude@tester' }).method, 'message.post');
    for (const type of ['CLAIM', 'DONE', 'ANSWER', 'MERGED', undefined]) assert.throws(() => checkCall('message.reply', { ...to, ...(type === undefined ? {} : { type }) }), { code: 'not_allowed' });
    for (const type of ['TASK', 'ASK', 'PR', 'FYI']) assert.throws(() => checkCall('message.post', { bus: 'local', type, to: 'claude@tester' }), { code: 'not_allowed' });
    assert.throws(() => checkCall('message.post', { bus: 'local', type: 'CHECK IN REQUEST', to: 'claude@tester', body: 'Do this' }), { code: 'not_allowed' });
  });

  it('never says a value: it can be a token', () => {
    assert.throws(() => checkCall('bus.remote.set', { bus: 'team', settings: { token: ['secret-value'] } }), (error: Error) => !error.message.includes('secret-value'));
    assert.throws(() => checkCall('bus.add', { name: 'x', token: 'secret-value' }), (error: Error) => error.message.includes('token') && !error.message.includes('secret-value'));
  });
});
