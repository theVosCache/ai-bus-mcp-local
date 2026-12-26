import type { Outcome } from '../core/outcome.ts';
import { h, icon, type Child } from './dom.ts';

const byId = (id: string): HTMLElement => {
  const found = document.getElementById(id);
  if (found === null) throw new Error(`There is no #${id}.`);
  return found;
};

/* ---- what the user is told ---- */

let hide: ReturnType<typeof setTimeout> | undefined;

/** Something went as asked: it is said for a moment. A problem or a warning stays until the user closes it. */
export function tell({ kind, text }: Outcome): void {
  const [toast, notice] = [byId('toast'), byId('notice')];
  clearTimeout(hide);
  toast.hidden = kind !== 'done';
  notice.hidden = kind === 'done';
  if (kind === 'done') {
    toast.textContent = text;
    hide = setTimeout(() => { toast.hidden = true; }, 3500);
  } else {
    notice.className = `notice callout ${kind === 'failed' ? 'danger' : 'warn'}`;
    byId('notice-text').textContent = text;
  }
}

export const closeNotice = (): void => { byId('notice').hidden = true; };

/* ---- a question first ---- */

export interface Question {
  title: string;
  text?: string;
  button: string;
  danger?: boolean;
  /** More than a yes: the fields, and what is wrong with them when it may not go on yet. */
  fields?: Child[];
  check?: (form: HTMLFormElement) => string | null;
  /** Does it. When it fails the question stays, with what was typed. Null: there is nothing to tell. */
  run: (form: HTMLFormElement) => Promise<Outcome | null>;
}

const dialog = (): HTMLDialogElement => byId('ask') as HTMLDialogElement;
export const isAsking = (): boolean => document.querySelector('dialog[open]') !== null;

export function ask(question: Question): void {
  if (isAsking()) return;
  const problem = h('span', { class: 'err', id: 'ask-error', role: 'alert' });
  const submit = h('button', { class: question.danger === true ? 'btn danger' : 'btn primary' }, question.button) as HTMLButtonElement;
  const form = h('form', { class: 'card', novalidate: true },
    h('div', { class: 'card-head' }, h('div', {}, h('h2', { id: 'ask-title' }, question.title), question.fields !== undefined && question.text !== undefined && h('p', { id: 'ask-text' }, question.text))),
    h('div', { class: 'card-pad stack' }, question.fields ?? h('p', { class: 'muted', id: 'ask-text' }, question.text ?? ''), problem),
    h('div', { class: 'foot' }, h('button', { type: 'button', class: 'btn ghost', 'data-a': 'cancel' }, 'Cancel'), submit)) as HTMLFormElement;

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    const wrong = question.check?.(form) ?? null;
    problem.textContent = wrong ?? '';
    if (wrong !== null) {
      form.querySelector<HTMLElement>('input,textarea')?.focus();
      return;
    }
    // Once is enough, however often it is pressed.
    submit.disabled = true;
    void question.run(form).then((outcome) => {
      const isHere = form.isConnected && dialog().open;
      if (isHere && outcome?.kind === 'failed') {
        problem.textContent = outcome.text;
        submit.disabled = false;
        submit.focus();
        return;
      }
      if (isHere) dialog().close();
      if (outcome !== null) tell(outcome);
    });
  });
  // What was wrong is being corrected.
  form.addEventListener('input', () => { problem.textContent = ''; });
  dialog().replaceChildren(form);
  dialog().showModal();
  // Not on the button that does it, when there is no way back.
  (form.querySelector<HTMLElement>('input,textarea') ?? (question.danger === true ? form.querySelector<HTMLElement>('[data-a=cancel]') : submit))?.focus();
}

export const closeAsk = (): void => {
  dialog().close();
  dialog().replaceChildren();
};

/* ---- fields ---- */

export const field = (id: string, label: string, control: HTMLElement, hint = ''): HTMLElement => {
  control.id = id;
  if (hint !== '') control.setAttribute('aria-describedby', `${id}-hint`);
  return h('div', { class: 'field' }, h('label', { for: id }, label), control, hint !== '' && h('span', { class: 'hint', id: `${id}-hint` }, hint));
};
export const choice = (name: string, value: string, title: string, text: string, checked: boolean): HTMLElement => h('label', { class: 'tick' }, h('input', { type: 'radio', name, value, checked }), h('span', {}, h('b', {}, title), h('small', {}, text)));
export const closeIcon = (): SVGElement => icon('x', true);
