// WebSocket client to the app's single whitelisted origin.
// Exponential backoff reconnect; `onOpen` fires on every (re)connect so the app
// can say hello and request a full snapshot. Android may suspend the WebView and
// silently drop sockets, so `ensureAlive()` is called on foreground.

export interface SocketOptions {
  url: string;
  onOpen: () => void;
  onClose: () => void;
  onMessage: (msg: any) => void;
}

export class Socket {
  private ws: WebSocket | null = null;
  private attempt = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private lastRx = 0;
  private closedByUs = false;

  constructor(private o: SocketOptions) {}

  connect() {
    this.closedByUs = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    try {
      this.ws?.close();
    } catch {
      /* ignore */
    }
    const ws = new WebSocket(this.o.url);
    this.ws = ws;
    ws.onopen = () => {
      this.attempt = 0;
      this.lastRx = Date.now();
      this.o.onOpen();
    };
    ws.onmessage = (ev) => {
      this.lastRx = Date.now();
      let msg: unknown;
      try {
        msg = JSON.parse(String(ev.data));
      } catch {
        return;
      }
      this.o.onMessage(msg);
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.o.onClose();
      if (!this.closedByUs) this.scheduleReconnect();
    };
    ws.onerror = () => {
      /* onclose follows */
    };
  }

  private scheduleReconnect() {
    const delay = Math.min(10_000, 500 * 2 ** this.attempt++) + Math.random() * 250;
    this.timer = setTimeout(() => this.connect(), delay);
  }

  get open(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  send(msg: unknown): boolean {
    if (!this.open) return false;
    this.ws!.send(JSON.stringify(msg));
    return true;
  }

  /** After a resume: if nothing arrived recently, assume the socket is dead and reconnect now. */
  ensureAlive(maxSilentMs = 5_000) {
    if (!this.open || Date.now() - this.lastRx > maxSilentMs) this.connect();
  }

  close() {
    this.closedByUs = true;
    this.ws?.close();
  }
}

/** ws(s)://<same host>/ws — the glasses app is served by the same server. */
export function defaultWsUrl(path = '/ws'): string {
  const { protocol, host } = window.location;
  return (protocol === 'https:' ? 'wss://' : 'ws://') + host + path;
}
