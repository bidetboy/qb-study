// Entry point: router + deck management, card editor, and study (review) screen.
import { h, $, $$, esc, toast, confirmDialog, promptDialog, download, fmtDate, modal, menuButton, folderIcon } from './util.js?v=d0af18eb';
import {
  db, loadDb, save, flush, replaceDb, createDeck, getDeck, deleteDeck, addNote, updateNote, getNote,
  deckIdsOf, notesInDeck, addNotesToDecks, removeNoteFromDeck, resetDeckProgress, extendNewToday,
  foldersOf, getFolder, childFolders, folderOf, folderPath, createFolder, renameFolder, moveFolder, reorderFolder,
  deleteFolder, moveNotesToFolder, notesInFolder, parseScope, scopeString,
  deckCounts, nextCard, nextDueTime, gradeCard, undoGrade, reviewsToday, storageMode,
  resetDb, refreshFromCloud, hasUnsaved,
} from './store.js?v=d0af18eb';
import {
  authEnabled, currentUser, signIn, signUp, signOut, usernameOf, changePassword,
  generateRecoveryCode, setRecoveryCode, hasRecoveryCode, resetPassword,
} from './auth.js?v=d0af18eb';
import { renderCloze, stripCloze, clozeNumbers, clozeAnswers, wrapSelection, clozeKeyHandler } from './cloze.js?v=d0af18eb';
import { pickFolder, folderField, folderLabel } from './folders.js?v=d0af18eb';
import { previewLabels, fmtSpan } from './srs.js?v=d0af18eb';
import { deckPicker, pickDecks, deckNames } from './convert.js?v=d0af18eb';
import { renderReader } from './reader.js?v=d0af18eb';
import { renderSearch, renderPackets, renderFrequency, renderSaved, renderStats } from './browse.js?v=d0af18eb';
import { renderPlay } from './multiplayer.js?v=d0af18eb';
import { renderImport } from './importer.js?v=d0af18eb';
import { initThemeToggle } from './theme.js?v=d0af18eb';

const main = $('#main');
initThemeToggle($('#theme-toggle'));
// Sticky bars sit just under the top bar, whose height changes when it wraps on small screens.
const topbar = $('.topbar');
if (topbar && 'ResizeObserver' in window) {
  new ResizeObserver(() => document.documentElement.style.setProperty('--topbar-h', `${topbar.offsetHeight}px`)).observe(topbar);
}

/* ================= Decks ================= */

const PICK_KEY = 'qb-study-picked-decks';

function renderDecks(el) {
  let picked;
  try { picked = new Set(JSON.parse(localStorage.getItem(PICK_KEY)) || []); } catch { picked = new Set(); }
  for (const id of [...picked]) if (!getDeck(id)) picked.delete(id);
  const multi = db.decks.length > 1;

  const studyPicked = h('button', { class: 'btn primary' });
  const pickedHint = h('span', { class: 'muted small' });
  const paintPicked = () => {
    localStorage.setItem(PICK_KEY, JSON.stringify([...picked]));
    const ids = [...picked];
    const c = ids.length ? deckCounts(ids.join(',')) : { new: 0, learn: 0, review: 0 };
    const n = c.new + c.learn + c.review;
    studyPicked.textContent = ids.length ? `Study ${ids.length} selected deck${ids.length === 1 ? '' : 's'}` : 'Study selected decks';
    studyPicked.disabled = ids.length < 1 || !n;
    pickedHint.textContent = ids.length
      ? `${c.new} new · ${c.learn} learning · ${c.review} due, mixed together`
      : 'Tick decks to study them together';
  };
  studyPicked.addEventListener('click', () => {
    const ids = db.decks.map((d) => d.id).filter((id) => picked.has(id));
    if (ids.length) location.hash = `#/study/${ids.map(encodeURIComponent).join(',')}`;
  });

  const row = (id, name, c, isAll = false) => h('tr', null,
    multi && h('td', { class: 'pick' }, !isAll && h('input', { type: 'checkbox', checked: picked.has(id), title: 'Include in a combined study session',
      onChange: (e) => { e.target.checked ? picked.add(id) : picked.delete(id); paintPicked(); } })),
    h('td', null, isAll ? h('b', null, name) : [h('a', { href: `#/deck/${id}` }, name),
      foldersOf(id).length > 0 && h('span', { class: 'muted small deck-folders' }, plural(foldersOf(id).length, 'folder'))]),
    h('td', { class: `num new${zero(c.new)}`, title: c.unseen > c.new ? `${c.unseen} new cards in all; ${c.new} allowed today (daily limit ${db.settings.newPerDay})` : null }, c.new),
    h('td', { class: `num learn${zero(c.learn)}` }, c.learn), h('td', { class: `num due${zero(c.review)}` }, c.review),
    // The buttons sit in a div: a flex <td> stops being a table cell and breaks the row's borders.
    h('td', null, h('div', { class: 'row gap-s end' },
      h('button', { class: 'btn small primary', disabled: !(c.new + c.learn + c.review), onClick: () => (location.hash = `#/study/${id}`) }, 'Study'),
      !isAll && h('button', { class: 'btn small add-btn', onClick: () => (location.hash = `#/add/${id}`) }, '＋ Add'))));

  if (multi) paintPicked();
  const nameInput = h('input', { class: 'input', placeholder: 'New deck name' });
  el.append(
    h('div', { class: 'row between wrap' },
      h('h2', null, 'Decks'),
      h('span', { class: 'muted small' }, `${reviewsToday().toLocaleString()} reviews today · ${db.cards.length.toLocaleString()} cards total`)),
    db.decks.length
      ? h('table', { class: 'table decks' },
          h('thead', null, h('tr', null, multi && h('th', { class: 'pick' }, ''), h('th', null, 'Deck'), h('th', { class: 'num' }, 'New'), h('th', { class: 'num' }, 'Learn'), h('th', { class: 'num' }, 'Due'), h('th', null, ''))),
          h('tbody', null, db.decks.map((d) => row(d.id, d.name, deckCounts(d.id))), multi && row('all', 'All decks', deckCounts('all'), true)))
      : h('div', { class: 'empty' },
          h('p', null, 'No decks yet. Create one below, then add your own cloze cards, or turn QB Reader questions into cards from the Reader, Search or Packets pages.'),
          h('p', null, 'Already have cloze cards in a Google Doc or a text file? ', h('a', { href: '#/import' }, 'Import them'), '.')),
    multi ? h('div', { class: 'row gap-s wrap', style: 'margin-top:12px' }, studyPicked, pickedHint) : '',
    h('form', { class: 'row gap-s wrap', style: 'margin-top:16px', onSubmit: (e) => {
      e.preventDefault();
      const name = nameInput.value.trim();
      if (!name) return;
      createDeck(name);
      route();
    } }, nameInput, h('button', { class: 'btn primary' }, 'Create deck'),
      h('a', { class: 'btn', href: '#/import', title: 'Make a deck from cloze notes in a text file, CSV/TSV, or text you paste' }, 'Import from a file…')),
    settingsPanel());
}

function settingsPanel() {
  const fileInput = h('input', { type: 'file', accept: 'application/json', style: 'display:none', onChange: async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (!data || !Array.isArray(data.decks)) throw new Error('Not a QB Study backup file');
      if (!(await confirmDialog('Replace ALL current data with this backup?', 'Replace'))) return;
      replaceDb(data);
      await flush();
      toast('Backup restored');
      route();
    } catch (err) { toast(err.message, 'error'); }
  } });
  return h('details', { class: 'panel', style: 'margin-top:32px' }, h('summary', null, 'Settings & data'),
    h('div', { class: 'stack', style: 'margin-top:10px' },
      storageMode === 'cloud' && accountSection(),
      h('label', { class: 'row gap-s' }, 'New cards per day (per deck)',
        h('input', { class: 'input year', type: 'number', min: 0, max: 9999, value: db.settings.newPerDay,
          onChange: (e) => { db.settings.newPerDay = Math.max(0, Number(e.target.value) || 0); save(); } })),
      h('div', { class: 'row gap-s wrap' },
        h('button', { class: 'btn small', onClick: () => download(`qb-study-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(db)) }, 'Export everything (JSON)'),
        h('button', { class: 'btn small', onClick: () => fileInput.click() }, 'Restore from backup…'), fileInput),
      h('p', { class: 'muted small' }, {
        cloud: 'Your progress is saved to your account and syncs across devices when you log in.',
        server: 'Data is saved to data/db.json next to the app, with a daily backup in data/backups/.',
      }[storageMode] ?? 'Your data is stored in this browser on this device only. Export a backup now and then — clearing site data or switching browsers starts fresh.')));
}

function accountSection() {
  const changePw = async () => {
    const pw = await promptDialog('New password (at least 6 characters)', '', 'Next', 'password');
    if (!pw) return;
    const again = await promptDialog('Type the new password again', '', 'Change password', 'password');
    if (again == null) return;
    if (pw !== again) return toast('Passwords do not match', 'error');
    try { await changePassword(pw); toast('Password changed'); } catch (err) { toast(err.message, 'error'); }
  };
  const newCode = async () => {
    if (!(await confirmDialog('Make a new recovery code? Your old code will stop working.', 'Make new code'))) return;
    await issueRecoveryCode('Here is your new recovery code. Your old one no longer works.');
  };
  return h('div', { class: 'stack account-box' },
    h('b', null, 'Account'),
    h('div', { class: 'row gap-s wrap' },
      h('button', { class: 'btn small', onClick: changePw }, 'Change password'),
      h('button', { class: 'btn small', onClick: newCode }, 'New recovery code')),
    h('p', { class: 'muted small' }, 'If you forget your password, your recovery code lets you reset it from the login screen.'));
}

/* ================= Deck browser (folders + cards) ================= */

// Explains why the deck's "new" count is lower than its number of new cards.
function limitText(c) {
  const limit = db.settings.newPerDay;
  const waiting = `${c.unseen} new card${c.unseen === 1 ? ' is' : 's are'} waiting`;
  if (!limit) return `${waiting}, but your daily new-card limit is 0. Change it under Settings & data on the Decks page.`;
  if (c.new) return `${c.new} of ${c.unseen} new cards can be studied today (daily limit: ${limit} new cards per deck).`;
  return `${waiting}. You’ve reached today’s limit of ${limit} new cards for this deck.`;
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const zero = (n) => (n ? '' : ' zero'); // class suffix that mutes a count of 0
const deckHref = (deckId, fid = null) => `#/deck/${encodeURIComponent(deckId)}${fid ? `/${encodeURIComponent(fid)}` : ''}`;
const scopeOf = (deckId, fid = null, only = false) => deckId + (fid ? `~${fid}${only ? '!' : ''}` : '');
const studyHref = (scope) => `#/study/${encodeURIComponent(scope)}`;
const anyToStudy = (c) => c.new + c.learn + c.review > 0;

// How each deck's card list is filtered and sorted, remembered per deck in this browser.
const VIEW_KEY = 'qb-study-deck-view';
function loadView(deckId) {
  try { return JSON.parse(localStorage.getItem(VIEW_KEY))?.[deckId] || {}; } catch { return {}; }
}
function storeView(deckId, v) {
  try {
    const all = JSON.parse(localStorage.getItem(VIEW_KEY)) || {};
    all[deckId] = v;
    localStorage.setItem(VIEW_KEY, JSON.stringify(all));
  } catch { /* private mode etc.: the view just isn't remembered */ }
}

const STATES = [
  ['all', 'All', () => true],
  ['new', 'New', (c) => c.state === 'new'],
  ['learning', 'Learning', (c) => c.state === 'learning' || c.state === 'relearning'],
  ['due', 'Due now', (c, now) => c.state !== 'new' && c.due <= now],
  ['studied', 'Studied', (c) => c.state !== 'new'],
];
const SORTS = [
  ['newest', 'Newest first'],
  ['oldest', 'Oldest first'],
  ['az', 'A–Z'],
  ['due', 'Due soonest'],
  ['lapses', 'Most lapses'],
];

const NOTE_DRAG = 'application/x-qb-study-notes';

function renderDeck(el, id, fid = null) {
  const deck = getDeck(id);
  if (!deck) { el.append(h('p', null, 'Deck not found. ', h('a', { href: '#/decks' }, 'Back to decks'))); return; }
  if (fid && !getFolder(id, fid)) { el.append(h('p', null, 'This folder no longer exists. ', h('a', { href: deckHref(id) }, `Back to ${deck.name}`))); return; }
  const folder = getFolder(id, fid);
  const view = { state: 'all', sort: 'newest', deep: false, ...loadView(id) };
  if (!STATES.some(([k]) => k === view.state)) view.state = 'all';
  if (!SORTS.some(([k]) => k === view.sort)) view.sort = 'newest';
  let filter = '';
  let lastClicked = null; // note id, for shift-click range selection
  const selected = new Set();
  const expanded = new Set();
  const pickedFolders = new Set();
  const canDrag = matchMedia('(pointer: fine)').matches;

  const headEl = h('div');
  const limitEl = h('div');
  const foldersEl = h('section', { class: 'folders-section' });
  const cardsHead = h('div', { class: 'row between wrap cards-head' });
  const toolbar = h('div', { class: 'card-toolbar' });
  const bulk = h('div', { class: 'bulk-sticky' });
  const list = h('div');

  const paintAll = () => { paintHead(); paintFolders(); paintCards(); };

  /* ---- moving cards ---- */
  const moveNotes = async (notes, target) => {
    if (target === undefined) {
      target = await pickFolder(id, { title: `Move ${plural(notes.length, 'note')} to…`, current: notes.length === 1 ? folderOf(notes[0], id) : fid });
      if (target === undefined) return;
    }
    moveNotesToFolder(notes, id, target);
    notes.forEach((n) => selected.delete(n.id));
    toast(`Moved ${plural(notes.length, 'note')} to ${folderLabel(id, target, { withDeck: !target })}`);
    paintAll();
  };

  // Folder rows and path links accept cards dragged from the list.
  const dropTarget = (target) => (canDrag ? {
    onDragover: (e) => {
      if (![...e.dataTransfer.types].includes(NOTE_DRAG)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      e.currentTarget.classList.add('drop-on');
    },
    onDragleave: (e) => { if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.classList.remove('drop-on'); },
    onDrop: (e) => {
      e.currentTarget.classList.remove('drop-on');
      let ids;
      try { ids = JSON.parse(e.dataTransfer.getData(NOTE_DRAG)); } catch { return; }
      e.preventDefault();
      const notes = db.notes.filter((n) => ids.includes(n.id));
      if (notes.length) moveNotes(notes, target);
    },
  } : {});

  /* ---- folder actions ---- */
  const newFolder = async (parentId = fid) => {
    const where = parentId ? `inside “${getFolder(id, parentId).name}”` : `in ${deck.name}`;
    const name = await promptDialog(`New folder ${where}`, '', 'Create');
    if (!name) return;
    createFolder(id, name, parentId);
    paintAll();
  };
  const renameF = async (f) => {
    const name = await promptDialog('Rename folder', f.name);
    if (name) { renameFolder(id, f.id, name); paintAll(); }
  };
  const moveF = async (f) => {
    const target = await pickFolder(id, { title: `Move “${f.name}” into…`, current: f.parentId, exclude: f.id });
    if (target === undefined || target === (f.parentId || null)) return;
    if (!moveFolder(id, f.id, target)) return toast('A folder can’t go inside itself', 'error');
    toast(`Moved “${f.name}” to ${folderLabel(id, target, { withDeck: !target })}`);
    if (f.id === fid) route(); else paintAll();
  };
  const deleteF = async (f) => {
    const own = notesInFolder(id, f.id).length;
    const subs = childFolders(id, f.id).length;
    const parent = f.parentId ? `“${getFolder(id, f.parentId).name}”` : `the top of ${deck.name}`;
    const moving = [own && plural(own, 'note'), subs && plural(subs, 'subfolder')].filter(Boolean).join(' and ');
    const msg = `Delete the folder “${f.name}”?` + (moving ? ` Its ${moving} move up into ${parent}. No cards are deleted.` : ' It’s empty.');
    if (!(await confirmDialog(msg, 'Delete folder'))) return;
    deleteFolder(id, f.id);
    if (f.id === fid) location.hash = deckHref(id, f.parentId); else paintAll();
  };
  const folderMenu = (f, here = false) => [
    !here && ['Open', () => (location.hash = deckHref(id, f.id))],
    notesInFolder(id, f.id).length && childFolders(id, f.id).length
      && ['Study only the cards directly in this folder', () => (location.hash = studyHref(scopeOf(id, f.id, true))),
        { disabled: !anyToStudy(deckCounts(scopeOf(id, f.id, true))) }],
    ['＋ New folder inside', () => newFolder(f.id)],
    ['Rename…', () => renameF(f)],
    ['Move into another folder…', () => moveF(f)],
    !here && ['Move up', () => { reorderFolder(id, f.id, -1); paintFolders(); }],
    !here && ['Move down', () => { reorderFolder(id, f.id, 1); paintFolders(); }],
    ['-'],
    ['Delete folder…', () => deleteF(f), { danger: true }],
  ];

  /* ---- deck actions ---- */
  const deckMenu = () => [
    ['Rename deck…', async () => { const name = await promptDialog('Rename deck', deck.name); if (name) { deck.name = name; save(); paintHead(); } }],
    ['Reset progress…', async () => {
      const notes = notesInDeck(id);
      const ids = new Set(notes.map((n) => n.id));
      const studied = db.cards.filter((x) => ids.has(x.noteId) && x.state !== 'new').length;
      if (!studied) return toast('Every card in this deck is already new');
      const shared = notes.filter((n) => deckIdsOf(n).length > 1).length;
      const msg = `Reset progress on ${plural(studied, 'studied card')} in “${deck.name}”? They go back to new, as if never reviewed. This can’t be undone.`
        + (shared ? ` ${shared} of these notes are also in other decks and will reset there too.` : '');
      if (!(await confirmDialog(msg, 'Reset progress'))) return;
      const n = resetDeckProgress(id);
      toast(`Reset ${plural(n, 'card')} to new`);
      paintAll();
    }],
    ['Export (JSON)', () => download(`${deck.name}.json`, JSON.stringify({ deck, notes: notesInDeck(id) }, null, 2))],
    ['-'],
    ['Delete deck…', async () => {
      if (await confirmDialog(`Delete “${deck.name}” and all its cards? Notes that are also in other decks stay there.`)) { deleteDeck(id); location.hash = '#/decks'; }
    }, { danger: true }],
  ];

  /* ---- header: path, title, counts, main actions ---- */
  const paintHead = () => {
    const path = folderPath(id, fid);
    const c = deckCounts(scopeOf(id, fid));
    const sep = () => h('span', { class: 'crumb-sep', 'aria-hidden': 'true' }, '›');
    const crumbs = h('div', { class: 'crumbs small', role: 'navigation', 'aria-label': 'Folder path' },
      h('a', { href: '#/decks' }, 'Decks'),
      fid && [sep(), h('a', { href: deckHref(id), class: 'crumb', ...dropTarget(null) }, deck.name)],
      path.slice(0, -1).map((f) => [sep(), h('a', { href: deckHref(id, f.id), class: 'crumb', ...dropTarget(f.id) }, f.name)]));
    headEl.replaceChildren(h('div', { class: 'row between wrap gap deck-head' },
      h('div', { class: 'grow' }, crumbs,
        h('h2', null, folder ? [folderIcon(), ' ', folder.name] : deck.name)),
      h('div', { class: 'row gap-s wrap' },
        h('span', { class: 'muted' }, h('span', { class: `new${zero(c.new)}` }, c.new), ' new · ', h('span', { class: `learn${zero(c.learn)}` }, c.learn), ' learn · ', h('span', { class: `due${zero(c.review)}` }, c.review), ' due'),
        h('button', { class: 'btn primary', disabled: !anyToStudy(c), title: folder ? 'Study this folder, including the folders inside it' : null,
          onClick: () => (location.hash = studyHref(scopeOf(id, fid))) }, 'Study'),
        h('button', { class: 'btn', onClick: () => (location.hash = `#/add/${id}${fid ? `/${fid}` : ''}`) }, '＋ Add card'),
        h('button', { class: 'btn', onClick: () => newFolder() }, '＋ New folder'),
        h('button', { class: 'btn', title: 'Add cloze notes from a text file or pasted text', onClick: () => (location.hash = `#/import/${id}${fid ? `/${fid}` : ''}`) }, 'Import…'),
        menuButton('⋯', folder ? folderMenu(folder, true) : deckMenu(),
          { cls: 'btn', title: folder ? 'Folder actions' : 'Deck actions' }))));
    limitEl.replaceChildren(c.unseen > c.new ? h('div', { class: 'panel limit-note row wrap gap-s' },
      h('span', { class: 'grow' }, limitText(c)),
      db.settings.newPerDay > 0 && h('button', { class: 'btn small', onClick: () => { extendNewToday(id, db.settings.newPerDay); paintAll(); } }, `Study ${db.settings.newPerDay} more today`)) : '');
  };

  /* ---- subfolders ---- */
  const paintFolders = () => {
    const subs = childFolders(id, fid);
    for (const x of [...pickedFolders]) if (!subs.some((f) => f.id === x)) pickedFolders.delete(x);
    if (!subs.length) {
      foldersEl.replaceChildren(!fid && !foldersOf(id).length && notesInDeck(id).length > 1
        ? h('p', { class: 'muted small folder-hint' }, 'Tip: split a deck into folders with ＋ New folder, e.g. a folder per playwright with a folder per play inside. Then study one folder at a time.')
        : '');
      return;
    }
    const multi = subs.length > 1;
    const studyPicked = h('button', { class: 'btn small primary' });
    const pickedHint = h('span', { class: 'muted small' });
    const paintPicked = () => {
      const scope = subs.filter((f) => pickedFolders.has(f.id)).map((f) => scopeOf(id, f.id)).join(',');
      const c = scope ? deckCounts(scope) : null;
      studyPicked.textContent = pickedFolders.size ? `Study ${plural(pickedFolders.size, 'selected folder')}` : 'Study selected folders';
      studyPicked.disabled = !c || !anyToStudy(c);
      studyPicked.style.display = c ? '' : 'none';
      pickedHint.textContent = c ? `${c.new} new · ${c.learn} learning · ${c.review} due, mixed together` : 'Tick folders to study several together';
      studyPicked.onclick = () => { if (scope) location.hash = studyHref(scope); };
    };
    const row = (f) => {
      const c = deckCounts(scopeOf(id, f.id));
      const inner = childFolders(id, f.id).length;
      const bits = [inner && plural(inner, 'folder'), plural(c.total, 'card')].filter(Boolean).join(' · ');
      return h('div', { class: 'folder-row', ...dropTarget(f.id) },
        multi && h('input', { type: 'checkbox', class: 'folder-check', checked: pickedFolders.has(f.id), 'aria-label': `Pick ${f.name} to study with other folders`,
          onChange: (e) => { e.target.checked ? pickedFolders.add(f.id) : pickedFolders.delete(f.id); paintPicked(); } }),
        h('a', { class: 'folder-link grow', href: deckHref(id, f.id) },
          folderIcon(),
          h('span', { class: 'folder-name' }, f.name),
          h('span', { class: 'muted small folder-sub' }, bits)),
        h('span', { class: 'folder-counts small' },
          h('span', { class: `new${zero(c.new)}`, title: 'New' }, c.new), h('span', { class: `learn${zero(c.learn)}`, title: 'Learning' }, c.learn), h('span', { class: `due${zero(c.review)}`, title: 'Due' }, c.review)),
        h('button', { class: 'btn tiny primary', disabled: !anyToStudy(c), onClick: () => (location.hash = studyHref(scopeOf(id, f.id))) }, 'Study'),
        menuButton('⋯', folderMenu(f), { cls: 'btn tiny ghost', title: `Actions for ${f.name}` }));
    };
    foldersEl.replaceChildren(
      h('h3', { class: 'section-title' }, 'Folders'),
      h('div', { class: 'folder-list' }, subs.map(row)),
      multi ? h('div', { class: 'row gap-s wrap folder-pick-bar' }, studyPicked, pickedHint) : '');
    if (multi) paintPicked();
  };

  /* ---- cards ---- */
  const hasSubs = () => childFolders(id, fid).length > 0;
  const deepNow = () => hasSubs() && (view.deep || !!filter);

  const searchInput = h('input', { class: 'input grow', type: 'search', placeholder: 'Search cards…', 'aria-label': 'Search cards',
    onInput: (e) => { filter = e.target.value; paintCards(); } });
  const sortSelect = h('select', { class: 'input small', 'aria-label': 'Sort cards',
    onChange: (e) => { view.sort = e.target.value; storeView(id, view); paintCards(); } },
  SORTS.map(([k, label]) => h('option', { value: k, selected: view.sort === k }, label)));
  const deepBox = h('input', { type: 'checkbox', checked: view.deep, onChange: (e) => { view.deep = e.target.checked; storeView(id, view); paintCards(); } });
  const deepLabel = h('label', { class: 'row gap-s small deep-toggle', title: 'Also list the cards inside the folders in here' }, deepBox, 'Include subfolders');
  const stateBar = h('div', { class: 'segmented state-bar', role: 'radiogroup', 'aria-label': 'Show cards' });
  toolbar.append(h('div', { class: 'row gap-s wrap' }, searchInput, sortSelect, deepLabel), stateBar);

  const sorters = (cardsOf) => {
    const minDue = (n) => Math.min(...cardsOf(n).filter((c) => c.state !== 'new').map((c) => c.due), Infinity);
    const lapses = (n) => cardsOf(n).reduce((a, c) => a + (c.lapses || 0), 0);
    return {
      newest: (a, b) => b.created - a.created,
      oldest: (a, b) => a.created - b.created,
      az: (a, b) => stripCloze(a.text).localeCompare(stripCloze(b.text), undefined, { sensitivity: 'base', numeric: true }),
      due: (a, b) => minDue(a) - minDue(b) || b.created - a.created,
      lapses: (a, b) => lapses(b) - lapses(a) || b.created - a.created,
    };
  };

  let shownNotes = [];
  const paintCards = () => {
    const now = Date.now();
    const byNote = new Map();
    for (const c of db.cards) { if (!byNote.has(c.noteId)) byNote.set(c.noteId, []); byNote.get(c.noteId).push(c); }
    const cardsOf = (n) => byNote.get(n.id) || [];
    const deep = deepNow();
    const pool = notesInFolder(id, fid, deep);
    const q = filter.trim().toLowerCase();
    const matched = q ? pool.filter((n) => (n.text + ' ' + n.extra).toLowerCase().includes(q)) : pool;
    const test = (k) => STATES.find((s) => s[0] === k)[2];
    stateBar.replaceChildren(...STATES.map(([k, label]) => {
      const count = k === 'all' ? matched.length : matched.filter((n) => cardsOf(n).some((c) => test(k)(c, now))).length;
      return h('button', { type: 'button', role: 'radio', 'aria-checked': String(view.state === k), class: `seg${view.state === k ? ' on' : ''}`,
        onClick: () => { view.state = k; storeView(id, view); paintCards(); } }, label, h('span', { class: 'seg-count' }, count));
    }));
    shownNotes = matched.filter((n) => cardsOf(n).some((c) => test(view.state)(c, now))).sort(sorters(cardsOf)[view.sort]);
    // Only cards you can see stay selected, so a bulk action never touches hidden ones.
    const visible = new Set(shownNotes.map((n) => n.id));
    for (const x of [...selected]) if (!visible.has(x)) selected.delete(x);
    deepLabel.style.display = hasSubs() ? '' : 'none';
    deepBox.checked = view.deep;
    deepBox.disabled = !!filter;

    const where = folder ? `“${folder.name}”` : deck.name;
    cardsHead.replaceChildren(
      h('h3', { class: 'section-title' }, hasSubs() ? (deep ? `Cards in ${where} and its folders` : `Cards directly in ${where}`) : 'Cards'),
      h('span', { class: 'muted small' }, shownNotes.length === pool.length ? plural(pool.length, 'note') : `${shownNotes.length} of ${plural(pool.length, 'note')}`,
        ` (${plural(shownNotes.reduce((a, n) => a + cardsOf(n).length, 0), 'card')})`,
        filter && hasSubs() ? ' · searching every folder in here' : ''));
    paintBulk();

    list.replaceChildren(shownNotes.length
      ? h('div', { class: 'note-list' }, shownNotes.map((n) => noteRow(n, cardsOf(n), deep, now)))
      : h('div', { class: 'empty muted' },
        pool.length ? 'No cards match.'
          : hasSubs() && !deep ? h('span', null, 'No cards directly in here — they’re in the folders above. ', h('button', { class: 'linkish', onClick: () => { view.deep = true; storeView(id, view); paintCards(); } }, 'Show them all'))
            : h('span', null, folder ? 'This folder is empty. ' : 'No cards yet. ',
              h('a', { href: `#/add/${id}${fid ? `/${fid}` : ''}` }, 'Add a card'), ' or ',
              h('a', { href: `#/import/${id}${fid ? `/${fid}` : ''}` }, 'import some'),
              folder && notesInDeck(id).length ? ', or move cards here with “Move to…”' : '', '.')));
  };

  const removeOrDelete = async (notes) => {
    const deleting = notes.filter((n) => deckIdsOf(n).length === 1).length;
    if (deleting && !(await confirmDialog(deleting === notes.length
      ? `Delete ${notes.length === 1 ? 'this note' : `these ${notes.length} notes`} and ${notes.length === 1 ? 'its' : 'their'} cards?`
      : `${deleting} of these notes are only in this deck and will be deleted with their cards. The rest stay in their other decks.`))) return;
    notes.forEach((n) => { removeNoteFromDeck(n, id); selected.delete(n.id); });
    paintAll();
  };

  const paintBulk = () => {
    const notes = shownNotes;
    const chosen = db.notes.filter((n) => selected.has(n.id));
    const allOn = notes.length > 0 && notes.every((n) => selected.has(n.id));
    const all = h('input', { type: 'checkbox', checked: allOn, 'aria-label': 'Select every card shown',
      onChange: (e) => { notes.forEach((n) => selected[e.target.checked ? 'add' : 'delete'](n.id)); paintCards(); } });
    all.indeterminate = !allOn && notes.some((n) => selected.has(n.id));
    bulk.classList.toggle('active', chosen.length > 0);
    bulk.replaceChildren(notes.length ? h('div', { class: 'row wrap gap-s bulk-bar' },
      h('label', { class: 'row gap-s' }, all, chosen.length ? `${chosen.length} selected` : 'Select all'),
      chosen.length > 0 && [
        h('button', { class: 'btn tiny primary', onClick: () => moveNotes(chosen) }, 'Move to folder…'),
        h('button', { class: 'btn tiny', onClick: async () => {
          const ids = await pickDecks(`Add ${plural(chosen.length, 'note')} to…`, [], 'Add');
          if (!ids) return;
          addNotesToDecks(chosen, ids);
          toast(`Added to ${deckNames(ids)}`);
          paintCards();
        } }, 'Add to decks…'),
        h('button', { class: 'btn tiny ghost', onClick: () => removeOrDelete(chosen) }, 'Remove from this deck'),
        h('button', { class: 'btn tiny ghost', onClick: () => { selected.clear(); paintCards(); } }, 'Clear')],
      chosen.length === 0 && notes.length > 1 && h('span', { class: 'muted small' }, 'Shift-click to select a range' + (canDrag ? ' · drag cards onto a folder to move them' : ''))) : '');
  };

  const toggleSelect = (n, e) => {
    const on = e.target.checked;
    if (e.shiftKey && lastClicked) {
      const ids = shownNotes.map((x) => x.id);
      const a = ids.indexOf(lastClicked);
      const b = ids.indexOf(n.id);
      if (a >= 0 && b >= 0) for (const x of ids.slice(Math.min(a, b), Math.max(a, b) + 1)) selected[on ? 'add' : 'delete'](x);
    }
    selected[on ? 'add' : 'delete'](n.id);
    lastClicked = n.id;
    for (const r of list.querySelectorAll('.note-row')) {
      const on2 = selected.has(r.dataset.id);
      r.classList.toggle('selected', on2);
      r.querySelector('.note-check').checked = on2;
    }
    paintBulk();
  };

  const cardStats = (c, now) => {
    if (c.state === 'new') return 'new · not studied yet';
    const due = c.due <= now ? 'due now' : `due ${fmtDate(c.due)}`;
    const bits = [c.state, plural(c.reps || 0, 'review'), plural(c.lapses || 0, 'lapse')];
    if (c.state === 'review' || c.state === 'relearning') bits.push(`interval ${plural(c.interval, 'day')}`, `ease ${Math.round((c.ease || 2.5) * 100)}%`);
    return [...bits, due].join(' · ');
  };

  const details = (n, cards, now) => h('div', { class: 'card-details' },
    [...cards].sort((a, b) => a.ord - b.ord).map((c) => h('div', { class: 'card-detail' },
      h('div', { class: 'row between wrap gap-s small' },
        h('b', null, `Card ${c.ord}`),
        h('span', { class: `muted state-text state-${c.state}` }, cardStats(c, now))),
      h('div', { class: 'card-front', html: renderCloze(n.text, c.ord, 'front') }),
      h('div', { class: 'small' }, h('span', { class: 'muted' }, 'Answer: '), h('span', { class: 'cloze', html: clozeAnswers(n.text, c.ord).map(esc).join(' · ') })))),
    n.extra && h('div', { class: 'card-detail extra' }, h('div', { class: 'small muted' }, 'Back extra'), h('div', { html: renderCloze(n.extra, 0, 'preview') })),
    h('div', { class: 'muted small' }, `Added ${fmtDate(n.created)}`, n.modified && n.modified - n.created > 60_000 ? ` · edited ${fmtDate(n.modified)}` : ''));

  const noteRow = (n, cards, deep, now) => {
    const others = deckIdsOf(n).filter((x) => x !== id);
    const nf = folderOf(n, id);
    const open = expanded.has(n.id);
    const toggleOpen = () => { open ? expanded.delete(n.id) : expanded.add(n.id); paintCards(); };
    const relPath = deep && nf !== fid ? folderPath(id, nf).slice(folderPath(id, fid).length).map((f) => f.name).join(' › ') : '';
    const pills = cards.sort((a, b) => a.ord - b.ord).map((x) => {
      const label = x.state === 'new' ? 'new' : x.due <= now ? 'due' : `in ${fmtSpan(x.due - now)}`;
      return h('span', { class: `pill state-${x.state}`, title: `c${x.ord} · ${x.state} · ${x.reps} reviews · ${x.lapses} lapses` }, `c${x.ord} ${label}`);
    });
    return h('div', {
      class: `note-row${selected.has(n.id) ? ' selected' : ''}${open ? ' open' : ''}`, 'data-id': n.id, draggable: canDrag ? 'true' : null,
      onDragstart: (e) => {
        if (!canDrag || e.target.closest?.('button, input, a')) return;
        const ids = selected.has(n.id) ? [...selected] : [n.id];
        e.dataTransfer.setData(NOTE_DRAG, JSON.stringify(ids));
        e.dataTransfer.setData('text/plain', `${plural(ids.length, 'note')}`);
        e.dataTransfer.effectAllowed = 'move';
        document.body.classList.add('dragging-notes');
      },
      onDragend: () => { document.body.classList.remove('dragging-notes'); $$('.drop-on').forEach((x) => x.classList.remove('drop-on')); },
    },
    h('input', { type: 'checkbox', class: 'note-check', checked: selected.has(n.id), 'aria-label': 'Select', onClick: (e) => toggleSelect(n, e) }),
    h('div', { class: 'grow' },
      h('div', { class: 'note-text clickable', title: open ? 'Hide cards' : 'Show each card', html: renderCloze(n.text, 0, 'preview'),
        onClick: (e) => { if (!getSelection().toString()) toggleOpen(); e.stopPropagation(); } }),
      h('div', { class: 'row wrap gap-s small' },
        h('button', { type: 'button', class: 'linkish expand-btn', 'aria-expanded': String(open), onClick: toggleOpen },
          open ? '▾ Hide cards' : `▸ ${cards.length === 1 ? 'Card' : `${cards.length} cards`}`),
        pills,
        relPath && h('a', { class: 'folder-tag', href: deckHref(id, nf), title: 'Open this folder' }, folderIcon(), ' ', relPath),
        others.length > 0 && h('span', { class: 'muted' }, `also in ${deckNames(others)}`),
        n.source && h('span', { class: 'muted' }, `from ${n.source.set ?? 'QB Reader'}${n.source.packet != null ? ` P${n.source.packet}` : ''}`)),
      open && details(n, cards, now)),
    h('div', { class: 'row gap-s note-actions' },
      h('button', { class: 'btn tiny', onClick: () => (location.hash = `#/edit/${n.id}/${id}${fid ? `/${fid}` : ''}`) }, 'Edit'),
      menuButton('⋯', [
        ['Move to folder…', () => moveNotes([n])],
        ['Decks…', async () => {
          const ids = await pickDecks('Decks for this note', deckIdsOf(n));
          if (ids) { updateNote(n, { deckIds: ids }); paintAll(); }
        }],
        ['-'],
        [others.length ? 'Remove from this deck' : 'Delete note', () => removeOrDelete([n]), { danger: true }],
      ], { cls: 'btn tiny ghost', title: 'More actions for this note' })));
  };

  el.append(headEl, limitEl, foldersEl,
    h('section', { class: 'cards-section' }, cardsHead, toolbar, bulk, list));
  paintAll();
}

/* ================= Editor ================= */

function renderEditor(el, { note = null, deckId = null, folderId = null }) {
  const isEdit = !!note;
  if (deckId && !getDeck(deckId)) deckId = null;
  if (isEdit && deckId && !deckIdsOf(note).includes(deckId)) deckId = null;
  if (folderId && !(deckId && getFolder(deckId, folderId))) folderId = null;
  // The deck whose folder the editor sets: the one you came from, else the first deck picked.
  const ctxDeck = () => (decks.value.includes(deckId) ? deckId : decks.value[0] ?? null);
  const decks = deckPicker(note ? deckIdsOf(note) : [deckId ?? db.decks[0]?.id], () => folder.paint());
  const startDeck = ctxDeck();
  const folder = folderField(ctxDeck, isEdit ? (startDeck ? folderOf(note, startDeck) : null) : folderId);
  const text = h('textarea', { class: 'input mono', rows: 6, placeholder: 'e.g. The {{c1::Treaty of Westphalia}} ended the {{c2::Thirty Years’ War}} in {{c3::1648}}.', value: note?.text ?? '' });
  const extra = h('textarea', { class: 'input', rows: 3, placeholder: 'Optional extra info shown on the back', value: note?.extra ?? '' });
  const preview = h('div', { class: 'preview' });
  const info = h('div', { class: 'muted small' });
  const sync = () => {
    preview.innerHTML = renderCloze(text.value, 0, 'preview') || '<span class="muted">Preview</span>';
    const n = clozeNumbers(text.value).length;
    info.textContent = n ? `${n} card${n === 1 ? '' : 's'} will be generated` : 'Add at least one cloze: select text and press Alt+C';
  };
  text.addEventListener('input', sync);
  text.addEventListener('keydown', clozeKeyHandler);
  sync();

  const submit = () => {
    if (!decks.value.length) return toast('Pick or create a deck first', 'error');
    if (!clozeNumbers(text.value).length) return toast('Add at least one cloze deletion', 'error');
    const folders = folder.deckId ? { [folder.deckId]: folder.value } : null;
    if (isEdit) {
      updateNote(note, { text: text.value.trim(), extra: extra.value.trim(), deckIds: decks.value, folders });
      toast('Saved');
      history.back();
    } else {
      addNote({ deckIds: decks.value, text: text.value.trim(), extra: extra.value.trim(), folders });
      toast(folder.deckId ? `Added to ${folderLabel(folder.deckId, folder.value)}` : 'Added');
      text.value = '';
      extra.value = '';
      sync();
      text.focus();
    }
  };

  el.append(
    h('a', { href: deckId ? deckHref(deckId, folderId) : isEdit ? deckHref(deckIdsOf(note)[0], folderOf(note, deckIdsOf(note)[0])) : '#/decks', class: 'muted small' }, '‹ Back'),
    h('h2', null, isEdit ? 'Edit note' : 'Add cloze note'),
    h('div', { class: 'stack' },
      h('div', { class: 'row gap-s wrap' }, h('span', null, 'Decks'), decks.el),
      folder.el,
      h('div', { class: 'row wrap gap-s' },
        h('button', { class: 'btn small', onClick: () => wrapSelection(text) }, '[…] Cloze', h('kbd', null, 'Alt C')),
        h('button', { class: 'btn small', onClick: () => wrapSelection(text, true) }, '[…] Same number', h('kbd', null, 'Alt ⇧ C')),
        h('span', { class: 'muted small' }, 'Hints: {{c1::answer::hint}}')),
      text, info,
      h('div', null, h('div', { class: 'label' }, 'Preview'), preview),
      h('label', { class: 'field' }, h('span', null, 'Back extra'), extra),
      note?.source && h('div', { class: 'muted small' }, `Source: ${[note.source.set, note.source.packet != null && `Packet ${note.source.packet}`, note.source.number != null && `#${note.source.number}`, note.source.id].filter(Boolean).join(' · ')}`),
      h('div', { class: 'row gap-s end' },
        h('span', { class: 'muted small' }, '⌘/Ctrl+Enter to save'),
        h('button', { class: 'btn primary', onClick: submit }, isEdit ? 'Save changes' : 'Add note'))));
  setTimeout(() => text.focus());
  return { onKey(e) { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { submit(); return true; } return false; } };
}

/* ================= Study ================= */

function renderStudy(el, scope) {
  const parts = parseScope(scope);
  if (parts && !parts.length) { el.append(h('p', null, 'Deck not found. ', h('a', { href: '#/decks' }, 'Back to decks'))); return; }
  const deckId = parts ? scopeString(parts) : 'all';
  const partName = (p) => (p.folder ? folderLabel(p.deck, p.folder) + (p.only ? ' (this folder only)' : '') : getDeck(p.deck).name);
  const deck = { name: parts ? parts.map(partName).join(', ') : 'All decks' };
  const decksIn = parts ? [...new Set(parts.map((p) => p.deck))] : [];
  const backHref = parts?.length === 1 ? deckHref(parts[0].deck, parts[0].folder)
    : decksIn.length === 1 ? deckHref(decksIn[0], parts.every((p) => p.folder) ? getFolder(decksIn[0], parts[0].folder).parentId : null)
      : '#/decks';
  let card = null;
  let showing = false;
  let undo = null;
  let studied = 0;

  const head = h('div', { class: 'row between wrap' });
  const stage = h('div', { class: 'study-card' });
  const foot = h('div', { class: 'study-foot' });

  const paintHead = () => {
    const c = deckCounts(deckId);
    head.replaceChildren(
      h('div', null, h('a', { href: backHref, class: 'muted small' }, '‹ ' + deck.name), h('h2', null, 'Study')),
      h('div', { class: 'row gap-s' },
        h('span', { class: `count new${zero(c.new)}`, title: 'New' }, c.new), h('span', { class: `count learn${zero(c.learn)}`, title: 'Learning' }, c.learn), h('span', { class: `count due${zero(c.review)}`, title: 'Due' }, c.review),
        undo && h('button', { class: 'btn tiny ghost', onClick: doUndo }, 'Undo', h('kbd', null, 'U'))));
  };

  const paint = () => {
    paintHead();
    stage.replaceChildren();
    foot.replaceChildren();
    if (!card) {
      const nd = nextDueTime(deckId);
      stage.append(h('div', { class: 'empty' },
        h('h3', null, studied ? 'Nice work — you’re done for now.' : 'Nothing due right now.'),
        nd && nd > Date.now() && h('p', { class: 'muted' }, `Next card due ${fmtDate(nd)}.`),
        h('a', { class: 'btn', href: backHref }, backHref === '#/decks' ? 'Back to decks' : `Back to ${parts.length === 1 && parts[0].folder ? getFolder(parts[0].deck, parts[0].folder).name : getDeck(decksIn[0]).name}`)));
      return;
    }
    const note = getNote(card.noteId);
    stage.append(h('div', { class: 'card-face', html: renderCloze(note.text, card.ord, showing ? 'back' : 'front') }));
    if (showing && note.extra) stage.append(h('div', { class: 'card-extra', html: renderCloze(note.extra, 0, 'preview') }));
    stage.append(h('div', { class: 'row between muted small card-tools' },
      h('span', null, card.state === 'new' ? 'New card' : `${card.state} · ${card.reps} reviews`),
      h('a', { href: `#/edit/${note.id}` }, 'Edit', h('kbd', null, 'E'))));
    if (!showing) {
      foot.append(h('button', { class: 'btn primary big', onClick: () => { showing = true; paint(); } }, 'Show answer', h('kbd', null, 'Space')));
    } else {
      const labels = previewLabels(card);
      foot.append(h('div', { class: 'grades' }, ['Again', 'Hard', 'Good', 'Easy'].map((name, i) =>
        h('button', { class: `btn grade g${i + 1}`, onClick: () => grade(i + 1) },
          h('span', { class: 'small muted' }, labels[i]), h('span', null, name), h('kbd', null, String(i + 1))))));
    }
  };

  const advance = () => {
    card = nextCard(deckId);
    showing = false;
    paint();
  };

  const grade = (g) => {
    if (!card || !showing) return;
    undo = gradeCard(card.id, g);
    studied++;
    advance();
  };

  const doUndo = () => {
    if (!undo) return;
    undoGrade(undo);
    card = db.cards.find((c) => c.id === undo.id);
    showing = true;
    undo = null;
    studied = Math.max(0, studied - 1);
    paint();
  };

  el.append(head, stage, foot);
  advance();

  return {
    onKey(e, typing) {
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return false;
      const k = e.key.toLowerCase();
      if ((k === ' ' || k === 'enter') && card && !showing) { showing = true; paint(); return true; }
      if (k === ' ' && showing) { grade(3); return true; }
      if (['1', '2', '3', '4'].includes(k)) { grade(Number(k)); return true; }
      if (k === 'u') { doUndo(); return true; }
      if (k === 'e' && card) { location.hash = `#/edit/${card.noteId}`; return true; }
      return false;
    },
  };
}

/* ================= Router ================= */

const routes = [
  [/^#\/decks$/, (el) => renderDecks(el)],
  [/^#\/deck\/([^/]+)(?:\/([^/]+))?$/, (el, id, fid) => renderDeck(el, id, fid)],
  [/^#\/study\/([^/]+)$/, (el, id) => renderStudy(el, id)],
  [/^#\/add(?:\/([^/]+)(?:\/([^/]+))?)?$/, (el, id, fid) => renderEditor(el, { deckId: id, folderId: fid })],
  [/^#\/import(?:\/([^/]+)(?:\/([^/]+))?)?$/, (el, id, fid) => renderImport(el, id, fid)],
  [/^#\/edit\/([^/]+)(?:\/([^/]+)(?:\/([^/]+))?)?$/, (el, id, deckId, fid) => {
    const note = getNote(id);
    if (!note) { el.append(h('p', null, 'Note not found.')); return; }
    return renderEditor(el, { note, deckId, folderId: fid });
  }],
  [/^#\/reader$/, (el) => renderReader(el)],
  [/^#\/play(?:\/([^/]+))?$/, (el, code) => renderPlay(el, code)],
  [/^#\/search$/, (el) => renderSearch(el)],
  [/^#\/packets$/, (el) => renderPackets(el)],
  [/^#\/frequency$/, (el) => renderFrequency(el)],
  [/^#\/saved$/, (el) => renderSaved(el)],
  [/^#\/stats$/, (el) => renderStats(el)],
];

let view = null;

function route() {
  view?.cleanup?.();
  view = null;
  const hash = location.hash || '#/decks';
  main.replaceChildren();
  window.scrollTo(0, 0);
  for (const [re, fn] of routes) {
    const m = hash.match(re);
    if (m) {
      view = fn(main, ...m.slice(1).map((x) => (x == null ? x : decodeURIComponent(x)))) || null;
      break;
    }
  }
  if (!view && !routes.some(([re]) => re.test(hash))) { location.hash = '#/decks'; return; }
  const section = hash.split('/')[1];
  const navKey = ['deck', 'study', 'add', 'edit', 'import'].includes(section) ? 'decks' : section;
  $$('nav a').forEach((a) => a.classList.toggle('active', a.getAttribute('href') === `#/${navKey}`));
  // On phones the nav scrolls sideways; keep the current page's link in view.
  $('nav a.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

document.addEventListener('keydown', (e) => {
  if ($('.overlay')) return;
  const t = e.target;
  const typing = t instanceof HTMLElement && (t.matches('input, textarea, select') || t.isContentEditable);
  // A view returns true when it used the key as a shortcut; stop the browser's default action so the
  // key isn't also typed into an input the shortcut just focused (or scroll the page, for Space).
  if (view?.onKey?.(e, typing)) e.preventDefault();
});

/* ================= Accounts ================= */

let ready = false;

// Shows a recovery code and resolves once the user confirms they saved it.
function showRecoveryCode(code, intro) {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => { if (!done) { done = true; resolve(); m.close(); } };
    const ok = h('button', { class: 'btn primary', disabled: true, onClick: finish }, 'Continue');
    const text = `QB Study recovery code\nUsername: ${$('#user-box')?.dataset.username || ''}\nCode: ${code}\n\nUse this on the login screen (Forgot password?) to reset your password. It works once; you will get a new one after using it.\n`;
    const m = modal('Save your recovery code', h('div', { class: 'stack' },
      h('p', null, intro),
      h('div', { class: 'recovery-code' }, code),
      h('div', { class: 'row gap-s wrap' },
        h('button', { class: 'btn small', onClick: () => navigator.clipboard?.writeText(code).then(() => toast('Copied')) }, 'Copy'),
        h('button', { class: 'btn small', onClick: () => download('qb-study-recovery-code.txt', text) }, 'Download .txt')),
      h('p', { class: 'muted small' }, 'This is the only way to get back in if you forget your password. It won’t be shown again.'),
      h('label', { class: 'row gap-s' }, h('input', { type: 'checkbox', onChange: (e) => { ok.disabled = !e.target.checked; } }), 'I saved my recovery code'),
      h('div', { class: 'row end' }, ok)),
      { onClose: () => { if (!done) { done = true; resolve(); } } });
  });
}

async function issueRecoveryCode(intro) {
  const code = generateRecoveryCode();
  try {
    await setRecoveryCode(code);
  } catch (err) {
    toast(`Could not create a recovery code: ${err.message}`, 'error');
    return;
  }
  await showRecoveryCode(code, intro);
}

function renderLogin(message = '') {
  ready = false;
  view?.cleanup?.();
  view = null;
  document.body.classList.add('logged-out');
  $('#user-box').replaceChildren();
  let mode = 'login'; // 'login' | 'signup' | 'reset'
  const username = h('input', { class: 'input', autocomplete: 'username', placeholder: 'Username', autocapitalize: 'none', spellcheck: false });
  const code = h('input', { class: 'input mono', placeholder: 'Recovery code (XXXX-XXXX-XXXX-XXXX)', autocapitalize: 'characters', spellcheck: false, autocomplete: 'off' });
  const password = h('input', { class: 'input', type: 'password', autocomplete: 'current-password', placeholder: 'Password' });
  const confirm = h('input', { class: 'input', type: 'password', autocomplete: 'new-password', placeholder: 'Confirm password' });
  const error = h('div', { class: 'warn small' }, message);
  const submit = h('button', { class: 'btn primary big' });
  const tabs = h('div', { class: 'segmented' });
  const hint = h('p', { class: 'muted small' });
  const forgot = h('button', { type: 'button', class: 'linkish', onClick: () => setMode(mode === 'reset' ? 'login' : 'reset') });

  const setMode = (m) => { mode = m; error.textContent = ''; paint(); };

  const paint = () => {
    tabs.replaceChildren(...[['login', 'Log in'], ['signup', 'Create account']].map(([m, label]) =>
      h('button', { type: 'button', class: `seg ${mode === m ? 'on' : ''}`, onClick: () => setMode(m) }, label)));
    tabs.style.display = mode === 'reset' ? 'none' : '';
    code.style.display = mode === 'reset' ? '' : 'none';
    confirm.style.display = mode === 'login' ? 'none' : '';
    password.placeholder = mode === 'reset' ? 'New password' : 'Password';
    password.autocomplete = mode === 'login' ? 'current-password' : 'new-password';
    submit.textContent = { login: 'Log in', signup: 'Create account', reset: 'Reset password' }[mode];
    forgot.textContent = mode === 'reset' ? '‹ Back to log in' : 'Forgot password?';
    forgot.style.display = mode === 'signup' ? 'none' : '';
    hint.textContent = {
      login: 'Your decks, cards, saved questions and stats load on any device you log in from.',
      signup: 'Usernames are 3–24 letters, numbers or _. No email needed — you’ll get a recovery code to reset your password if you forget it.',
      reset: 'Enter the recovery code you saved when you created your account (or your latest one from Settings).',
    }[mode];
  };

  const onSubmit = async (e) => {
    e.preventDefault();
    error.textContent = '';
    if (mode !== 'login' && password.value !== confirm.value) { error.textContent = 'Passwords do not match.'; return; }
    submit.disabled = true;
    submit.textContent = 'One moment…';
    try {
      if (mode === 'login') {
        await startApp(await signIn(username.value, password.value));
      } else if (mode === 'signup') {
        const user = await signUp(username.value, password.value);
        await startApp(user, { newAccount: true });
      } else {
        const { user, newCode } = await resetPassword(username.value, code.value, password.value);
        await startApp(user, { skipRecoveryCheck: true });
        toast('Password reset — you’re logged in');
        await showRecoveryCode(newCode, 'Your old recovery code has been used up. Here is your new one:');
      }
    } catch (err) {
      error.textContent = err.message;
      submit.disabled = false;
      paint();
    }
  };

  main.replaceChildren(h('div', { class: 'login' },
    h('h2', null, 'QB Study'),
    h('p', { class: 'muted' }, 'Quiz bowl reader + cloze flashcards. Log in to keep your progress across devices.'),
    tabs,
    h('form', { class: 'stack', onSubmit }, username, code, password, confirm, error, submit),
    forgot,
    hint));
  paint();
  username.focus();
}

async function startApp(user, { newAccount = false, skipRecoveryCheck = false } = {}) {
  if (user) {
    main.replaceChildren(h('div', { class: 'empty muted' }, 'Loading your data…'));
    try {
      await loadDb(user);
    } catch (err) {
      return renderLogin(`Could not load your data: ${err.message}`);
    }
    const name = usernameOf(user);
    const box = $('#user-box');
    box.dataset.username = name;
    box.replaceChildren(
      h('span', { class: 'muted small' }, name),
      h('button', { class: 'btn tiny ghost', onClick: logout }, 'Log out'));
  } else {
    await loadDb();
  }
  document.body.classList.remove('logged-out');
  ready = true;
  if (!location.hash || location.hash === '#/login') location.hash = '#/decks';
  else route();

  if (user && newAccount) {
    await issueRecoveryCode('Welcome! If you ever forget your password, this code lets you reset it. Keep it somewhere safe.');
  } else if (user && !skipRecoveryCheck) {
    // Accounts created before recovery codes existed get one now.
    const has = await hasRecoveryCode().catch(() => true);
    if (!has) await issueRecoveryCode('Your account doesn’t have a recovery code yet. Save this one so you can reset your password if you forget it.');
  }
}

async function logout() {
  await flush();
  if (hasUnsaved() && !(await confirmDialog('Some changes have not reached the server yet. Log out anyway?', 'Log out'))) return;
  await signOut();
  resetDb();
  renderLogin();
}

window.addEventListener('hashchange', () => { if (ready) route(); });
window.addEventListener('pagehide', () => flush());
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState === 'hidden') { flush(); return; }
  if (!ready || storageMode !== 'cloud') return;
  try {
    if (await refreshFromCloud()) { toast('Loaded your latest progress from another device'); route(); }
  } catch { /* offline: keep working locally */ }
});

if (authEnabled) {
  const user = await currentUser().catch(() => null);
  if (user) await startApp(user);
  else renderLogin();
} else {
  await startApp(null);
}
