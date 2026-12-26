import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface Home {
  /** The folder of the aibus the app talks to. */
  folder: string;
  socket: string;
  /** Set when it is not the usual one: aibus gets it as AIBUS_HOME when the app starts it. */
  custom: boolean;
}

const NAME = '.ai-bus';

/** HOME can be changed; the home folder of the account cannot. The user's own aibus may be in either. */
const userHomes = (): string[] => [os.homedir(), os.userInfo().homedir];

/** What a folder is on the disk, whatever path leads to it: macOS has more than one for the same folder. */
const identity = (folder: string): string | null => {
  try {
    const { dev, ino } = fs.statSync(folder, { bigint: true });
    return `${dev}:${ino}`;
  } catch {
    return null;
  }
};

/** The path without links, also when the last part of it does not exist yet. */
const real = (folder: string): string => {
  const full = path.resolve(folder);
  try {
    return fs.realpathSync(full);
  } catch {
    const parent = path.dirname(full);
    return parent === full ? full : path.join(real(parent), path.basename(full));
  }
};

const andParents = (folder: string): string[] => {
  const parent = path.dirname(folder);
  return parent === folder ? [folder] : [folder, ...andParents(parent)];
};

/** Whether a folder is the user's own aibus, or in it. */
export function isOwnAibus(folder: string, homes: string[] = userHomes()): boolean {
  return homes.some((home) => {
    const own = [path.join(path.resolve(home), NAME), path.join(real(home), NAME), real(path.join(home, NAME))].map((name) => name.toLowerCase());
    const [ownIdentity, homeIdentity] = [identity(path.join(home, NAME)), identity(home)];
    return [path.resolve(folder), real(folder)].flatMap(andParents).some((part) =>
      own.includes(part.toLowerCase())
      || (ownIdentity !== null && identity(part) === ownIdentity)
      // It does not have to exist yet.
      || (homeIdentity !== null && path.basename(part).toLowerCase() === NAME && identity(path.dirname(part)) === homeIdentity));
  });
}

/**
 * Which aibus the app talks to: the user's own (`~/.ai-bus`), or the one of AIBUS_HOME. A development build never
 * gets the user's own: it has to be given another home, that is set up.
 */
export function findHome(env: NodeJS.ProcessEnv, development: boolean, homes: string[] = userHomes()): Home {
  const userHome = homes[0] ?? os.homedir();
  const given = env['AIBUS_HOME']?.replace(/^~(?=\/|$)/, userHome) ?? '';
  const folder = given === '' ? path.join(userHome, NAME) : path.resolve(given);
  if (development) {
    if (given === '') throw new Error('This is a development build. It needs AIBUS_HOME, a folder for a test aibus, and never uses your own buses.');
    if (isOwnAibus(folder, homes)) throw new Error('This is a development build. AIBUS_HOME is your own aibus; give it another folder.');
    // Without settings of its own, aibus takes the ones in ~/.ai-bus: the user's name, for one.
    if (!fs.existsSync(path.join(folder, '.env'))) throw new Error('This is a development build. AIBUS_HOME has no .env, so aibus would use your own settings. `npm start` makes a test home.');
  }

  return { folder, socket: path.join(folder, 'aibus.sock'), custom: given !== '' };
}
