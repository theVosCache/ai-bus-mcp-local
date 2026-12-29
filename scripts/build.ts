import fs from 'node:fs';
import { build, type BuildOptions } from 'esbuild';

// Makes out/ from app/, core/ and ui/: a development build, which refuses to run without AIBUS_HOME. Only `--release` makes one that uses the
// user's own aibus. It gets a folder of its own, dist/own-app/, so out/ is never one, whatever goes wrong or while it is packed.
const release = process.argv.includes('--release');

const project = release ? 'dist/own-app' : '.';
const out = `${project}/out`;

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
if (release) {
  const { name, productName, version, description, author, license, type, main } = JSON.parse(fs.readFileSync('package.json', 'utf8')) as Record<string, string>;
  fs.writeFileSync(`${project}/package.json`, `${JSON.stringify({ name, productName, version, description, author, license, type, main }, null, 2)}\n`);
  fs.copyFileSync('LICENSE', `${project}/LICENSE`);
}
// Only the kinds of files a page has: whatever else is in the folder, such as a log or an .env, is not for others.
fs.cpSync('ui', `${out}/ui`, { recursive: true, filter: (file) => fs.statSync(file).isDirectory() || /\.(html|css|woff2|txt)$/.test(file) });

const shared: BuildOptions = { bundle: true, sourcemap: release ? false : 'inline', logLevel: 'warning', define: { DEVELOPMENT: String(!release) } };
await Promise.all([
  build({ ...shared, entryPoints: ['app/main.ts'], outfile: `${out}/main.js`, platform: 'node', format: 'esm', target: 'node24', external: ['electron'] }),
  build({ ...shared, entryPoints: ['app/preload.ts'], outfile: `${out}/preload.cjs`, platform: 'node', format: 'cjs', target: 'chrome140', external: ['electron'] }),
  build({ ...shared, entryPoints: ['ui/main.ts'], outfile: `${out}/ui/main.js`, platform: 'browser', format: 'esm', target: 'chrome140' }),
]);
console.log(`Built a ${release ? 'release' : 'development version'} in ${release ? out : 'out'}/.`);
