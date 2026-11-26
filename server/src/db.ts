// SQLite via Node's built-in node:sqlite (no native build step on Windows or Fly).
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const path = process.env.DB_PATH ?? './data/horoi.db';
mkdirSync(dirname(path), { recursive: true });

export const db = new DatabaseSync(path);
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS devices (
    token      TEXT PRIMARY KEY,
    chat_id    INTEGER NOT NULL,
    label      TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    last_seen  INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS rule_config (
    chat_id INTEGER PRIMARY KEY,
    json    TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sod_equity (
    day     TEXT PRIMARY KEY,   -- YYYY-MM-DD (UTC)
    equity  REAL NOT NULL,
    at      INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS kv (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  -- Per chat per UTC day: worst loss seen, and actions the rules/freshness stopped (F3 report)
  CREATE TABLE IF NOT EXISTS day_stats (
    day      TEXT NOT NULL,
    chat_id  INTEGER NOT NULL,
    max_used REAL NOT NULL DEFAULT 0,
    blocked  INTEGER NOT NULL DEFAULT 0,
    alerts   INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (day, chat_id)
  );
  CREATE TABLE IF NOT EXISTS action_log (
    id         TEXT PRIMARY KEY, -- previewId = orderLinkId
    chat_id    INTEGER,
    kind       TEXT NOT NULL,
    symbol     TEXT NOT NULL,
    request    TEXT NOT NULL,
    result     TEXT,
    ok         INTEGER,
    created_at INTEGER NOT NULL
  );
`);

export interface DeviceRow {
  token: string;
  chat_id: number;
  label: string;
  created_at: number;
  last_seen: number;
}

export const kv = {
  get(key: string): string | undefined {
    return (db.prepare('SELECT value FROM kv WHERE key = ?').get(key) as { value: string } | undefined)?.value;
  },
  set(key: string, value: string) {
    db.prepare('INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
  },
};

export interface DayStats {
  max_used: number;
  blocked: number;
  alerts: number;
}

export const dayStats = {
  get(day: string, chatId: number): DayStats {
    return (
      (db.prepare('SELECT max_used, blocked, alerts FROM day_stats WHERE day = ? AND chat_id = ?').get(day, chatId) as DayStats | undefined) ?? {
        max_used: 0,
        blocked: 0,
        alerts: 0,
      }
    );
  },
  private_ensure(day: string, chatId: number) {
    db.prepare('INSERT OR IGNORE INTO day_stats (day, chat_id) VALUES (?, ?)').run(day, chatId);
  },
  noteUsed(day: string, chatId: number, used: number) {
    this.private_ensure(day, chatId);
    db.prepare('UPDATE day_stats SET max_used = MAX(max_used, ?) WHERE day = ? AND chat_id = ?').run(used, day, chatId);
  },
  bump(day: string, chatId: number, field: 'blocked' | 'alerts') {
    this.private_ensure(day, chatId);
    db.prepare(`UPDATE day_stats SET ${field} = ${field} + 1 WHERE day = ? AND chat_id = ?`).run(day, chatId);
  },
  actionsOk(chatId: number, from: number, to: number): { kind: string; n: number }[] {
    return db
      .prepare('SELECT kind, COUNT(*) AS n FROM action_log WHERE chat_id = ? AND ok = 1 AND created_at >= ? AND created_at < ? GROUP BY kind')
      .all(chatId, from, to) as unknown as { kind: string; n: number }[];
  },
};

export const devices = {
  get(token: string): DeviceRow | undefined {
    return db.prepare('SELECT * FROM devices WHERE token = ?').get(token) as DeviceRow | undefined;
  },
  add(token: string, chatId: number, label: string) {
    db.prepare('INSERT INTO devices (token, chat_id, label, created_at) VALUES (?, ?, ?, ?)').run(token, chatId, label, Date.now());
  },
  touch(token: string) {
    db.prepare('UPDATE devices SET last_seen = ? WHERE token = ?').run(Date.now(), token);
  },
  byChat(chatId: number): DeviceRow[] {
    return db.prepare('SELECT * FROM devices WHERE chat_id = ?').all(chatId) as unknown as DeviceRow[];
  },
  removeByChat(chatId: number) {
    db.prepare('DELETE FROM devices WHERE chat_id = ?').run(chatId);
  },
  /** Every Telegram chat that has paired glasses. */
  chats(): number[] {
    return (db.prepare('SELECT DISTINCT chat_id FROM devices').all() as { chat_id: number }[]).map((r) => r.chat_id);
  },
};
