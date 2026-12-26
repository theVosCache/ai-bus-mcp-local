import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Json } from '../../core/bridge.ts';
import { readConnectLine, settingsFor } from '../../core/connect-line.ts';
import { readDrivers, readItem, readRemote, readStatus } from '../../core/model.ts';
import { changedSettings, may, outcome, synced } from '../../core/outcome.ts';

const line = (value: unknown) => `aibus-remote:relay:${Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)).toString('base64url')}`;

describe('a connect line', () => {
  // The cases of ConnectLineTest in aibus.
  it('is read back, also when a terminal wrapped it, and with letters of any language', () => {
    const settings = { url: 'https://relay.example.com', token: 'abc/+?', bus: 'team', ca_file: '/Gebrüder/ca.pem' };
    const wrapped = (line(settings).match(/.{1,20}/g) ?? []).join('\n  ');
    assert.deepEqual(readConnectLine(`  ${wrapped}\n`), { driver: 'relay', settings });
    assert.deepEqual(readConnectLine(line({ url: ' x ', bus: '' })).settings, { url: 'x' });
  });

  it('is refused when it is none, without repeating it', () => {
    for (const [text, problem] of [['relay:abc', /not a connect line/], ['aibus-remote:relay', /not complete/], ['aibus-remote:relay:ab=c', /not complete/], [line('nope'), /not complete/], [line(['a']), /not complete/], [line({ url: 1 }), /not complete/], [line({}), /no settings/], [line({ url: 'https://relay.example.com', token: 'secret-value' }).slice(0, -9), /not complete/]] as const) {
      assert.throws(() => readConnectLine(text), (error: Error) => problem.test(error.message) && !error.message.includes('secret') && !(text.length > 30 && error.message.includes(text.slice(20, 30))));
    }
  });

  it('is checked against the driver', () => {
    const read = readConnectLine(line({ url: 'https://relay.example.com' }));
    assert.deepEqual(settingsFor(read, 'relay', ['url', 'token']), { url: 'https://relay.example.com' });
    assert.throws(() => settingsFor(read, 'slack', ['url']), /for a relay remote, not slack/);
    assert.throws(() => settingsFor(read, 'relay', ['token']), /does not know: url/);
  });
});

describe('outcome', () => {
  const ok = (result: Json) => outcome({ ok: true, result }, 'Reply posted');
  const no = (code: string, message = 'Nothing was posted: X.', problems: string[] = []) => outcome({ ok: false, error: { code, message, problems } }, 'Reply posted');

  it('says what the remote made of it', () => {
    assert.deepEqual(ok({}), { kind: 'done', text: 'Reply posted' });
    assert.deepEqual(ok({ remote: { state: 'sent', seq: 3 } }), { kind: 'done', text: 'Reply posted' });
    assert.equal(ok({ remote: { state: 'queued', note: 'x' } }).kind, 'warning');
    assert.deepEqual(ok({ remote: { state: 'refused', problems: ['Already closed.'] } }), { kind: 'failed', text: 'The remote refused it, so it does not count. Already closed.' });
    assert.deepEqual(ok({ warnings: ['Careful.'] }), { kind: 'warning', text: 'Reply posted. Careful.' });
  });

  it('gives a refusal in the words of aibus, and does not claim to know what a timeout did', () => {
    assert.deepEqual(no('not_standard', 'Nothing was posted: X.', ['X.', 'Y.']), { kind: 'failed', text: 'Nothing was posted: X. Y.' });
    assert.match(no('timeout').text, /may still have been done/);
    assert.match(no('lost').text, /may still have been done/);
    assert.match(no('not_connected').text, /nothing you typed is lost/);
  });
});

describe('synced', () => {
  it('names every bus that is not in sync', () => {
    const remotes = [{ bus: 'team', error: null }, { bus: 'old', error: 'No answer' }, { bus: 'new', error: 'Waits for its credentials: run aibus bus:remote new.' }];
    assert.deepEqual(synced({ remotes }), { kind: 'warning', text: 'old is not in sync: No answer. new is not in sync: it waits for your token.' });
    assert.deepEqual(synced({ remotes }, 'team'), { kind: 'done', text: 'Synced team' });
    assert.equal(synced({ remotes }, 'old').kind, 'failed');
    assert.deepEqual([synced({ remotes: remotes.slice(0, 1) }).text, synced({ remotes: [] }).text], ['Synced', 'Up to date: all buses are on this computer']);
  });
});

describe('may', () => {
  const status = readStatus({ person: 'tester', buses: [{ name: 'local', standard: 2 }, { name: 'old', standard: 1 }] });
  const can = (more: Json) => { const { reply, close, merge, reason } = may(readItem({ bus: 'local', type: 'TASK', state: 'open', poster: 'claude@tester', ...more }), status); return [reply && 'reply', close && 'close', merge && 'merge', reason && 'reason'].filter(Boolean).join(' '); };

  it('follows the message standard', () => {
    assert.equal(can({}), 'reply close');
    assert.equal(can({ poster: 'claude@anna' }), 'reply');
    assert.equal(can({ poster: 'claude@nottester' }), 'reply');
    assert.equal(can({ type: 'PR' }), 'close merge');
    assert.equal(can({ type: 'PR', poster: 'claude@anna' }), '');
    assert.equal(can({ type: 'CHECK IN REQUEST', poster: 'user@tester' }), '');
    assert.equal(can({ type: 'ASK' }), 'reply close reason');
    assert.equal(can({ type: 'ASK', state: 'answered' }), 'reply close');
    assert.equal(can({ type: 'ASK', bus: 'old' }), 'reply close');
    assert.equal(can({ state: 'cancelled' }), 'reply');
    assert.equal(can({ type: 'PR', state: 'merged' }), '');
  });
});

describe('the settings of a remote', () => {
  const answer = { drivers: [{ name: 'relay', description: 'A relay.', settings: [{ key: 'url', label: 'URL', required: true, secret: false }, { key: 'token', label: 'Token', required: true, secret: true }, { key: 'ca_file', label: 'CA file', required: false, secret: false }] }] };
  const [driver] = readDrivers(answer);
  assert.ok(driver);

  it('sends all of a new one, and says what is missing', () => {
    assert.deepEqual(changedSettings(driver, null, { url: ' https://x ', token: 't', ca_file: '' }), { url: 'https://x', token: 't' });
    assert.throws(() => changedSettings(driver, null, { url: 'https://x' }), /Token is needed/);
  });

  it('sends only what changed, keeps a secret that is left empty, and removes what was emptied', () => {
    const before = { url: 'https://x', ca_file: '~/ca.pem' };
    assert.deepEqual(changedSettings(driver, before, { ...before, token: '' }), {});
    assert.deepEqual(changedSettings(driver, before, { ...before, token: 'new' }), { token: 'new' });
    assert.deepEqual(changedSettings(driver, before, { url: 'https://y', token: 'new', ca_file: '' }), { url: 'https://y', token: 'new', ca_file: '' });
    assert.throws(() => changedSettings(driver, before, { url: 'https://y', ca_file: '' }), /Token is needed again/);
    assert.throws(() => changedSettings(driver, before, { url: '' }), /URL is needed/);
    // The remote could not be asked, so what it has now is not known: empty means the same as now.
    assert.deepEqual(changedSettings(driver, {}, { url: '', token: 'new' }), { token: 'new' });
  });

  it('knows a bus that waits for its token, and leaves out the note for the agent', () => {
    const remote = readRemote({ waiting: true, warnings: ['Ask your user to run: x'], settings: { url: 'https://x' } }, 'relay', answer);
    assert.deepEqual([remote.waiting, remote.warnings], [true, []]);
  });
});
