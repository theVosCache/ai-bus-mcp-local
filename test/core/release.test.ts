import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { contents, leftOut, problems, type Checkout } from '../../scripts/may-release.ts';

describe('what may be released', () => {
  const good: Checkout = { changes: '', tags: ['0.1.0'], version: '0.1.0', changelog: '# Changelog\n\n## [Unreleased]\n\n## [0.1.0] - 2026-12-26\n- x\n', platform: 'darwin', arch: 'arm64', aibus: '/bin/aibus' };
  const why = (more: Partial<Checkout>, trial = false) => problems({ ...good, ...more }, trial).join(' ');

  it('is a clean checkout, on the tag of its version, with its changelog', () => {
    assert.equal(why({}), '');
    assert.match(why({ changes: ' M README.md\n' }), /not committed/);
    assert.match(why({ tags: [] }), /no tag. It needs the tag 0\.1\.0/);
    assert.match(why({ tags: ['0.2.0'] }), /has the tag 0\.2\.0, and package\.json says 0\.1\.0/);
    assert.match(why({ tags: ['v0.1.0'] }), /has the tag v0\.1\.0/);
    for (const changelog of ['', '## [Unreleased]\n', '## [0.1.0]\n', '## [0.1.0] - soon\n', '## [0.1.01] - 2026-12-26\n']) assert.match(why({ changelog }), /CHANGELOG\.md has no/, changelog);
    for (const version of ['0.0.0', '0.1', '0.1.0-beta']) assert.match(why({ version, tags: [version] }), /not a version to release/);
  });

  it('is made where the app runs, with an aibus to test it with', () => {
    assert.match(why({ platform: 'linux' }), /Apple silicon/);
    assert.match(why({ arch: 'x64' }), /Apple silicon/);
    assert.match(why({ aibus: null }), /no aibus/);
  });

  it('has the files of the app and nothing else, and says which tests were left out', () => {
    assert.deepEqual(contents(['README.md', 'ui/index.html', 'ui/main.ts', 'ui/tsconfig.json', 'ui/fonts/a.woff2']), ['/LICENSE', '/out', '/out/main.js', '/out/preload.cjs', '/out/ui', '/out/ui/fonts', '/out/ui/fonts/a.woff2', '/out/ui/index.html', '/out/ui/main.js', '/package.json']);
    assert.deepEqual(leftOut({ tmux: true, relay: true }), []);
    assert.equal(leftOut({ tmux: false, relay: false }).length, 2);
  });

  it('is not needed for a trial, but the version and the changelog are', () => {
    assert.equal(why({ changes: ' M x', tags: [] }, true), '');
    assert.match(why({ changelog: '' }, true), /CHANGELOG/);
  });
});
