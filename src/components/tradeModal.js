import { GROUP_COLORS, getColorGroupPositions, getOwnedHouses, getPortfolioGroup, getPortfolioGroupLabel, sortPortfolioPositions } from '../utils/gameRulesView.js';
import { getSocket } from '../main.js';
import { getPlayerAvatar, getPlayerColor, getTokenSvg } from '../utils/playerIdentity.js';

let overlay;
let countdownTimer;
let returnFocus;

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
  const restore = overlay.contains(document.activeElement);
  overlay.close();
  overlay.remove();
  overlay = null;
  if (restore && returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
  returnFocus = null;
}

function dialog(id, title, trade) {
  closeTradeModal();
  returnFocus = !trade && document.activeElement === document.body
    ? document.querySelector('.topbar-trade-btn:not(.hidden)')
    : document.activeElement;
  overlay = document.createElement('dialog');
  overlay.id = id;
  overlay.className = 'trade-overlay';
  overlay.setAttribute('aria-label', title);
  overlay.innerHTML = `
    <style>
      .trade-overlay {
        --paper:#194350; --ink:#fff8f0; --wash:#102e38; --muted:#9dbeb8;
        --line:#6d9693; --focus:#ff8882; --give:#ffc2b4; --get:#9dbeb8; --selection:#ff8882;
        box-sizing:border-box; width:min(520px,calc(100vw - 32px)); max-height:88dvh;
        position:fixed; inset:0 16px 0 auto; margin:auto 0; z-index:5002; padding:0;
        color:var(--ink); background:var(--paper); border:1px solid var(--line);
        border-radius:20px; box-shadow:0 20px 60px #071f2aaa;
        font:500 14px/1.45 Inter,system-ui,sans-serif; font-variant-numeric:tabular-nums;
        overflow:auto; overscroll-behavior:contain; scrollbar-width:thin;
      }
      .trade-overlay.minimized { inset:auto 16px 80px auto; width:auto }
      .trade-overlay.minimized .trade-body { display:none }
      .trade-overlay.minimized .trade-card { padding:8px 12px }
      .trade-card { padding:16px; overflow-wrap:anywhere }
      .trade-card header,.trade-actions,.trade-player-card,.trade-prop-item,.trade-summary {
        display:flex; align-items:center; gap:8px; justify-content:space-between;
      }
      .trade-card header { padding-bottom:12px; border-bottom:1px solid var(--line) }
      .trade-card h2 { font-size:21px; font-weight:650; line-height:1.2; color:inherit; margin:0; flex:1 }
      .trade-card header strong { color:var(--give); white-space:nowrap; font-size:15px }
      .trade-body,.trade-player-grid,.trade-side,.trade-prop-list,.trade-form { display:grid; gap:12px }
      .trade-body { margin-top:12px }
      .trade-overlay :is(button,input[type=number]) {
        box-sizing:border-box; font:600 14px/1.25 Inter,system-ui,sans-serif;
        padding:8px 12px; border-radius:10px; min-width:0; min-height:44px;
        color:var(--ink); background:var(--wash); border:1px solid var(--line);
      }
      .trade-overlay button { cursor:pointer; transition:background-color 120ms ease,border-color 120ms ease }
      .trade-overlay button:enabled:hover { border-color:var(--focus) }
      .trade-overlay button:disabled { opacity:.55; cursor:not-allowed }
      .trade-overlay :focus-visible { outline:2px solid var(--focus); outline-offset:2px }
      .trade-overlay header button { padding:0; width:44px; flex:none; font-size:22px }
      .trade-overlay.minimized header { padding:0;border:0 }
      .trade-player-avatar { flex:0 0 38px }
      .trade-player-avatar :is(img,svg) { display:block; width:38px; height:38px }
      .trade-player-name { flex:1; text-align:left; min-width:0; overflow-wrap:anywhere }
      .trade-player-balance { color:var(--give); white-space:nowrap; font-weight:500 }
      .trade-card small,.trade-card p { color:var(--muted); font-size:12px; margin:0 }
      .trade-summary strong { text-align:right; font-weight:600 }
      .trade-summary button { flex:none }
      .trade-config { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:12px }
      .trade-side { background:var(--wash); padding:12px; border:1px solid var(--line); border-radius:12px; min-width:0; align-content:start }
      .trade-side-title { font-size:17px; font-weight:650 }
      .trade-side-title::before { content:""; display:inline-block; width:10px; height:10px; border-radius:50%; background:var(--player,var(--get)); margin-right:8px }
      .trade-side.trade-give .trade-side-title { color:var(--give) }
      .trade-side.trade-get .trade-side-title { color:var(--get) }
      .trade-side > strong { font-size:22px; font-weight:650; line-height:1.2 }
      .trade-side > label { display:grid; gap:4px; font-size:12px; color:var(--muted) }
      .trade-overlay input[type=number] { width:100%; background:var(--paper); font-size:16px; font-variant-numeric:tabular-nums }
      .trade-prop-list { max-height:30dvh; overflow:auto; gap:4px; padding:2px; scrollbar-width:thin; overscroll-behavior:contain }
      .trade-group-label {font:600 12px/1.4 Inter,system-ui,sans-serif;color:var(--muted);margin:4px 0 0;}
      .trade-prop-item { border-radius:8px; background:var(--paper); padding:8px; min-height:44px; border-left:4px solid; font-size:13px }
      label.trade-prop-item { cursor:pointer }
      label.trade-prop-item:has(:disabled) { color:var(--muted); cursor:not-allowed }
      .trade-prop-item input { flex:none; width:18px; height:18px; accent-color:var(--selection) }
      .trade-prop-item:has(:checked) { box-shadow:inset 0 0 0 1px var(--focus) }
      .trade-prop-item span { flex:1; min-width:0 }
      .trade-ticket { padding:12px; border:1px solid var(--line); border-radius:12px; display:grid; gap:8px }
      .trade-ticket h3 { margin:0; font-size:13px; font-weight:600 }
      .trade-ticket-row { display:grid; grid-template-columns:1fr 1fr; gap:12px }
      .trade-ticket-row > div { display:grid; gap:4px }
      .trade-ticket-row strong { font-size:15px; font-weight:650 }
      .trade-ticket-give { color:var(--give) }
      .trade-ticket-get { color:var(--get) }
      .trade-ticket-balance { padding-top:8px; border-top:1px solid var(--line); font-size:13px }
      .trade-ticket-error:not(:empty) { color:#ffc2b4;font-size:13px }
      .trade-actions { position:sticky; bottom:0; z-index:1; background:var(--paper); padding:8px 0 4px }
      .trade-actions button { flex:1 }
      .trade-overlay button.trade-btn-send,.trade-overlay button.trade-btn-accept { background:#ff8882; color:#102e38; border-color:#ff8882 }
      .trade-overlay .trade-btn-send:enabled:hover,.trade-overlay .trade-btn-accept:enabled:hover { background:#ffc2b4 }
      .trade-overlay progress { width:100%; accent-color:var(--focus); height:6px }
      @media(max-width:520px) {
        .trade-overlay { inset:auto 8px calc(72px + env(safe-area-inset-bottom)); margin:0; width:auto; max-width:none; max-height:calc(100dvh - 80px - env(safe-area-inset-bottom)); border-radius:16px }
        .trade-overlay.minimized { inset:auto 8px calc(72px + env(safe-area-inset-bottom)) auto }
        .trade-card { padding:12px }
        .trade-config { grid-template-columns:minmax(0,1fr); gap:8px }
        .trade-side { gap:8px; padding:12px }
        .trade-prop-list { max-height:20dvh }
        .trade-actions { padding-bottom:4px }
      }
      @media(prefers-reduced-motion:reduce) { .trade-overlay button { transition:none } }
    </style>
    <div class="trade-card">
      <header><h2>${title}</h2>${trade ? '<strong id="trade-countdown-text">30s</strong><button aria-label="Minimize trade">−</button>' : '<button aria-label="Close trade">×</button>'}</header>
      <div class="trade-body"></div>
    </div>`;
  overlay.addEventListener('cancel', event => {
    event.preventDefault();
    if (!trade) closeTradeModal();
  });
  // Non-modal dialogs do not consistently emit cancel for Escape.
  overlay.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    if (!trade) closeTradeModal();
    else if (!overlay.classList.contains('minimized')) overlay.querySelector('header button').click();
  });
  if (trade) {
    overlay.dataset.tradeId = trade.tradeId;
    const toggle = overlay.querySelector('header button');
    toggle.onclick = () => {
      const small = overlay.classList.toggle('minimized');
      toggle.textContent = small ? '+' : '−';
      toggle.setAttribute('aria-label', small ? 'Restore trade' : 'Minimize trade');
      toggle.focus({ preventScroll: true });
    };
  } else {
    overlay.querySelector('button').onclick = () => closeTradeModal();
    overlay.onclick = event => { if (event.target === overlay) closeTradeModal(); };
  }
  document.body.append(overlay);
  return overlay.querySelector('.trade-body');
}

export function showTradeModal(currentPlayer, players, gameState) {
  if (!canTrade(gameState)) return;
  if (overlay?.dataset.tradeId) {
    if (overlay.classList.contains('minimized')) overlay.querySelector('header button').click();
    overlay.querySelector('header button').focus();
    return;
  }
  const body = dialog('trade-modal-overlay', 'Propose a trade');
  renderStep1(body, players, currentPlayer, gameState);
  overlay.show();
  body.querySelector('.trade-player-card')?.focus({ preventScroll: true });
}

function renderStep1(body, players, currentPlayer, gameState) {
  delete overlay.dataset.partnerId;
  const otherPlayers = players.filter(p => p.id !== currentPlayer.id && available(p));
  const focusedPlayer = document.activeElement?.dataset.playerId;
  body.replaceChildren();

  const label = document.createElement('p');
  label.className = 'trade-section-label';
  label.textContent = 'Choose a trading partner';
  body.appendChild(label);

  const grid = document.createElement('div');
  grid.className = 'trade-player-grid';

  otherPlayers.forEach((p) => {
    const pc = document.createElement('button');
    pc.className = 'trade-player-card';
    pc.type = 'button';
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
    balance.textContent = p.money == null ? 'Balance unavailable' : `$${p.money.toLocaleString()}`;

    pc.appendChild(avatar);
    pc.appendChild(name);
    pc.appendChild(balance);
    grid.appendChild(pc);
  });

  body.appendChild(grid);
  if (focusedPlayer) [...grid.children].find(card => card.dataset.playerId === focusedPlayer)?.focus({ preventScroll: true });
}


function tradeSide(container, player, kind, state, proposal) {
  const side = document.createElement('section');
  side.className = kind === 'offer' ? 'trade-side trade-give' : 'trade-side trade-get';
  side.style.setProperty('--player', getPlayerColor(player, 0));
  const give = kind === 'offer';
  const title = give ? 'You give' : 'You get';
  side.innerHTML = `<div class="trade-side-title">${title}</div><small></small>`;
  side.querySelector('small').textContent = proposal ? player.name : `${player.name} · $${player.money.toLocaleString()} available`;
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
  let lastGroup = null;
  for (const pos of sortPortfolioPositions((proposal || player).properties, state.board)) {
    const space = state.board[pos];
    const group = getPortfolioGroup(space);
    if (group !== lastGroup) {
      const heading = document.createElement('h3');
      heading.className = 'trade-group-label';
      heading.textContent = getPortfolioGroupLabel(group, space.country);
      list.append(heading);
      lastGroup = group;
    }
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
  if (!list.children.length) list.innerHTML = '<small class="trade-empty-text">No properties</small>';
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
    <form class="trade-form"><div class="trade-config"></div>
      <section class="trade-ticket" aria-label="Offer summary" aria-live="polite">
        <h3>Offer summary</h3>
        <div class="trade-ticket-row">
          <div><small>You give</small><strong class="trade-ticket-give"></strong></div>
          <div><small>You get</small><strong class="trade-ticket-get"></strong></div>
        </div>
        <div class="trade-ticket-balance"></div><div class="trade-ticket-error" role="status"></div>
      </section>
      <div class="trade-actions"><button type="button">Cancel</button>
        <button class="trade-btn-send" id="trade-send-btn">Send trade</button></div>
    </form>`;
  body.querySelector('strong').textContent = 'Trading with ' + target.name;
  body.querySelector('button').onclick = () => {
    renderStep1(body, gameState.players, currentPlayer, gameState);
    [...body.querySelectorAll('.trade-player-card')].find(card => card.dataset.playerId === target.id)?.focus();
  };
  const form = body.querySelector('form');
  const config = form.querySelector('.trade-config');
  const offer = tradeSide(config, currentPlayer, 'offer', gameState);
  const request = tradeSide(config, target, 'request', gameState);
  form.querySelector('button').onclick = () => closeTradeModal();
  const summary = form.querySelector('.trade-ticket');
  const error = summary.querySelector('.trade-ticket-error');
  const describe = side => `$${side.money.toLocaleString()} · ${side.properties.length} ${side.properties.length === 1 ? 'property' : 'properties'}`;
  form.oninput = () => {
    const a = offer(), b = request();
    summary.querySelector('.trade-ticket-give').textContent = describe(a);
    summary.querySelector('.trade-ticket-get').textContent = describe(b);
    summary.querySelector('.trade-ticket-balance').textContent = `Cash after trade: $${(currentPlayer.money - a.money + b.money).toLocaleString()}`;
    error.textContent = '';
  };
  form.oninput();
  form.onsubmit = event => {
    event.preventDefault();
    const a = offer(), b = request();
    if (!a.money && !b.money && !a.properties.length && !b.properties.length) {
      error.textContent = 'Choose a property or enter cash to trade.';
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
  overlay.show();
  const deadline = Number.isFinite(trade.endsAt) ? trade.endsAt : Date.now() + 30000;
  const updateCountdown = () => {
    const seconds = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    body.querySelector('progress').value = seconds;
    overlay.querySelector('#trade-countdown-text').textContent = seconds + 's';
    if (!seconds) closeTradeModal();
  };
  updateCountdown();
  if (overlay) countdownTimer = setInterval(updateCountdown, 250);
}

export function showTradeProposal(trade, fromPlayer, gameState) {
  showProposal(trade, fromPlayer, gameState, true);
}

export function showPendingTradeProposal(trade, targetPlayer, gameState) {
  showProposal(trade, targetPlayer, gameState, false);
}
