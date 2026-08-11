class WebSocketClient {
  private ws: WebSocket | null = null;
  private userId: string;
  private url: string;
  private reconnectTimer: number | null = null;

  constructor(userId: string) {
    this.userId = userId;
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const host = import.meta.env.VITE_API_URL 
      ? new URL(import.meta.env.VITE_API_URL).host 
      : 'localhost:8000';
    this.url = `${protocol}//${host}/ws/caretaker/${this.userId}`;
  }

  connect() {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    this.ws = new WebSocket(this.url);

    this.ws.onopen = () => {
      console.log('WebSocket connected');
      if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    };

    this.ws.onclose = () => {
      console.log('WebSocket disconnected. Reconnecting...');
      this.reconnectTimer = window.setTimeout(() => this.connect(), 3000);
    };

    this.ws.onerror = (err) => {
      console.error('WebSocket error:', err);
    };
  }

  sendEvent(type: string, content: string) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({
        type,
        content,
        timestamp: new Date().toISOString()
      }));
    }
  }

  disconnect() {
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
    }
  }
}

// In a real app, userId would be fetched from auth context
export const caretakerWs = new WebSocketClient("12345678-1234-5678-1234-567812345678");
