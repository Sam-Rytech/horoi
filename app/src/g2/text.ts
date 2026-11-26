// Text helpers for the 576x288 monochrome display.
// Simulator caps a text payload at 999 bytes (real device: 1,000 chars on
// create/rebuild, 2,000 on upgrade). We guard at 999 UTF-8 bytes everywhere.

export const MAX_TEXT_BYTES = 999;
const enc = new TextEncoder();

export function bytes(s: string): number {
  return enc.encode(s).length;
}

/** Cut a string to at most `max` UTF-8 bytes without splitting a code point. */
export function cutBytes(s: string, max: number, ellipsis = '…'): string {
  if (bytes(s) <= max) return s;
  const room = max - bytes(ellipsis);
  let out = '';
  let used = 0;
  for (const ch of s) {
    const b = bytes(ch);
    if (used + b > room) break;
    out += ch;
    used += b;
  }
  return out + ellipsis;
}

/** Guard a whole payload: trims trailing lines first, then hard-cuts. */
export function guard(s: string, max = MAX_TEXT_BYTES): string {
  if (bytes(s) <= max) return s;
  const lines = s.split('\n');
  while (lines.length > 1 && bytes(lines.join('\n')) > max) lines.pop();
  return cutBytes(lines.join('\n'), max);
}

/** Clip a line to a character budget (display width proxy). */
export function clip(s: string, maxChars: number): string {
  const chars = [...s];
  return chars.length <= maxChars ? s : chars.slice(0, Math.max(0, maxChars - 1)).join('') + '…';
}

/** Put `left` and `right` on one line separated by spaces, within `width` chars. */
export function spread(left: string, right: string, width: number): string {
  const l = [...left].length;
  const r = [...right].length;
  const gap = Math.max(1, width - l - r);
  return clip(left, width - r - 1) + ' '.repeat(gap) + right;
}

export function lines(...ls: (string | false | null | undefined)[]): string {
  return ls.filter((l): l is string => typeof l === 'string').join('\n');
}

/** Text progress bar, e.g. bar(0.42, 24) → "━━━━━━━━━━──────────────". */
export function bar(frac: number, width: number, on = '━', off = '─'): string {
  const f = Math.max(0, Math.min(1, Number.isFinite(frac) ? frac : 0));
  const n = Math.round(f * width);
  return on.repeat(n) + off.repeat(width - n);
}

// ---- number formatting ----

export function num(n: number, digits = 0): string {
  if (!Number.isFinite(n)) return '—';
  return n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function money(n: number, digits = 0, sym = '$'): string {
  if (!Number.isFinite(n)) return '—';
  const sign = n < 0 ? '−' : '';
  return `${sign}${sym}${num(Math.abs(n), digits)}`;
}

export function signed(n: number, digits = 1, sym = '$'): string {
  if (!Number.isFinite(n)) return '—';
  return (n >= 0 ? '+' : '−') + sym + num(Math.abs(n), digits);
}

export function pct(n: number, digits = 1): string {
  if (!Number.isFinite(n)) return '—';
  return (n < 0 ? '−' : '') + num(Math.abs(n), digits) + '%';
}

export function ago(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  return `${Math.round(m / 60)} h`;
}
