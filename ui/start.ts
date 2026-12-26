import type { LinkState } from '../core/bridge.ts';

const element = (id: string): HTMLElement => {
  const found = document.getElementById(id);
  if (found === null) throw new Error(`There is no #${id}.`);
  return found;
};
const write = (id: string, text: string): void => {
  element(id).textContent = text;
};

const STEPS = { socket: 'Looking for aibus', programs: 'Asking your shell where aibus is', starting: 'Starting aibus' };

/** The start screen: how far connecting is, or why it is not possible. */
export function showStart(state: LinkState): void {
  // Connected, but the buses are not loaded yet: that is still a part of connecting.
  const card = state.at === 'problem' ? state.reason : state.at === 'connected' ? 'looking' : state.at;
  for (const other of document.querySelectorAll<HTMLElement>('[data-state]')) other.hidden = other.dataset['state'] !== card;

  if (state.at === 'looking') write('step', STEPS[state.step]);
  if (state.at === 'connected') write('step', 'Loading your buses');
  if (state.at === 'problem') {
    write('said', state.said ?? '');
    write('has', state.has === undefined ? 'Your aibus is too old.' : `You have aibus ${state.has}.`);
    write('needs', state.needs ?? '');
  }
}
