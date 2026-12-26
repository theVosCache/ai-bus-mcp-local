import { h } from './dom.ts';

const KEYS: [string, [string, string][]][] = [
  ['Everywhere', [['Move in the list', '↑ ↓'], ['Next bus, or all', 'b']]],
  ['Open and Closed', [['Read the thread; ↑ ↓ then scroll', 'Enter'], ['Back to the list', 'Esc']]],
  ['History', [['Earlier or later day', '← →']]],
  ['Buses', [['Open the bus', 'Enter'], ['Back to all buses', 'Esc']]],
  ['In the menu', [['Open, Closed, Agents, History, Buses', '⌘1 to ⌘5'], ['Next bus, or all', '⌘B'], ['Earlier or later day', '⌘[ ⌘]']]],
];

export const keyList = (): HTMLElement[] => KEYS.flatMap(([where, keys]) => [h('h3', {}, where), h('dl', { class: 'keys' }, keys.map(([what, key]) => h('div', {}, h('dt', {}, what), h('dd', {}, key))))]);
