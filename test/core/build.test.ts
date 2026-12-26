import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { after, describe, it } from 'node:test';

const release = 'dist/own-app';
const out = () => (fs.existsSync('out/main.js') ? `${fs.statSync('out/main.js').mtimeMs}` : 'none');

describe('a release build', () => {
  after(() => { fs.rmSync(release, { recursive: true, force: true }); });

  it('stays out of out/, which never uses the aibus of the user', () => {
    const before = out();
    execFileSync(process.execPath, ['scripts/build.ts', '--release']);
    assert.equal(out(), before);
    assert.match(fs.readFileSync(`${release}/out/main.js`, 'utf8'), /findHome\(process\.env, false\)/);
    if (before !== 'none') assert.match(fs.readFileSync('out/main.js', 'utf8'), /findHome\(process\.env, true\)/);
  });
});
