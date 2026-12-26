export interface Checkout {
  /** `git status --porcelain`: empty when everything is committed. */
  changes: string;
  /** The tags on this commit. */
  tags: string[];
  version: string;
  changelog: string;
  platform: string;
  arch: string;
  aibus: string | null;
}

/** Why this checkout cannot be released, in sentences; none when it can. A trial needs no tag and may have changes. */
export function problems({ changes, tags, version, changelog, platform, arch, aibus }: Checkout, trial: boolean): string[] {
  const found: string[] = [];
  if (platform !== 'darwin' || arch !== 'arm64') found.push('The app is made on a Mac with Apple silicon.');
  if (aibus === null) found.push('There is no aibus, so its tests would be skipped. Install it, or give AIBUS_PROGRAM.');
  if (!/^\d+\.\d+\.\d+$/.test(version) || version === '0.0.0') found.push(`${version} in package.json is not a version to release.`);
  if (!changelog.split('\n').some((line) => line.startsWith(`## [${version}] - `) && /^\d{4}-\d\d-\d\d$/.test(line.slice(`## [${version}] - `.length)))) found.push(`CHANGELOG.md has no "## [${version}] - <date>".`);
  if (trial) return found;
  if (changes.trim() !== '') found.push('There are changes that are not committed.');
  if (!tags.includes(version)) found.push(tags.length === 0 ? `This commit has no tag. It needs the tag ${version}.` : `This commit has the tag ${tags.join(', ')}, and package.json says ${version}.`);
  return found;
}
