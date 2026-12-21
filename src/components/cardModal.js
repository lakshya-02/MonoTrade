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
