/** aibus answered with an error, or did not answer. `code` is aibus's own (`refused`, `not_standard`, ...) or one of the app's. */
export class AibusError extends Error {
  readonly code: string;
  readonly problems: string[];

  constructor(code: string, message: string, problems: string[] = []) {
    super(message);
    this.name = 'AibusError';
    this.code = code;
    this.problems = problems;
  }
}

/** The app's own codes, next to aibus's. */
export const TIMEOUT = 'timeout';
/** Nothing was sent. */
export const NOT_CONNECTED = 'not_connected';
/** It was sent, and the connection went before the answer: nobody knows whether it was done. */
export const LOST = 'lost';
export const isGone = (code: string): boolean => code === NOT_CONNECTED || code === LOST;
export const NOT_ALLOWED = 'not_allowed';
