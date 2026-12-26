import { contextBridge, ipcRenderer } from 'electron';
import type { AibusEvent, Bridge, CallAnswer, LinkState, MenuChoice } from '../core/bridge.ts';
import { CALL, EVENT, MENU, RETRY, STATE, STATE_CHANGED } from './channels.ts';

// Never ipcRenderer itself: the page gets these functions and nothing else.
const bridge: Bridge = {
  call: (method, params = {}) => ipcRenderer.invoke(CALL, method, params) as Promise<CallAnswer>,
  state: () => ipcRenderer.invoke(STATE) as Promise<LinkState>,
  retry: () => {
    ipcRenderer.send(RETRY);
  },
  onState: (run) => {
    ipcRenderer.on(STATE_CHANGED, (_event, state: LinkState) => {
      run(state);
    });
  },
  onEvent: (run) => {
    ipcRenderer.on(EVENT, (_event, event: AibusEvent) => {
      run(event);
    });
  },
  onMenu: (run) => {
    ipcRenderer.on(MENU, (_event, choice: MenuChoice) => {
      run(choice);
    });
  },
};

contextBridge.exposeInMainWorld('aibus', bridge);
