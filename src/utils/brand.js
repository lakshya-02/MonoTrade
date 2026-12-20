const BRAND_NAME = 'MonoTrade';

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
  return `<img class="${escapeAttr(className)}" src="/monotrade.svg" width="64" height="64" alt="${escapeAttr(title)}">`;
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
