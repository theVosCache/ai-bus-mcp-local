import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, it } from 'node:test';
import { Link } from '../../core/link.ts';
import { Store } from '../../core/store.ts';
import { clock } from '../../core/times.ts';
import { aibus, environment, program } from '../support/aibus.ts';
import { temporaryHome, until } from '../support/fake-aibus.ts';

// The same days as in aibus's own tests (HistoryOfDayTest, AibusScreenTest): stored in UTC, shown in the zone of the service.
describe('the history of a real aibus in Tokyo', { skip: program === null ? 'there is no aibus' : false }, () => {
  it('has whole days in its zone, and the times too', async () => {
    const home = temporaryHome();
    fs.appendFileSync(path.join(home.folder, '.env'), 'AIBUS_TIMEZONE=Asia/Tokyo\n');
    const link = new Link({ home, env: environment(home), ...(program === null ? {} : { program }) });
    try {
      link.start();
      await until('it is connected', () => link.state.at === 'connected', 15_000);
      const database = new DatabaseSync(path.join(home.folder, 'aibus.sqlite'));
      const insert = database.prepare(`insert into events (bus, type, writer, text, created_at) values ('local', 'FYI', 'claude@tester', ?, ?)`);
      insert.run('Early on the 25th', '2026-12-24 15:30:00');
      insert.run('Last second of the 24th', '2026-12-24 14:59:59');
      database.exec('begin');
      for (let n = 0; n < 1200; n++) insert.run('Busy', '2026-12-26 01:00:00');
      database.exec('commit');
      database.close();

      let now = Date.parse('2026-12-26T03:00:00Z');
      const store = new Store((method, params) => link.call(method, params), { now: () => now });
      store.connected();
      const day = async (back: number) => {
        store.show({ thread: null, history: { bus: null, back }, remote: null });
        await until(`day ${back}`, () => store.data.history?.key.endsWith(`2026-12-${26 - back}`) === true);
        return store.data.history?.events ?? [];
      };
      await until('the status', () => store.data.status !== null);
      assert.equal(store.data.status?.timezone, 'Asia/Tokyo');
      assert.equal(store.data.status.person, 'tester');
      assert.equal((await day(0)).filter(({ text }) => text === 'Busy').length, 1200);
      const [only, ...others] = await day(1);
      assert.equal(only?.text, 'Early on the 25th');
      assert.equal(others.length, 0);
      assert.equal(clock(Date.parse(only.createdAt), 'Asia/Tokyo'), '00:30');
      assert.deepEqual((await day(2)).map(({ text }) => text), ['Last second of the 24th']);

      // Midnight in Tokyo: the day that was yesterday is the day before.
      now = Date.parse('2026-12-26T15:00:01Z');
      store.tick();
      await until('the new day', () => store.data.history?.day === '2026-12-25');
      store.disconnected();
    } finally {
      await link.stop();
      aibus(home, 'serve:stop');
      home.clean();
    }
  });
});
