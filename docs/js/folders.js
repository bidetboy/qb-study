// Folder pickers for the folders inside a deck (see store.js for the data model).
import { h, modal, promptDialog } from './util.js?v=2ba0e754';
import { getDeck, childFolders, folderPath, folderTree, createFolder, getFolder } from './store.js?v=2ba0e754';

// "Deck › Folder › Subfolder" for a folder id (or just the deck name for the top level).
export function folderLabel(deckId, fid, { withDeck = true } = {}) {
  const names = folderPath(deckId, fid).map((f) => f.name);
  if (withDeck) names.unshift(getDeck(deckId)?.name ?? '');
  return names.join(' › ') || 'Top of deck';
}

// Every folder of the deck in display order, depth-first, with its depth.
export function flatFolders(deckId) {
  const out = [];
  const walk = (parentId, depth) => {
    for (const f of childFolders(deckId, parentId)) { out.push({ f, depth }); walk(f.id, depth + 1); }
  };
  walk(null, 0);
  return out;
}

// Ask for a folder in a deck. Resolves to a folder id, null for the top level, or undefined if cancelled.
// exclude: a folder id whose whole subtree can't be picked (moving a folder into itself).
export function pickFolder(deckId, { title = 'Move to folder', current = null, okLabel = 'Move here', exclude = null } = {}) {
  return new Promise((resolve) => {
    let done = false;
    let chosen = current || null;
    const banned = exclude ? folderTree(deckId, exclude) : new Set();
    const list = h('div', { class: 'folder-tree', role: 'listbox', 'aria-label': 'Folders' });
    const ok = h('button', { class: 'btn primary' }, okLabel);
    const paint = () => {
      const row = (fid, name, depth, disabled = false) => h('button', {
        type: 'button', role: 'option', 'aria-selected': String(chosen === fid), disabled,
        class: `folder-opt${chosen === fid ? ' on' : ''}`, style: `padding-left:${10 + depth * 20}px`,
        onClick: () => { chosen = fid; paint(); },
        onDblclick: () => { chosen = fid; finish(chosen); },
      }, h('span', { class: 'folder-icon', 'aria-hidden': 'true' }, fid ? '📁' : '🗂'), name);
      list.replaceChildren(
        row(null, `${getDeck(deckId).name} (top level)`, 0),
        ...flatFolders(deckId).map(({ f, depth }) => row(f.id, f.name, depth + 1, banned.has(f.id))));
      list.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
    };
    const finish = (v) => { if (!done) { done = true; resolve(v); m.close(); } };
    const newFolder = h('button', { type: 'button', class: 'btn small', onClick: async () => {
      const where = chosen ? `inside “${getFolder(deckId, chosen).name}”` : 'at the top level';
      const name = await promptDialog(`New folder ${where}`, '', 'Create');
      if (!name) return;
      chosen = createFolder(deckId, name, chosen).id;
      paint();
    } }, '＋ New folder');
    ok.addEventListener('click', () => finish(chosen));
    const m = modal(title, h('div', { class: 'stack' },
      h('p', { class: 'muted small', style: 'margin:0' }, 'Pick a folder. ＋ New folder makes one inside the folder you picked.'),
      list,
      h('div', { class: 'row between wrap gap-s' }, newFolder,
        h('div', { class: 'row gap-s' }, h('button', { class: 'btn', onClick: () => finish(undefined) }, 'Cancel'), ok))),
      { onClose: () => { if (!done) { done = true; resolve(undefined); } } });
    paint();
  });
}

// An inline "Folder: Deck › A › B  [Change…]" control. getDeckId returns the deck it applies to (or null).
export function folderField(getDeckId, initial = null) {
  let value = initial;
  let deckFor = getDeckId();
  const label = h('span', { class: 'folder-current' });
  const btn = h('button', { type: 'button', class: 'btn tiny' }, 'Change…');
  const el = h('div', { class: 'row gap-s wrap folder-field' }, h('span', null, 'Folder'), label, btn);
  const paint = () => {
    const d = getDeckId();
    if (d !== deckFor) { deckFor = d; value = null; }
    el.style.display = d ? '' : 'none';
    if (!d) return;
    if (value && !getFolder(d, value)) value = null;
    label.replaceChildren(h('span', { class: 'folder-icon', 'aria-hidden': 'true' }, value ? '📁' : '🗂'), ' ', folderLabel(d, value));
  };
  btn.addEventListener('click', async () => {
    const d = getDeckId();
    if (!d) return;
    const fid = await pickFolder(d, { title: `Folder in ${getDeck(d).name}`, current: value, okLabel: 'Choose' });
    if (fid !== undefined) { value = fid; paint(); }
  });
  paint();
  return { el, paint, get value() { return value; }, get deckId() { return getDeckId(); } };
}
