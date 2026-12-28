export type CaretakerWsEvent = {
  type: string;
  timestamp?: string;
  [key: string]: unknown;
};

class CaretakerSocket {
  private ws: WebSocket | null = null;
  private reconnectTimer: number | null = null;
  private closed = false;
  private userId: string | null = null;
  private token: string | null = null;
  private handlers = new Set<(ev: CaretakerWsEvent) => void>();

  onEvent(handler: (ev: CaretakerWsEvent) => void): () => void {
    this.handlers.add(handler);
    return () => {
      this.handlers.delete(handler);
    };
  }

  connect(userId: string, token: string | null) {
    this.userId = userId;
    this.token = token;
    this.closed = false;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const base = import.meta.env.VITE_API_URL || 'http://127.0.0.1:8000';
    const parsed = new URL(base);
    const protocol = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
    const q = token ? `?token=${encodeURIComponent(token)}` : '';
    const url = `${protocol}//${parsed.host}/ws/caretaker/${encodeURIComponent(userId)}${q}`;

    let sock: WebSocket;
    try {
      sock = new WebSocket(url);
      this.ws = sock;
    } catch {
      return;
    }

    sock.onopen = () => {
      if (this.ws !== sock) return;
      if (this.reconnectTimer) {
        clearTimeout(this.reconnectTimer);
        this.reconnectTimer = null;
      }
      this.handlers.forEach((fn) => fn({ type: '_connected' }));
    };

    sock.onmessage = (event) => {
      if (this.ws !== sock) return;
      try {
        const data = JSON.parse(event.data) as CaretakerWsEvent;
        this.handlers.forEach((fn) => fn(data));
      } catch {
        // ignore
      }
    };

    sock.onclose = () => {
      if (this.ws !== sock) return;
      this.handlers.forEach((fn) => fn({ type: '_disconnected' }));
      if (!this.closed && this.userId) {
        this.reconnectTimer = window.setTimeout(
          () => this.connect(this.userId!, this.token),
          4000,
        );
      }
    };
  }

  sendSignal(type: 'webrtc_offer' | 'webrtc_answer' | 'webrtc_ice', targetId: string, extra: Record<string, unknown>) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type, target_id: targetId, ...extra }));
    }
  }

  disconnect() {
    this.closed = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    if (this.ws) {
      const sock = this.ws;
      this.ws = null;
      if (sock.readyState === WebSocket.OPEN) {
        sock.close();
      } else if (sock.readyState === WebSocket.CONNECTING) {
        sock.addEventListener('open', () => sock.close(), { once: true });
      }
    }
  }
}

export const caretakerSocket = new CaretakerSocket();
