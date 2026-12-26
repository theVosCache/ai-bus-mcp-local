import fs from 'node:fs';
import { build, type BuildOptions } from 'esbuild';

// Makes out/ from app/, core/ and ui/. Every build is a development build, which refuses to run without AIBUS_HOME;
// only `--release` makes one that uses the user's own aibus.
const release = process.argv.includes('--release');

fs.rmSync('out', { recursive: true, force: true });
fs.mkdirSync('out');
fs.cpSync('ui', 'out/ui', { recursive: true, filter: (file) => !/\.(ts|json)$/.test(file) });

const shared: BuildOptions = { bundle: true, sourcemap: release ? false : 'inline', logLevel: 'warning', define: { DEVELOPMENT: String(!release) } };
await Promise.all([
  build({ ...shared, entryPoints: ['app/main.ts'], outfile: 'out/main.js', platform: 'node', format: 'esm', target: 'node24', external: ['electron'] }),
  build({ ...shared, entryPoints: ['app/preload.ts'], outfile: 'out/preload.cjs', platform: 'node', format: 'cjs', target: 'chrome140', external: ['electron'] }),
  build({ ...shared, entryPoints: ['ui/main.ts'], outfile: 'out/ui/main.js', platform: 'browser', format: 'esm', target: 'chrome140' }),
]);
console.log(release ? 'Built a release in out/.' : 'Built a development version in out/.');
