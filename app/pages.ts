import fs from 'node:fs/promises';
import path from 'node:path';
import { protocol, session, shell, type WebContents } from 'electron';

/** The pages have an address of their own, so they are one origin and no other file of the computer is in reach. */
export const ORIGIN = 'app://aibus';

const TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.woff2': 'font/woff2',
};

// data: is for the arrow of a select, which is in the style sheet.
const POLICY = "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

/** Before the app is ready. */
export function registerPages(): void {
  protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true } }]);
}

/** Serves the pages, and closes every other way out of them: the internet, permissions and other pages. */
export async function servePages(folder: string): Promise<void> {
  protocol.handle('app', async (request) => {
    const { host, pathname } = new URL(request.url);
    const file = path.join(folder, path.normalize(decodeURIComponent(pathname)));
    const type = TYPES[path.extname(file)];
    if (host !== 'aibus' || type === undefined || !file.startsWith(folder + path.sep)) return new Response('Not found', { status: 404 });
    try {
      return new Response(new Uint8Array(await fs.readFile(file)), { headers: { 'content-type': type, 'content-security-policy': POLICY, 'x-content-type-options': 'nosniff' } });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });

  const ses = session.defaultSession;
  // WebRTC asks neither the policy nor onBeforeRequest. Its UDP is off in keepInside(); its TCP, as everything else, goes to a proxy that
  // is not there.
  await ses.setProxy({ mode: 'fixed_servers', proxyRules: 'http://127.0.0.1:1', proxyBypassRules: '<-loopback>' });
  ses.webRequest.onBeforeRequest((details, answer) => {
    answer({ cancel: !/^(app|data|devtools):/.test(details.url) });
  });
  // The copy buttons write to the clipboard; the pages get no other permission.
  ses.setPermissionCheckHandler((_contents, permission) => permission === 'clipboard-sanitized-write');
  ses.setPermissionRequestHandler((_contents, permission, answer) => {
    answer(permission === 'clipboard-sanitized-write');
  });
}

/** A page stays where it is; a web link that was clicked opens in the user's browser. */
export function keepInside(contents: WebContents): void {
  contents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp');
  contents.on('will-navigate', (event) => {
    event.preventDefault();
  });
  contents.on('will-attach-webview', (event) => {
    event.preventDefault();
  });
  contents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
}
