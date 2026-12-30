import type { Item, Status, Watcher } from './model.ts';

// What the lists show, worked out as `aibus tui` does it (`BusData` in aibus).

const FINISHED = ['done', 'cancelled', 'closed', 'merged'];
const CHECK_IN = 'CHECK IN REQUEST';
const ORDER: Readonly<Record<string, number>> = { claimed: 0, open: 1, answered: 2 };

export interface AgentRow {
  agent: string;
  bus: string;
  elsewhere: boolean;
  /** Null for an agent elsewhere, and for one from here that is not connected at the moment. */
  session: string | null;
  lastSeenAt: string | null;
  holds: string[];
  waits: string[];
  isAsked: boolean;
}

export type Items = ReadonlyMap<string, readonly Item[]>;

const newest = (a: string, b: string): number => Date.parse(b) - Date.parse(a);

/** The items of the bus shown, or of every bus, in the order of the buses. */
const on = (items: Items, status: Status, bus: string | null): Item[] => status.buses.filter(({ name }) => bus === null || name === bus).flatMap(({ name }) => items.get(name) ?? []);

/** An answered ASK still waits for its poster, but an answered CHECK IN REQUEST is over. */
const isOpen = (item: Item): boolean => !FINISHED.includes(item.state) && !(item.type === CHECK_IN && item.state === 'answered');

/** Claimed first, then open, then answered; within those the last changed first. */
export const openItems = (items: Items, status: Status, bus: string | null): Item[] =>
  on(items, status, bus).filter(isOpen).sort((a, b) => (ORDER[a.state] ?? 3) - (ORDER[b.state] ?? 3) || newest(a.updatedAt, b.updatedAt));

/** The last finished first. An answered CHECK IN REQUEST is in neither list. */
export const closedItems = (items: Items, status: Status, bus: string | null): Item[] =>
  on(items, status, bus).filter((item) => FINISHED.includes(item.state)).sort((a, b) => newest(a.updatedAt, b.updatedAt));

/**
 * A CHECK IN REQUEST that the agent did not answer yet. One from before it joined or answered another one does not count anymore, although
 * aibus leaves it open: the agent was there after it. When it answered is not known: `updatedAt` is when the answer came in here.
 */
export function isAsked(items: Items, { agent, bus, joinedAt }: Watcher): boolean {
  const requests = (items.get(bus) ?? []).filter((item) => item.type === CHECK_IN && item.addressedTo === agent);
  const signs = [joinedAt ?? '', ...requests.filter(({ state }) => state === 'answered').map(({ createdAt }) => createdAt)].map((time) => Date.parse(time));
  return requests.some(({ state, createdAt }) => state === 'open' && !signs.some((sign) => Date.parse(createdAt) < sign));
}

/** The session here with which an agent watches a bus. */
export const sessionOf = (status: Status, { agent, bus }: Watcher): string | null => status.sessions.findLast((session) => session.agent === agent && session.watching.includes(bus))?.id ?? null;

/** One row per agent and bus it watches: what it holds (tasks and review places) and what is open and addressed to it. */
export function agentRows(items: Items, status: Status, bus: string | null): AgentRow[] {
  const holds = new Map<string, Item[]>();
  const waits = new Map<string, Item[]>();
  const add = (to: Map<string, Item[]>, agent: string, item: Item): void => {
    to.set(agent, [...(to.get(agent) ?? []), item]);
  };
  for (const item of on(items, status, bus).filter(isOpen)) {
    if (item.holder !== null) add(holds, item.holder, item);
    for (const reviewer of item.places) add(holds, reviewer, item);
    if (item.addressedTo !== null && item.state === 'open' && item.type !== CHECK_IN) add(waits, item.addressedTo, item);
  }
  const names = (found: Item[] | undefined, of: string): string[] => (found ?? []).map((item) => (item.bus === of ? item.id : `${item.bus}/${item.id}`));

  return status.watchers.filter((watcher) => bus === null || watcher.bus === bus).map((watcher) => ({
    agent: watcher.agent,
    bus: watcher.bus,
    elsewhere: watcher.elsewhere,
    session: sessionOf(status, watcher),
    lastSeenAt: watcher.lastSeenAt,
    holds: names(holds.get(watcher.agent), watcher.bus),
    waits: names(waits.get(watcher.agent), watcher.bus),
    isAsked: isAsked(items, watcher),
  }));
}
