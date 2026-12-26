import type { CallAnswer, Json } from './bridge.ts';
import type { Driver, Item, Status } from './model.ts';

/** How an action went, in words for the user. `failed`: it was not done, so what was typed has to stay. */
export interface Outcome {
  kind: 'done' | 'warning' | 'failed';
  text: string;
}

const object = (value: unknown): Json => (typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Json) : {});
const texts = (value: unknown): string[] => (Array.isArray(value) ? value.filter((one): one is string => typeof one === 'string') : []);
const sentence = (text: string): string => (/[.!?]$/.test(text) ? text : `${text}.`);

/** What aibus answered to an action; `done` says what was done, such as `Reply posted`. */
export function outcome(answer: CallAnswer, done: string): Outcome {
  if (!answer.ok) {
    const { code, message, problems } = answer.error;
    // Nobody knows: aibus may still do it. Trying again could do it twice.
    if (code === 'lost') return { kind: 'failed', text: 'aibus stopped before it answered. It may still have been done, so look before you try again.' };
    if (code === 'timeout') return { kind: 'failed', text: 'aibus did not answer in time. It may still have been done, so look before you try again.' };
    if (code === 'not_connected') return { kind: 'failed', text: 'aibus does not answer now. Try again in a moment; nothing you typed is lost.' };
    // aibus's own words; its problems are mostly in the message already.
    return { kind: 'failed', text: [message, ...problems.filter((problem) => !message.includes(problem))].join(' ') };
  }

  // On a remote bus the remote decides, or it has not heard of it yet.
  const remote = object(answer.result['remote']);
  if (remote['state'] === 'refused') return { kind: 'failed', text: ['The remote refused it, so it does not count.', ...texts(remote['problems'])].join(' ') };
  if (remote['state'] === 'queued') return { kind: 'warning', text: `${done}, but not sent yet: the remote does not answer. aibus sends it as soon as it does.` };
  const warnings = texts(answer.result['warnings']);
  return warnings.length > 0 ? { kind: 'warning', text: [sentence(done), ...warnings].join(' ') } : { kind: 'done', text: done };
}

export interface May {
  reply: boolean;
  close: boolean;
  merge: boolean;
  /** Closing needs a reason: nobody answered this question. */
  reason: boolean;
}

/** What the message standard lets the user do in an open thread. aibus still decides; this keeps away what it always refuses. */
export function may(item: Item, status: Status): May {
  const own = item.poster.endsWith(`@${status.person}`);
  const isCheck = item.type === 'CHECK IN REQUEST';
  const finished = ['done', 'cancelled', 'closed', 'merged'].includes(item.state);
  const standard = status.buses.find(({ name }) => name === item.bus)?.standard ?? 1;
  return {
    reply: item.type !== 'PR' && !isCheck,
    close: own && !isCheck && !finished,
    merge: own && item.type === 'PR' && !finished,
    reason: item.type === 'ASK' && item.state === 'open' && standard > 1,
  };
}

/**
 * The settings to send from the form of a remote: only what changed. A secret, and a setting whose value is not known, are kept when they are
 * left empty; an optional one that is emptied is removed. Throws the label of the first setting that is needed and empty.
 */
export function changedSettings(driver: Driver, before: Readonly<Record<string, string>> | null, typed: Readonly<Record<string, string>>): Record<string, string> {
  const changed: Record<string, string> = {};
  for (const { key, label, required, secret } of driver.settings) {
    const value = (typed[key] ?? '').trim();
    if (before === null) {
      if (value === '' && required) throw new Error(`${label} is needed.`);
      if (value !== '') changed[key] = value;
      continue;
    }
    const old = secret ? undefined : before[key];
    if (value === '' && required && old !== undefined) throw new Error(`${label} is needed.`);
    if (value !== '' ? value !== old : old !== undefined) changed[key] = value;
  }
  return changed;
}
