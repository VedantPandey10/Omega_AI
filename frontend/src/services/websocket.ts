type EventHandler = (data: Record<string, unknown>) => void;

class WebSocketClient {
  private ws: WebSocket | null = null;
  private userId: string | null = null;
  private token: string | null = null;
  private reconnectTimer: number | null = null;
  private intentionallyClosed = false;
  private listeners: Set<EventHandler> = new Set();

  public onEvent(handler: EventHandler): () => void {
    this.listeners.add(handler);
    return () => {
      this.listeners.delete(handler);
    };
  }

  public isConnected(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  public connect(userId: string, token?: string | null) {
    this.userId = userId;
    this.token = token || null;
    this.intentionallyClosed = false;

    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const base = import.meta.env.VITE_API_URL || "http://127.0.0.1:8000";
    const parsed = new URL(base);
    const protocol = parsed.protocol === "https:" ? "wss:" : "ws:";
    const query = this.token ? `?token=${encodeURIComponent(this.token)}` : "";
    const url = `${protocol}//${parsed.host}/ws/caretaker/${encodeURIComponent(userId)}${query}`;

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
      this.listeners.forEach((fn) => fn({ type: "_connected" }));
    };

    sock.onmessage = (event) => {
      if (this.ws !== sock) return;
      try {
        const data = JSON.parse(event.data) as Record<string, unknown>;
        this.listeners.forEach((fn) => fn(data));
      } catch {
        // Ignore malformed frames
      }
    };

    sock.onclose = () => {
      if (this.ws !== sock) return;
      this.listeners.forEach((fn) => fn({ type: "_disconnected" }));
      if (!this.intentionallyClosed && this.userId) {
        this.reconnectTimer = window.setTimeout(
          () => this.connect(this.userId!, this.token),
          4000,
        );
      }
    };

    sock.onerror = () => {
      // Handled by onclose
    };
  }

  public sendEvent(type: string, content: string) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(
        JSON.stringify({
          type,
          content,
          timestamp: new Date().toISOString(),
        }),
      );
    }
  }

  public sendJson(payload: Record<string, unknown>) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(
        JSON.stringify({
          ...payload,
          timestamp: new Date().toISOString(),
        }),
      );
    }
  }

  public sendSignal(
    type: "webrtc_offer" | "webrtc_answer" | "webrtc_ice",
    targetId: string,
    extra: Record<string, unknown>,
  ) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type, target_id: targetId, ...extra }));
    }
  }

  public disconnect() {
    this.intentionallyClosed = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      const sock = this.ws;
      this.ws = null;
      if (sock.readyState === WebSocket.OPEN) {
        sock.close();
      } else if (sock.readyState === WebSocket.CONNECTING) {
        sock.addEventListener("open", () => sock.close(), { once: true });
      }
    }
  }
}

export const caretakerWs = new WebSocketClient();
