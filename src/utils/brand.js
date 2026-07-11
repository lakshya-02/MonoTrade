const BRAND_NAME = 'Monotrade';

function escapeAttr(value = '') {
  return String(value).replace(/[&<>"']/g, char => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[char]);
}

export function getBrandMarkSvg(options = {}) {
  const className = options.className || 'brand-mark';
  const title = options.title || `${BRAND_NAME} logo`;
  return `
    <svg class="${escapeAttr(className)}" viewBox="0 0 64 64" role="img" aria-label="${escapeAttr(title)}">
      <rect x="5" y="5" width="54" height="54" rx="16" fill="#101827"/>
      <path d="M32 9 54 21.5v21L32 55 10 42.5v-21L32 9Z" fill="#1f2b46"/>
      <path d="M32 9 54 21.5 32 34 10 21.5 32 9Z" fill="#f6f1df"/>
      <path d="M10 21.5 32 34v21L10 42.5v-21Z" fill="#26d4a5"/>
      <path d="M54 21.5 32 34v21l22-12.5v-21Z" fill="#6f63ff"/>
      <path d="M21.5 27.2 32 20.9l10.5 6.3" fill="none" stroke="#101827" stroke-width="3.8" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M21.5 36.8V27.2l10.5 6 10.5-6v9.6" fill="none" stroke="#f9fafb" stroke-width="3.8" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="22.5" cy="19.8" r="3" fill="#ff5c7a"/>
      <circle cx="41.5" cy="44.2" r="3" fill="#38d8ff"/>
    </svg>
  `;
}

export function getBrandLockup(options = {}) {
  const className = options.className || '';
  const compact = options.compact ? ' brand-lockup--compact' : '';
  const stacked = options.stacked ? ' brand-lockup--stacked' : '';
  const tagline = options.tagline;
  return `
    <div class="brand-lockup ${escapeAttr(className)}${compact}${stacked}" aria-label="${BRAND_NAME}">
      ${getBrandMarkSvg({ className: 'brand-lockup__mark', title: `${BRAND_NAME} mark` })}
      <div class="brand-lockup__copy">
        <div class="brand-wordmark"><span>Mono</span><strong>Trade</strong></div>
        ${tagline ? `<div class="brand-tagline">${escapeAttr(tagline)}</div>` : ''}
      </div>
    </div>
  `;
}
