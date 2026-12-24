// ─── Realtime Transport Layer (Layer 2) ──────────────────────────────────────
// Decouples all socket communications and event dispatches from presentation.
// ─────────────────────────────────────────────────────────────────────────────

import { getSocket, state } from '../main.js';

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
    const active = getSocket();
    if (active && active !== this.socket) {
      // Hot module reload or socket replacement must not retain listeners
      // attached to an obsolete socket instance.
      for (const subscriptions of this.scopes.values()) {
        subscriptions.forEach(({event, callback}) => this.socket?.off(event, callback));
      }
      this.scopes.clear();
      this.activeScope = null;
      this.socket = active;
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
      const scope = this.activeScope;
      const roomCode = scope === 'game-page' ? state.roomCode : null;
      const listener = roomCode ? (...args) => {
        const packet = args[0];
        if (state.roomCode !== roomCode) return;
        if (packet && typeof packet === 'object' && packet.roomCode && packet.roomCode !== roomCode) return;
        callback(...args);
      } : callback;
      this.socket.on(event, listener);
      if (scope) {
        const subscriptions = this.scopes.get(this.activeScope) || [];
        subscriptions.push({ event, callback: listener, originalCallback: callback });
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
      for (const subscriptions of this.scopes.values()) {
        const match = subscriptions.find(item => item.event === event && item.originalCallback === callback);
        if (match) this.socket.off(event, match.callback);
      }
      this.socket.off(event, callback);
    }
  }
}

export const transport = new RealtimeTransport();
