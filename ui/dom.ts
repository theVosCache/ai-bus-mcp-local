// The pages are built from elements, never from HTML text: whatever a message says, it stays text.

export type Child = Node | string | null | false | Child[];
export type Attributes = Record<string, string | number | boolean | null>;

const SVG = 'http://www.w3.org/2000/svg';

function fill<T extends Element>(element: T, attributes: Attributes, children: Child[]): T {
  for (const [name, value] of Object.entries(attributes)) {
    if (value !== null && value !== false) element.setAttribute(name, value === true ? '' : String(value));
  }
  for (const child of children.flat(9) as (Node | string | null | false)[]) {
    if (child !== null && child !== false && child !== '') element.append(child);
  }
  return element;
}

export const h = (tag: string, attributes: Attributes = {}, ...children: Child[]): HTMLElement => fill(document.createElement(tag), attributes, children);

export const icon = (name: string, small = false): SVGElement => fill(document.createElementNS(SVG, 'svg'), { class: small ? 'i sm' : 'i', 'aria-hidden': 'true' }, [fill(document.createElementNS(SVG, 'use'), { href: `#i-${name}` }, [])]);

const keyOf = (node: Node): string | null => (node instanceof Element ? node.getAttribute('data-key') : null);
const alike = (a: Node, b: Node): boolean => a.nodeName === b.nodeName && keyOf(a) === keyOf(b);

/**
 * Makes what is on screen the same as what was just built, and leaves everything that did not change alone: the focus, a selection, how far
 * a list is scrolled and what is typed in a field stay. Elements with a `data-key` keep their element when they move.
 */
export function update(shown: Element, wanted: Element): void {
  for (const { name } of [...shown.attributes]) {
    if (!wanted.hasAttribute(name)) shown.removeAttribute(name);
  }
  for (const { name, value } of [...wanted.attributes]) {
    if (shown.getAttribute(name) !== value) shown.setAttribute(name, value);
  }

  const keyed = new Map<string, Node>();
  for (const child of shown.childNodes) {
    const key = keyOf(child);
    if (key !== null) keyed.set(key, child);
  }
  let at: ChildNode | null = shown.firstChild;
  for (const next of [...wanted.childNodes]) {
    const key = keyOf(next);
    // What stood here but is not wanted here anymore, such as a thread that was closed: gone first, so its neighbours do not have to move.
    while (at !== null && keyOf(at) !== null && key !== keyOf(at) && !isWanted(wanted, at)) at = drop(at);
    const kept = key === null ? (at !== null && alike(at, next) ? at : null) : (keyed.get(key) ?? null);
    if (kept === null || !alike(kept, next)) {
      shown.insertBefore(next, at);
      continue;
    }
    if (kept === at) at = at.nextSibling;
    else move(shown, kept, at);
    if (kept instanceof Element && next instanceof Element) update(kept, next);
    else if (kept.nodeValue !== next.nodeValue) kept.nodeValue = next.nodeValue;
  }
  while (at !== null) at = drop(at);
}

/** To another place in the same parent. insertBefore() takes an element out of the page for a moment, and with it the focus and how far it is scrolled. */
function move(parent: Element, node: Node, before: Node | null): void {
  parent.moveBefore(node, before);
}

const wantedKeys = new WeakMap<Element, Set<string>>();

function isWanted(wanted: Element, node: Node): boolean {
  let keys = wantedKeys.get(wanted);
  if (keys === undefined) {
    keys = new Set([...wanted.childNodes].map(keyOf).filter((key) => key !== null));
    wantedKeys.set(wanted, keys);
  }
  return keys.has(keyOf(node) ?? '');
}

function drop(node: ChildNode): ChildNode | null {
  const next = node.nextSibling;
  node.remove();
  return next;
}
