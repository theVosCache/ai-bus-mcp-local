import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, it } from 'node:test';
import electron from 'electron';
import { FakeAibus, temporaryHome } from '../support/fake-aibus.ts';
import { AppUnderTest, eventually } from '../support/page.ts';

// The other tests never show the window, so this one sees that a normal start does. It takes the focus for a moment: only when somebody asks for
// it, with `npm run test:shown`.
describe('a normal start', { skip: process.env['AIBUS_TEST_SHOWN'] === '1' ? false : 'npm run test:shown, which takes the focus' }, () => {
  it('shows the window, in front', async () => {
    const home = temporaryHome();
    const aibus = new FakeAibus();
    await aibus.listen(home.socket);
    const app = new AppUnderTest(electron as unknown as string, ['.', '--inspect=0'], { ...process.env, AIBUS_HOME: home.folder }, `${home.folder}-app`, true);
    try {
      await app.open();
      const state = () => app.inMain(`JSON.stringify([electron.BrowserWindow.getAllWindows().map((one) => one.isVisible()), electron.app.isActive(), electron.app.dock.isVisible()])`);
      await eventually('the window in front', async () => (await state()) === '[[true],true,true]', 8000).catch(async () => { assert.equal(await state(), '[[true],true,true]'); });
    } finally {
      await app.quit();
      await aibus.stop();
      home.clean();
      fs.rmSync(`${home.folder}-app`, { recursive: true, force: true });
    }
  });
});
