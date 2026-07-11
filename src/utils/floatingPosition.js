export function getSafeFloatingPosition(anchorRect, popupSize, options = {}) {
  const padding = options.padding ?? 12;
  const gap = options.gap ?? 10;
  const viewport = options.viewport || {
    width: window.innerWidth,
    height: window.innerHeight
  };

  const fallbackAnchor = {
    left: viewport.width / 2,
    right: viewport.width / 2,
    top: viewport.height / 2,
    bottom: viewport.height / 2,
    width: 0,
    height: 0
  };
  const anchor = anchorRect || fallbackAnchor;

  const placements = [
    {
      name: 'right',
      left: anchor.right + gap,
      top: anchor.top + (anchor.height - popupSize.height) / 2
    },
    {
      name: 'left',
      left: anchor.left - popupSize.width - gap,
      top: anchor.top + (anchor.height - popupSize.height) / 2
    },
    {
      name: 'bottom',
      left: anchor.left + (anchor.width - popupSize.width) / 2,
      top: anchor.bottom + gap
    },
    {
      name: 'top',
      left: anchor.left + (anchor.width - popupSize.width) / 2,
      top: anchor.top - popupSize.height - gap
    },
    {
      name: 'center',
      left: (viewport.width - popupSize.width) / 2,
      top: (viewport.height - popupSize.height) / 2
    }
  ];

  const maxLeft = Math.max(padding, viewport.width - popupSize.width - padding);
  const maxTop = Math.max(padding, viewport.height - popupSize.height - padding);

  const scorePlacement = placement => {
    const overflowX = Math.max(0, padding - placement.left) + Math.max(0, placement.left - maxLeft);
    const overflowY = Math.max(0, padding - placement.top) + Math.max(0, placement.top - maxTop);
    return overflowX + overflowY;
  };

  const best = placements.sort((a, b) => scorePlacement(a) - scorePlacement(b))[0];

  return {
    placement: best.name,
    left: Math.min(Math.max(best.left, padding), maxLeft),
    top: Math.min(Math.max(best.top, padding), maxTop)
  };
}
