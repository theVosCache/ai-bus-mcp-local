import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import type { Home } from './home.ts';
import type { Programs } from './programs.ts';

/** A started `aibus serve:start`. It is not a part of the app: it stays when the app quits. */
export interface Started {
  /** The exit code once it ended, or null while it runs. */
  code: () => number | null;
  /** What it printed so far. */
  said: () => string;
  /** The app is done with what it printed. */
  forget: () => void;
}

/** Starts the aibus service on its own. When two programs do this at once, aibus's lock lets one of them run. */
export function startAibus(aibus: string, programs: Programs, home: Home, env: NodeJS.ProcessEnv): Started {
  // Its output goes to a file and not to the app: aibus must be able to write after the app is gone.
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'aibus-local-'));
  const file = path.join(folder, 'serve.log');
  const output = fs.openSync(file, 'w', 0o600);
  let code: number | null = null;
  let failure = '';

  const child = spawn(aibus, ['serve:start'], {
    cwd: os.homedir(),
    detached: true,
    stdio: ['ignore', output, output],
    env: { ...env, PATH: programs.searchPath, ...(home.custom ? { AIBUS_HOME: home.folder } : {}) },
  });
  child.on('error', (error) => {
    failure = error.message;
    code = -1;
  });
  child.on('exit', (exit) => {
    code ??= exit ?? -1;
  });
  child.unref();
  fs.closeSync(output);

  return {
    code: () => code,
    said: () => {
      if (failure !== '') return failure;
      try {
        return stripVTControlCharacters(fs.readFileSync(file, 'utf8')).trim().slice(0, 2000);
      } catch {
        return '';
      }
    },
    forget: () => {
      fs.rmSync(folder, { recursive: true, force: true });
    },
  };
}
