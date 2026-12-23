import { GROUP_COLORS, getColorGroupPositions, getOwnedHouses, sortPortfolioPositions } from '../utils/gameRulesView.js';
import { getSocket } from '../main.js';
import { getPlayerAvatar, getPlayerColor, getTokenSvg } from '../utils/playerIdentity.js';

let overlay;
let countdownTimer;
let inboxReturnFocus;

function available(player) {
  return player && !player.isBankrupt && player.isConnected !== false;
}

export function canTrade({ players, myPlayerId }) {
  return available(players.find(p => p.id === myPlayerId))
    && players.some(p => p.id !== myPlayerId && available(p));
}

export function syncTradeModal(state) {
  if (!overlay) return;
  const partnerId = overlay.dataset.partnerId;
  if (!canTrade(state) || (partnerId && !available(state.players.find(p => p.id === partnerId)))) {
    closeTradeModal();
  } else if (!partnerId) {
    renderStep1(overlay.querySelector('.trade-body'), state.players, state.players.find(p => p.id === state.myPlayerId), state);
  }
}

export function closeTradeModal(tradeId) {
  if (!overlay || (tradeId !== undefined && overlay.dataset.tradeId !== String(tradeId))) return;
  clearInterval(countdownTimer);
  const restoreInboxFocus = overlay.classList.contains('trade-inbox') && overlay.contains(document.activeElement);
  const previousFocus = inboxReturnFocus;
  inboxReturnFocus = null;
  if (overlay.open) overlay.close();
  overlay.remove();
  overlay = null;
  if (restoreInboxFocus) {
    const candidates = [previousFocus, document.querySelector('.topbar-trade-btn'),
      document.querySelector('.game-page > .sidebar-tab-header .sidebar-tab-btn'),
      document.querySelector('.dice-roll-btn'), document.querySelector('.board-tile')];
    const target = candidates.find(el => el instanceof HTMLElement && el.isConnected &&
      el !== document.body && !el.disabled && !el.closest('[inert]') &&
      el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden');
    target?.focus({ preventScroll: true });
  }
}

function dialog(id, title, trade) {
  closeTradeModal();
  if (trade) inboxReturnFocus = document.activeElement;
  overlay = document.createElement('dialog');
  overlay.id = id;
  overlay.className = trade ? 'trade-overlay trade-inbox' : 'trade-overlay';
  overlay.setAttribute('aria-label', title);
  overlay.innerHTML = `
    <style>
      .trade-overlay {
        --paper:#fffefa; --ink:#113b37; --wash:#eaf2ef; --muted:#496761; --line:#cdded9;
        width:min(620px, 94vw); max-height:94dvh; margin:auto; padding:0;
        color:var(--ink); background:var(--paper); border:1px solid var(--line);
        border-radius:20px; box-shadow:0 18px 66px #00191655;
        font:500 15px/1.35 var(--font-heading); font-variant-numeric:tabular-nums;
      }
      body.dark-theme .trade-overlay {
        --paper:#1c1c1e; --ink:#f7f7f9; --wash:#2c2c2e; --muted:#c7c7cc; --line:#424245;
      }
      .trade-overlay::backdrop { background:#031e2477 }
      .trade-overlay.trade-inbox { position:fixed; inset:auto 12px 12px auto; margin:0;
        width:min(328px, calc(100vw - 24px)); max-height: min(72dvh, 580px); z-index:1200;
        border-radius:24px; box-shadow:0 8px 28px #0003; }
      .trade-inbox .trade-card { padding:12px; }
      .trade-inbox .trade-config { grid-template-columns:1fr; }
      .trade-inbox .trade-card h2 { font-size:16px; flex:1; }
      .trade-inbox .trade-prop-list { max-height:12dvh; }
      .trade-inbox .trade-side { padding:9px; }
      .trade-inbox .trade-body[hidden] { display:none; }
      .trade-inbox .trade-inbox-toggle { flex:none; min-height:44px; }
      @media(max-width:720px) {
        .trade-overlay.trade-inbox { inset:auto 8px max(62px,env(safe-area-inset-bottom)) auto; width:min(320px,calc(100vw - 16px)); max-height:55dvh; }
      }
      .trade-card { padding:18px; overflow-wrap:anywhere }
      .trade-card header,.trade-actions,.trade-player-card,.trade-prop-item,.trade-summary {
        display:flex; align-items:center; gap:8px; justify-content:space-between;
      }
      .trade-card h2 { font:800 23px var(--font-heading); color:inherit; margin:0 }
      .trade-body,.trade-player-grid,.trade-side,.trade-prop-list { display:grid; gap:10px }
      .trade-body { margin-top:12px }
      .trade-overlay :is(button,input[type=number]) {
        font:700 16px var(--font-heading); padding:8px 14px; border-radius:11px; min-width:0;
        min-height:44px; color:var(--ink); background:var(--wash); border:1px solid var(--line);
      }
      .trade-overlay button { cursor:pointer }
      .trade-overlay button:enabled:hover { box-shadow:inset 0 0 0 2px currentColor }
      .trade-overlay :focus-visible { outline:2px solid var(--ink); outline-offset:2px }
      .trade-player-avatar svg { width:42px; height:42px }
      .trade-player-name { flex:1; text-align:left }
      .trade-player-balance,.trade-card small,.trade-card p { color:var(--muted); font-size:14px; margin:0 }
      .trade-config { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:10px }
      .trade-side { background:var(--wash); padding:12px; border-radius:14px; min-width:0; align-content:start }
      .trade-side-title { font-size:18px; font-weight:800 }
      .trade-side-title::before { content:""; display:inline-block; width:10px; height:10px; border-radius:50%; background:var(--player); margin-right:7px }
      .trade-overlay input[type=number] { width:100%; margin-top:5px; background:var(--paper) }
      .trade-prop-list { max-height:30dvh; overflow:auto; gap:6px }
      .trade-prop-item { border-radius:8px; background:var(--paper); padding:8px; min-height:42px; border-left:6px solid; font-size:14px }
      label.trade-prop-item { cursor:pointer }
      label.trade-prop-item:has(:disabled) { color:var(--muted); cursor:not-allowed }
      .trade-prop-item input { flex:none; width:18px; height:18px; accent-color:#0a8265 }
      .trade-prop-item:has(:checked) { box-shadow:inset 0 0 0 2px #1ab98c }
      .trade-prop-item span { flex:1 }
      .trade-actions button { flex:1 }
      .trade-overlay .trade-btn-send,.trade-overlay .trade-btn-accept { background:#47deb0; color:#052926; border-color:transparent }
      .trade-overlay progress { width:100%; accent-color:#11b98e; height:10px }
      @media(max-width:520px) {
        .trade-config { grid-template-columns:minmax(0,1fr) }
        .trade-card { padding:12px }
        .trade-prop-list { max-height:16dvh }
        .trade-side { gap:6px; padding:10px }
      }
    </style>
    <div class="trade-card">
      <header><h2>${title}</h2>${trade ? '<strong id="trade-countdown-text">30s</strong>' : '<button aria-label="Close trade">×</button>'}</header>
      <div class="trade-body"></div>
    </div>`;
  overlay.addEventListener('cancel', event => {
    event.preventDefault();
    if (!trade) closeTradeModal();
  });
  if (trade) {
    overlay.dataset.tradeId = trade.tradeId;
  } else {
    overlay.querySelector('button').onclick = () => closeTradeModal();
    overlay.onclick = event => { if (event.target === overlay) closeTradeModal(); };
  }
  document.body.append(overlay);
  return overlay.querySelector('.trade-body');
}

export function showTradeModal(currentPlayer, players, gameState) {
  if (!canTrade(gameState)) return;
  if (overlay?.dataset.tradeId !== undefined) {
    // The existing keyboard shortcut reaches the pending inbox without stealing focus on receipt.
    const toggle = overlay.querySelector('.trade-inbox-toggle');
    if (toggle?.getAttribute('aria-expanded') === 'false') toggle.click();
    toggle?.focus({ preventScroll: true });
    return;
  }
  const body = dialog('trade-modal-overlay', 'Propose a trade');
  renderStep1(body, players, currentPlayer, gameState);
  overlay.showModal();
}

function renderStep1(body, players, currentPlayer, gameState) {
  const focusedPlayerId = body.contains(document.activeElement) ? document.activeElement.dataset.playerId : null;
  delete overlay.dataset.partnerId;
  const otherPlayers = players.filter(p => p.id !== currentPlayer.id && available(p));
  body.replaceChildren();

  const label = document.createElement('p');
  label.className = 'trade-section-label';
  label.textContent = 'Select a player to trade with';
  body.appendChild(label);

  const grid = document.createElement('div');
  grid.className = 'trade-player-grid';

  otherPlayers.forEach((p) => {
    const pc = document.createElement('button');
    pc.className = 'trade-player-card';
    pc.dataset.playerId = p.id;
    pc.addEventListener('click', () => {
      renderStep2(body, currentPlayer, p, gameState);
      body.querySelector('button').focus();
    });

    const avatar = document.createElement('div');
    avatar.className = 'trade-player-avatar';
    avatar.innerHTML = getTokenSvg(
      getPlayerAvatar(p),
      getPlayerColor(p, 0),
      { label: `${p.name || 'Player'} token` },
    );

    const name = document.createElement('div');
    name.className = 'trade-player-name';
    name.textContent = p.name;

    const balance = document.createElement('div');
    balance.className = 'trade-player-balance';
    balance.textContent = `$${p.money != null ? p.money : '???'}`;

    pc.appendChild(avatar);
    pc.appendChild(name);
    pc.appendChild(balance);
    grid.appendChild(pc);
  });

  body.appendChild(grid);
  if (focusedPlayerId) {
    const target = [...grid.querySelectorAll('button')].find(btn => btn.dataset.playerId === focusedPlayerId);
    (target || overlay.querySelector('header button'))?.focus({ preventScroll: true });
  }
}


function tradeSide(container, player, kind, state, proposal) {
  const side = document.createElement('section');
  side.className = 'trade-side';
  side.style.setProperty('--player', player.color);
  const give = kind === 'offer';
  const title = give ? 'You give' : 'You get';
  side.innerHTML = `<div class="trade-side-title">${title}</div><small></small>`;
  side.querySelector('small').textContent = `${player.name} · $${player.money.toLocaleString()} available`;
  if (proposal) {
    const cash = document.createElement('strong');
    cash.textContent = `$${proposal.money.toLocaleString()} cash`;
    side.append(cash);
  } else {
    side.insertAdjacentHTML('beforeend', `<label>Cash ($)
      <input type="number" min="0" max="${Math.max(0, player.money)}" inputmode="numeric" placeholder="0"
        aria-label="Cash to ${kind}" id="trade-${kind}-money">
    </label>`);
  }
  const list = document.createElement('div');
  list.className = 'trade-prop-list';
  list.id = `trade-${kind}-props`;
  for (const pos of sortPortfolioPositions((proposal || player).properties, state.board)) {
    const space = state.board[pos];
    const item = document.createElement(proposal ? 'div' : 'label');
    item.className = 'trade-prop-item';
    item.style.borderColor = GROUP_COLORS[space.group];
    item.innerHTML = `${proposal ? '' : '<input type="checkbox" name="property">'}<span></span><small>$${space.price}</small>`;
    item.querySelector('span').textContent = space.name + (state.mortgagedProperties?.includes(pos) ? ' · Mortgaged' : '');
    if (!proposal) {
      const input = item.querySelector('input');
      input.value = pos;
      input.disabled = getColorGroupPositions(state.board, space.group).some(p => getOwnedHouses(player, p) > 0);
      if (input.disabled) item.querySelector('span').append(' · Sell buildings first');
    }
    list.append(item);
  }
  if (!list.children.length) list.innerHTML = '<small>No properties</small>';
  side.append(list);
  container.append(side);
  return () => ({
    money: Number(side.querySelector('input[type=number]').value),
    properties: [...list.querySelectorAll(':checked')].map(input => Number(input.value))
  });
}

function renderStep2(body, currentPlayer, target, gameState) {
  overlay.dataset.partnerId = target.id;
  body.innerHTML = `<div class="trade-summary"><button type="button">← Back</button><strong></strong></div>
    <form><div class="trade-config"></div>
      <div class="trade-summary" style="padding:12px 0" aria-live="polite"></div>
      <div class="trade-actions"><button type="button">Cancel</button>
        <button class="trade-btn-send" id="trade-send-btn">Send trade</button></div>
    </form>`;
  body.querySelector('strong').textContent = 'Trading with ' + target.name;
  body.querySelector('button').onclick = () => {
    renderStep1(body, gameState.players, currentPlayer, gameState);
    body.querySelector('button')?.focus();
  };
  const form = body.querySelector('form');
  const config = form.querySelector('.trade-config');
  const offer = tradeSide(config, currentPlayer, 'offer', gameState);
  const request = tradeSide(config, target, 'request', gameState);
  form.querySelector('button').onclick = () => closeTradeModal();
  const summary = form.querySelector('.trade-summary');
  form.oninput = () => {
    const a = offer(), b = request();
    const count = a.properties.length + b.properties.length;
    summary.textContent = `${count} selected · Your cash after trade $${(currentPlayer.money - a.money + b.money).toLocaleString()}`;
  };
  form.oninput();
  form.onsubmit = event => {
    event.preventDefault();
    const a = offer(), b = request();
    if (!a.money && !b.money && !a.properties.length && !b.properties.length) {
      summary.textContent = 'Choose a property or enter an amount to trade.';
      return;
    }
    getSocket()?.emit('propose-trade', { toPlayerId: target.id, offer: a, request: b });
    closeTradeModal();
  };
}

function showProposal(trade, other, state, incoming) {
  const me = state.players.find(p => p.id === (incoming ? trade.toId : trade.fromId));
  if (!available(other) || !available(me)) return;
  const body = incoming
    ? dialog('trade-proposal-overlay', 'Incoming trade', trade)
    : dialog('trade-pending-overlay', 'Trade sent', trade);
  overlay.dataset.partnerId = other.id;
  body.innerHTML = `<progress max="30" value="30" aria-label="Time left"></progress>
    <strong></strong><div class="trade-config"></div>
    <div class="trade-actions">
      <button class="trade-btn-decline" id="${incoming ? 'trade-decline-btn' : 'trade-cancel-proposed-btn'}">${incoming ? 'Decline' : 'Cancel offer'}</button>
      ${incoming ? '<button class="trade-btn-accept" id="trade-accept-btn">Accept trade</button>' : ''}
    </div>`;
  body.querySelector('strong').textContent = (incoming ? 'From ' : 'Waiting for ') + other.name;
  const config = body.querySelector('.trade-config');
  tradeSide(config, me, 'offer', state, incoming ? trade.request : trade.offer);
  tradeSide(config, other, 'request', state, incoming ? trade.offer : trade.request);
  for (const button of body.querySelectorAll('button')) {
    button.onclick = () => {
      getSocket()?.emit('respond-trade', { tradeId: trade.tradeId, accepted: button.id === 'trade-accept-btn' });
      closeTradeModal();
    };
  }
  // Non-modal inbox: the board remains interactive. No focus stealing.
  const toggle = document.createElement('button');
  toggle.className = 'trade-inbox-toggle';
  toggle.textContent = 'Details';
  toggle.setAttribute('aria-expanded', 'false');
  overlay.querySelector('h2').after(toggle);
  body.hidden = true;
  toggle.onclick = () => {
    body.hidden = !body.hidden;
    toggle.setAttribute('aria-expanded', String(!body.hidden));
    toggle.textContent = body.hidden ? 'Details' : 'Collapse';
  };
  overlay.setAttribute('open', '');
  overlay.setAttribute('aria-label', (incoming ? 'Trade from ' : 'Trade sent to ') + other.name);
  overlay.querySelector('h2').textContent = (incoming ? 'Trade from ' : 'Sent to ') + other.name;
  const deadline = Number.isFinite(trade.endsAt) ? trade.endsAt : Date.now() + 30000;
  countdownTimer = setInterval(() => {
    const seconds = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    body.querySelector('progress').value = seconds;
    overlay.querySelector('#trade-countdown-text').textContent = seconds + 's';
    if (!seconds) closeTradeModal();
  }, 250);
}

export function showTradeProposal(trade, fromPlayer, gameState) {
  showProposal(trade, fromPlayer, gameState, true);
}

export function showPendingTradeProposal(trade, targetPlayer, gameState) {
  showProposal(trade, targetPlayer, gameState, false);
}
