// App state. Persisted to the signed-in user's Supabase row (cloud), the local dev server, or this browser.
import { uid, toast, todayKey } from './util.js?v=e6bb35b7';
import { fetchCloud, pushCloud } from './auth.js?v=e6bb35b7';
import { clozeNumbers } from './cloze.js?v=e6bb35b7';
import { answer as srsAnswer, startOfDay, DAY } from './srs.js?v=e6bb35b7';

const LS_KEY = 'qbstudy-db';
const IDB_NAME = 'qbstudy';
const IDB_STORE = 'kv';

// On localhost the Node server saves to data/db.json; on the hosted site data lives in this browser (IndexedDB).
const isLocalDev = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);

// One connection for the whole visit instead of opening a new one on every save.
let idbConn = null;
function idb() {
  return (idbConn ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(IDB_STORE);
    req.onsuccess = () => { req.result.onclose = () => { idbConn = null; }; resolve(req.result); };
    req.onerror = () => reject(req.error);
  }).catch((e) => { idbConn = null; throw e; }));
}

async function idbGet(key) {
  const d = await idb();
  return new Promise((resolve, reject) => {
    const req = d.transaction(IDB_STORE).objectStore(IDB_STORE).get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbSet(key, value) {
  const d = await idb();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

const defaults = () => ({
  version: 1,
  decks: [],
  notes: [],
  cards: [],
  saved: [],
  tossupSets: [],
  history: [],
  dayLog: {},
  settings: {
    newPerDay: 20,
    readSpeed: 200,
    showCategory: true,
    powermarkOnly: false,
    standardOnly: false,
    filters: { subcategories: [], difficulties: [], minYear: '', maxYear: '' },
  },
});

export let db = defaults();
// 'cloud' (signed in), 'server' (local dev), 'idb' (this browser), or 'local' (localStorage fallback)
export let storageMode = isLocalDev ? 'server' : 'idb';

let userId = null;
let lastSync = null; // updated_at of the cloud row we last loaded or wrote
let dirty = false;   // unsaved local changes

// A note can live in several decks. `deckIds` is the source of truth; `deckId` mirrors the
// first one so data written by older cached clients still loads.
export const deckIdsOf = (n) => (n.deckIds?.length ? n.deckIds : n.deckId ? [n.deckId] : []);
const setDecks = (n, ids) => {
  n.deckIds = [...new Set(ids)];
  n.deckId = n.deckIds[0];
  // A note's folder is kept per deck; drop the folders of decks it has left.
  if (n.folders) for (const d of Object.keys(n.folders)) if (!n.deckIds.includes(d)) delete n.folders[d];
};

function merge(d) {
  const base = defaults();
  for (const n of d.notes || []) setDecks(n, deckIdsOf(n));
  return {
    ...base,
    ...d,
    settings: { ...base.settings, ...(d.settings || {}), filters: { ...base.settings.filters, ...(d.settings?.filters || {}) } },
  };
}

function readLocalStorage() {
  try { return JSON.parse(localStorage.getItem(LS_KEY) || 'null'); } catch { return null; }
}

const hasContent = (d) => d && ['decks', 'notes', 'saved', 'history'].some((k) => d[k]?.length);

async function readBrowserData() {
  try { return (await idbGet('db')) || readLocalStorage(); } catch { return readLocalStorage(); }
}

export async function loadDb(user = null) {
  if (user) {
    storageMode = 'cloud';
    userId = user.id;
    const row = await fetchCloud(userId);
    if (row) {
      db = merge(row.data || {});
      lastSync = row.updated_at;
    } else {
      // First sign-in: move anything already saved in this browser into the new account, once.
      const local = await readBrowserData();
      db = merge(hasContent(local) ? local : {});
      dirty = true;
      await flush();
      if (hasContent(local)) {
        try { await idbSet('db', null); } catch {}
        try { localStorage.removeItem(LS_KEY); } catch {}
        toast('Moved the data saved in this browser into your account');
      }
    }
    return;
  }
  if (storageMode === 'server') {
    try {
      const r = await fetch('/api/db');
      if (!r.ok) throw new Error();
      db = merge(await r.json());
      return;
    } catch {
      storageMode = 'idb';
    }
  }
  try {
    db = merge((await idbGet('db')) || readLocalStorage() || {});
    storageMode = 'idb';
  } catch {
    storageMode = 'local';
    db = merge(readLocalStorage() || {});
  }
  // Ask the browser not to evict our data under storage pressure.
  navigator.storage?.persist?.().catch(() => {});
}

export function resetDb() {
  clearTimeout(timer);
  db = defaults();
  userId = null;
  lastSync = null;
  dirty = false;
}

// Pull newer data saved from another device. Returns true if the local copy was replaced.
export async function refreshFromCloud() {
  if (storageMode !== 'cloud' || dirty || !userId) return false;
  const row = await fetchCloud(userId);
  if (!row || (lastSync && row.updated_at <= lastSync) || dirty) return false;
  db = merge(row.data || {});
  lastSync = row.updated_at;
  return true;
}

let timer;
export function save() {
  dirty = true;
  clearTimeout(timer);
  timer = setTimeout(flush, storageMode === 'cloud' ? 1000 : 300);
}

let cloudFailed = false;
export async function flush() {
  clearTimeout(timer);
  // Nothing new to write. This also stops a tab hidden during the first load (when db is still the
  // empty default) from writing that empty db over the saved data.
  if (!dirty) return;
  if (storageMode === 'cloud') {
    try {
      dirty = false;
      lastSync = await pushCloud(userId, JSON.parse(JSON.stringify(db)));
      if (cloudFailed) { cloudFailed = false; toast('Back online — progress saved'); }
    } catch {
      dirty = true;
      if (!cloudFailed) toast('Could not save to your account — will retry', 'error');
      cloudFailed = true;
      timer = setTimeout(flush, 15000);
    }
    return;
  }
  dirty = false;
  if (storageMode === 'idb') {
    try { await idbSet('db', JSON.parse(JSON.stringify(db))); return; }
    catch { storageMode = 'local'; }
  }
  const body = JSON.stringify(db);
  if (storageMode === 'local') {
    try { localStorage.setItem(LS_KEY, body); } catch { toast('Could not save (browser storage full?) — export a backup', 'error'); }
    return;
  }
  try {
    const r = await fetch('/api/db', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body });
    if (!r.ok) throw new Error(r.status);
  } catch {
    dirty = true; // retried on the next save or when the tab is hidden
    toast('Save failed — is the server running?', 'error');
  }
}

export const hasUnsaved = () => dirty;

export function replaceDb(data) {
  db = merge(data);
  save();
}

/* ---------- decks & notes ---------- */

export function createDeck(name) {
  const d = { id: uid(), name, created: Date.now() };
  db.decks.push(d);
  save();
  return d;
}

export function getDeck(id) { return db.decks.find((d) => d.id === id); }

// Put every card in the deck back to new, as if it had never been reviewed, and give back today's
// new-card allowance for the deck so the reset cards can be studied right away.
// Review history (stats) is kept. Returns how many cards changed.
export function resetDeckProgress(id) {
  const noteIds = new Set(db.notes.filter((n) => deckIdsOf(n).includes(id)).map((n) => n.id));
  let changed = 0;
  db.cards = db.cards.map((c) => {
    if (!noteIds.has(c.noteId) || c.state === 'new') return c;
    changed++;
    return { ...c, state: 'new', due: 0, interval: 0, ease: 2.5, step: 0, reps: 0, lapses: 0 };
  });
  const day = db.dayLog[todayKey()];
  if (day?.[id]) delete day[id];
  save();
  return changed;
}

// Anki-style "increase today's new card limit": let `n` more new cards in today.
export function extendNewToday(deckId, n) {
  const day = (db.dayLog[todayKey()] ||= {});
  day[deckId] = (day[deckId] || 0) - n;
  save();
}

// Notes only in this deck are deleted; notes also in other decks just leave it.
export function deleteDeck(id) {
  const noteIds = new Set();
  for (const n of db.notes) {
    const ids = deckIdsOf(n);
    if (!ids.includes(id)) continue;
    if (ids.length === 1) noteIds.add(n.id);
    else setDecks(n, ids.filter((x) => x !== id));
  }
  db.decks = db.decks.filter((d) => d.id !== id);
  db.notes = db.notes.filter((n) => !noteIds.has(n.id));
  db.cards = db.cards.filter((c) => !noteIds.has(c.noteId));
  save();
}

export function addNote({ deckIds, text, extra = '', source = null, folders = null }) {
  const n = { id: uid(), text, extra, source, created: Date.now(), modified: Date.now() };
  setDecks(n, deckIds);
  if (folders) for (const [d, f] of Object.entries(folders)) setFolderOf(n, d, f);
  db.notes.push(n);
  syncCards(n);
  save();
  return n;
}

// Add many new notes at once, in order (an import). Each gets its own millisecond so they keep
// that order, and the data is saved once instead of after every note.
export function addNotes(texts, deckIds, folders = null) {
  const t = Date.now();
  texts.forEach((text, i) => {
    const n = { id: uid(), text, extra: '', source: null, created: t + i, modified: t + i };
    setDecks(n, deckIds);
    if (folders) for (const [d, f] of Object.entries(folders)) setFolderOf(n, d, f);
    db.notes.push(n);
    for (const ord of clozeNumbers(text)) db.cards.push(newCard(n, ord));
  });
  save();
}

export function updateNote(note, { deckIds, folders, ...patch }) {
  Object.assign(note, patch, { modified: Date.now() });
  if (deckIds) setDecks(note, deckIds);
  if (folders) for (const [d, f] of Object.entries(folders)) setFolderOf(note, d, f);
  syncCards(note);
  save();
}

export function deleteNote(id) {
  db.notes = db.notes.filter((n) => n.id !== id);
  db.cards = db.cards.filter((c) => c.noteId !== id);
  save();
}

export function getNote(id) { return db.notes.find((n) => n.id === id); }

export const notesInDeck = (deckId) => db.notes.filter((n) => deckIdsOf(n).includes(deckId));

// Add notes to more decks without touching their review progress.
export function addNotesToDecks(notes, deckIds) {
  for (const n of notes) setDecks(n, [...deckIdsOf(n), ...deckIds]);
  save();
}

// Take a note out of one deck; a note left in no deck is deleted with its cards.
export function removeNoteFromDeck(note, deckId) {
  const rest = deckIdsOf(note).filter((x) => x !== deckId);
  if (!rest.length) return deleteNote(note.id);
  setDecks(note, rest);
  save();
}

/* ---------- folders inside a deck ----------
   deck.folders = [{ id, name, parentId }] (parentId null = top level; array order is display order).
   note.folders = { [deckId]: folderId }: the one folder a note sits in for each deck (absent = top level). */

export const foldersOf = (deckId) => getDeck(deckId)?.folders || [];
export const getFolder = (deckId, fid) => (fid ? foldersOf(deckId).find((f) => f.id === fid) : null);
export const childFolders = (deckId, parentId = null) => foldersOf(deckId).filter((f) => (f.parentId || null) === (parentId || null));

// The folder a note is in for this deck, or null (top level). Ignores folders that no longer exist.
export function folderOf(note, deckId) {
  const fid = note.folders?.[deckId];
  return fid && getFolder(deckId, fid) ? fid : null;
}

function setFolderOf(note, deckId, fid) {
  if (!deckIdsOf(note).includes(deckId)) return;
  if (fid) (note.folders ||= {})[deckId] = fid;
  else if (note.folders) delete note.folders[deckId];
}

// From the top folder down to fid (inclusive).
export function folderPath(deckId, fid) {
  const path = [];
  for (let f = getFolder(deckId, fid); f && path.length < 100; f = getFolder(deckId, f.parentId)) path.unshift(f);
  return path;
}

// fid and every folder inside it, at any depth.
export function folderTree(deckId, fid) {
  const out = new Set([fid]);
  const all = foldersOf(deckId);
  for (let grew = true; grew;) {
    grew = false;
    for (const f of all) if (f.parentId && out.has(f.parentId) && !out.has(f.id)) { out.add(f.id); grew = true; }
  }
  return out;
}

export function createFolder(deckId, name, parentId = null) {
  const deck = getDeck(deckId);
  const f = { id: uid(), name, parentId: getFolder(deckId, parentId) ? parentId : null, created: Date.now() };
  (deck.folders ||= []).push(f);
  save();
  return f;
}

export function renameFolder(deckId, fid, name) {
  const f = getFolder(deckId, fid);
  if (f) { f.name = name; save(); }
}

// Put a folder inside another (or at the top level). Refuses to move a folder into itself.
export function moveFolder(deckId, fid, parentId) {
  const f = getFolder(deckId, fid);
  if (!f || (parentId && folderTree(deckId, fid).has(parentId))) return false;
  f.parentId = parentId || null;
  save();
  return true;
}

// Swap a folder with its previous (dir -1) or next (dir 1) sibling.
export function reorderFolder(deckId, fid, dir) {
  const all = foldersOf(deckId);
  const f = getFolder(deckId, fid);
  if (!f) return;
  const sibs = all.filter((x) => (x.parentId || null) === (f.parentId || null));
  const other = sibs[sibs.indexOf(f) + dir];
  if (!other) return;
  const i = all.indexOf(f);
  const j = all.indexOf(other);
  [all[i], all[j]] = [all[j], all[i]];
  save();
}

// Delete a folder. Its cards and subfolders move up into its parent; no cards are deleted.
export function deleteFolder(deckId, fid) {
  const deck = getDeck(deckId);
  const f = getFolder(deckId, fid);
  if (!f) return;
  for (const x of deck.folders) if (x.parentId === fid) x.parentId = f.parentId || null;
  for (const n of db.notes) if (n.folders?.[deckId] === fid) setFolderOf(n, deckId, f.parentId);
  deck.folders = deck.folders.filter((x) => x !== f);
  save();
}

export function moveNotesToFolder(notes, deckId, fid) {
  for (const n of notes) setFolderOf(n, deckId, getFolder(deckId, fid) ? fid : null);
  save();
}

// Notes in a folder of a deck (fid null = the top level). deep: also every folder inside it.
export function notesInFolder(deckId, fid, deep = false) {
  if (!fid && deep) return notesInDeck(deckId);
  const want = deep ? folderTree(deckId, fid) : new Set([fid || null]);
  return notesInDeck(deckId).filter((n) => want.has(folderOf(n, deckId)));
}

const newCard = (note, ord) => ({ id: uid(), noteId: note.id, ord, state: 'new', due: 0, interval: 0, ease: 2.5, step: 0, reps: 0, lapses: 0, created: note.created + ord });

function syncCards(note) {
  const nums = clozeNumbers(note.text);
  db.cards = db.cards.filter((c) => c.noteId !== note.id || nums.includes(c.ord));
  for (const ord of nums) {
    if (!db.cards.some((c) => c.noteId === note.id && c.ord === ord)) db.cards.push(newCard(note, ord));
  }
}

/* ---------- study queue ---------- */

function noteDeckMap() {
  const m = new Map();
  for (const n of db.notes) m.set(n.id, deckIdsOf(n));
  return m;
}

// A study scope: 'all', or comma-separated parts, each a deck id optionally narrowed to a folder:
// "deck" (whole deck), "deck~folder" (folder and its subfolders), "deck~folder!" (that folder only).
export function parseScope(scope) {
  if (scope === 'all') return null;
  return String(scope).split(',').map((p) => {
    const [deck, rest = ''] = p.split('~');
    const only = rest.endsWith('!');
    const folder = rest.replace(/!$/, '') || null;
    return { deck, folder, only };
  }).filter((p) => getDeck(p.deck) && (!p.folder || getFolder(p.deck, p.folder)));
}

export const scopeString = (parts) => parts.map((p) => p.deck + (p.folder ? `~${p.folder}${p.only ? '!' : ''}` : '')).join(',');

// Each card once, with the decks whose new-card allowance it can draw on.
function cardsIn(scope) {
  const m = noteDeckMap();
  const parts = parseScope(scope);
  if (!parts) return db.cards.map((c) => ({ c, decks: m.get(c.noteId) || [] }));
  // Per deck: null = the whole deck, else the set of folder ids (null in the set = top level).
  const want = new Map();
  for (const p of parts) {
    if (want.get(p.deck) === null) continue;
    if (!p.folder) { want.set(p.deck, null); continue; }
    const s = want.get(p.deck) || new Set();
    for (const f of p.only ? [p.folder] : folderTree(p.deck, p.folder)) s.add(f);
    want.set(p.deck, s);
  }
  const inScope = new Map();
  for (const n of db.notes) {
    const ds = deckIdsOf(n).filter((d) => want.has(d) && (want.get(d) === null || want.get(d).has(folderOf(n, d))));
    if (ds.length) inScope.set(n.id, ds);
  }
  return db.cards.filter((c) => inScope.has(c.noteId)).map((c) => ({ c, decks: inScope.get(c.noteId) }));
}

function newLeft(deckId) {
  const used = db.dayLog[todayKey()]?.[deckId] || 0;
  return Math.max(0, db.settings.newPerDay - used);
}

const isLearning = (c) => c.state === 'learning' || c.state === 'relearning';

export function deckCounts(deckId, now = Date.now()) {
  const list = cardsIn(deckId);
  const learn = list.filter(({ c }) => isLearning(c) && c.due <= now).length;
  const review = list.filter(({ c }) => c.state === 'review' && c.due <= now).length;
  const left = {};
  let fresh = 0;
  let unseen = 0;
  for (const { c, decks } of list) {
    if (c.state !== 'new') continue;
    unseen++;
    const d = decks.find((x) => (left[x] ??= newLeft(x)) > 0);
    if (d) { left[d]--; fresh++; }
  }
  return { new: fresh, unseen, learn, review, total: list.length };
}

let sessionCounter = 0;
let lastNoteId = null;

// A random card from the list, avoiding the note just shown when anything else is left.
function pickRandom(list) {
  const others = list.filter(({ c }) => c.noteId !== lastNoteId);
  const pool = others.length ? others : list;
  return pool[Math.floor(Math.random() * pool.length)].c;
}

export function nextCard(deckId, now = Date.now()) {
  const list = cardsIn(deckId);
  const byDue = (a, b) => a.c.due - b.c.due;
  const pick = () => {
    // Learning steps are short timers, so they keep their due order.
    const learn = list.filter(({ c }) => isLearning(c) && c.due <= now).sort(byDue);
    if (learn.length) return learn[0].c;
    // Reviews and new cards come out shuffled, so cards added together don't arrive together.
    const rev = list.filter(({ c }) => c.state === 'review' && c.due <= now);
    const fresh = list.filter(({ c, decks }) => c.state === 'new' && decks.some((d) => newLeft(d) > 0));
    sessionCounter++;
    if (fresh.length && (!rev.length || sessionCounter % 4 === 0)) return pickRandom(fresh);
    if (rev.length) return pickRandom(rev);
    const ahead = list.filter(({ c }) => isLearning(c) && c.due <= now + 20 * 60_000).sort(byDue);
    return ahead.length ? ahead[0].c : null;
  };
  const card = pick();
  if (card) lastNoteId = card.noteId;
  return card;
}

export function nextDueTime(deckId) {
  const list = cardsIn(deckId).filter(({ c }) => c.state !== 'new');
  return list.length ? Math.min(...list.map(({ c }) => c.due)) : null;
}

export function gradeCard(cardId, grade) {
  const i = db.cards.findIndex((c) => c.id === cardId);
  if (i < 0) return null;
  const before = db.cards[i];
  if (before.state === 'new') {
    // A new card uses up a slot in every deck it belongs to.
    const day = (db.dayLog[todayKey()] ||= {});
    for (const d of deckIdsOf(getNote(before.noteId) || {})) day[d] = (day[d] || 0) + 1;
  }
  db.cards[i] = srsAnswer(before, grade);
  db.reviewLog = db.reviewLog || [];
  db.reviewLog.push({ cardId, grade, ts: Date.now() });
  if (db.reviewLog.length > 20000) db.reviewLog.splice(0, db.reviewLog.length - 20000);
  save();
  return before;
}

export function undoGrade(before) {
  const i = db.cards.findIndex((c) => c.id === before.id);
  if (i < 0) return;
  if (before.state === 'new') {
    const day = db.dayLog[todayKey()];
    for (const d of deckIdsOf(getNote(before.noteId) || {})) if (day?.[d]) day[d]--;
  }
  db.cards[i] = before;
  db.reviewLog?.pop();
  save();
}

export function reviewsToday() {
  const start = startOfDay(Date.now());
  return (db.reviewLog || []).filter((r) => r.ts >= start && r.ts < start + DAY).length;
}

/* ---------- saved questions & history ---------- */

export function isSaved(qid) { return db.saved.some((s) => s.qid === qid); }

export function toggleSaved(q, type) {
  if (isSaved(q._id)) {
    db.saved = db.saved.filter((s) => s.qid !== q._id);
    save();
    return false;
  }
  db.saved.unshift({ qid: q._id, type, data: q, savedAt: Date.now(), tags: [], note: '' });
  save();
  return true;
}

/* ---------- tossup practice sets ---------- */
// A set is a named group of saved tossups. Membership lives on the saved item (`s.sets`),
// so un-saving a question also takes it out of every set.

export const setIdsOf = (s) => s.sets || [];

export function createTossupSet(name) {
  const t = { id: uid(), name, created: Date.now() };
  db.tossupSets.push(t);
  save();
  return t;
}

export function getTossupSet(id) { return db.tossupSets.find((t) => t.id === id); }

export function renameTossupSet(id, name) {
  const t = getTossupSet(id);
  if (t) { t.name = name; save(); }
}

export function deleteTossupSet(id) {
  db.tossupSets = db.tossupSets.filter((t) => t.id !== id);
  for (const s of db.saved) if (s.sets?.includes(id)) s.sets = s.sets.filter((x) => x !== id);
  save();
}

export const tossupsInSet = (id) => db.saved.filter((s) => s.type === 'tossup' && setIdsOf(s).includes(id));

export function addSavedToSets(items, ids) {
  for (const s of items) s.sets = [...new Set([...setIdsOf(s), ...ids])];
  save();
}

export function setSavedSets(item, ids) {
  item.sets = [...new Set(ids)];
  save();
}

export function removeSavedFromSet(item, id) {
  item.sets = setIdsOf(item).filter((x) => x !== id);
  save();
}

export function addHistory(entry) {
  const e = { id: uid(), ts: Date.now(), ...entry };
  db.history.push(e);
  if (db.history.length > 10000) db.history.splice(0, db.history.length - 10000);
  save();
  return e;
}
