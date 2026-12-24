const listId = 'activity-history-list';

export function renderActivityHistory(snapshot) {
  const list = document.getElementById(listId);
  const preview = document.getElementById('mobile-activity-list');
  if (!list && !preview) return;
  const records = Array.isArray(snapshot?.actionLog) ? snapshot.actionLog.slice(list ? -100 : -3).reverse() : [];
  const fragment = document.createDocumentFragment();
  for (const entry of records) {
    if (!entry || typeof entry.message !== 'string') continue;
    const item = document.createElement('li');
    const label = document.createElement('strong');
    label.textContent = ({card:'Card',purchase:'Property',rent:'Rent',jail:'Jail'})[entry.type] || 'Game';
    const text = document.createElement('span');
    text.textContent = entry.message;
    item.append(label, text);
    fragment.append(item);
  }
  if (!fragment.childNodes.length) {
    const empty = document.createElement('li');
    empty.textContent = 'No game activity yet.';
    fragment.append(empty);
  }
  if (preview) {
    const visible = Array.from(fragment.children).slice(0, 3).map(item => item.cloneNode(true));
    preview.replaceChildren(...visible);
  }
  list?.replaceChildren(fragment);
}

export function showActivityHistory(snapshot, openDialog, trigger) {
  const existing = document.querySelector('.activity-history-dialog[open]');
  if (existing) return;
  const dialog = document.createElement('dialog');
  dialog.className = 'game-dialog info-modal-overlay activity-history-dialog';
  dialog.innerHTML = '<section class="info-modal-card"><h2 id="activity-history-title">Game history</h2><p>Recent activity saved by the game server.</p><ol id="activity-history-list"></ol><form method="dialog"><button class="info-modal-close" autofocus>Close</button></form></section>';
  dialog.addEventListener('close', () => trigger?.focus({preventScroll:true}), {once:true});
  openDialog(dialog, 'activity-history-title');
  renderActivityHistory(snapshot);
}
