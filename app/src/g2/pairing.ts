// Pairing: the glasses show a 6-digit code; the user sends `/pair <code>` to the
// app's Telegram bot; the server answers with a device token we keep in storage.

import { storageGet, storageSet } from './bridge';
import type { Screen } from './screen';
import { lines } from './text';

const TOKEN_KEY = 'deviceToken';

export const getDeviceToken = () => storageGet(TOKEN_KEY);
export const setDeviceToken = (t: string) => storageSet(TOKEN_KEY, t);
export const clearDeviceToken = () => storageSet(TOKEN_KEY, '');

export function pairingScreen(opts: { app: string; bot: string; code?: string; status?: string }): Screen {
  const code = opts.code ? opts.code.replace(/(\d{3})(\d{3})/, '$1 $2') : '……';
  return {
    key: 'pairing',
    boxes: [
      {
        id: 1,
        name: 'pair-title',
        x: 24,
        y: 16,
        w: 528,
        h: 40,
        content: `${opts.app.toUpperCase()} · PAIR THESE GLASSES`,
      },
      {
        id: 2,
        name: 'pair-code',
        x: 24,
        y: 72,
        w: 528,
        h: 120,
        border: 1,
        padding: 12,
        capture: true,
        content: lines(`In Telegram, open ${opts.bot}`, `and send:  /pair ${code}`),
      },
      {
        id: 3,
        name: 'pair-status',
        x: 24,
        y: 208,
        w: 528,
        h: 64,
        color: 3,
        content: lines(opts.status ?? 'Waiting for Telegram…', 'Code expires in 10 min · Double-tap = exit'),
      },
    ],
  };
}
