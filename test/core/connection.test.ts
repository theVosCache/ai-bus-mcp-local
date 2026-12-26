import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import type { AibusEvent } from '../../core/bridge.ts';
import { Connection } from '../../core/connection.ts';
import { LineReader } from '../../core/lines.ts';
import { FakeAibus, temporaryHome, until } from '../support/fake-aibus.ts';

describe('LineReader', () => {
  it('joins a line that comes in pieces, also inside one character', () => {
    const reader = new LineReader();
    const bytes = Buffer.from('{"a":"🤖 é"}\n{"b":2}\n{"c"');
    const lines = [...bytes].flatMap((byte) => reader.push(Buffer.from([byte])));
    assert.deepEqual(lines, ['{"a":"🤖 é"}', '{"b":2}']);
    assert.deepEqual(reader.push(Buffer.from(':3}\n\n')), ['{"c":3}']);
  });

  it('refuses a line that never ends', () => {
    const reader = new LineReader(10);
    reader.push(Buffer.from('12345'));
    assert.throws(() => reader.push(Buffer.from('678901')), /too long/);
  });
});

describe('Connection', () => {
  let home: ReturnType<typeof temporaryHome>;
  let aibus: FakeAibus;
  let connection: Connection;

  beforeEach(async () => {
    home = temporaryHome();
    aibus = new FakeAibus();
    await aibus.listen(home.socket);
    connection = await Connection.open(home.socket);
  });
  afterEach(async () => {
    connection.close();
    await aibus.stop();
    home.clean();
  });

  it('gives each request its own answer, whatever the order', async () => {
    aibus.answers.set('slow', () => null);
    const slow = connection.call('slow');
    const status = await connection.call('status');
    assert.equal(status['version'], '0.6.0');
    aibus.send({ id: 1, result: { late: true } });
    assert.deepEqual(await slow, { late: true });
  });

  it('passes an error answer on, with its code and problems', async () => {
    aibus.answers.set('message.post', () => ({ error: { code: 'not_standard', message: 'Nothing was posted.', problems: ['No TLDR.'] } }));
    await assert.rejects(connection.call('message.post'), { code: 'not_standard', message: 'Nothing was posted.', problems: ['No TLDR.'] });
  });

  it('gives up after the timeout and ignores the answer that comes later', async () => {
    aibus.answers.set('slow', () => null);
    await assert.rejects(connection.call('slow', {}, 30), { code: 'timeout' });
    aibus.send({ id: 1, result: {} });
    assert.equal((await connection.call('status'))['version'], '0.6.0');
  });

  it('refuses what still waits when the connection is lost, and every call after it', async () => {
    aibus.answers.set('slow', () => null);
    let closed = 0;
    connection.onClose = () => closed++;
    const slow = connection.call('slow');
    await until('aibus has the request', () => aibus.asked.length === 1);
    for (const socket of aibus.sockets) socket.destroy();
    await assert.rejects(slow, { code: 'not_connected' });
    await assert.rejects(connection.call('status'), { code: 'not_connected' });
    assert.equal(closed, 1);
  });

  it('passes events on and skips a line that is not JSON', async () => {
    const events: AibusEvent[] = [];
    connection.onEvent = (event) => events.push(event);
    await connection.call('status');
    for (const socket of aibus.sockets) socket.write('not json\n[1]\n');
    aibus.send({ event: 'message.posted', data: { id: 'TK-A1B2C3' } });
    await until('the event is here', () => events.length === 1);
    assert.deepEqual(events, [{ event: 'message.posted', data: { id: 'TK-A1B2C3' } }]);
  });

  it('gets the history of one day from the fake aibus, as agreed for 0.6.0', async () => {
    aibus.events = [{ event: 3, created_at: '2026-12-26T09:00:00Z' }, { event: 2, created_at: '2026-12-25T09:00:00Z' }, { event: 1, created_at: '2026-12-25T08:00:00Z' }];
    const ids = async (params: Record<string, unknown>) => ((await connection.call('history', params))['events'] as { event: number }[]).map(({ event }) => event);
    assert.deepEqual(await ids({ day: '2026-12-25' }), [2, 1]);
    assert.deepEqual(await ids({ day: '2026-12-25', limit: 1 }), [2]);
    assert.deepEqual(await ids({ limit: 2 }), [3, 2]);
    await assert.rejects(ids({ day: 'yesterday' }), { code: 'invalid' });
  });
});
