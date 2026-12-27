import { io } from 'socket.io-client';

const options = {
  path: '/api/socket',
  addTrailingSlash: false,
  transports: ['websocket'],
  timeout: 10000,
  reconnectionDelayMax: 4000,
  reconnectionDelay: 500,
};

// Keep page subscriptions stable when the underlying Socket.IO connection changes.
export function createRoomSocket() {
  let active = io(options);
  const listeners = new Map();
  const incoming = new Set();
  const outgoing = new Set();

  function dispatch(event, ...args) {
    for (const listener of [...(listeners.get(event) || [])]) listener(...args);
  }

  function wire(socket) {
    socket.onAny((event, ...args) => {
      if (socket !== active) return;
      for (const listener of incoming) listener(event, ...args);
      dispatch(event, ...args);
    });
    socket.onAnyOutgoing((...args) => {
      if (socket === active) for (const listener of outgoing) listener(...args);
    });
    for (const event of ['connect', 'disconnect', 'connect_error']) {
      socket.on(event, (...args) => {
        if (socket === active) dispatch(event, ...args);
      });
    }
  }
  wire(active);

  const socket = {
    get id() { return active.id; },
    get connected() { return active.connected; },
    get active() { return active.active; },
    get io() { return active.io; },
    get sendBuffer() { return active.sendBuffer; },
    get onevent() { return active.onevent.bind(active); },
    set onevent(handler) { active.onevent = handler; },
    emit(...args) { active.emit(...args); return socket; },
    connect() { active.connect(); return socket; },
    disconnect() { active.disconnect(); return socket; },
    on(event, listener) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(listener);
      return socket;
    },
    off(event, listener) {
      const callbacks = listeners.get(event);
      for (const callback of callbacks || []) {
        if (callback === listener || callback.original === listener) callbacks.delete(callback);
      }
      if (!callbacks?.size) listeners.delete(event);
      return socket;
    },
    once(event, listener) {
      const callback = (...args) => {
        socket.off(event, callback);
        listener(...args);
      };
      callback.original = listener;
      return socket.on(event, callback);
    },
    listeners(event) { return [...(listeners.get(event) || [])]; },
    onAny(listener) { incoming.add(listener); return socket; },
    onAnyOutgoing(listener) { outgoing.add(listener); return socket; },

    handoff(session, stillCurrent, beforeJoin) {
      const old = active;
      const candidate = io({ ...options, forceNew: true, reconnection: false });
      return new Promise(resolve => {
        const timer = setTimeout(() => finish(null), 8000);
        const fail = () => finish(null);
        function finish(joined) {
          clearTimeout(timer);
          candidate.off('room-joined', finish);
          candidate.off('connect_error', fail);
          candidate.off('room-error', fail);
          candidate.off('error', fail);
          candidate.off('disconnect', fail);
          if (joined?.handoff && stillCurrent()) {
            active = candidate;
            candidate.io.reconnection(true);
            wire(candidate);
            dispatch('room-joined', joined);
            old.disconnect();
            resolve(true);
          } else {
            candidate.disconnect();
            resolve(false);
          }
        }
        candidate.once('connect', () => {
          if (!stillCurrent()) return finish(null);
          if (!beforeJoin()) return finish(null);
          candidate.emit('join-room', { ...session, previousSocketId: old.id });
        });
        candidate.on('connect_error', fail);
        candidate.on('room-error', fail);
        candidate.on('error', fail);
        candidate.on('disconnect', fail);
        candidate.on('room-joined', finish);
      });
    }
  };
  return socket;
}
