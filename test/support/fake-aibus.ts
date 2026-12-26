import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type { Home } from '../../core/home.ts';

type Params = Record<string, unknown>;
type Answer = { result: unknown } | { error: { code: string; message: string; problems?: string[] } } | null;

/** A set-up home in a new temporary folder, removed by `clean`. With its own .env, so aibus does not read the one in ~/.ai-bus. */
export function temporaryHome(): Home & { clean: () => void } {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'aib-'));
  fs.writeFileSync(path.join(folder, '.env'), 'AIBUS_PERSON=tester\nAIBUS_SETUP_EXECUTED=true\n');
  return { folder, socket: path.join(folder, 'aibus.sock'), custom: true, clean: () => { fs.rmSync(folder, { recursive: true, force: true }); } };
}

/** An aibus that is not one: it answers on a socket what a test tells it to. */
export class FakeAibus {
  version = '0.6.0';
  api = 2;
  readonly asked: { method: string; params: Params }[] = [];
  /** The calls that got no answer, by method, for a test that answers later. */
  readonly unanswered = new Map<string, number[]>();
  readonly sockets = new Set<net.Socket>();
  /** Answers of a test, by method; null means no answer at all. */
  readonly answers = new Map<string, (params: Params) => Answer>();
  /** The events of `history`: `day` picks one day, as aibus 0.6.0 does. */
  events: { event: number; created_at: string }[] = [];
  readonly #server: net.Server;

  constructor() {
    this.#server = net.createServer((socket) => {
      this.sockets.add(socket);
      let buffer = '';
      socket.on('error', () => undefined);
      socket.on('close', () => this.sockets.delete(socket));
      socket.on('data', (chunk) => {
        buffer += chunk.toString();
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const line of lines) this.#answer(socket, JSON.parse(line) as { id: number; method: string; params: Params });
      });
    });
  }

  listen(socket: string): Promise<void> {
    return new Promise((resolve) => this.#server.listen(socket, resolve));
  }

  stop(): Promise<void> {
    for (const socket of this.sockets) socket.destroy();
    return new Promise((resolve) => this.#server.close(() => { resolve(); }));
  }

  send(message: unknown): void {
    for (const socket of this.sockets) socket.write(`${JSON.stringify(message)}\n`);
  }

  #answer(socket: net.Socket, { id, method, params }: { id: number; method: string; params: Params }): void {
    this.asked.push({ method, params });
    const own = this.answers.get(method);
    const answer = own === undefined ? this.#usual(method, params) : own(params);
    if (answer === null) this.unanswered.set(method, [...(this.unanswered.get(method) ?? []), id]);
    else socket.write(`${JSON.stringify({ id, ...answer })}\n`);
  }

  #usual(method: string, params: Params): Answer {
    switch (method) {
      case 'hello':
        return params['api'] === this.api
          ? { result: { api: this.api, version: this.version, service: { pid: 1, started_at: '2026-12-26T09:00:00Z' } } }
          : { error: { code: 'invalid', message: `The aibus service speaks API version ${this.api}, not ${String(params['api'])}.` } };
      case 'subscribe':
        return { result: { subscribed: true } };
      case 'status':
        return { result: { version: this.version, buses: [{ name: 'local', default: true, standard: 2 }] } };
      case 'message.list':
        return { result: { items: [] } };
      case 'history': {
        const { day, limit } = params;
        if (day === undefined) return { result: { events: this.events.slice(0, typeof limit === 'number' ? limit : 100) } };
        if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return { error: { code: 'invalid', message: 'day is a date, such as 2026-12-26.' } };
        const events = this.events.filter((event) => event.created_at.startsWith(day));
        return { result: { events: typeof limit === 'number' ? events.slice(0, limit) : events } };
      }
      default:
        return { error: { code: 'not_found', message: `The aibus service has no method '${method}'.` } };
    }
  }
}

/** Waits until something is so. */
export async function until(what: string, check: () => boolean, ms = 5000): Promise<void> {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error(`Waited too long until ${what}.`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}
