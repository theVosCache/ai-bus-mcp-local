import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { after, before, describe, it } from 'node:test';
import { environment, program } from '../support/aibus.ts';
import { eventually } from '../support/page.ts';
import { openOnSample, type RealApp } from '../support/real.ts';

const ID = /[A-Z]{2}-[A-Z0-9]{6}/;
const canRun = program !== null && spawnSync('tmux', ['-V']).status === 0;

// The app next to `aibus tui` on the same test aibus. The TUI runs in a tmux server of its own, which is stopped afterwards.
describe('side by side with the TUI', { skip: canRun ? false : 'this needs aibus and tmux' }, () => {
  let real: RealApp;
  const tmux = (...args: string[]): string => spawnSync('tmux', ['-L', 'aibus-local-test', '-f', '/dev/null', ...args], { env: environment(real.home), encoding: 'utf8' }).stdout;
  const lines = (): string[] => tmux('capture-pane', '-p').split('\n');
  const texts = (expression: string) => real.app.evaluate(expression) as Promise<string[]>;
  /** The next tab of the TUI, and the same screen of the app. */
  const next = async (screen: string, pane: string) => {
    tmux('send-keys', 'Tab');
    await eventually(pane, () => lines().some((line) => line.startsWith(`╭${pane}`)));
    await real.app.evaluate(`location.hash = '${screen}'`);
    await new Promise((resolve) => setTimeout(resolve, 500));
  };
  const appIds = () => texts(`[...document.querySelectorAll('.it')].map((one) => one.dataset.id)`);
  const tuiIds = () => lines().filter((line) => ID.test(line)).map((line) => { const [bus = '', id = ''] = line.replace(/^│ *(>>)?/, '').trim().split(/\s+/); return `${bus}/${id}`; });

  before(async () => {
    real = await openOnSample();
    await real.app.open();
    await eventually('the screens', () => real.app.evaluate(`document.querySelectorAll('.it').length > 0`));
    tmux('new-session', '-d', '-x', '230', '-y', '70', `'${program ?? ''}' tui`);
    await eventually('the TUI', () => lines().some((line) => line.startsWith('╭Open')));
  });
  after(async () => {
    tmux('kill-server');
    await real.stop();
  });

  it('has the same open threads in the same order, with the same states and reviews', async () => {
    assert.equal(tuiIds().length, 13);
    assert.deepEqual(await appIds(), tuiIds());
    const states = lines().filter((line) => ID.test(line)).map((line) => / (claimed|answered|open \d\/\d|open|in review, \d\/\d approved|changes requested|updated, review again|approved \d\/\d) /.exec(line)?.[1]);
    assert.deepEqual(await texts(`[...document.querySelectorAll('.it .pill')].map((one) => one.textContent)`), states);
    assert.deepEqual(states.filter((state) => state !== undefined && !/^(claimed|answered|open)$/.test(state)).sort(), ['approved 1/1', 'changes requested', 'in review, 0/1 approved', 'open 0/1', 'updated, review again']);
  });

  it('has the same closed threads, agents, days and buses', async () => {
    await next('closed', 'Closed');
    assert.equal(tuiIds().length, 4, 'with the answered CHECK IN REQUEST');
    assert.deepEqual(await appIds(), tuiIds());

    await next('agents', 'Agents');
    const agents = lines().filter((line) => /^│ *(>>)? *\S+@\S+ /.test(line)).map((line) => {
      const [agent = '', bus = '', session = ''] = line.replace(/^│ *(>>)?/, '').trim().split(/\s+/);
      return [agent, agent.endsWith('@tester') ? session : 'on another computer', bus, ...(line.match(/[A-Z]{2}-[A-Z0-9]{6}/g) ?? [])].join(' ');
    });
    assert.equal(agents.length, 4);
    assert.deepEqual(await texts(`[...document.querySelectorAll('table.agents tbody tr')].map((row) => [...row.querySelectorAll('.agent, .session, td:nth-child(2), .id')].map((one) => one.textContent).join(' '))`), agents);

    await next('history', 'History');
    const history = () => lines().flatMap((line) => { const found = /\d\d-\d\d (\d\d:\d\d)\s+(\S+)\s+([A-Z][A-Z ]*?)\s+(\S+@\S+)\s/.exec(line); return found === null ? [] : [found.slice(1).join(' ')]; });
    assert.ok(history().length > 25);
    assert.deepEqual(await texts(`[...document.querySelectorAll('table.history tbody tr')].map((row) => [...row.children].slice(0, 4).map((one) => one.textContent).join(' '))`), history());
    tmux('send-keys', 'Left');
    await real.app.evaluate(`document.querySelector('[data-a=earlier]').click()`);
    // The app adds the year on 1 January, the TUI does not.
    const day = String(await real.app.evaluate(`document.querySelector('.day h2').textContent`)).replace(/ \d{4}$/, '');
    await eventually('the same day', () => lines().some((line) => line.includes(`History · ${day}`)));

    await next('buses', 'Buses');
    const buses = lines().filter((line) => / v[12] /.test(line)).map((line) => { const row = line.replace(/^│ *(>>)?/, '').trim(); return `${row.split(/\s+/)[0] ?? ''} ${/ default /.test(row) ? 'default ' : ''}${/ v([12]) /.exec(row)?.[1] ?? ''}`; });
    assert.equal(buses.length, 4);
    assert.deepEqual(await texts(`[...document.querySelectorAll('.list-row')].map((row) => [...row.querySelectorAll('b, .pill, .chip')].map((one) => one.textContent.replace('standard ', '')).join(' '))`), buses);
  });
});
