import { spawn } from 'node:child_process';
import fs from 'node:fs';
import electron from 'electron';
import { aibus, environment, program } from './aibus.ts';
import { temporaryHome, until } from './fake-aibus.ts';
import { AppUnderTest } from './page.ts';
import { fill, type Sample } from './sample.ts';

export interface RealApp {
  home: ReturnType<typeof temporaryHome>;
  sample: Sample;
  app: AppUnderTest;
  stop: () => Promise<void>;
}

/** The app's window on a real aibus in a test home, filled with the sample. */
export async function openOnSample(): Promise<RealApp> {
  const home = temporaryHome();
  spawn(program ?? 'aibus', ['serve:start'], { env: environment(home), detached: true, stdio: 'ignore' }).unref();
  await until('aibus runs', () => fs.existsSync(home.socket), 10_000);
  const sample = await fill(home.socket);
  const userData = `${home.folder}-app`;
  const app = new AppUnderTest(electron as unknown as string, ['.', '--inspect=0'], environment(home), userData);
  return {
    home, sample, app,
    stop: async () => {
      await app.quit();
      sample.stop();
      aibus(home, 'serve:stop');
      home.clean();
      fs.rmSync(userData, { recursive: true, force: true });
    },
  };
}
