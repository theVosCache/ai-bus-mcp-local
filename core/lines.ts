import { StringDecoder } from 'node:string_decoder';

/** Longer than any answer of aibus; a line that never ends must not fill the memory. */
export const MAX_LINE = 64 * 1024 * 1024;

/** Cuts what comes in from the socket into whole lines, also when a line (or one character) comes in pieces. */
export class LineReader {
  readonly #decoder = new StringDecoder('utf8');
  #pieces: string[] = [];
  #length = 0;
  readonly #max: number;

  constructor(max = MAX_LINE) {
    this.#max = max;
  }

  push(chunk: Buffer): string[] {
    const [first = '', ...rest] = this.#decoder.write(chunk).split('\n');
    this.#keep(first);
    const lines: string[] = [];
    for (const next of rest) {
      lines.push(this.#pieces.join(''));
      this.#pieces = [];
      this.#length = 0;
      this.#keep(next);
    }
    return lines.filter((line) => line.trim() !== '');
  }

  #keep(piece: string): void {
    this.#length += piece.length;
    if (this.#length > this.#max) throw new Error('aibus sent a line that is too long.');
    if (piece !== '') this.#pieces.push(piece);
  }
}
