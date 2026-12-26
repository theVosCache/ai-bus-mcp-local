import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import type { AibusEvent, LinkState } from '../../core/bridge.ts';
import { isOlder, Link, type LinkOptions } from '../../core/link.ts';
import { findPrograms } from '../../core/programs.ts';
import { FakeAibus, temporaryHome, until } from '../support/fake-aibus.ts';

describe('isOlder', () => {
  it('compares numbers, not text, and takes a development version as its own version', () => {
    assert.equal(isOlder('0.5.0+2026.12.19.3', '0.6.0'), true);
    assert.equal(isOlder('0.10.0', '0.6.0'), false);
    assert.equal(isOlder('0.6.0-dev+2026.12.26.1', '0.6.0'), false);
    assert.equal(isOlder('', '0.6.0'), true);
  });
});

describe('Link', () => {
  let home: ReturnType<typeof temporaryHome>;
  let aibus: FakeAibus;
  let link: Link;
  let states: LinkState[];
  let starts: number;
  /** What a started aibus does: listen, or end with a code and a text. */
  let onStart: () => { code: number | null; said: string };
  const programs = { aibus: '/x/aibus', php: '/x/php', searchPath: '/x' };

  const make = (options: Partial<LinkOptions> = {}): Link => {
    link = new Link({
      home, env: {}, grace: 50, startTimeout: 400, retryEvery: 20,
      find: () => Promise.resolve(programs),
      start: () => {
        starts++;
        const { code, said } = onStart();
        return { code: () => code, said: () => said, forget: () => undefined };
      },
      ...options,
    });
    link.onState = (state) => states.push(state);
    return link;
  };
  const at = (what: LinkState['at']) => until(`the link is ${what}`, () => link.state.at === what);

  beforeEach(() => {
    home = temporaryHome();
    aibus = new FakeAibus();
    states = [];
    starts = 0;
    onStart = () => {
      void aibus.listen(home.socket);
      return { code: null, said: '' };
    };
  });
  afterEach(async () => {
    await link.stop();
    await aibus.stop();
    home.clean();
  });

  it('says hello as gui, subscribes, and starts nothing when aibus runs', async () => {
    await aibus.listen(home.socket);
    make().start();
    await at('connected');
    assert.deepEqual(aibus.asked.map(({ method }) => method), ['hello', 'subscribe']);
    assert.deepEqual(aibus.asked[0]?.params, { api: 2, client: 'gui', name: 'aibus local' });
    assert.equal(starts, 0);
  });

  it('starts aibus when it does not run', async () => {
    make().start();
    await at('connected');
    assert.equal(starts, 1);
    assert.deepEqual(states, [{ at: 'looking', step: 'programs' }, { at: 'looking', step: 'starting' }, { at: 'connected', version: '0.6.0', times: 1 }]);
  });

  it('passes events on', async () => {
    const events: AibusEvent[] = [];
    make().onEvent = (event) => events.push(event);
    link.start();
    await at('connected');
    aibus.send({ event: 'bus.changed', data: {} });
    await until('the event is here', () => events.length === 1);
  });

  it('connects again to an aibus that restarts by itself, without starting one', async () => {
    await aibus.listen(home.socket);
    make({ grace: 2000 }).start();
    await at('connected');
    await aibus.stop();
    await at('lost');
    await assert.rejects(link.call('status'), { code: 'not_connected' });
    aibus = new FakeAibus();
    aibus.version = '0.6.1';
    await aibus.listen(home.socket);
    await at('connected');
    assert.deepEqual(link.state, { at: 'connected', version: '0.6.1', times: 2 });
    assert.equal(starts, 0);
  });

  it('starts a lost aibus that does not come back', async () => {
    await aibus.listen(home.socket);
    make().start();
    await at('connected');
    await aibus.stop();
    aibus = new FakeAibus();
    await until('it is connected again', () => link.state.at === 'connected' && link.state.times === 2);
    assert.equal(starts, 1);
  });

  it('waits for the other one when aibus is started twice at once', async () => {
    onStart = () => {
      setTimeout(() => void aibus.listen(home.socket), 150);
      return { code: 1, said: 'The aibus service already runs for /tmp/x.' };
    };
    make().start();
    await at('connected');
    assert.equal(starts, 1);
  });

  it('says why it cannot connect', async () => {
    const reason = async (options: Partial<LinkOptions>, end = { code: 1, said: '' }) => {
      onStart = () => end;
      make(options).start();
      await at('problem');
      await link.stop();
      return link.state;
    };
    assert.deepEqual(await reason({ find: () => Promise.resolve({ ...programs, aibus: null }) }), { at: 'problem', reason: 'missing' });
    assert.deepEqual(await reason({ find: () => Promise.resolve({ ...programs, php: null }) }), { at: 'problem', reason: 'php' });
    assert.deepEqual(await reason({}, { code: 1, said: 'aibus is not set up yet. Run `aibus setup` first.' }), { at: 'problem', reason: 'setup' });
    assert.deepEqual(await reason({}, { code: 1, said: 'No room on the disk.' }), { at: 'problem', reason: 'failed', said: 'No room on the disk.' });
    assert.equal(starts, 2);
  });

  it('refuses an aibus with an older API, a newer API, or a version that is too old', async () => {
    const reason = async (change: () => void) => {
      change();
      make({ minVersion: '0.6.0' }).start();
      await at('problem');
      await link.stop();
      return link.state;
    };
    await aibus.listen(home.socket);
    assert.deepEqual(await reason(() => { aibus.api = 1; }), { at: 'problem', reason: 'old', needs: '0.6.0' });
    assert.deepEqual(await reason(() => { aibus.api = 3; }), { at: 'problem', reason: 'newer' });
    assert.deepEqual(await reason(() => { aibus.api = 2; aibus.version = '0.5.0'; }), { at: 'problem', reason: 'old', has: '0.5.0', needs: '0.6.0' });
    assert.equal(starts, 0);
  });

  it('leaves an aibus that has to be updated alone when the user stops it, until they ask', async () => {
    for (const [api, version] of [[2, '0.4.0'], [3, '9.0.0']] as const) {
      starts = 0;
      aibus.api = api;
      aibus.version = version;
      await aibus.listen(home.socket);
      make({ retryEvery: 10, grace: 0 }).start();
      await at('problem');
      const problem = link.state;
      await aibus.stop();
      await new Promise((resolve) => setTimeout(resolve, 400)); // some 40 rounds
      assert.equal(starts, 0);
      assert.deepEqual(link.state, problem);
      aibus = new FakeAibus();
      link.retry();
      await at('connected');
      assert.equal(starts, 1);
      await link.stop();
      await aibus.stop();
      aibus = new FakeAibus();
    }
  });

  it('finds an updated aibus that somebody else started', async () => {
    aibus.version = '0.4.0';
    await aibus.listen(home.socket);
    make().start();
    await at('problem');
    await aibus.stop();
    aibus = new FakeAibus();
    await aibus.listen(home.socket);
    await at('connected');
    assert.equal(starts, 0);
  });

  it('keeps looking after a problem, without leaving it on screen for a moment', async () => {
    onStart = () => ({ code: 1, said: 'Broken.' });
    make().start();
    await at('problem');
    await aibus.listen(home.socket);
    await at('connected');
    assert.deepEqual(states.slice(-2).map((state) => state.at), ['problem', 'connected']);
  });

  it('looks again at once when the user asks', async () => {
    onStart = () => ({ code: 1, said: 'Broken.' });
    make({ retryEvery: 60_000 }).start();
    await at('problem');
    onStart = () => {
      void aibus.listen(home.socket);
      return { code: null, said: '' };
    };
    link.retry();
    await at('connected');
  });

  it('gives an aibus that hangs up at once more and more rest', async () => {
    let hellos = 0;
    aibus.answers.set('hello', () => { hellos++; return { result: { api: 2, version: '0.6.0' } }; });
    aibus.answers.set('subscribe', () => { setImmediate(() => { for (const socket of aibus.sockets) socket.destroy(); }); return { result: {} }; });
    await aibus.listen(home.socket);
    make({ retryEvery: 2000 }).start();
    await new Promise((resolve) => setTimeout(resolve, 1000));
    assert.ok(hellos >= 2 && hellos < 8, `${hellos} connections in a second`);
  });

  const stopsAtOnce = async () => {
    const begin = Date.now();
    await link.stop();
    assert.ok(Date.now() - begin < 500, `${Date.now() - begin} ms`);
  };

  it('stops at once while aibus starts', async () => {
    onStart = () => ({ code: null, said: '' });
    make({ startTimeout: 60_000 }).start();
    await until('aibus was started', () => starts === 1);
    await stopsAtOnce();
  });

  it('stops at once while aibus does not answer hello or subscribe', async () => {
    await aibus.listen(home.socket);
    for (const method of ['hello', 'subscribe']) {
      aibus.answers.clear();
      aibus.answers.set(method, () => null);
      aibus.asked.length = 0;
      make().start();
      await until(`aibus was asked to ${method}`, () => aibus.asked.some((one) => one.method === method));
      await stopsAtOnce();
    }
    assert.equal(starts, 0);
  });

  it('stops at once while the login shell thinks', async () => {
    const shell = path.join(home.folder, 'shell');
    fs.writeFileSync(shell, '#!/bin/sh\nsleep 20\n', { mode: 0o755 });
    make({ env: { SHELL: shell, PATH: '/usr/bin:/bin' }, find: findPrograms }).start();
    await until('the shell is asked', () => link.state.at === 'looking' && link.state.step === 'programs');
    await stopsAtOnce();
    assert.equal(starts, 0);
  });
});
