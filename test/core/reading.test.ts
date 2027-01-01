import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import type { Json } from '../../core/bridge.ts';
import { AibusError } from '../../core/errors.ts';
import { agentRows, closedItems, isAsked, openItems, type Items } from '../../core/lists.ts';
import { firstLine, shown } from '../../core/message.ts';
import { readItem, readRemote, readStatus, type Status } from '../../core/model.ts';
import { Store } from '../../core/store.ts';
import { age, clock, dayBack, dayName, dayOf, when } from '../../core/times.ts';

const item = (id: string, more: Json = {}): Json => ({ bus: 'local', id, type: 'TASK', state: 'open', project: 'shop', tldr: id, poster: 'claude@tester', addressed_to: null, holder: null, created_at: '2026-12-26T10:00:00+00:00', updated_at: '2026-12-26T10:00:00+00:00', last_event: 1, ...more });

/** A message as aibus gives it: the type and the addressee are read from the text. */
const says = (text: string, project: string | null) => shown({ text, type: /^🤖 ([A-Z ]+?)(?= - |\n|$)/.exec(text)?.[1] ?? '', addressedTo: /^[^\n]*\nADDRESSED TO: (\S+@\S+)\n/.exec(text)?.[1] ?? null }, project);

describe('shown', () => {
  it('takes away what the page shows itself, in version 2', () => {
    const text = '🤖 PR - shop - Cache the products\nADDRESSED TO: codex@tester\nREVIEWERS: 1\nLook at this:\n- the cache\n- the test\n\nThanks.\nREFS:\n- https://example.com/1\n- SHOP-12 - Cache - https://example.com/i/12\n- TK-A1B2C3\n\nSIGNED BY: Tester\'s Claude (claude@tester) - PR-A1B2C3 - ABMS V2';
    assert.deepEqual(says(text, 'shop'), {
      tldr: 'Cache the products',
      body: 'Look at this:\n- the cache\n- the test\n\nThanks.',
      refs: [{ text: 'https://example.com/1', link: 'https://example.com/1' }, { text: 'SHOP-12 - Cache - https://example.com/i/12', link: 'https://example.com/i/12' }, { text: 'TK-A1B2C3', link: null }],
    });
  });

  it('takes away the same in version 1, and in a message without a project', () => {
    assert.deepEqual(says('🤖 CLAIM - shop - Mine\n\nSIGNED BY: Tester\'s Codex (codex@tester) - TK-A1B2C3', 'shop'), { tldr: 'Mine', body: '', refs: [] });
    assert.deepEqual(says('🤖 FYI - Staging is down - again\r\nUntil 14:00.\r\n\r\nSIGNED BY: X (x@y) - FY-A1B2C3 - ABMS V2', null), { tldr: 'Staging is down - again', body: 'Until 14:00.', refs: [] });
    assert.deepEqual(says('🤖 CHECK IN REQUEST\nADDRESSED TO: codex@tester\n\nSIGNED BY: X (x@y) - CK-A1B2C3 - ABMS V2', null), { tldr: '', body: '', refs: [] });
  });

  it('keeps a list at the end of the body, and a text that is not a message of the standard', () => {
    assert.equal(says('🤖 FYI - shop - Two things\n- one\n- two\n\nSIGNED BY: X (x@y) - FY-A1B2C3 - ABMS V2', 'shop').body, '- one\n- two');
    assert.deepEqual(says('Hello,\nREFS:\n- https://example.com', null), { tldr: '', body: 'Hello,\nREFS:\n- https://example.com', refs: [] });
  });

  it('leaves out only the lines that are part of the message, not a body that starts like them', () => {
    const signed = (version: string) => `\n\nSIGNED BY: X (x@y) - TK-A1B2C3${version}`;
    assert.equal(says(`🤖 TASK - shop - Merge it\nREVIEWERS: Anna and Bob must agree first.\nThen merge.${signed('')}`, 'shop').body, 'REVIEWERS: Anna and Bob must agree first.\nThen merge.');
    assert.equal(says(`🤖 TASK - shop - Merge it\nREVIEWERS: 2\nThen merge.${signed(' - ABMS V2')}`, 'shop').body, 'REVIEWERS: 2\nThen merge.');
    assert.equal(says(`🤖 PR - shop - Merge it\nREVIEWERS: 2\nThen merge.${signed('')}`, 'shop').body, 'REVIEWERS: 2\nThen merge.', 'version 1 has no such line');
    assert.equal(says(`🤖 PR - shop - Merge it\nREVIEWERS: 2\nREVIEWERS: Anna, please.${signed(' - ABMS V2')}`, 'shop').body, 'REVIEWERS: Anna, please.');
    assert.equal(says(`🤖 TASK - shop - Ask them\nADDRESSED TO: whom it may concern\nHello.${signed(' - ABMS V2')}`, 'shop').body, 'ADDRESSED TO: whom it may concern\nHello.');
  });

  it('makes a link only of http and https', () => {
    const refs = (ref: string) => says(`🤖 FYI - shop - X\nREFS:\n- ${ref}\n\nABMS V2`, 'shop').refs[0]?.link;
    assert.equal(refs('javascript:alert(1)'), null);
    assert.equal(refs('file:///etc/passwd'), null);
    assert.equal(refs('javascript:alert(1)//https://example.com'), 'https://example.com');
    assert.equal(refs('https://'), null);
  });

  it('gives line 1 without its type for the history', () => {
    assert.equal(firstLine('🤖 TASK - shop - Add a check\nBody'), 'shop - Add a check');
    assert.equal(firstLine('🤖 CHECK IN REQUEST\nADDRESSED TO: x@y'), '');
    assert.equal(firstLine('Just a person\nwriting'), 'Just a person');
  });
});

describe('times', () => {
  const at = (time: string) => Date.parse(time);

  it('counts days in the zone of aibus, also when the clock changes', () => {
    assert.equal(dayOf(at('2026-12-25T23:30:00Z'), 'Europe/Amsterdam'), '2026-12-26');
    assert.equal(dayOf(at('2026-12-25T20:00:00Z'), 'America/New_York'), '2026-12-25');
    assert.equal(dayBack(at('2026-10-25T23:30:00Z'), 1, 'Europe/Amsterdam'), '2026-10-25');
    assert.equal(dayBack(at('2026-10-25T22:30:00Z'), 1, 'Europe/Amsterdam'), '2026-10-24');
    assert.equal(dayBack(at('2026-03-29T22:30:00Z'), 1, 'Europe/Amsterdam'), '2026-03-29');
    assert.equal(dayBack(at('2026-03-01T12:00:00Z'), 1, 'UTC'), '2026-02-28');
  });

  it('names a day, and a time as short as it can', () => {
    const now = at('2026-12-26T15:00:00Z');
    assert.equal(dayName('2026-12-25', now, 'UTC'), 'Friday 25 December');
    assert.equal(dayName('2025-12-25', now, 'UTC'), 'Thursday 25 December 2025');
    assert.equal(when('2026-12-26T09:05:00+00:00', now, 'Asia/Tokyo'), 'Sat 18:05'); // it is the 27th there
    assert.equal(when('2026-12-26T09:05:00+00:00', now, 'UTC'), '09:05');
    assert.equal(when('2026-12-21T09:05:00+00:00', now, 'UTC'), 'Mon 09:05');
    assert.equal(when('2026-11-16T09:05:00+00:00', now, 'UTC'), '16 Nov 09:05');
    assert.equal(when('2025-11-16T09:05:00+00:00', now, 'UTC'), '16 Nov 2025 09:05');
    assert.equal(when('nonsense', now, 'UTC'), '');
    assert.equal(when('2026-12-26T09:05:00+00:00', now, 'Not/AZone').length, 5);
  });

  it('has nothing to say of a time that is none', () => {
    assert.deepEqual([clock(Date.parse(''), 'UTC'), clock(Date.parse('x'), null), when('', 0, 'UTC'), age(null, 0)], ['', '', '', '']);
  });

  it('says how old something is', () => {
    const now = at('2026-12-26T15:00:00Z');
    assert.deepEqual(['2026-12-26T14:59:30Z', '2026-12-26T14:01:00Z', '2026-12-26T14:00:00Z', '2026-12-25T15:00:01Z', '2026-12-25T15:00:00Z', '2026-12-01T00:00:00Z'].map((time) => age(time, now)), ['just now', '59 min', '1 h', '23 h', '1 day', '25 days']);
  });
});

describe('the lists', () => {
  const status = (more: Json = {}): Status => readStatus({ buses: [{ name: 'local', default: true, standard: 2 }, { name: 'team', standard: 1 }], watchers: [], sessions: [], person: 'tester', timezone: 'UTC', ...more });
  const items = (...all: Json[]): Items => Map.groupBy(all.map(readItem), ({ bus }) => bus);

  it('puts claimed first, then open, then answered, and the last changed first', () => {
    const all = items(
      item('AS-1', { type: 'ASK', state: 'answered', updated_at: '2026-12-26T14:00:00+00:00' }), item('TK-1', { updated_at: '2026-12-26T11:00:00+00:00' }), item('TK-2', { updated_at: '2026-12-26T12:00:00+00:00' }),
      item('TK-3', { state: 'claimed', holder: 'codex@tester' }), item('TK-4', { bus: 'team', updated_at: '2026-12-26T11:30:00+00:00' }), item('TK-5', { bus: 'gone' }),
    );
    assert.deepEqual(openItems(all, status(), null).map(({ id }) => id), ['TK-3', 'TK-2', 'TK-4', 'TK-1', 'AS-1']);
    assert.deepEqual(openItems(all, status(), 'team').map(({ id }) => id), ['TK-4']);
  });

  it('has what is finished under Closed, also an answered CHECK IN REQUEST, but not an answered ASK', () => {
    const all = items(...['done', 'cancelled', 'closed', 'merged'].map((state, n) => item(`TK-${n}`, { state, updated_at: `2026-12-26T1${n}:00:00+00:00` })), item('CK-1', { type: 'CHECK IN REQUEST', state: 'answered', updated_at: '2026-12-26T12:30:00+00:00' }), item('CK-2', { type: 'CHECK IN REQUEST' }), item('AS-1', { type: 'ASK', state: 'answered' }));
    assert.deepEqual(closedItems(all, status(), null).map(({ id }) => id), ['TK-3', 'CK-1', 'TK-2', 'TK-1', 'TK-0']);
    assert.deepEqual(openItems(all, status(), null).map(({ id }) => id), ['CK-2', 'AS-1']);
  });

  it('reads a time from the database of aibus as UTC', () => {
    const seen = (last_seen_at: string) => status({ watchers: [{ agent: 'a@b', bus: 'local', last_seen_at }] }).watchers[0]?.lastSeenAt;
    assert.equal(seen('2026-12-26 14:00:00'), '2026-12-26T14:00:00Z');
    assert.equal(seen('2026-12-26T14:00:00+01:00'), '2026-12-26T14:00:00+01:00');
  });

  it('works out who holds what, and what waits for whom', () => {
    const all = items(
      item('TK-1', { state: 'claimed', holder: 'codex@tester', addressed_to: 'codex@tester' }), item('PR-1', { bus: 'team', type: 'PR', reviewers: 2, places: ['codex@tester', 'claude@anna'] }),
      item('AS-1', { type: 'ASK', addressed_to: 'codex@tester' }), item('CK-1', { type: 'CHECK IN REQUEST', addressed_to: 'codex@tester' }), item('TK-9', { state: 'done', holder: 'codex@tester' }),
    );
    const watched = status({
      watchers: [{ agent: 'codex@tester', bus: 'local', last_seen_at: '2026-12-26T14:00:00Z' }, { agent: 'claude@anna', bus: 'team', last_seen_at: null, seen: null, elsewhere: true }],
      sessions: [{ id: 's-1', agent: 'codex@tester', watching: ['local'] }, { id: 's-2', agent: 'codex@tester', watching: ['local'] }, { id: 's-3', agent: 'codex@tester', watching: ['other'] }],
    });
    assert.deepEqual(agentRows(all, watched, null), [
      { agent: 'codex@tester', bus: 'local', elsewhere: false, session: 's-2', lastSeenAt: '2026-12-26T14:00:00Z', holds: ['TK-1', 'team/PR-1'], waits: ['AS-1'], isAsked: true },
      { agent: 'claude@anna', bus: 'team', elsewhere: true, session: null, lastSeenAt: null, holds: ['PR-1'], waits: [], isAsked: false },
    ]);
    assert.deepEqual(agentRows(all, watched, 'team').map(({ agent }) => agent), ['claude@anna']);
  });

  it('takes an agent of an aibus that does not say where it is as one from here', () => {
    const elsewhere = (more: Json) => status({ watchers: [{ agent: 'a@b', bus: 'team', ...more }] }).watchers[0]?.elsewhere;
    assert.deepEqual([elsewhere({}), elsewhere({ elsewhere: false }), elsewhere({ elsewhere: 'yes' }), elsewhere({ elsewhere: true })], [false, false, false, true]);
  });

  it('forgets a CHECK IN REQUEST from before the agent joined', () => {
    const request = (more: Json = {}) => items(item('CK-1', { bus: 'team', type: 'CHECK IN REQUEST', addressed_to: 'claude@anna', created_at: '2026-12-26T14:00:00+00:00', ...more }));
    const asked = (all: Items, joined_at: string | null) => status({ watchers: [{ agent: 'claude@anna', bus: 'team', joined_at, elsewhere: true }] }).watchers.map((watcher) => isAsked(all, watcher))[0];
    assert.equal(asked(request(), '2026-12-26 13:59:00'), true);
    assert.equal(asked(request(), '2026-12-26 14:00:00'), true, 'in the same second it counts, as for aibus');
    assert.equal(asked(request(), '2026-12-26 14:00:01'), false);
    assert.equal(asked(request(), null), true);
    assert.equal(asked(request({ state: 'answered' }), null), false);
    const answered = (created_at: string): Items => {
      const both = [request().get('team') ?? [], request({ id: 'CK-2', state: 'answered', created_at, updated_at: '2026-12-26T14:30:00+00:00' }).get('team') ?? []].flat();
      return new Map([['team', both]]);
    };
    assert.equal(asked(answered('2026-12-26T14:05:00+00:00'), null), false, 'it answered a later one');
    assert.equal(asked(answered('2026-12-26T13:55:00+00:00'), null), true, 'it answered an earlier one, and that came in late');
    assert.equal(asked(request({ addressed_to: 'codex@anna' }), null), false);
    assert.equal(asked(request({ bus: 'local' }), null), false);
  });

  it('reads how far the review of a PR is, and has none from an aibus that does not say it', () => {
    const review = (value?: unknown) => readItem(item('PR-1', { type: 'PR', ...(value === undefined ? {} : { review: value as Json }) })).review;
    assert.deepEqual(review({ status: 'in_review', approved: 0, label: 'in review, 0/1 approved' }), { status: 'in_review', label: 'in review, 0/1 approved' });
    assert.deepEqual([review(), review(null), review('open'), review({}), review({ status: 'open', label: '' }), review({ status: 'open', label: 3 })], [null, null, null, null, null, null]);
    assert.deepEqual(review({ label: 'on hold' }), { status: '', label: 'on hold' });
  });

  it('reads the settings of a remote with their names, and survives an answer that makes no sense', () => {
    const drivers = { drivers: [{ name: 'relay', settings: [{ key: 'url', label: 'URL' }, { key: 'token', label: 'Token' }, { key: 'ca_file', label: 'CA file' }] }] };
    assert.deepEqual(readRemote({ settings: { token: '…3uFo', url: 'https://relay.example.com', odd: 'x' }, name: 'Tester', handle: 'tester', warnings: ['Careful.'] }, 'relay', drivers), { settings: [{ key: 'url', label: 'URL', value: 'https://relay.example.com' }, { key: 'token', label: 'Token', value: '…3uFo' }, { key: 'odd', label: 'odd', value: 'x' }], name: 'Tester', handle: 'tester', warnings: ['Careful.'], waiting: false });
    assert.deepEqual(readStatus({ buses: 'x', watchers: [null, 3], sessions: {} }).watchers.length, 2);
    assert.equal(readItem({ places: 'x', tldr: { a: 1 } }).tldr, '');
  });
});

describe('Store', () => {
  let asked: string[];
  let buses: Json[];
  let items: Map<string, Json[]>;
  let threads: Map<string, Json[]>;
  let history: Json[];
  let watchers: Json[];
  let sessions: Json[];
  let store: Store;
  let changes: number;
  let now: number;
  let fail: ((method: string, params: Json) => Error | null) | null;

  const settled = async (): Promise<void> => {
    for (let quiet = 0; quiet < 4; quiet++) await new Promise((resolve) => setTimeout(resolve, 3));
  };
  const post = (event: string, data: Json = {}) => { store.event({ event, data }); };

  beforeEach(async () => {
    asked = [];
    changes = 0;
    fail = null;
    now = Date.parse('2026-12-26T15:00:00Z');
    buses = [{ name: 'local', default: true, standard: 2 }, { name: 'team', remote: 'relay', standard: 1, sync: { synced_at: null, pending: 0, error: null } }];
    items = new Map([['local', [item('TK-1')]], ['team', [item('TK-2', { bus: 'team' })]]]);
    threads = new Map([['TK-1', [{ event: 1, id: 'TK-1', bus: 'local', text: 'x' }]]]);
    history = [];
    watchers = [];
    sessions = [];
    store = new Store(async (method, params) => {
      asked.push([method, ...Object.values(params)].join(' '));
      await Promise.resolve();
      const error = fail?.(method, params);
      if (error) throw error;
      switch (method) {
        case 'status': return { buses, watchers, sessions, person: 'tester', timezone: 'UTC' };
        case 'message.list': return { items: items.get(String(params['bus'])) ?? [] };
        case 'message.get': {
          const found = items.get(String(params['bus']))?.find(({ id }) => id === params['id']);
          if (found === undefined) throw new AibusError('not_found', 'There is no such message.');
          return { ...found, thread: threads.get(String(params['id'])) ?? [] };
        }
        case 'history': return { events: history };
        case 'remote.drivers': return { drivers: [] };
        default: return { settings: {}, name: 'Tester', handle: 'tester', warnings: [] };
      }
    }, { now: () => now, settle: 2, retryAfter: 10 });
    store.onChange = () => changes++;
    store.connected();
    await settled();
  });

  it('loads the buses and their items once, and the thread and history only when they are shown', async () => {
    assert.deepEqual(asked, ['status', 'message.list local true', 'message.list team true']);
    assert.equal(changes, 1);
    asked = [];
    store.show({ thread: { bus: 'local', id: 'TK-1' }, history: null, remote: null });
    await settled();
    assert.deepEqual(asked, ['message.get local TK-1']);
    assert.equal(store.data.thread?.messages.length, 1);
    asked = [];
    store.show({ thread: null, history: { bus: null, back: 1 }, remote: null });
    await settled();
    assert.deepEqual(asked, ['history 2026-12-25']);
    assert.equal(store.data.history?.day, '2026-12-25');
  });

  it('loads only the item an event is about', async () => {
    store.show({ thread: { bus: 'local', id: 'TK-1' }, history: null, remote: null });
    await settled();
    asked = [];
    items.set('local', [item('TK-3', { last_event: 5 }), item('TK-1')]);
    post('message.posted', { bus: 'local', id: 'TK-3', event: 5 });
    await settled();
    assert.deepEqual(asked, ['status', 'message.get local TK-3']);
    assert.deepEqual(store.data.items.get('local')?.map(({ id }) => id), ['TK-3', 'TK-1']);
    assert.equal(store.data.thread?.id, 'TK-1');
    asked = [];
    threads.set('TK-1', [{ event: 1 }, { event: 6 }]);
    post('message.posted', { bus: 'local', id: 'TK-1', event: 6 });
    await settled();
    assert.deepEqual(asked, ['status', 'message.get local TK-1']);
    assert.equal(store.data.thread.messages.length, 2);
    asked = [];
    post('watch.started', { bus: 'local', agent: 'codex@tester' });
    await settled();
    assert.deepEqual(asked, ['status']);
  });

  it('takes many events together', async () => {
    asked = [];
    changes = 0;
    items.set('local', Array.from({ length: 200 }, (_, n) => item(`TK-${n}`, { last_event: n })));
    for (let n = 0; n < 200; n++) post('message.posted', { bus: 'local', id: `TK-${n}`, event: n });
    await settled();
    assert.deepEqual(asked, ['status', 'message.list local true']);
    assert.equal(changes, 1);
    assert.equal(store.data.items.get('local')?.length, 200);
  });

  it('keeps the history on screen up to date, and only that of the bus shown', async () => {
    store.show({ thread: null, history: { bus: 'team', back: 0 }, remote: null });
    await settled();
    asked = [];
    post('message.posted', { bus: 'local', id: 'TK-1' });
    await settled();
    assert.deepEqual(asked, ['status', 'message.get local TK-1']);
    asked = [];
    post('message.posted', { bus: 'team', id: null });
    await settled();
    assert.deepEqual(asked, ['status', 'history team 2026-12-26']);
    asked = [];
    now += 9.5 * 3_600_000; // past midnight
    store.tick();
    await settled();
    assert.deepEqual(asked, ['history team 2026-12-27']);
  });

  it('looks every minute who still watches without a session here: aibus does not say when one is gone', async () => {
    const after = async (seconds: number) => { asked = []; now += seconds * 1000; store.tick(); await settled(); return asked; };
    assert.deepEqual(await after(3600), [], 'nobody watches, nothing to look for');
    watchers = [{ agent: 'codex@tester', bus: 'team', elsewhere: false }];
    sessions = [{ id: 's-1', agent: 'codex@tester', watching: ['team'] }];
    post('watch.started');
    await settled();
    assert.deepEqual(await after(3600), [], 'aibus says it when a session ends');
    sessions = [{ id: 's-1', agent: 'codex@tester', watching: ['local'] }];
    post('watch.started');
    await settled();
    assert.deepEqual(await after(3600), ['status']);
    watchers = [{ agent: 'claude@anna', bus: 'team', elsewhere: true }];
    post('message.posted', { bus: 'team' });
    await settled();
    now += 5; // aibus took a moment to answer
    assert.deepEqual(await after(29.99), []);
    watchers = [];
    assert.deepEqual(await after(29.99), ['status']);
    assert.deepEqual(store.data.status?.watchers, []);
    assert.deepEqual(await after(3600), []);
  });

  it('finds what still waits for the remote', async () => {
    buses[1] = { ...buses[1], sync: { pending: 1, synced_at: null, error: 'The relay did not answer.' } };
    history = [{ bus: 'team', id: 'TK-2', remote: 'pending' }, { bus: 'team', id: 'TK-8', remote: 'sent' }];
    threads.set('TK-2', [{ bus: 'team', id: 'TK-2', remote: 'pending' }]);
    post('remote.failed', { bus: 'team' });
    await settled();
    assert.deepEqual([...store.data.unsent], ['team/TK-2']);
    store.show({ thread: { bus: 'team', id: 'TK-2' }, history: null, remote: null });
    await settled();
    asked = [];
    buses[1] = { ...buses[1], sync: { pending: 0, synced_at: null, error: null } };
    threads.set('TK-2', [{ bus: 'team', id: 'TK-2', remote: 'sent' }]);
    post('remote.synced', { bus: 'team' });
    await settled();
    assert.deepEqual(asked, ['status', 'message.get team TK-2']);
    assert.equal(store.data.unsent.size, 0);
    asked = [];
    post('remote.synced', { bus: 'team' }); // every 15 seconds, nothing changed
    await settled();
    assert.deepEqual(asked, ['status']);
  });

  it('sees that a message was sent, also when something else happened in between', async () => {
    const waiting = { event: 3, bus: 'team', id: 'TK-2', remote: 'pending' };
    threads.set('TK-2', [waiting]);
    history = [waiting];
    for (const [view, call] of [[{ thread: { bus: 'team', id: 'TK-2' }, history: null, remote: null }, 'message.get team TK-2'], [{ thread: null, history: { bus: null, back: 0 }, remote: null }, 'history 2026-12-26']] as const) {
      store.show(view);
      await settled();
      post('message.posted', { bus: 'local', id: 'TK-1' }); // aibus has sent it by now: nothing is pending
      await settled();
      assert.equal(store.data.unsent.size, 0);
      asked = [];
      post('remote.synced', { bus: 'local' });
      await settled();
      assert.deepEqual(asked, ['status']);
      asked = [];
      post('remote.synced', { bus: 'team' });
      await settled();
      assert.deepEqual(asked, ['status', call]);
    }
  });

  it('sees that a message was sent while its thread was loading', async () => {
    threads.set('TK-2', [{ event: 3, bus: 'team', id: 'TK-2', remote: 'pending' }]);
    fail = (method) => {
      if (method === 'message.get') {
        fail = null;
        // aibus answers with a message that waits, and says right after it that it is sent.
        setTimeout(() => { threads.set('TK-2', [{ event: 3, bus: 'team', id: 'TK-2', remote: 'sent' }]); }, 0);
        post('remote.synced', { bus: 'team' });
      }
      return null;
    };
    store.show({ thread: { bus: 'team', id: 'TK-2' }, history: null, remote: null });
    await settled();
    assert.equal(store.data.thread?.messages[0]?.remote, 'sent');
  });

  it('loads what is on screen again after a reconnect', async () => {
    store.show({ thread: { bus: 'local', id: 'TK-1' }, history: null, remote: null });
    await settled();
    store.disconnected();
    threads.set('TK-1', [{ event: 1 }, { event: 2 }]);
    store.connected();
    await settled();
    assert.equal(store.data.thread?.messages.length, 2);
    store.show({ thread: null, history: { bus: null, back: 0 }, remote: null });
    await settled();
    store.disconnected();
    history = [{ event: 2 }];
    store.connected();
    await settled();
    assert.equal(store.data.history?.events.length, 1);
  });

  it('loads everything when the connection is back before the last call of the old one failed', async () => {
    let drop: () => void = () => undefined;
    let first = true;
    const calls: string[] = [];
    const quick = new Store(async (method) => {
      calls.push(method);
      if (first) {
        first = false;
        await new Promise<void>((_resolve, reject) => { drop = () => { reject(new AibusError('not_connected', 'Gone.')); }; });
      }
      return method === 'status' ? { buses } : { items: [] };
    }, { settle: 2 });
    quick.connected();
    await settled();
    quick.disconnected();
    quick.connected();
    drop();
    await settled();
    assert.deepEqual(calls, ['status', 'status', 'message.list', 'message.list']);
    assert.equal(quick.data.status?.buses.length, 2);
    assert.equal(quick.data.error, null);
  });

  it('loads everything when one call failed before the connection was back, and another still ran', async () => {
    let slow: () => void = () => undefined;
    let isGone = false;
    const calls: string[] = [];
    const quick = new Store(async (method) => {
      calls.push(method);
      if (isGone && method === 'status') throw new AibusError('not_connected', 'Gone.');
      if (method === 'message.get') await new Promise<void>((resolve) => { slow = resolve; });
      return method === 'status' ? { buses } : method === 'message.get' ? { ...item('TK-1'), thread: [] } : { items: [] };
    }, { settle: 2, retryAfter: 60_000 });
    quick.connected();
    await settled();
    isGone = true;
    quick.event({ event: 'message.posted', data: { bus: 'local', id: 'TK-1' } });
    await settled();
    quick.disconnected();
    isGone = false;
    calls.length = 0;
    quick.connected();
    slow();
    await settled();
    assert.deepEqual(calls, ['status', 'message.list', 'message.list']);
    assert.equal(quick.data.error, null);
  });

  it('loads what a bus, a remote or a clean-up changed', async () => {
    const list = (bus: string) => store.data.items.get(bus)?.map(({ id }) => id);
    items.set('local', [item('TK-5')]);
    post('bus.changed', { pruned: 1 });
    await settled();
    assert.deepEqual(list('local'), ['TK-5']);
    for (const event of ['remote.removed', 'remote.version']) {
      items.set('team', [item(event, { bus: 'team' })]);
      post(event, { bus: 'team', ids: ['TK-2'] });
      await settled();
      assert.deepEqual(list('team'), [event]);
    }
    items.set('team', [item('TK-2', { bus: 'team', state: 'claimed' })]);
    post('remote.refused', { bus: 'team', id: 'TK-2' });
    await settled();
    assert.equal(store.data.items.get('team')?.find(({ id }) => id === 'TK-2')?.state, 'claimed');
    store.show({ thread: null, history: { bus: 'team', back: 0 }, remote: null });
    await settled();
    for (const [event, data] of [['remote.refused', { bus: 'team', id: 'TK-2' }], ['remote.removed', { bus: 'team', ids: [] }], ['bus.changed', {}]] as const) {
      asked = [];
      post(event, data);
      await settled();
      assert.ok(asked.includes('history team 2026-12-26'), event);
    }
  });

  it('does not take a late answer for another day, thread or bus', async () => {
    const held = new Map<string, () => void>();
    const late = new Store(async (method, params) => {
      const key = [method, ...Object.values(params)].join(' ');
      if (method === 'history' || method === 'message.get' || method === 'bus.remote') await new Promise<void>((resolve) => { held.set(key, resolve); });
      if (method === 'status') return { buses: [...buses, { name: 'second', remote: 'relay' }], timezone: 'UTC' };
      if (method === 'message.get') return { ...item(String(params['id'])), thread: [{ text: key }] };
      return method === 'history' ? { events: [{ text: key }] } : method === 'bus.remote' ? { name: key } : { items: [], drivers: [] };
    }, { now: () => now, settle: 2 });
    const loaded = () => late.data;
    late.connected();
    await settled();
    const nowhere = { thread: null, history: null, remote: null };
    const answer = async (key: string) => { held.get(key)?.(); await settled(); };

    late.show({ ...nowhere, history: { bus: null, back: 1 } });
    await settled();
    late.show({ ...nowhere, history: { bus: null, back: 2 } });
    await answer('history 2026-12-25');
    assert.ok(!loaded().history);
    await answer('history 2026-12-24');
    assert.equal(loaded().history?.day, '2026-12-24');

    late.show({ ...nowhere, thread: { bus: 'local', id: 'TK-1' } });
    await settled();
    late.show({ ...nowhere, thread: { bus: 'local', id: 'TK-3' } });
    await answer('message.get local TK-1');
    assert.ok(!loaded().thread);
    await answer('message.get local TK-3');
    assert.equal(loaded().thread?.id, 'TK-3');

    late.show({ ...nowhere, remote: 'team' });
    await settled();
    late.show({ ...nowhere, remote: 'second' });
    await answer('bus.remote team');
    assert.ok(!loaded().remote);
    await answer('bus.remote second');
    assert.equal(loaded().remote?.bus, 'second');
  });

  it('follows buses that come and go, and items that are cleaned up', async () => {
    store.show({ thread: { bus: 'team', id: 'TK-2' }, history: null, remote: null });
    await settled();
    buses = [buses[0] ?? {}, { name: 'new' }];
    items.set('new', [item('TK-7', { bus: 'new' })]);
    post('bus.changed', {});
    await settled();
    assert.deepEqual([...store.data.items.keys()], ['local', 'new']);
    items.set('local', []);
    store.show({ thread: { bus: 'local', id: 'TK-1' }, history: null, remote: null });
    await settled();
    assert.equal(store.data.thread, null);
    assert.deepEqual(store.data.items.get('local'), []);
    assert.equal(store.data.error, null);
  });

  it('says that something went wrong, keeps the rest up to date and tries again', async () => {
    fail = (method, params) => (method === 'message.get' && params['id'] === 'TK-1' ? new AibusError('timeout', 'aibus did not answer.') : null);
    items.set('team', [item('TK-2', { bus: 'team', tldr: 'changed' })]);
    post('message.posted', { bus: 'local', id: 'TK-1' });
    post('message.posted', { bus: 'team', id: 'TK-2' });
    await until(() => store.data.error !== null);
    assert.equal(store.data.error, 'aibus did not answer.');
    assert.equal(store.data.items.get('team')?.[0]?.tldr, 'changed');
    fail = null;
    await until(() => store.data.error === null);
  });

  it('waits when the connection is gone, and loads everything after it is back', async () => {
    fail = () => new AibusError('not_connected', 'Gone.');
    post('message.posted', { bus: 'local', id: 'TK-1' });
    await settled();
    assert.equal(store.data.error, null);
    store.disconnected();
    fail = null;
    asked = [];
    post('watch.ended');
    await settled();
    assert.deepEqual(asked, []);
    store.connected();
    await settled();
    assert.deepEqual(asked, ['status', 'message.list local true', 'message.list team true']);
  });

  it('does not wait for a remote that is slow', async () => {
    let answer: () => void = () => undefined;
    const slow = new Store(async (method, params) => {
      if (method === 'bus.remote') await new Promise<void>((resolve) => { answer = resolve; });
      if (method === 'status') return { buses, watchers: [], sessions: [] };
      if (method === 'message.list') return { items: items.get(String(params['bus'])) ?? [] };
      return method === 'message.get' ? { ...item('TK-1', { tldr: 'new' }), thread: [] } : { drivers: [], name: 'Tester' };
    }, { settle: 2 });
    slow.connected();
    await settled();
    slow.show({ thread: null, history: null, remote: 'team' });
    slow.event({ event: 'message.posted', data: { bus: 'local', id: 'TK-1' } });
    await settled();
    assert.equal(slow.data.items.get('local')?.[0]?.tldr, 'new');
    assert.ok(!slow.data.remote);
    answer();
    await settled();
    assert.deepEqual(slow.data.remote, { bus: 'team', remote: { settings: [], name: 'Tester', handle: '', warnings: [], waiting: false }, error: null });
  });
});

async function until(check: () => boolean): Promise<void> {
  const end = Date.now() + 2000;
  while (!check()) {
    if (Date.now() > end) throw new Error('Waited too long.');
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
}
