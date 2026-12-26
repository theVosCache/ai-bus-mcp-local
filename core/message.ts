import type { Message } from './model.ts';

/** What a message says, without what the page shows next to it already. */
export interface Shown {
  tldr: string;
  body: string;
  refs: Ref[];
}

export interface Ref {
  text: string;
  /** Only http and https; anything else is just text. */
  link: string | null;
}

const MARK = '🤖 ';
const SEPARATOR = ' - ';
const LINK = /https?:\/\/\S+$/;

/** What stands behind the type on line 1: the project and the TLDR, or whatever that type has there. */
export function firstLine(message: string): string {
  const line = message.split('\n', 1)[0] ?? '';
  if (!line.startsWith(MARK)) return line;
  const at = line.indexOf(SEPARATOR);
  return at === -1 ? '' : line.slice(at + SEPARATOR.length);
}

/**
 * Takes a message of the standard apart (both versions): line 1, `ADDRESSED TO:`, `REVIEWERS:` and the signature go, because the page
 * shows them itself, and the refs are apart. A message that is not one of the standard, such as one a person wrote on a remote, stays whole.
 */
export function shown({ text: message, type, addressedTo }: Pick<Message, 'text' | 'type' | 'addressedTo'>, project: string | null): Shown {
  const lines = message.replace(/\r\n?/g, '\n').trimEnd().split('\n');
  if (!(lines[0] ?? '').startsWith(MARK)) return { tldr: '', body: message, refs: [] };

  let tldr = firstLine(lines[0] ?? '');
  if (project !== null && tldr.startsWith(project + SEPARATOR)) tldr = tldr.slice(project.length + SEPARATOR.length);
  lines.shift();
  // Only where they are part of the message: a body may start with the same words.
  const last = lines.at(-1) ?? '';
  if (addressedTo !== null && lines[0] === `ADDRESSED TO: ${addressedTo}`) lines.shift();
  if (type === 'PR' && last.endsWith(' - ABMS V2') && /^REVIEWERS: \d+$/.test(lines[0] ?? '')) lines.shift();
  if (last.startsWith('SIGNED BY: ') || last === 'ABMS V2') lines.pop();
  while (lines.at(-1)?.trim() === '') lines.pop();

  // The refs are the last block of `- ` lines, right under REFS:. A list in the body stays in the body.
  let first = lines.length;
  while (first > 0 && lines[first - 1]?.startsWith('- ') === true) first--;
  const refs = first < lines.length && lines[first - 1] === 'REFS:' ? lines.splice(first - 1).slice(1).map((line) => ref(line.slice(2))) : [];

  return { tldr, body: lines.join('\n').trim(), refs };
}

function ref(text: string): Ref {
  const link = LINK.exec(text)?.[0];
  return { text, link: link !== undefined && URL.canParse(link) ? link : null };
}
