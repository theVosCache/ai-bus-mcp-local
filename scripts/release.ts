import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findProgram } from '../test/support/aibus.ts';
import { problems } from './may-release.ts';

// Makes the release of this commit: dist/AI-Bus-Local-<version>-mac-arm64.zip and its SHA-256. It publishes nothing. `--trial` does the same
// without a tag or a clean checkout, and says so in the name of the zip.
const trial = process.argv.includes('--trial');
const root = path.resolve(import.meta.dirname, '..');
process.chdir(root);

const read = (command: string, ...args: string[]): string => execFileSync(command, args, { encoding: 'utf8' });
const run = (command: string, args: string[], env: NodeJS.ProcessEnv = {}): void => {
  console.log(`\n> ${[command, ...args].join(' ')}`);
  const { status, signal } = spawnSync(command, args, { stdio: 'inherit', env: { ...process.env, ...env } });
  if (status !== 0) stop(`This failed (${signal ?? `code ${status}`}). There is no release.`);
};
function stop(message: string): never {
  console.error(`\n${message}`);
  process.exit(1);
}

const { version } = JSON.parse(fs.readFileSync('package.json', 'utf8')) as { version: string };
const refuse = (): void => {
  const found = problems({
    version, changes: read('git', 'status', '--porcelain'), tags: read('git', 'tag', '--points-at', 'HEAD').split('\n').filter((tag) => tag !== ''),
    changelog: fs.readFileSync('CHANGELOG.md', 'utf8'), platform: process.platform, arch: process.arch, aibus: findProgram(),
  }, trial);
  if (found.length > 0) stop(`This cannot be released.\n${found.map((one) => `- ${one}`).join('\n')}`);
};
refuse();

const name = `AI-Bus-Local-${version}-mac-arm64${trial ? '-trial' : ''}.zip`;
for (const old of [name, `${name}.sha256`]) fs.rmSync(path.join('dist', old), { force: true });
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'aibus-local-release-'));
process.on('exit', () => { fs.rmSync(work, { recursive: true, force: true }); });

// Exactly the packages of the lock file.
run('npm', ['ci', '--no-audit', '--no-fund']);
// The electron package gets its program at the first use, which would be in the middle of a test.
run('node', ['node_modules/electron/install.js']);
run('npm', ['run', 'check']);
run('npm', ['test']);
run('npm', ['run', 'test:aibus']);
run('npm', ['run', 'test:app']);

run('node', ['scripts/build.ts', '--release']);
run('npx', ['--no-install', 'electron-builder', '--dir', '--arm64', '-c.directories.app=dist/own-app', `-c.directories.output=${work}/packed`]);
const app = 'AI Bus Local.app';
// ditto keeps what the signature covers; `zip` does not keep all of it.
run('ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', `${work}/packed/mac-arm64/${app}`, `${work}/${name}`]);

// From here on the app out of the zip: that is what people get.
run('ditto', ['-x', '-k', `${work}/${name}`, `${work}/unpacked`]);
const unpacked = `${work}/unpacked/${app}`;
run('codesign', ['--verify', '--deep', '--strict', unpacked]);
const shown = read('plutil', '-extract', 'CFBundleShortVersionString', 'raw', `${unpacked}/Contents/Info.plist`).trim();
if (shown !== version) stop(`The app says it is ${shown}, not ${version}.`);
if (read('lipo', '-archs', `${unpacked}/Contents/MacOS/AI Bus Local`).trim() !== 'arm64') stop('The app is not made for Apple silicon only.');
const code = fs.readFileSync(`${unpacked}/Contents/Resources/app.asar`);
if (code.includes(os.homedir())) stop('The app has a path of this computer in it.');
if (!code.includes('findHome(process.env, false)')) stop('The app is a development build.');
// Opened as the Finder does, on a test aibus.
run('node', ['--test', 'test/app/packaged.test.ts'], { AIBUS_TEST_BUNDLE: unpacked });

// The tests may have taken a while: still the same commit?
refuse();
const sum = createHash('sha256').update(fs.readFileSync(`${work}/${name}`)).digest('hex');
fs.mkdirSync('dist', { recursive: true });
fs.copyFileSync(`${work}/${name}`, path.join('dist', name));
fs.writeFileSync(path.join('dist', `${name}.sha256`), `${sum}  ${name}\n`);
console.log(`\n${trial ? 'A trial, not a release' : `Release ${version}`}: dist/${name} (${Math.round(fs.statSync(path.join('dist', name)).size / 1024 ** 2)} MB)\nSHA-256: ${sum}`);
