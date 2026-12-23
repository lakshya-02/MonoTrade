export const DICE_ROLL_STATES = Object.freeze({
  IDLE: 'IDLE',
  ROLL_REQUESTED: 'ROLL_REQUESTED',
  ROLLING: 'ROLLING',
  RESULT_RECEIVED: 'RESULT_RECEIVED',
  CAMERA_FOCUS: 'CAMERA_FOCUS',
  PLAYER_MOVING: 'PLAYER_MOVING',
  RESOLVING_TILE: 'RESOLVING_TILE',
  TURN_COMPLETE: 'TURN_COMPLETE',
  ERROR: 'ERROR',
});

const BUSY_STATES = new Set([
  DICE_ROLL_STATES.ROLL_REQUESTED,
  DICE_ROLL_STATES.ROLLING,
  DICE_ROLL_STATES.RESULT_RECEIVED,
  DICE_ROLL_STATES.CAMERA_FOCUS,
  DICE_ROLL_STATES.PLAYER_MOVING,
  DICE_ROLL_STATES.RESOLVING_TILE,
]);

function defaultRequestId() {
  if (globalThis.crypto?.randomUUID) {
    return globalThis.crypto.randomUUID();
  }

  return `roll-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export class DiceRollController {
  constructor({
    emitRoll,
    getAvailability,
    isConnected,
    onStateChange = () => {},
    onError = () => {},
    requestTimeoutMs = 6500,
    createRequestId = defaultRequestId,
  }) {
    this.emitRoll = emitRoll;
    this.getAvailability = getAvailability;
    this.isConnected = isConnected;
    this.onStateChange = onStateChange;
    this.onError = onError;
    this.requestTimeoutMs = requestTimeoutMs;
    this.createRequestId = createRequestId;
    this.state = DICE_ROLL_STATES.IDLE;
    this.requestId = null;
    this.timeoutId = null;
    this.destroyed = false;
    this.receivedRequestIds = new Set();
  }

  isBusy() {
    return BUSY_STATES.has(this.state);
  }

  request() {
    if (this.destroyed || this.isBusy()) {
      return false;
    }

    const availability = this.getAvailability?.() || { allowed: true };
    if (!availability.allowed) {
      this.onError(availability.reason || 'Rolling is not available right now.');
      return false;
    }

    if (this.isConnected && !this.isConnected()) {
      this.fail('Connection lost. Reconnect before rolling.');
      return false;
    }

    const requestId = this.createRequestId();
    this.requestId = requestId;
    this.transition(DICE_ROLL_STATES.ROLL_REQUESTED, { requestId });

    const emitted = this.emitRoll?.({ requestId });
    if (emitted === false) {
      this.fail('The roll could not be sent. Please try again.');
      return false;
    }

    this.timeoutId = setTimeout(() => {
      if (this.requestId === requestId) {
        this.fail('The server did not answer the roll. Please try again.');
      }
    }, this.requestTimeoutMs);

    return true;
  }

  rememberResult(requestId) {
    if (!requestId) return true; // Bot events may have no request ID.
    if (this.receivedRequestIds.has(requestId)) return false;
    this.receivedRequestIds.add(requestId);
    if (this.receivedRequestIds.size > 128) {
      this.receivedRequestIds.delete(this.receivedRequestIds.values().next().value);
    }
    return true;
  }

  receiveResult(requestId) {
    if (this.destroyed) {
      return false;
    }

    if (this.requestId && requestId && requestId !== this.requestId) {
      return false;
    }

    if (!this.rememberResult(requestId)) return false;
    this.clearTimeout();
    this.requestId = requestId;
    this.transition(DICE_ROLL_STATES.RESULT_RECEIVED, { requestId });
    return true;
  }

  beginRemoteResult(requestId = null) {
    if (this.destroyed) {
      return false;
    }

    if (!this.rememberResult(requestId)) return false;
    this.clearTimeout();
    this.requestId = requestId;
    this.transition(DICE_ROLL_STATES.RESULT_RECEIVED, { requestId, remote: true });
    return true;
  }

  reject({ requestId, message } = {}) {
    if (requestId && this.receivedRequestIds.has(requestId)) return false;
    if (this.requestId && requestId && requestId !== this.requestId) {
      return false;
    }

    this.fail(message || 'The roll was rejected. Please try again.');
    return true;
  }

  transition(nextState, detail = {}) {
    if (this.destroyed) {
      return;
    }

    this.state = nextState;
    this.onStateChange(nextState, detail);
  }

  complete(detail = {}) {
    if (detail.requestId && this.requestId !== detail.requestId) return false;
    this.clearTimeout();
    this.transition(DICE_ROLL_STATES.TURN_COMPLETE, detail);
    this.requestId = null;
    this.transition(DICE_ROLL_STATES.IDLE, detail);
  }

  fail(message) {
    this.clearTimeout();
    this.requestId = null;
    this.transition(DICE_ROLL_STATES.ERROR, { message });
    this.onError(message);
    this.transition(DICE_ROLL_STATES.IDLE, { recovered: true });
  }

  reset(detail = {}) {
    this.clearTimeout();
    this.requestId = null;
    this.transition(DICE_ROLL_STATES.IDLE, detail);
  }

  handleDisconnect() {
    if (this.isBusy()) {
      this.fail('Connection lost during the roll. Reconnecting...');
    }
  }

  clearTimeout() {
    if (this.timeoutId) {
      clearTimeout(this.timeoutId);
      this.timeoutId = null;
    }
  }

  destroy() {
    this.clearTimeout();
    this.destroyed = true;
    this.requestId = null;
  }
}
