import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isOwnAibus } from '../core/home.ts';
import { findProgram } from '../test/support/aibus.ts';
import { fill, type Sample } from '../test/support/sample.ts';

// Runs the app on a test aibus of its own, never on the user's. `stop` stops that aibus, which outlives the app. `--sample` fills a new one
// with every kind of thread; what is on its relay is gone when the app quits.
const sample = process.argv.includes('--sample');
const given = process.env['AIBUS_HOME'] ?? '';
const home = path.resolve(given === '' ? path.join(os.tmpdir(), sample ? 'aibus-local-sample' : 'aibus-local-dev') : given);
const program = findProgram();
const env = { ...process.env, AIBUS_HOME: home, ...(program === null ? {} : { AIBUS_PROGRAM: program }) };

// Before anything else: every command writes to that home or stops its aibus.
if (isOwnAibus(home)) {
  console.error('AIBUS_HOME is your own aibus. Nothing was done; leave it out, or give another folder.');
  process.exitCode = 1;
} else if (process.argv[2] === 'stop') {
  if (!stop()) console.log('There is no test aibus.');
} else {
  process.exitCode = await start();
}

function stop(): boolean {
  if (program === null || !fs.existsSync(path.join(home, '.env'))) return false;
  spawnSync(program, ['serve:stop'], { env, stdio: 'inherit' });
  return true;
}

async function start(): Promise<number> {
  // The one that still runs may be another version.
  if (fs.existsSync(path.join(home, 'aibus.sock'))) stop();
  if (sample && given === '') fs.rmSync(home, { recursive: true, force: true });
  fs.mkdirSync(home, { recursive: true, mode: 0o700 });
  // A set-up home, so aibus starts; its own .env also keeps it from reading the one in ~/.ai-bus.
  const file = path.join(home, '.env');
  if (!fs.existsSync(file)) fs.writeFileSync(file, 'AIBUS_PERSON=tester\nAIBUS_SETUP_EXECUTED=true\n', { mode: 0o600 });
  console.log(`Test aibus: ${home}`);

  const filled = sample ? await fillHome() : null;
  // In Node, the electron package is the path of the program. Only here: a new checkout downloads it at the first use.
  const { default: electron } = await import('electron');
  const app = spawn(electron as unknown as string, ['.', ...process.argv.slice(2).filter((one) => one !== '--sample')], { env, stdio: 'inherit' });
  const code = await new Promise<number>((resolve) => { app.on('exit', (exit) => { resolve(exit ?? 1); }); });
  filled?.stop();
  if (sample) stop();
  return code;
}

async function fillHome(): Promise<Sample> {
  if (program === null) throw new Error('There is no aibus to try the app with.');
  spawn(program, ['serve:start'], { env, detached: true, stdio: 'ignore' }).unref();
  const socket = path.join(home, 'aibus.sock');
  for (let tries = 0; !fs.existsSync(socket) && tries < 100; tries++) await new Promise((resolve) => setTimeout(resolve, 100));
  return fill(socket);
}
