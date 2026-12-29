import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { contents } from '../../scripts/may-release.ts';

const release = 'dist/own-app';
const out = () => (fs.existsSync('out/main.js') ? `${fs.statSync('out/main.js').mtimeMs}` : 'none');

describe('a release build', () => {
  const planted = ['ui/planted.log', 'ui/.env', 'ui/fonts/planted.log'].filter((file) => !fs.existsSync(file));
  after(() => {
    for (const file of planted) fs.rmSync(file, { force: true });
    fs.rmSync(release, { recursive: true, force: true });
  });

  it('stays out of out/, which never uses the aibus of the user, and has only the files of the app', () => {
    for (const file of planted) fs.writeFileSync(file, 'not for others');
    const before = out();
    execFileSync(process.execPath, ['scripts/build.ts', '--release']);
    assert.equal(out(), before);
    assert.match(fs.readFileSync(`${release}/out/main.js`, 'utf8'), /findHome\(process\.env, false\)/);
    const files = fs.readdirSync(release, { recursive: true, withFileTypes: true }).filter((one) => one.isFile()).map((one) => `/${path.relative(release, path.join(one.parentPath, one.name))}`);
    const wanted = contents(execFileSync('git', ['ls-files'], { encoding: 'utf8' }).split('\n'));
    assert.deepEqual(files.filter((file) => !wanted.includes(file)), []);
    assert.deepEqual(wanted.filter((file) => !wanted.some((other) => other.startsWith(`${file}/`)) && !files.includes(file)), []);
    if (before !== 'none') assert.match(fs.readFileSync('out/main.js', 'utf8'), /findHome\(process\.env, true\)/);
  });
});
