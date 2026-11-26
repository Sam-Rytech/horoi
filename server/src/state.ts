// Builds what one paired chat's glasses see: account picture + that chat's rules.
import type { StateView } from '../../shared/protocol.js';
import { type Feed, feedHealth } from './feed.js';
import { ensureRules, evaluate, type Evaluation, startOfDayEquity } from './rules.js';

export function evaluateFor(feed: Feed, chatId: number): Evaluation | null {
  const pic = feed.picture();
  if (!(pic.equity > 0)) return null; // no account data yet
  const cfg = ensureRules(chatId, pic.equity);
  const lossAt = feed.lastLosingCloseAt();
  return evaluate({
    cfg,
    equity: pic.equity,
    startOfDayEquity: startOfDayEquity(pic.equity),
    positions: pic.positions,
    cooldownUntil: lossAt ? lossAt + cfg.cooldownMin * 60_000 : 0,
  });
}

export function buildState(feed: Feed, chatId: number): StateView {
  const pic = feed.picture();
  const ev = evaluateFor(feed, chatId);
  return {
    equity: pic.equity,
    positions: pic.positions,
    room: ev?.room ?? null,
    locks: ev?.locks ?? [],
    actionLocks: ev?.locked ?? {},
    feed: feedHealth(feed),
  };
}
