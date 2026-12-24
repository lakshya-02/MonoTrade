import { getTileIcon } from '../utils/tileIcons.js';

export function closeCardDrawModal() {
  document.querySelector('.card-modal-overlay[open]')?.close();
}

export function showCardDrawModal(type, text) {
  closeCardDrawModal();
  const chance = type === 'chance';
  const dialog = document.createElement('dialog');
  dialog.className = 'game-dialog card-modal-overlay';
  dialog.setAttribute('aria-labelledby', 'draw-title');
  dialog.setAttribute('aria-describedby', 'draw-effect');
  dialog.innerHTML = `
    <style>
      .card-modal-overlay .card-3d-container {width:min(340px,calc(100vw - 32px));gap:10px;--deck:#234b42;}
      .card-modal-overlay .card-3d-container.chance {--deck:#754451;}
      .card-modal-overlay .draw-front,.card-modal-overlay .draw-back {
        border:1px solid #c2a56b;border-radius:18px;overflow:hidden;
      }
      .card-modal-overlay .draw-front {background:#f0e6cf;color:#18342c;padding-bottom:20px;}
      .card-modal-overlay .draw-front h2 {font:600 21px/1.2 Inter,sans-serif;border-radius:0;padding:14px;background:var(--deck);color:#f5f1e6;}
      .card-modal-overlay .draw-front .tile-art {margin:14px auto;filter:none;}
      .card-modal-overlay .draw-front #draw-effect {color:#18342c;font:500 16px/1.5 Inter,sans-serif;padding-inline:18px;overflow-wrap:anywhere;}
      .card-modal-overlay .card-dismiss-hint {
        min-height:46px;background:#f0e6cf;color:#1d302a;border:1px solid #f0e6cf;
        border-radius:12px;font:600 15px/1.2 Inter,sans-serif;box-shadow:none;
      }
      .card-modal-overlay .card-dismiss-hint:focus-visible {outline:2px solid #335548;outline-offset:-4px;}
      @media(max-height:520px) {
        .card-modal-overlay .draw-front {padding-bottom:14px;}
        .card-modal-overlay .draw-front h2 {padding:10px;font-size:19px;}
        .card-modal-overlay .draw-front .tile-art {margin:8px auto;}
      }
    </style>
    <form method="dialog" class="card-3d-container ${chance ? 'chance' : 'chest'}">
      <div class="draw-card">
        <div class="draw-back" aria-hidden="true">MonoTrade</div>
        <div class="draw-front">
          <h2 id="draw-title">${chance ? 'Chance' : 'Community Chest'}</h2>
          ${getTileIcon({ type: chance ? 'chance' : 'community-chest' })}
          <p id="draw-effect"></p>
        </div>
      </div>
      <button autofocus class="card-dismiss-hint">Continue</button>
    </form>`;
  dialog.querySelector('#draw-effect').textContent = text;
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  document.body.append(dialog);
  dialog.showModal();
}
