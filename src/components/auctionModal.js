import { GROUP_COLORS } from '../utils/gameRulesView.js';
import { getTileIcon } from '../utils/tileIcons.js';
import { getSocket } from '../main.js';

let overlay;
let timer;
let currentBid;
const increments = [2, 10, 50, 100];

export function closeAuction() {
  clearInterval(timer);
  overlay?.close();
  overlay?.remove();
  overlay = null;
}

export function showAuctionModal(property, players, currentPlayerId, auctionState) {
  if (overlay?.dataset.position === String(property.position)) {
    updateAuction(auctionState, players, currentPlayerId);
    return;
  }
  closeAuction();
  currentBid = 0;
  overlay = document.createElement('dialog');
  overlay.className = 'auction-overlay';
  overlay.id = 'auction-modal-overlay';
  overlay.dataset.position = property.position;
  overlay.setAttribute('aria-label', 'Property auction');
  overlay.addEventListener('cancel', event => event.preventDefault());
  const details = property.rent
    ? `Rent $${property.rent[0]}–$${property.rent.at(-1)}`
    : 'Rent 4× or 10× dice total';
  overlay.innerHTML = `
    <style>
      .auction-overlay {
        --paper:#fffefa; --ink:#113b37; --wash:#eaf2ef; --muted:#496761; --line:#cdded9;
        width:min(420px, 94vw); max-height:94dvh; margin:auto; padding:0;
        color:var(--ink); background:var(--paper); border:1px solid var(--line);
        border-radius:20px; box-shadow:0 18px 66px #00191655;
        font:500 15px/1.28 var(--font-heading); font-variant-numeric:tabular-nums;
      }
      body.dark-theme .auction-overlay {
        --paper:#103936; --ink:#f1fcf9; --wash:#204a46; --muted:#b8d5d0; --line:#37605d;
      }
      .auction-overlay::backdrop { background:#031e2477 }
      .auction-card { display:grid; grid-template-columns:minmax(0,1fr); gap:12px; padding:18px; overflow-wrap:anywhere }
      .auction-prop-banner,.auction-lead,.auction-custom-row,.auction-history li {
        display:flex; align-items:center; gap:10px; justify-content:space-between;
      }
      .auction-prop-banner { justify-content:start; border-left:6px solid; padding-left:10px }
      .auction-prop-banner svg { width:58px; height:52px; flex:none }
      .auction-prop-name { font-size:22px; font-weight:800 }
      .auction-overlay small,.auction-history summary { font-size:14px; color:var(--muted) }
      .auction-lead { background:var(--wash); padding:12px 14px; border-radius:12px }
      .auction-bid-amount { font-weight:800; font-size:32px }
      .auction-timer-bar { margin-top:6px; background:var(--line); height:8px; border-radius:8px; overflow:hidden }
      .auction-timer-fill { height:100%; background:#1bba8e; transition:width .1s linear }
      .auction-controls { display:grid; gap:10px }
      .auction-quick-bids { display:grid; grid-template-columns:repeat(4,1fr); gap:6px }
      .auction-overlay :is(button,input) {
        font:700 16px var(--font-heading); padding:8px 4px; border-radius:11px; min-width:0;
        min-height:44px; color:var(--ink); background:var(--wash); border:1px solid var(--line);
      }
      .auction-overlay button { cursor:pointer }
      .auction-overlay button:enabled:hover { box-shadow:inset 0 0 0 2px currentColor }
      .auction-overlay :disabled { opacity:.5; cursor:default }
      .auction-overlay .auction-quick-btn,.auction-overlay .auction-bid-btn {
        background:#47deb0; color:#052926; border-color:transparent;
      }
      .auction-quick-btn span { display:block; font-size:13px; font-weight:500 }
      .auction-overlay input { flex:1; padding-inline:10px; background:var(--paper) }
      .auction-overlay input::placeholder { color:var(--muted) }
      .auction-custom-row button { padding-inline:12px }
      .auction-players-list { display:flex; flex-wrap:wrap; gap:6px }
      .auction-player-chip { border-left:4px solid; background:var(--wash); border-radius:6px; padding:4px 8px; font-size:13px }
      .auction-history summary { cursor:pointer }
      .auction-history ol { max-height:92px; overflow:auto; padding:0; margin:4px 0 0 }
      .auction-history li { padding:4px; border-top:1px solid var(--line) }
      @media(min-width:760px) {
        .auction-overlay { width:690px }
        .auction-card { grid-template-columns:minmax(0,1fr) 220px }
        .auction-prop-banner {
          grid-area:1/2/6/3; flex-direction:column; justify-content:center; text-align:center;
          background:var(--wash); padding:18px; border-radius:14px;
        }
        .auction-prop-banner svg { width:96px; height:96px }
        .auction-prop-banner small { display:block; margin:10px 0 }
      }
      @media(prefers-reduced-motion:reduce) {
        .auction-timer-fill { transition:none }
      }
    </style>
    <div class="auction-card">
      <header class="auction-prop-banner" style="border-color:${GROUP_COLORS[property.group]}">
        ${getTileIcon(property)}
        <div><small>Open auction</small><div class="auction-prop-name">${property.name}</div>
          <small>Price $${property.price} · ${details}</small></div>
      </header>
      <div class="auction-lead" aria-live="polite">
        <div><small>Highest bid</small><div class="auction-bid-amount" id="auction-bid-amount"></div></div>
        <strong id="auction-bidder-name"></strong>
      </div>
      <div><strong id="auction-clock"></strong> · Each bid resets the clock
        <div class="auction-timer-bar"><div class="auction-timer-fill" id="auction-timer-fill"></div></div>
      </div>
      <div class="auction-controls" id="auction-controls">
        <strong id="auction-cash"></strong>
        <div class="auction-quick-bids">${increments.map(n => `<button class="auction-quick-btn" id="auction-quick-${n}"></button>`).join('')}</div>
        <form class="auction-custom-row">
          <input id="auction-custom-input" type="number" inputmode="numeric" required placeholder="Custom total" aria-label="Custom bid">
          <button class="auction-bid-btn" id="auction-bid-btn">Place bid</button>
          <button type="button" id="auction-pass-btn">Pass</button>
        </form>
      </div>
      <div class="auction-players-list" id="auction-players-list"></div>
      <details class="auction-history" open><summary>Bid history</summary><ol></ol></details>
    </div>`;
  for (const n of increments) {
    overlay.querySelector('#auction-quick-' + n).onclick = () => getSocket()?.emit('place-bid', { amount: currentBid + n });
  }
  overlay.querySelector('form').onsubmit = event => {
    event.preventDefault();
    const input = overlay.querySelector('input');
    getSocket()?.emit('place-bid', { amount: input.valueAsNumber });
    input.value = '';
  };
  overlay.querySelector('#auction-pass-btn').onclick = () => getSocket()?.emit('pass-auction');
  document.body.appendChild(overlay);
  updateAuction(auctionState, players, currentPlayerId);
  overlay.showModal();
}

export function updateAuction(state, players, myId) {
  if (!overlay || !state) return;
  const find = selector => overlay.querySelector(selector);
  const leader = players.find(p => p.id === state.currentBidder);
  const name = leader?.id === myId ? 'You' : leader?.name;
  if (state.currentBid > currentBid) {
    const row = document.createElement('li');
    const amount = document.createElement('strong');
    amount.textContent = '$' + state.currentBid.toLocaleString();
    row.append(name || 'Player', amount);
    find('ol').prepend(row);
  }
  currentBid = state.currentBid || 0;
  find('#auction-bid-amount').textContent = '$' + currentBid.toLocaleString();
  find('#auction-bidder-name').textContent = leader ? (leader.id === myId ? 'You lead' : name + ' leads') : 'No bids yet';
  const cash = players.find(p => p.id === myId)?.money ?? 0;
  const passed = !state.participants.some(p => p.id === myId && !p.passed);
  const locked = passed || state.currentBidder === myId;
  find('#auction-cash').textContent = passed ? 'Watching auction' : `Your cash $${cash.toLocaleString()}`;
  for (const n of increments) {
    const button = find('#auction-quick-' + n);
    button.innerHTML = `$${currentBid + n}<span>+$${n}</span>`;
    button.disabled = locked || currentBid + n > cash;
  }
  const input = find('input');
  input.min = currentBid + 1;
  input.max = cash;
  input.disabled = find('#auction-bid-btn').disabled = locked || cash <= currentBid;
  find('#auction-pass-btn').disabled = locked;
  find('#auction-players-list').replaceChildren(...state.participants.map(p => {
    const chip = document.createElement('span');
    chip.className = 'auction-player-chip';
    chip.style.borderColor = players.find(player => player.id === p.id)?.color;
    chip.textContent = p.name + (p.passed ? ' · passed' : '');
    return chip;
  }));
  clearInterval(timer);
  const fill = find('#auction-timer-fill');
  const clock = find('#auction-clock');
  const tick = () => {
    const ms = Math.max(0, state.endsAt - Date.now());
    clock.textContent = Math.ceil(ms / 1000) + 's left';
    fill.style.width = Math.min(100, ms * 100 / state.durationMs) + '%';
    fill.style.background = ms < 1500 ? '#f46a62' : '';
    if (!ms) {
      clearInterval(timer);
      for (const control of overlay.querySelectorAll('input, button')) control.disabled = true;
    }
  };
  timer = setInterval(tick, 100);
  tick();
}
