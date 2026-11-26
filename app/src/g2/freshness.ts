// Freshness: is what's on the glasses provably recent?
//   LIVE      < 3 s since the last server message
//   AGING     3–10 s
//   STALE     > 10 s, or a seq gap
//   RESYNCING after launch / foreground / reconnect, until a full snapshot newer than the lock arrives
// STALE and RESYNCING lock every action.

export type FreshState = 'LIVE' | 'AGING' | 'STALE' | 'RESYNCING';

export const LIVE_MS = 3_000;
export const STALE_MS = 10_000;

export class Freshness {
  private lastAt = 0; // client clock of the last accepted server message
  private lastSeq = -1;
  private resyncSince = 0; // client clock when RESYNCING began; 0 = not resyncing
  private gap = false;
  private reasonText = '';
  private feedOk = true;
  private feedReason = '';

  constructor(private now: () => number = () => Date.now()) {
    this.startResync('starting');
  }

  /** Enter RESYNCING; caller must request a full snapshot. */
  startResync(reason: string) {
    this.resyncSince = this.now();
    this.reasonText = reason;
  }

  /** Full snapshot: resets seq tracking and clears RESYNCING. */
  onSnapshot(seq: number) {
    this.lastSeq = seq;
    this.lastAt = this.now();
    this.gap = false;
    this.resyncSince = 0;
    this.reasonText = '';
  }

  /**
   * Incremental message. Returns false on a seq gap: the caller must then
   * request a sync; actions stay locked until a snapshot arrives.
   */
  onDelta(seq: number): boolean {
    if (this.resyncSince) return true; // ignore until the snapshot lands
    if (seq !== this.lastSeq + 1) {
      this.gap = true;
      this.startResync(`seq gap ${this.lastSeq}→${seq}`);
      return false;
    }
    this.lastSeq = seq;
    this.lastAt = this.now();
    return true;
  }

  /** Server heartbeat with no data change still proves the feed is alive. */
  onHeartbeat(seq: number) {
    this.onDelta(seq);
  }

  /** Upstream (exchange) feed health as reported by the server. */
  setFeed(ok: boolean, reason = '') {
    this.feedOk = ok;
    this.feedReason = reason;
  }

  get state(): FreshState {
    if (this.resyncSince) return 'RESYNCING';
    if (this.gap || !this.feedOk) return 'STALE';
    const age = this.now() - this.lastAt;
    if (age < LIVE_MS) return 'LIVE';
    if (age <= STALE_MS) return 'AGING';
    return 'STALE';
  }

  get ageMs(): number {
    return this.lastAt ? this.now() - this.lastAt : Infinity;
  }

  get locked(): boolean {
    const s = this.state;
    return s === 'STALE' || s === 'RESYNCING';
  }

  get reason(): string {
    const s = this.state;
    if (s === 'RESYNCING') return this.reasonText || 'resyncing';
    if (s === 'STALE') {
      if (this.gap) return 'data gap';
      if (!this.feedOk) return this.feedReason || 'exchange feed down';
      return `no data for ${Math.round(this.ageMs / 1000)}s`;
    }
    return '';
  }

  /** Badge text: "● LIVE 1s", "○ 5s", "!! STALE", ".. SYNC" (font has no ⚠ ◐ ↻). */
  badge(): string {
    const secs = Math.floor(this.ageMs / 1000);
    switch (this.state) {
      case 'LIVE':
        return `● LIVE ${secs}s`;
      case 'AGING':
        return `○ ${secs}s`;
      case 'STALE':
        return '!! STALE';
      case 'RESYNCING':
        return '.. SYNC';
    }
  }
}
