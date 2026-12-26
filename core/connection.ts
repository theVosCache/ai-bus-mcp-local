import net from 'node:net';
import type { AibusEvent, Json } from './bridge.ts';
import { AibusError, NOT_CONNECTED, TIMEOUT } from './errors.ts';
import { LineReader } from './lines.ts';

interface Waiting {
  resolve: (result: Json) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);

/** One connection to the aibus service: requests with their answers, and events. It does not connect again by itself. */
export class Connection {
  /** What an event does. */
  onEvent: (event: AibusEvent) => void = () => undefined;
  /** Runs once, when the connection is gone (also after close()). */
  onClose: () => void = () => undefined;

  readonly #socket: net.Socket;
  readonly #lines = new LineReader();
  readonly #waiting = new Map<number, Waiting>();
  #nextId = 1;
  #closed = false;

  private constructor(socket: net.Socket) {
    this.#socket = socket;
    socket.on('data', (chunk: Buffer) => {
      this.#read(chunk);
    });
    socket.on('error', () => undefined); // 'close' follows
    socket.on('close', () => {
      this.#ended();
    });
  }

  static open(path: string, timeout = 2000): Promise<Connection> {
    return new Promise((resolve, reject) => {
      const socket = net.connect(path);
      const timer = setTimeout(() => socket.destroy(new Error(`No answer from ${path}.`)), timeout);
      socket.once('error', (error) => {
        clearTimeout(timer);
        reject(error);
      });
      socket.once('connect', () => {
        clearTimeout(timer);
        socket.removeAllListeners('error');
        resolve(new Connection(socket));
      });
    });
  }

  get closed(): boolean {
    return this.#closed;
  }

  call(method: string, params: Json = {}, timeout = 15_000): Promise<Json> {
    if (this.#closed) return Promise.reject(new AibusError(NOT_CONNECTED, 'There is no connection to aibus now.'));

    const id = this.#nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#waiting.delete(id);
        reject(new AibusError(TIMEOUT, `aibus did not answer ${method} within ${timeout / 1000} seconds.`));
      }, timeout);
      this.#waiting.set(id, { resolve, reject, timer });
      this.#socket.write(`${JSON.stringify({ id, method, params })}\n`);
    });
  }

  close(): void {
    this.#socket.destroy();
  }

  #read(chunk: Buffer): void {
    let lines: string[];
    try {
      lines = this.#lines.push(chunk);
    } catch {
      this.close();
      return;
    }
    for (const line of lines) {
      let message: unknown;
      try {
        message = JSON.parse(line);
      } catch {
        continue; // not ours to repair; a request that waits for it times out
      }
      if (isObject(message)) this.#receive(message);
    }
  }

  #receive(message: Json): void {
    if (typeof message['event'] === 'string') {
      this.onEvent({ event: message['event'], data: isObject(message['data']) ? message['data'] : {} });
      return;
    }
    const id = message['id'];
    const waiting = typeof id === 'number' ? this.#waiting.get(id) : undefined;
    if (typeof id !== 'number' || waiting === undefined) return; // an answer that came after its timeout

    this.#waiting.delete(id);
    clearTimeout(waiting.timer);
    const error = message['error'];
    if (isObject(error)) {
      const problems = Array.isArray(error['problems']) ? error['problems'].map(String) : [];
      waiting.reject(new AibusError(typeof error['code'] === 'string' ? error['code'] : 'internal', typeof error['message'] === 'string' ? error['message'] : 'aibus gave an error.', problems));
    } else {
      waiting.resolve(isObject(message['result']) ? message['result'] : {});
    }
  }

  #ended(): void {
    if (this.#closed) return;
    this.#closed = true;
    for (const { reject, timer } of this.#waiting.values()) {
      clearTimeout(timer);
      reject(new AibusError(NOT_CONNECTED, 'aibus stopped before it answered.'));
    }
    this.#waiting.clear();
    this.onClose();
  }
}
