// ─── Deed Toast Component ─────────────────────────────────────────────────────
// Displays a premium animated popup banner when a property is purchased,
// featuring the group colour, property name, purchase price, and owner info.
// Auto-dismisses after 4 s; can also be dismissed by click/tap.
// ─────────────────────────────────────────────────────────────────────────────

let activeToast = null;
let dismissTimer = null;

const GROUP_COLORS = {
  brown:     '#b48a78',
  lightblue: '#7dd3fc',
  'light-blue': '#7dd3fc', // Support server group name
  pink:      '#f472b6',
  orange:    '#fb923c',
  red:       '#f87171',
  yellow:    '#facc15',
  green:     '#4ade80',
  blue:      '#3b82f6',
  'dark-blue': '#3b82f6', // Support server group name
  railroad:  '#475569',
  utility:   '#64748b',
};

function injectStyles() {
  if (document.getElementById('deed-toast-styles')) return;
  const s = document.createElement('style');
  s.id = 'deed-toast-styles';
  s.textContent = `
    /* ── Deed Toast Container ──────────────────────────────────── */
    .deed-toast {
      position: fixed;
      top: 80px;
      left: 50%;
      transform: translateX(-50%) translateY(-120%);
      z-index: 50000;
      width: 360px;
      max-width: calc(100vw - 32px);
      background: rgba(13, 11, 22, 0.96);
      backdrop-filter: blur(20px);
      -webkit-backdrop-filter: blur(20px);
      border-radius: 18px;
      border: 1px solid rgba(255, 255, 255, 0.10);
      box-shadow:
        0 24px 60px rgba(0, 0, 0, 0.65),
        0 0 0 1px rgba(255, 255, 255, 0.04) inset;
      overflow: hidden;
      cursor: pointer;
      user-select: none;
      font-family: 'Inter', 'Segoe UI', system-ui, sans-serif;
      transition: transform 0.45s cubic-bezier(0.34, 1.56, 0.64, 1),
                  opacity 0.45s cubic-bezier(0.34, 1.56, 0.64, 1);
      opacity: 0;
    }

    .deed-toast.in {
      transform: translateX(-50%) translateY(0);
      opacity: 1;
    }

    .deed-toast.out {
      transform: translateX(-50%) translateY(-120%);
      opacity: 0;
      transition: transform 0.3s ease-in, opacity 0.3s ease-in;
    }

    /* ── Colour accent top strip ───────────────────────────────── */
    .deed-toast-strip {
      height: 5px;
      width: 100%;
      background: var(--deed-color, #4ECDC4);
      border-radius: 18px 18px 0 0;
      position: relative;
      overflow: hidden;
    }

    /* Shimmer sweep over the strip */
    .deed-toast-strip::after {
      content: '';
      position: absolute;
      inset: 0;
      background: linear-gradient(90deg, transparent 20%, rgba(255,255,255,0.45) 50%, transparent 80%);
      animation: deedShimmer 1.6s ease-in-out infinite;
    }
    @keyframes deedShimmer {
      from { transform: translateX(-100%); }
      to   { transform: translateX(100%); }
    }

    /* ── Body ──────────────────────────────────────────────────── */
    .deed-toast-body {
      display: flex;
      align-items: center;
      gap: 16px;
      padding: 16px 20px;
    }

    /* Property icon circle */
    .deed-toast-icon {
      width: 52px;
      height: 52px;
      border-radius: 50%;
      background: var(--deed-color, #4ECDC4);
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 24px;
      flex-shrink: 0;
      box-shadow: 0 0 20px color-mix(in srgb, var(--deed-color, #4ECDC4) 50%, transparent);
      animation: deedIconPop 0.5s cubic-bezier(0.34, 1.56, 0.64, 1) 0.2s both;
    }
    @keyframes deedIconPop {
      from { transform: scale(0); }
      to   { transform: scale(1); }
    }

    /* Text area */
    .deed-toast-text {
      flex: 1;
      min-width: 0;
    }

    .deed-toast-label {
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 1.5px;
      text-transform: uppercase;
      color: var(--deed-color, #4ECDC4);
      margin-bottom: 4px;
      display: flex;
      align-items: center;
      gap: 6px;
    }

    .deed-toast-property {
      font-size: 17px;
      font-weight: 800;
      color: #f1f5f9;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .deed-toast-meta {
      margin-top: 5px;
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 12px;
      color: rgba(255, 255, 255, 0.5);
      font-weight: 500;
    }

    .deed-toast-price {
      color: #4ECDC4;
      font-weight: 700;
      font-size: 13px;
    }

    .deed-toast-sep {
      opacity: 0.3;
    }

    .deed-toast-owner-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      display: inline-block;
      flex-shrink: 0;
    }

    /* ── Progress bar ──────────────────────────────────────────── */
    .deed-toast-progress {
      height: 3px;
      background: rgba(255, 255, 255, 0.05);
      border-radius: 0 0 18px 18px;
      overflow: hidden;
    }

    .deed-toast-progress-bar {
      height: 100%;
      background: var(--deed-color, #4ECDC4);
      width: 100%;
      transform-origin: left;
      animation: deedProgress var(--deed-duration, 4s) linear forwards;
      opacity: 0.7;
    }
    @keyframes deedProgress {
      from { transform: scaleX(1); }
      to   { transform: scaleX(0); }
    }
  `;
  document.head.appendChild(s);
}

/**
 * Show the animated deed/acquisition popup.
 *
 * @param {object} opts
 * @param {string} opts.propertyName  – e.g. "Boardwalk"
 * @param {string} opts.group         – colour group key e.g. "blue"
 * @param {string} opts.type          – 'property' | 'railroad' | 'utility'
 * @param {number} opts.price         – purchase price
 * @param {string} opts.ownerName     – buyer's display name
 * @param {string} opts.ownerColor    – buyer's player hex colour
 * @param {number} [opts.duration=4000] – ms before auto-dismiss
 */
export function showDeedToast({
  propertyName,
  group,
  type = 'property',
  price,
  ownerName,
  ownerColor,
  duration = 4000,
}) {
  injectStyles();
  dismissDeedToast(true); // clear any existing, instantly

  const color = GROUP_COLORS[group] || '#4ECDC4';

  const icon = type === 'railroad'
    ? '🚂'
    : type === 'utility'
      ? '⚡'
      : '🏠';

  const label = type === 'railroad'
    ? 'Railroad Acquired'
    : type === 'utility'
      ? 'Utility Acquired'
      : 'Property Deed';

  const toast = document.createElement('div');
  toast.className = 'deed-toast';
  toast.style.setProperty('--deed-color', color);
  toast.style.setProperty('--deed-duration', `${duration}ms`);

  toast.innerHTML = `
    <div class="deed-toast-strip"></div>
    <div class="deed-toast-body">
      <div class="deed-toast-icon">${icon}</div>
      <div class="deed-toast-text">
        <div class="deed-toast-label">
          <span class="deed-toast-owner-dot" style="background:${ownerColor || '#888'}"></span>
          ${ownerName ? `${ownerName} — ` : ''}${label}
        </div>
        <div class="deed-toast-property">${propertyName}</div>
        <div class="deed-toast-meta">
          <span class="deed-toast-price">$${price ?? '?'}</span>
          <span class="deed-toast-sep">·</span>
          <span>${group ? group.charAt(0).toUpperCase() + group.slice(1) : 'Special'} Group</span>
        </div>
      </div>
    </div>
    <div class="deed-toast-progress">
      <div class="deed-toast-progress-bar"></div>
    </div>
  `;

  document.body.appendChild(toast);
  activeToast = toast;

  // Animate in
  requestAnimationFrame(() => {
    requestAnimationFrame(() => toast.classList.add('in'));
  });

  // Click to dismiss
  toast.addEventListener('click', () => dismissDeedToast(false));

  // Auto-dismiss
  clearTimeout(dismissTimer);
  dismissTimer = setTimeout(() => dismissDeedToast(false), duration);
}

/**
 * Programmatically dismiss the active deed toast.
 * @param {boolean} instant – skip out-animation
 */
export function dismissDeedToast(instant = false) {
  if (!activeToast) return;

  const toast = activeToast;
  clearTimeout(dismissTimer);
  activeToast = null;

  if (instant) {
    toast.remove();
    return;
  }

  toast.classList.remove('in');
  toast.classList.add('out');
  setTimeout(() => toast.remove(), 320);
}
