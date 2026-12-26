import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findProgram } from '../test/support/aibus.ts';
import { contents, leftOut, problems } from './may-release.ts';

// Makes the release of this commit: dist/AI-Bus-Local-<version>-mac-arm64.zip and its SHA-256. It publishes nothing. `--trial` does the same
// without a tag or a clean checkout, and says so in the name of the zip.
const trial = process.argv.includes('--trial');
const root = path.resolve(import.meta.dirname, '..');
process.chdir(root);

const read = (command: string, ...args: string[]): string => execFileSync(command, args, { encoding: 'utf8' });
let now: ChildProcess | null = null;
let stopped: string | null = null;
const run = async (command: string, args: string[], env: NodeJS.ProcessEnv = {}): Promise<void> => {
  console.log(`\n> ${[command, ...args].join(' ')}`);
  const child = spawn(command, args, { stdio: 'inherit', env: { ...process.env, ...env } });
  now = child;
  const [code, signal] = await new Promise<[number | null, string | null]>((resolve) => {
    child.on('error', (error) => { console.error(error.message); resolve([1, null]); });
    child.on('exit', (exit, by) => { resolve([exit, by]); });
  });
  now = null;
  if (stopped !== null || code !== 0) stop(stopped === null ? `This failed (${signal ?? `code ${code}`}). There is no release.` : 'Stopped. There is no release.');
};
// Ctrl-C too removes what was made: it holds an app that uses the user's own aibus. What runs now is ended first.
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
  process.on(signal, () => {
    stopped = signal;
    if (now === null) stop('Stopped. There is no release.');
    now.kill(signal);
  });
}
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
await run('npm', ['ci', '--no-audit', '--no-fund']);
// The electron package gets its program at the first use, which would be in the middle of a test.
await run('node', ['node_modules/electron/install.js']);
await run('npm', ['run', 'check']);
await run('npm', ['test']);
await run('npm', ['run', 'test:aibus']);
await run('npm', ['run', 'test:app']);

await run('node', ['scripts/build.ts', '--release']);
await run('npx', ['--no-install', 'electron-builder', '--dir', '--arm64', '-c.directories.app=dist/own-app', `-c.directories.output=${work}/packed`]);
const app = 'AI Bus Local.app';
// ditto keeps what the signature covers; `zip` does not keep all of it.
await run('ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', `${work}/packed/mac-arm64/${app}`, `${work}/${name}`]);

// From here on the app out of the zip: that is what people get.
await run('ditto', ['-x', '-k', `${work}/${name}`, `${work}/unpacked`]);
const unpacked = `${work}/unpacked/${app}`;
await run('codesign', ['--verify', '--deep', '--strict', unpacked]);
const shown = read('plutil', '-extract', 'CFBundleShortVersionString', 'raw', `${unpacked}/Contents/Info.plist`).trim();
if (shown !== version) stop(`The app says it is ${shown}, not ${version}.`);
if (read('lipo', '-archs', `${unpacked}/Contents/MacOS/AI Bus Local`).trim() !== 'arm64') stop('The app is not made for Apple silicon only.');
const code = fs.readFileSync(`${unpacked}/Contents/Resources/app.asar`);
if (code.includes(os.homedir())) stop('The app has a path of this computer in it.');
if (!code.includes('findHome(process.env, false)')) stop('The app is a development build.');
const inside = read('npx', '--no-install', 'asar', 'list', `${unpacked}/Contents/Resources/app.asar`).split('\n').filter((file) => file !== '').sort();
const expected = contents(read('git', 'ls-files').split('\n'));
const wrong = [...inside.filter((file) => !expected.includes(file)).map((file) => `${file} should not be in it`), ...expected.filter((file) => !inside.includes(file)).map((file) => `${file} is not in it`)];
if (wrong.length > 0) stop(`The app has other files than it should:\n${wrong.map((one) => `- ${one}`).join('\n')}`);
// Opened as the Finder does, on a test aibus.
await run('node', ['--test', 'test/app/packaged.test.ts'], { AIBUS_TEST_BUNDLE: unpacked });

// The tests may have taken a while: still the same commit?
refuse();
const sum = createHash('sha256').update(fs.readFileSync(`${work}/${name}`)).digest('hex');
fs.mkdirSync('dist', { recursive: true });
fs.copyFileSync(`${work}/${name}`, path.join('dist', name));
fs.writeFileSync(path.join('dist', `${name}.sha256`), `${sum}  ${name}\n`);
console.log(`\n${trial ? 'A trial, not a release' : `Release ${version}`}: dist/${name} (${Math.round(fs.statSync(path.join('dist', name)).size / 1024 ** 2)} MB)\nSHA-256: ${sum}`);
const skipped = leftOut({ tmux: (process.env['PATH'] ?? '').split(path.delimiter).some((folder) => fs.existsSync(path.join(folder, 'tmux'))), relay: fs.existsSync(path.join(process.env['AIBUS_TEST_RELAY'] ?? '', 'tester.line')) });
if (skipped.length > 0) console.log(`Not tested:\n${skipped.map((one) => `- ${one}`).join('\n')}`);
