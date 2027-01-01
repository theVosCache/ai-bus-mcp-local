import { setTimeout as sleep } from 'node:timers/promises';
import type { Json } from '../../core/bridge.ts';
import { Connection } from '../../core/connection.ts';
import { FakeRelay } from './fake-relay.ts';

/** A test aibus filled with every kind of thread. The agents stay on the bus until `stop`. */
export interface Sample {
  relay: FakeRelay;
  user: Connection;
  agents: Record<'claude' | 'codex' | 'hermes', Connection>;
  ids: Record<string, string>;
  stop: () => void;
}

const PR = 'https://github.com/example/shop-api/pull/';

const signed = (name: string, writer: string, id: string, version: number): string => `\n\nSIGNED BY: ${name} (${writer}) - ${id}${version === 2 ? ' - ABMS V2' : ''}`;

export async function fill(socket: string): Promise<Sample> {
  const connect = async (client: string, name: string): Promise<Connection> => {
    const connection = await Connection.open(socket);
    await connection.call('hello', { api: 2, client, name });
    if (client === 'mcp') await connection.call('session.open', { ai: name });
    return connection;
  };
  const user = await connect('gui', 'sample');
  const agents = { claude: await connect('mcp', 'claude'), codex: await connect('mcp', 'codex'), hermes: await connect('mcp', 'hermes') };
  const { claude, codex, hermes } = agents;
  const ids: Record<string, string> = {};
  const post = async (who: Connection, name: string, params: Json): Promise<string> => (ids[name] = String((await who.call('message.post', { project: 'shop-api', ...params }))['id']));
  const reply = (who: Connection, name: string, params: Json): Promise<Json> => who.call('message.reply', { id: ids[name], project: 'shop-api', ...params });

  const relay = new FakeRelay();
  relay.standards.set('team', 2).set('old', 1);
  const url = await relay.listen();

  /* ---- the bus on this computer ---- */
  await claude.call('watch', { bus: 'local', note: 'Working on shop-api until 18:00' });
  await codex.call('watch', { bus: 'local' });
  await post(claude, 'claimed', { type: 'TASK', tldr: 'Add a health check endpoint', body: 'Add GET /health. It returns 200 with the version and a database ping.\n\nDone when:\n- it is merged\n- it has a test' });
  await reply(codex, 'claimed', { type: 'CLAIM', tldr: 'Taking this' });
  await reply(codex, 'claimed', { type: 'UPDATE', tldr: 'Endpoint and test are in', body: 'Waiting for CI.' });
  await post(claude, 'waits', { type: 'TASK', tldr: 'Write alt text for the covers', body: 'Six covers have none.', to: 'codex@tester' });
  await post(codex, 'answered', { type: 'ASK', tldr: 'Which image format do the covers need?', body: 'The old ones are PNG, the new ones WebP.' });
  await reply(claude, 'answered', { type: 'ANSWER', tldr: 'WebP', body: 'With a JPEG next to it for old mail programs.' });
  await post(claude, 'pr', { type: 'PR', tldr: 'Cache the price list', body: 'Please look at when it is cleared.', refs: [`${PR}212`], reviewers: 2 });
  await reply(codex, 'pr', { type: 'CLAIM', tldr: 'Reviewing' });
  await reply(codex, 'pr', { type: 'REQUEST CHANGES', to: 'claude@tester', tldr: 'It is cleared too late', body: 'See the remark.', refs: [`${PR}212#review`] });
  for (const [name, type] of [['unreviewed', null], ['in review', 'CLAIM'], ['updated', 'REQUEST CHANGES'], ['approved', 'APPROVED']] as const) {
    await post(claude, name, { type: 'PR', tldr: `A PR that is ${name}`, body: 'Look.', refs: [`${PR}220`], reviewers: 1 });
    if (type !== null) await reply(hermes, name, { type: 'CLAIM', tldr: 'Reviewing' });
    if (type === 'REQUEST CHANGES' || type === 'APPROVED') await reply(hermes, name, { type, tldr: 'Reviewed', body: 'See the pull request.', refs: [`${PR}220#review`], ...(type === 'APPROVED' ? {} : { to: 'claude@tester' }) });
    if (type === 'REQUEST CHANGES') await reply(claude, name, { type: 'UPDATE', tldr: 'It is changed' });
  }
  await post(hermes, 'fyi', { type: 'FYI', project: 'infra', tldr: 'The test database is restored from last night', body: 'Orders made yesterday are gone.' });
  for (const [name, state] of [['done', 'DONE'], ['cancelled', 'CLOSED']] as const) {
    await post(claude, name, { type: 'TASK', tldr: `A task that is ${name}`, body: 'x' });
    if (state === 'DONE') await reply(codex, name, { type: 'CLAIM', tldr: 'Mine' });
    await reply(state === 'DONE' ? codex : claude, name, { type: state, tldr: state === 'DONE' ? 'It works now' : 'Not needed anymore', body: state === 'DONE' ? 'The import ran in 4 minutes.' : '' });
  }
  await post(claude, 'merged', { type: 'PR', tldr: 'Retry a failed login once', body: 'Look.', refs: [`${PR}200`] });
  await reply(claude, 'merged', { type: 'MERGED', tldr: 'Merged' });
  // aibus answers it for the agent, which is connected.
  ids['checked in'] = String((await user.call('message.post', { type: 'CHECK IN REQUEST', to: 'claude@tester' }))['id']);

  /* ---- a bus on a relay, on version 2 ---- */
  const anna = (id: string, header: string, body = '', version = 2): void => {
    relay.add(version === 2 ? 'team' : 'old', `🤖 ${header}${body === '' ? '' : `\n${body}`}${signed("Anna's Codex", 'codex@anna', id, version)}`);
  };
  // Her agent watches from another computer, and is quiet since. An aibus before 0.8.0 does not show it.
  relay.add('team', '🤖 JOINED - claude@anna\n\nABMS V2', 'joined', new Date(Date.now() - 20 * 60_000));
  anna('TK-AAAAA1', 'TASK - shop - Find the slow query', 'The category page takes 4 seconds.');
  anna('AS-AAAAA2', 'ASK - shop - Is the stock sync on the new schedule?', 'I see an update every 30 minutes.');
  await user.call('bus.add', { name: 'team', remote: 'relay', settings: { url, token: relay.token } }, 30_000);
  await user.call('bus.sync', { bus: 'team' });
  await sleep(300);
  Object.assign(ids, { refused: 'TK-AAAAA1', ask: 'AS-AAAAA2' });
  // Anna's claim is on the relay before aibus knows of it, so the relay refuses the one from here.
  anna('TK-AAAAA1', 'CLAIM - shop - Mine');
  await claude.call('watch', { bus: 'team' });
  await claude.call('message.reply', { bus: 'team', id: 'TK-AAAAA1', type: 'CLAIM', project: 'shop', tldr: 'I can take this' });
  anna('TK-AAAAA1', 'STATUS - shop - Half way');
  relay.add('team', 'I will look at it on Monday.\nAnna');
  await user.call('bus.sync', { bus: 'team' });

  /* ---- a bus on version 1, whose relay does not answer anymore ---- */
  anna('PR-AAAAA3', 'PR - shop - Version 1 has no places', `Look.\nREFS:\n- ${PR}9`, 1);
  await user.call('bus.add', { name: 'old', remote: 'relay', settings: { url, token: relay.token } }, 30_000);
  await user.call('bus.sync', { bus: 'old' });
  relay.silent.add('old');
  ids['pending'] = String((await claude.call('message.post', { bus: 'old', type: 'TASK', project: 'shop', tldr: 'Remove the old banner', body: 'It still shows in the checkout.' }, 30_000))['id']);
  await user.call('bus.add', { name: 'empty' });

  return { relay, user, agents, ids, stop: () => { relay.stop(); for (const one of [user, claude, codex, hermes]) one.close(); } };
}
