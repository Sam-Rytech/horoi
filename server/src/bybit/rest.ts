import { createHmac } from 'node:crypto';
import { httpFetch } from '../net.js';

// Signed Bybit v5 REST client. Demo keys only work on api-demo.bybit.com.
// Never log the signed headers (gotcha #9).

export interface BybitCreds {
  key: string;
  secret: string;
  baseUrl: string; // e.g. https://api-demo.bybit.com
}

export interface BybitResponse<T = any> {
  retCode: number;
  retMsg: string;
  result: T;
  time: number;
}

export class BybitError extends Error {
  constructor(
    public path: string,
    public retCode: number,
    public retMsg: string,
  ) {
    super(`Bybit ${path} → ${retCode}: ${retMsg}`);
  }
}

const RECV_WINDOW = '5000';

export class BybitRest {
  /** Bybit server time − local time. Bybit rejects requests stamped >1 s ahead of its clock. */
  private clockOffset = 0;

  constructor(private creds: BybitCreds) {}

  private now(): string {
    return String(Date.now() + this.clockOffset);
  }

  /** Measure the offset against /v5/market/time (unsigned). */
  async syncClock(): Promise<number> {
    const t0 = Date.now();
    const res = await httpFetch(this.creds.baseUrl + '/v5/market/time');
    const j = (await res.json()) as { time?: number };
    const t1 = Date.now();
    if (j.time) this.clockOffset = j.time - Math.round((t0 + t1) / 2) - 200; // stay slightly behind
    return this.clockOffset;
  }

  private sign(ts: string, payload: string): string {
    return createHmac('sha256', this.creds.secret)
      .update(ts + this.creds.key + RECV_WINDOW + payload)
      .digest('hex');
  }

  private headers(ts: string, payload: string): Record<string, string> {
    return {
      'X-BAPI-API-KEY': this.creds.key,
      'X-BAPI-TIMESTAMP': ts,
      'X-BAPI-RECV-WINDOW': RECV_WINDOW,
      'X-BAPI-SIGN': this.sign(ts, payload),
      'Content-Type': 'application/json',
    };
  }

  /** Raw call; returns the envelope without throwing on retCode != 0. */
  async raw<T = any>(
    method: 'GET' | 'POST',
    path: string,
    params: Record<string, unknown> = {},
    retried = false,
  ): Promise<BybitResponse<T>> {
    const ts = this.now();
    let url = this.creds.baseUrl + path;
    let body: string | undefined;
    let payload: string;
    if (method === 'GET') {
      const qs = new URLSearchParams(
        Object.entries(params)
          .filter(([, v]) => v !== undefined && v !== null)
          .map(([k, v]) => [k, String(v)]),
      ).toString();
      payload = qs;
      if (qs) url += '?' + qs;
    } else {
      body = JSON.stringify(params);
      payload = body;
    }
    const res = await httpFetch(url, { method, headers: this.headers(ts, payload), body });
    const text = await res.text();
    let json: BybitResponse<T>;
    try {
      json = JSON.parse(text);
    } catch {
      throw new BybitError(path, res.status, `HTTP ${res.status}: ${text.slice(0, 200)}`);
    }
    if (json.retCode === 10002 && !retried) {
      // Timestamp outside recv_window: resync the clock once and retry.
      await this.syncClock();
      return this.raw<T>(method, path, params, true);
    }
    return json;
  }

  /** Call that throws BybitError on retCode != 0. */
  async call<T = any>(method: 'GET' | 'POST', path: string, params: Record<string, unknown> = {}): Promise<T> {
    const r = await this.raw<T>(method, path, params);
    if (r.retCode !== 0) throw new BybitError(path, r.retCode, r.retMsg);
    return r.result;
  }

  // ---- typed helpers used by the server ----

  positions(symbol?: string) {
    return this.call<{ list: BybitPosition[] }>('GET', '/v5/position/list', {
      category: 'linear',
      ...(symbol ? { symbol } : { settleCoin: 'USDT' }),
    });
  }

  wallet() {
    return this.call<{ list: BybitWallet[] }>('GET', '/v5/account/wallet-balance', { accountType: 'UNIFIED' });
  }
}

export interface BybitPosition {
  symbol: string;
  side: 'Buy' | 'Sell' | '';
  size: string;
  avgPrice: string;
  markPrice: string;
  liqPrice: string;
  unrealisedPnl: string;
  positionIM?: string;
  positionBalance?: string;
  leverage: string;
  stopLoss: string;
  takeProfit: string;
  tradeMode: number; // 0 cross, 1 isolated
  positionIdx: number;
  updatedTime: string;
}

export interface BybitWallet {
  accountType: string;
  totalEquity: string;
  totalWalletBalance: string;
  totalAvailableBalance: string;
  coin: { coin: string; equity: string; walletBalance: string; unrealisedPnl: string }[];
}

/** Signature for private WS auth: HMAC_SHA256(secret, "GET/realtime" + expires). */
export function wsAuthArgs(key: string, secret: string, ttlMs = 10_000): [string, number, string] {
  const expires = Date.now() + ttlMs;
  const sig = createHmac('sha256', secret).update('GET/realtime' + expires).digest('hex');
  return [key, expires, sig];
}

export function credsFromEnv(): BybitCreds {
  const key = process.env.BYBIT_KEY ?? '';
  const secret = process.env.BYBIT_SECRET ?? '';
  if (!key || !secret) throw new Error('BYBIT_KEY / BYBIT_SECRET missing. Put them in .env (demo keys only).');
  return { key, secret, baseUrl: process.env.BYBIT_REST ?? 'https://api-demo.bybit.com' };
}
