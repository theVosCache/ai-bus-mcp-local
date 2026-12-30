import http from 'node:http';
import type { AddressInfo } from 'node:net';

interface Stored {
  seq: number;
  bus: string;
  id: string | null;
  text: string;
  created_at: string;
  ref: string;
}

/** A small relay on this computer (its API v1): it keeps the messages per bus in order, and refuses a second claim on a task. */
export class FakeRelay {
  /** The version of the message standard per bus; a bus that is not here does not exist. */
  readonly standards = new Map<string, number>();
  /** Buses for which it does not answer. */
  readonly silent = new Set<string>();
  /** Refuses every new message for good, with this reason. */
  refuse: string | null = null;
  /** How long it takes to answer, in milliseconds. */
  delay = 0;
  readonly token = 'fake-token-1234';
  readonly #events = new Map<string, Stored[]>();
  readonly #server = http.createServer((request, response) => {
    let body = '';
    request.on('data', (chunk: Buffer) => { body += chunk.toString(); });
    request.on('end', () => {
      const [status, answer] = this.#answer(request, body);
      setTimeout(() => { response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(answer)); }, this.delay);
    });
  });

  async listen(): Promise<string> {
    await new Promise<void>((resolve) => { this.#server.listen(0, '127.0.0.1', resolve); });
    return `http://127.0.0.1:${(this.#server.address() as AddressInfo).port}`;
  }

  stop(): void {
    this.#server.close();
    this.#server.closeAllConnections();
  }

  /** A message from someone else on the bus, taken as it is. */
  add(bus: string, text: string, ref = `other-${Math.random()}`, at = new Date()): Stored {
    const all = this.#events.get(bus) ?? [];
    const stored = { seq: all.length + 1, bus, id: / - ([A-Z]{2}-[A-Z0-9]{6})(?: - ABMS V\d)?$/.exec(text)?.[1] ?? null, text, created_at: at.toISOString(), ref };
    this.#events.set(bus, [...all, stored]);
    return stored;
  }

  #answer(request: http.IncomingMessage, body: string): [number, unknown] {
    if (request.headers.authorization !== `Bearer ${this.token}`) return [401, { message: 'Unauthenticated.' }];
    const url = new URL(request.url ?? '/', 'http://relay');
    if (url.pathname === '/api/v1/me') return [200, { data: { name: 'Tester', handle: 'tester', buses: [...this.standards.keys()] } }];
    const bus = /^\/api\/v1\/buses\/([a-z0-9-]+)\/events$/.exec(url.pathname)?.[1] ?? '';
    const standard = this.standards.get(bus);
    if (standard === undefined) return [403, { code: 'refused', message: 'You are not a member of this bus.' }];
    if (this.silent.has(bus)) return [503, { code: 'http_503', message: 'The relay is being updated.' }];
    const all = this.#events.get(bus) ?? [];
    if (request.method === 'GET') {
      const after = Number(url.searchParams.get('after') ?? 0);
      const page = all.filter(({ seq }) => seq > after).slice(0, Number(url.searchParams.get('limit') ?? 100));
      return [200, { data: page, next_after: page.at(-1)?.seq ?? after, standard }];
    }
    const { text, client_ref } = JSON.parse(body) as { text: string; client_ref: string };
    const known = all.find(({ ref }) => ref === client_ref);
    if (known !== undefined) return [201, { data: known }];
    if (this.refuse !== null) return [422, { code: 'not_standard', message: 'Refused.', problems: [this.refuse] }];
    const id = / - (TK-[A-Z0-9]{6})(?: - ABMS V\d)?$/.exec(text)?.[1];
    if (text.startsWith('🤖 CLAIM') && id !== undefined && all.some((one) => one.id === id && one.text.startsWith('🤖 CLAIM'))) {
      return [422, { code: 'not_standard', message: 'Refused.', problems: ['This task is already claimed by codex@anna.'] }];
    }
    return [201, { data: this.add(bus, text, client_ref) }];
  }
}
