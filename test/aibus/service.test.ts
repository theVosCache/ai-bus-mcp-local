import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import type { AibusEvent } from '../../core/bridge.ts';
import { Connection } from '../../core/connection.ts';
import { Link } from '../../core/link.ts';
import { aibus, aibusLater, environment, program } from '../support/aibus.ts';
import { temporaryHome, until } from '../support/fake-aibus.ts';

// With the aibus that is installed, in a home of its own. Its .env keeps aibus from reading the one in ~/.ai-bus.
describe('a real aibus', { skip: program === null ? 'there is no aibus' : false }, () => {
  let home: ReturnType<typeof temporaryHome>;
  const links: Link[] = [];

  const setUp = (done: boolean) => { fs.writeFileSync(path.join(home.folder, '.env'), `AIBUS_PERSON=tester\nAIBUS_SETUP_EXECUTED=${String(done)}\n`); };
  const link = (): Link => {
    const made = new Link({ home, env: environment(home), grace: 200, ...(program === null ? {} : { program }) });
    links.push(made);
    return made;
  };
  const connected = (one: Link, times = 1) => until('it is connected', () => one.state.at === 'connected' && one.state.times === times, 15_000);
  const pid = async (one: Link) => Number((await one.call('status'))['pid']);
  /** The processes that have this home's lock file open: every aibus service that runs for it. */
  const services = () => spawnSync('lsof', ['-t', path.join(home.folder, 'aibus.lock')], { encoding: 'utf8' }).stdout.split('\n').filter(Boolean).map(Number);

  beforeEach(() => {
    home = temporaryHome();
  });
  afterEach(async () => {
    await Promise.all(links.splice(0).map((one) => one.stop()));
    aibus(home, 'serve:stop');
    home.clean();
  });

  it('is started, follows a post as an event, and stays when the app is gone', async () => {
    const one = link();
    const events: AibusEvent[] = [];
    one.onEvent = (event) => events.push(event);
    one.start();
    await connected(one);
    assert.equal(fs.realpathSync(String((await one.call('status'))['home'])), fs.realpathSync(home.folder));
    await one.call('message.post', { type: 'FYI', project: 'test', tldr: 'Hello from the test' });
    await until('the event is here', () => events.some(({ event }) => event === 'message.posted'));
    const service = await pid(one);
    await one.stop();
    const again = await Connection.open(home.socket);
    assert.equal(((await again.call('hello', { api: 2, client: 'gui', name: 'test' }))['service'] as { pid: number }).pid, service);
    again.close();
  });

  it('runs once when the app and an AI session start it at the same moment', async () => {
    const one = link();
    const two = link();
    one.start();
    two.start();
    await Promise.all([connected(one), connected(two), aibusLater(home, 'bus:list'), aibusLater(home, 'item:list')]);
    assert.equal(await pid(one), await pid(two));
    await until('one service is left', () => services().length === 1);
    assert.deepEqual(services(), [await pid(one)]);
  });

  it('comes back after it was killed, with its old socket still there', async () => {
    const one = link();
    one.start();
    await connected(one);
    const before = await pid(one);
    process.kill(before, 'SIGKILL');
    await connected(one, 2);
    assert.notEqual(await pid(one), before);
  });

  it('is not set up yet', async () => {
    setUp(false);
    const one = link();
    one.start();
    await until('there is a problem', () => one.state.at === 'problem', 15_000);
    assert.deepEqual(one.state, { at: 'problem', reason: 'setup' });
    setUp(true);
    one.retry();
    await connected(one);
  });
});
