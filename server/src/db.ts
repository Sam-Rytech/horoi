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
};
