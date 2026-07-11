// ─── Realtime Transport Layer (Layer 2) ──────────────────────────────────────
// Decouples all socket communications and event dispatches from presentation.
// ─────────────────────────────────────────────────────────────────────────────

import { getSocket } from '../main.js';

class RealtimeTransport {
  constructor() {
    this.socket = null;
    this.activeScope = null;
    this.scopes = new Map();
  }

  /**
   * Resolve and capture socket connection.
   */
  init() {
    if (!this.socket) {
      this.socket = getSocket();
    }
    return this.socket;
  }

  /**
   * Emit authoritative events to the server.
   * @param {string} event - namespace key
   * @param {object} [data] - serializable payload
   */
  emit(event, data) {
    this.init();
    if (this.socket?.connected) {
      this.socket.emit(event, data);
      return true;
    } else {
      console.warn(`[transport] Failed to emit '${event}': Socket unavailable.`);
      return false;
    }
  }

  isConnected() {
    this.init();
    return Boolean(this.socket?.connected);
  }

  /**
   * Bind event listener.
   * @param {string} event - namespace key
   * @param {Function} callback - event receiver
   */
  on(event, callback) {
    this.init();
    if (this.socket) {
      this.socket.on(event, callback);
      if (this.activeScope) {
        const subscriptions = this.scopes.get(this.activeScope) || [];
        subscriptions.push({ event, callback });
        this.scopes.set(this.activeScope, subscriptions);
      }
    }
  }

  beginScope(scopeName) {
    this.activeScope = scopeName;
  }

  endScope(scopeName) {
    if (!scopeName || this.activeScope === scopeName) {
      this.activeScope = null;
    }
  }

  clearScope(scopeName) {
    this.init();
    const subscriptions = this.scopes.get(scopeName) || [];
    subscriptions.forEach(({ event, callback }) => this.socket?.off(event, callback));
    this.scopes.delete(scopeName);
    if (this.activeScope === scopeName) this.activeScope = null;
  }

  /**
   * Unbind event listener.
   * @param {string} event - namespace key
   */
  off(event, callback) {
    this.init();
    if (this.socket) {
      this.socket.off(event, callback);
    }
  }
}

export const transport = new RealtimeTransport();
