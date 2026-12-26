import { h } from './dom.ts';

const KEYS: [string, [string, string][]][] = [
  ['Everywhere', [['Move in the list', '↑ ↓'], ['Next bus, or all', 'b'], ['Sync now', 'Shift R'], ['Restart aibus', 'Shift S']]],
  ['Open and Closed', [['Read the thread; ↑ ↓ then scroll', 'Enter'], ['Back to the list', 'Esc']]],
  ['Open', [['Reply', 'r'], ['Close thread', 'c'], ['Mark a PR as merged', 'm']]],
  ['Agents', [['Ask to check in', 'k']]],
  ['History', [['Earlier or later day', '← →'], ['Clean up closed threads', 'p']]],
  ['Buses', [['Open the bus', 'Enter'], ['Add a bus', 'a'], ['Make default', 's'], ['Remove', 'd']]],
  ['One bus', [['Edit where it lives', 'e'], ['Put on a remote', 'r'], ['Check the remote', 't'], ['Sync this bus', 's'], ['Make local', 'x'], ['Back to all buses', 'Esc']]],
  ['In the menu', [['Open, Closed, Agents, History, Buses', '⌘1 to ⌘5'], ['Next bus, or all', '⌘B'], ['Earlier or later day', '⌘[ ⌘]'], ['Add a bus', '⌘N'], ['Sync now', '⇧⌘S']]],
];

export const keyList = (): HTMLElement[] => KEYS.flatMap(([where, keys]) => [h('h3', {}, where), h('dl', { class: 'keys' }, keys.map(([what, key]) => h('div', {}, h('dt', {}, what), h('dd', {}, key))))]);
