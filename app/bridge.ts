import { ipcMain, type IpcMainEvent, type IpcMainInvokeEvent, type WebContents } from 'electron';
import type { CallAnswer } from '../core/bridge.ts';
import { checkCall } from '../core/calls.ts';
import { AibusError } from '../core/errors.ts';
import type { Link } from '../core/link.ts';
import { CALL, EVENT, RETRY, STATE, STATE_CHANGED } from './channels.ts';
import { ORIGIN } from './pages.ts';

/** Between the pages and core: only for our own page, and only for the calls on the list. */
export function connectBridge(link: Link, page: () => WebContents | null): void {
  const ours = (event: IpcMainEvent | IpcMainInvokeEvent): boolean => event.senderFrame !== null && event.senderFrame.origin === ORIGIN && event.senderFrame.parent === null;

  ipcMain.handle(CALL, async (event, method: unknown, params: unknown): Promise<CallAnswer> => {
    try {
      if (!ours(event)) throw new AibusError('not_allowed', 'This page may not talk to aibus.');
      const call = checkCall(method, params);
      return { ok: true, result: await link.call(call.method, call.params, call.timeout) };
    } catch (error) {
      return { ok: false, error: error instanceof AibusError ? { code: error.code, message: error.message, problems: error.problems } : { code: 'internal', message: 'The app made a mistake.', problems: [] } };
    }
  });
  ipcMain.handle(STATE, (event) => (ours(event) ? link.state : null));
  ipcMain.on(RETRY, (event) => {
    if (ours(event)) link.retry();
  });

  link.onState = (state) => page()?.send(STATE_CHANGED, state);
  link.onEvent = (event) => page()?.send(EVENT, event);
}
