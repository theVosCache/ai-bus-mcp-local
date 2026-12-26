import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import { constants } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface Programs {
  aibus: string | null;
  php: string | null;
  /** The search path they were found on. aibus is started with it, because it looks for php itself. */
  searchPath: string;
}

/**
 * Finds aibus and php. An app opened from the Finder has only the system's search path, so the user's login shell is
 * asked for its own. The app then looks along that path itself: what a shell says about a program differs per shell.
 */
export async function findPrograms(env: NodeJS.ProcessEnv, signal?: AbortSignal, timeout = 5000): Promise<Programs> {
  const searchPath = (await shellPath(env, timeout, signal)) ?? env['PATH'] ?? '';
  const [aibus, php] = await Promise.all([findOn(searchPath, 'aibus'), findOn(searchPath, 'php')]);

  return { aibus, php, searchPath };
}

/** The login shell's PATH, or null when it does not say so in time, or before the signal to stop. */
export function shellPath(env: NodeJS.ProcessEnv, timeout: number, signal?: AbortSignal): Promise<string | null> {
  // Startup files print things of their own; only the text between our own marks counts, and nobody can guess those.
  const mark = `aibus-${randomUUID()}`;
  return new Promise((resolve) => {
    // Its own process group: an interactive shell then leaves a terminal alone, and can be stopped with all it started.
    const shell = spawn(env['SHELL'] ?? os.userInfo().shell ?? '/bin/sh', ['-ilc', `printf '%s' "${mark}<$PATH>${mark}"`], { env, detached: true, stdio: ['ignore', 'pipe', 'ignore'] });
    let said = '';
    let done = false;
    const finish = (): void => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', finish);
      shell.stdout.destroy();
      if (shell.pid !== undefined && shell.exitCode === null) {
        try {
          process.kill(-shell.pid, 'SIGKILL');
        } catch {
          // already gone
        }
      }
      resolve(new RegExp(`${mark}<([^\\n]+)>${mark}`).exec(said)?.[1] ?? null);
    };
    const timer = setTimeout(finish, timeout);
    signal?.addEventListener('abort', finish);
    if (signal?.aborted === true) finish();
    shell.stdout.setEncoding('utf8').on('data', (text: string) => {
      said += text;
      if (said.includes(`>${mark}`)) finish(); // a shell that lingers after this is not waited for
    });
    shell.on('error', finish);
    shell.on('close', finish);
  });
}

async function findOn(searchPath: string, name: string): Promise<string | null> {
  for (const folder of searchPath.split(path.delimiter)) {
    if (!path.isAbsolute(folder)) continue; // never a program from whatever folder the app runs in
    const file = path.join(folder, name);
    try {
      await fs.access(file, constants.X_OK);
      if ((await fs.stat(file)).isFile()) return file;
    } catch {
      // not here
    }
  }
  return null;
}
