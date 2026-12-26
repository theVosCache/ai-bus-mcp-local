import { execFile, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { isOwnAibus, type Home } from '../../core/home.ts';

/** The test build of aibus in the workspace, next to this project. */
const BUILD = path.resolve(import.meta.dirname, '../../../../mcp/ai-bus-mcp/builds/aibus');

/**
 * The aibus to test with: AIBUS_PROGRAM, else the workspace's test build, else the installed one; null when there is none. It is not run to
 * find that out: without a home, aibus takes the user's own.
 */
export function findProgram(): string | null {
  const given = process.env['AIBUS_PROGRAM'];
  if (given !== undefined && given !== '') return path.resolve(given);
  if (fs.existsSync(BUILD)) return BUILD;
  return (process.env['PATH'] ?? '').split(path.delimiter).map((folder) => path.join(folder, 'aibus')).find((file) => fs.existsSync(file)) ?? null;
}

export const program = findProgram();

/** The environment for a test home. The only way tests make one, so aibus never runs without. */
export function environment(home: Pick<Home, 'folder'>): NodeJS.ProcessEnv {
  if (isOwnAibus(home.folder) || !fs.existsSync(path.join(home.folder, '.env'))) throw new Error('This is not a test home.');
  return { ...process.env, AIBUS_HOME: home.folder, ...(program === null ? {} : { AIBUS_PROGRAM: program }) };
}

export const aibus = (home: Pick<Home, 'folder'>, ...args: string[]): string => spawnSync(program ?? 'aibus', args, { env: environment(home), encoding: 'utf8' }).stdout;

export const aibusLater = (home: Pick<Home, 'folder'>, ...args: string[]): Promise<unknown> => promisify(execFile)(program ?? 'aibus', args, { env: environment(home) });
