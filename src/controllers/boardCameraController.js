const INTERACTIVE_SELECTOR = [
  'button',
  'input',
  'select',
  'textarea',
  'a',
  '[role="button"]',
  '.board-tile',
  '.dice-area',
  '.player-token',
].join(',');

const DEFAULT_VIEW = Object.freeze({ tilt: 14, rotation: 0, zoom: 1 });
const LIMITS = Object.freeze({
  tilt: { min: 7, max: 25 },
  rotation: { min: -28, max: 28 },
  zoom: { min: 0.82, max: 1.16 },
});

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function isInteractiveTarget(target) {
  return target instanceof Element && Boolean(target.closest(INTERACTIVE_SELECTOR));
}

export class BoardCameraController {
  constructor({ viewport, board, initialView = DEFAULT_VIEW, onChange = () => {} }) {
    this.viewport = viewport;
    this.board = board;
    this.onChange = onChange;
    this.view = { ...DEFAULT_VIEW, ...initialView };
    this.targetView = { ...this.view };
    this.savedView = null;
    this.lockReasons = new Set();
    this.pointers = new Map();
    this.dragOrigin = null;
    this.pinchDistance = null;
    this.velocity = { rotation: 0, tilt: 0 };
    this.reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || false;
    this.frameId = null;
    this.destroyed = false;

    this.handlePointerDown = this.handlePointerDown.bind(this);
    this.handlePointerMove = this.handlePointerMove.bind(this);
    this.handlePointerUp = this.handlePointerUp.bind(this);
    this.handleWheel = this.handleWheel.bind(this);
    this.handleKeyDown = this.handleKeyDown.bind(this);
    this.handleVisibilityChange = this.handleVisibilityChange.bind(this);

    this.viewport.addEventListener('pointerdown', this.handlePointerDown);
    this.viewport.addEventListener('pointermove', this.handlePointerMove);
    this.viewport.addEventListener('pointerup', this.handlePointerUp);
    this.viewport.addEventListener('pointercancel', this.handlePointerUp);
    this.viewport.addEventListener('wheel', this.handleWheel, { passive: false });
    this.viewport.addEventListener('keydown', this.handleKeyDown);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);

    if (!this.viewport.hasAttribute('tabindex')) {
      this.viewport.tabIndex = 0;
    }
    this.viewport.setAttribute('aria-label', 'Game board view. Drag to rotate, scroll to zoom.');
    this.applyView(true);
  }

  isLocked() {
    return this.lockReasons.size > 0;
  }

  lock(reason = 'game-action') {
    this.lockReasons.add(reason);
    this.viewport.classList.add('is-camera-locked');
  }

  unlock(reason = 'game-action') {
    this.lockReasons.delete(reason);
    if (!this.isLocked()) {
      this.viewport.classList.remove('is-camera-locked');
    }
  }

  reset({ immediate = false } = {}) {
    this.savedView = null;
    this.setTarget(DEFAULT_VIEW, immediate);
  }

  zoomBy(amount) {
    if (this.isLocked()) return;
    this.setTarget({ zoom: this.targetView.zoom + amount });
  }

  focusPosition(position) {
    if (!this.savedView) {
      this.savedView = { ...this.targetView };
    }

    const normalized = ((Number(position) || 0) % 40 + 40) % 40;
    let rotation = 0;
    if (normalized > 5 && normalized <= 15) rotation = 10;
    if (normalized > 15 && normalized <= 25) rotation = 0;
    if (normalized > 25 && normalized <= 35) rotation = -10;

    this.setTarget({ tilt: 11, rotation, zoom: 1.035 });
  }

  restore() {
    if (!this.savedView) return;
    const previous = this.savedView;
    this.savedView = null;
    this.setTarget(previous);
  }

  setTarget(partialView, immediate = false) {
    this.targetView = {
      tilt: clamp(partialView.tilt ?? this.targetView.tilt, LIMITS.tilt.min, LIMITS.tilt.max),
      rotation: clamp(
        partialView.rotation ?? this.targetView.rotation,
        LIMITS.rotation.min,
        LIMITS.rotation.max,
      ),
      zoom: clamp(partialView.zoom ?? this.targetView.zoom, LIMITS.zoom.min, LIMITS.zoom.max),
    };

    if (immediate || this.reducedMotion) {
      this.view = { ...this.targetView };
      this.applyView(true);
      return;
    }

    this.startAnimation();
  }

  handlePointerDown(event) {
    if (this.isLocked() || isInteractiveTarget(event.target)) return;

    this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    this.viewport.setPointerCapture?.(event.pointerId);
    this.viewport.classList.add('is-camera-dragging');

    if (this.pointers.size === 1) {
      this.dragOrigin = { x: event.clientX, y: event.clientY };
    } else if (this.pointers.size === 2) {
      this.pinchDistance = this.getPinchDistance();
    }
  }

  handlePointerMove(event) {
    if (!this.pointers.has(event.pointerId) || this.isLocked()) return;

    const previous = this.pointers.get(event.pointerId);
    this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

    if (this.pointers.size === 2) {
      const distance = this.getPinchDistance();
      if (this.pinchDistance) {
        this.zoomBy((distance - this.pinchDistance) / 500);
      }
      this.pinchDistance = distance;
      return;
    }

    const deltaX = event.clientX - previous.x;
    const deltaY = event.clientY - previous.y;
    this.velocity.rotation = deltaX * 0.12;
    this.velocity.tilt = -deltaY * 0.07;
    this.setTarget({
      rotation: this.targetView.rotation + this.velocity.rotation,
      tilt: this.targetView.tilt + this.velocity.tilt,
    });
  }

  handlePointerUp(event) {
    this.pointers.delete(event.pointerId);
    if (this.pointers.size === 0) {
      this.dragOrigin = null;
      this.pinchDistance = null;
      this.viewport.classList.remove('is-camera-dragging');
      if (this.reducedMotion) {
        this.velocity = { rotation: 0, tilt: 0 };
      } else {
        this.startAnimation();
      }
    }
  }

  handleWheel(event) {
    if (this.isLocked() || isInteractiveTarget(event.target)) return;
    event.preventDefault();
    this.zoomBy(event.deltaY > 0 ? -0.045 : 0.045);
  }

  handleKeyDown(event) {
    if (this.isLocked() || isInteractiveTarget(event.target)) return;

    const actions = {
      ArrowLeft: () => this.setTarget({ rotation: this.targetView.rotation - 3 }),
      ArrowRight: () => this.setTarget({ rotation: this.targetView.rotation + 3 }),
      ArrowUp: () => this.setTarget({ tilt: this.targetView.tilt - 2 }),
      ArrowDown: () => this.setTarget({ tilt: this.targetView.tilt + 2 }),
      '+': () => this.zoomBy(0.05),
      '=': () => this.zoomBy(0.05),
      '-': () => this.zoomBy(-0.05),
      Home: () => this.reset(),
      '0': () => this.reset(),
    };

    if (actions[event.key]) {
      event.preventDefault();
      actions[event.key]();
    }
  }

  getPinchDistance() {
    const [first, second] = [...this.pointers.values()];
    return Math.hypot(second.x - first.x, second.y - first.y);
  }

  startAnimation() {
    if (this.frameId || this.destroyed || document.hidden) return;
    this.frameId = requestAnimationFrame(() => this.animate());
  }

  animate() {
    this.frameId = null;
    if (this.destroyed) return;

    const ease = 0.18;
    const nextView = {
      tilt: this.view.tilt + (this.targetView.tilt - this.view.tilt) * ease,
      rotation: this.view.rotation + (this.targetView.rotation - this.view.rotation) * ease,
      zoom: this.view.zoom + (this.targetView.zoom - this.view.zoom) * ease,
    };

    if (this.pointers.size === 0 && !this.isLocked()) {
      this.velocity.rotation *= 0.86;
      this.velocity.tilt *= 0.82;
      if (Math.abs(this.velocity.rotation) > 0.03 || Math.abs(this.velocity.tilt) > 0.03) {
        this.targetView.rotation = clamp(
          this.targetView.rotation + this.velocity.rotation,
          LIMITS.rotation.min,
          LIMITS.rotation.max,
        );
        this.targetView.tilt = clamp(
          this.targetView.tilt + this.velocity.tilt,
          LIMITS.tilt.min,
          LIMITS.tilt.max,
        );
      }
    }

    this.view = nextView;
    this.applyView();

    const unsettled = ['tilt', 'rotation', 'zoom'].some(
      (key) => Math.abs(this.targetView[key] - this.view[key]) > 0.01,
    );
    const hasVelocity = Math.abs(this.velocity.rotation) > 0.03 || Math.abs(this.velocity.tilt) > 0.03;
    if (unsettled || hasVelocity) {
      this.startAnimation();
    }
  }

  applyView(force = false) {
    const precision = force ? 3 : 2;
    const framingScale = clamp(
      1 - Math.abs(this.view.rotation) * 0.006 - Math.max(0, this.view.tilt - 14) * 0.004,
      0.8,
      1,
    );
    const effectiveZoom = this.view.zoom * framingScale;
    this.board.style.setProperty('--board-tilt', `${this.view.tilt.toFixed(precision)}deg`);
    this.board.style.setProperty('--board-rotation', `${this.view.rotation.toFixed(precision)}deg`);
    this.board.style.setProperty('--board-zoom', this.view.zoom.toFixed(precision));
    this.board.style.setProperty('--board-effective-zoom', effectiveZoom.toFixed(precision));
    this.board.style.setProperty('--token-counter-tilt', `${(-this.view.tilt).toFixed(precision)}deg`);
    this.board.style.setProperty('--token-counter-rotation', `${(-this.view.rotation).toFixed(precision)}deg`);
    this.onChange({ ...this.view });
  }

  handleVisibilityChange() {
    if (!document.hidden) {
      this.startAnimation();
    }
  }

  destroy() {
    this.destroyed = true;
    if (this.frameId) cancelAnimationFrame(this.frameId);
    this.viewport.removeEventListener('pointerdown', this.handlePointerDown);
    this.viewport.removeEventListener('pointermove', this.handlePointerMove);
    this.viewport.removeEventListener('pointerup', this.handlePointerUp);
    this.viewport.removeEventListener('pointercancel', this.handlePointerUp);
    this.viewport.removeEventListener('wheel', this.handleWheel);
    this.viewport.removeEventListener('keydown', this.handleKeyDown);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    this.pointers.clear();
  }
}
