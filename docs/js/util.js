// DOM + misc helpers shared by every view.
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'class') el.className = v;
      else if (k === 'html') el.innerHTML = v;
      else if (k === 'style') el.style.cssText = v;
      else if (k === 'value') el.value = v;
      else if (k in el && typeof v !== 'string') el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : String(c));
  }
  return el;
}

// Outline icons in the theme toggle's style: a folder, or (top) a stack of cards for the top of a deck.
const ICON = (paths) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const FOLDER = ICON('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>');
const DECK = ICON('<rect x="3" y="8" width="14" height="12" rx="2"/><path d="M7 4h12a2 2 0 0 1 2 2v10"/>');
export const folderIcon = (top = false) => h('span', { class: 'folder-icon', html: top ? DECK : FOLDER });

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// The counter keeps ids made in the same millisecond (thousands, during an import) apart.
let uidSeq = 0;
export function uid() {
  return Date.now().toString(36) + (uidSeq++).toString(36) + Math.random().toString(36).slice(2, 8);
}

// Questions from the API contain light HTML (<b>, <u>, <i>). Keep only formatting tags.
const ALLOWED = new Set(['B', 'I', 'U', 'EM', 'STRONG', 'BR', 'SUB', 'SUP', 'SPAN']);
const DROP = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'TEMPLATE']);
export function sanitizeHtml(html) {
  const doc = new DOMParser().parseFromString(`<div>${html ?? ''}</div>`, 'text/html');
  const clean = (node) => {
    for (const child of [...node.childNodes]) {
      if (child.nodeType === 1) {
        if (DROP.has(child.tagName)) { child.remove(); continue; }
        clean(child);
        if (ALLOWED.has(child.tagName)) for (const a of [...child.attributes]) child.removeAttribute(a.name);
        else child.replaceWith(...child.childNodes);
      } else if (child.nodeType !== 3) child.remove();
    }
  };
  const root = doc.body.firstChild;
  clean(root);
  return root.innerHTML;
}

export function htmlToText(html) {
  const d = document.createElement('div');
  d.innerHTML = sanitizeHtml(html);
  return d.textContent;
}

export function toast(msg, kind = 'info') {
  let box = $('#toasts');
  if (!box) { box = h('div', { id: 'toasts' }); document.body.append(box); }
  const t = h('div', { class: `toast ${kind}` }, msg);
  box.append(t);
  setTimeout(() => t.classList.add('out'), 2600);
  setTimeout(() => t.remove(), 3000);
}

export function modal(title, body, { wide = false, onClose } = {}) {
  const close = () => {
    overlay.remove();
    document.removeEventListener('keydown', onEsc, true);
    onClose?.();
  };
  const onEsc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  const overlay = h('div', { class: 'overlay', onMousedown: (e) => { if (e.target === overlay) close(); } },
    h('div', { class: `modal${wide ? ' wide' : ''}`, role: 'dialog', 'aria-label': title },
      h('div', { class: 'modal-head' },
        h('h3', null, title),
        h('button', { class: 'icon-btn', onClick: close, 'aria-label': 'Close' }, '×')),
      h('div', { class: 'modal-body' }, body)));
  document.addEventListener('keydown', onEsc, true);
  document.body.append(overlay);
  return { close, el: overlay };
}

// A button that opens a small menu of actions. items: [label, onClick, { danger, disabled }] or null.
let openMenu = null;
export function menuButton(label, items, { cls = 'btn small', title = 'More actions' } = {}) {
  const btn = h('button', { type: 'button', class: `${cls} menu-btn`, title, 'aria-haspopup': 'menu', 'aria-label': title }, label);
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const wasMine = openMenu?.btn === btn;
    openMenu?.close();
    if (wasMine) return;
    const list = h('div', { class: 'menu', role: 'menu' }, items.filter(Boolean).map(([text, fn, o = {}]) =>
      text === '-' ? h('hr') : h('button', { type: 'button', role: 'menuitem', class: o.danger ? 'danger' : null, disabled: o.disabled,
        onClick: (ev) => { ev.stopPropagation(); close(); fn(); } }, text)));
    const onDoc = (ev) => { if (!list.contains(ev.target) && !btn.contains(ev.target)) close(); };
    const onKey = (ev) => { if (ev.key === 'Escape') { ev.stopPropagation(); close(); btn.focus(); } };
    const close = () => {
      list.remove();
      document.removeEventListener('click', onDoc, true);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('hashchange', close);
      if (openMenu?.btn === btn) openMenu = null;
    };
    document.body.append(list);
    const r = btn.getBoundingClientRect();
    const w = list.offsetWidth;
    list.style.left = `${Math.max(8, Math.min(r.right - w, window.innerWidth - w - 8)) + window.scrollX}px`;
    const below = r.bottom + list.offsetHeight + 8 < window.innerHeight;
    list.style.top = `${(below ? r.bottom + 4 : r.top - list.offsetHeight - 4) + window.scrollY}px`;
    document.addEventListener('click', onDoc, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('hashchange', close);
    openMenu = { btn, close };
    list.querySelector('button:not(:disabled)')?.focus();
  });
  return btn;
}

export function confirmDialog(message, okLabel = 'Delete') {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); m.close(); } };
    const m = modal('Confirm', h('div', null,
      h('p', null, message),
      h('div', { class: 'row end' },
        h('button', { class: 'btn', onClick: () => finish(false) }, 'Cancel'),
        h('button', { class: 'btn danger', onClick: () => finish(true) }, okLabel))),
      { onClose: () => { if (!done) { done = true; resolve(false); } } });
  });
}

export function promptDialog(title, initial = '', okLabel = 'Save', type = 'text') {
  return new Promise((resolve) => {
    let done = false;
    const input = h('input', { class: 'input', value: initial, type });
    const finish = (v) => { if (!done) { done = true; resolve(v); m.close(); } };
    const m = modal(title, h('form', { onSubmit: (e) => { e.preventDefault(); finish(input.value.trim() || null); } },
      input,
      h('div', { class: 'row end', style: 'margin-top:12px' },
        h('button', { type: 'button', class: 'btn', onClick: () => finish(null) }, 'Cancel'),
        h('button', { class: 'btn primary' }, okLabel))),
      { onClose: () => { if (!done) { done = true; resolve(null); } } });
    setTimeout(() => { input.focus(); input.select(); });
  });
}

export function debounce(fn, ms) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

export function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

export function todayKey(t = Date.now()) {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function fmtDate(t) {
  return new Date(t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

export function download(filename, text) {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'application/json' })), download: filename });
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); });
}

export const CATEGORIES = {
  'Literature': ['American Literature', 'British Literature', 'Classical Literature', 'European Literature', 'World Literature', 'Other Literature'],
  'History': ['American History', 'Ancient History', 'European History', 'World History', 'Other History'],
  'Science': ['Biology', 'Chemistry', 'Physics', 'Other Science'],
  'Fine Arts': ['Visual Fine Arts', 'Auditory Fine Arts', 'Other Fine Arts'],
  'Religion': ['Religion'],
  'Mythology': ['Mythology'],
  'Philosophy': ['Philosophy'],
  'Social Science': ['Social Science'],
  'Current Events': ['Current Events'],
  'Geography': ['Geography'],
  'Other Academic': ['Other Academic'],
  'Pop Culture': ['Movies', 'Music', 'Sports', 'Television', 'Video Games', 'Other Pop Culture'],
};

// QB Reader's finer "alternate subcategories", keyed by the subcategory they split up.
// Literature genres are keyed by the category since they cut across every literature subcategory.
export const ALT_SUBCATEGORIES = {
  'Literature': ['Drama', 'Long Fiction', 'Poetry', 'Short Fiction', 'Misc Literature'],
  'Other Science': ['Math', 'Astronomy', 'Computer Science', 'Earth Science', 'Engineering', 'Misc Science'],
  'Other Fine Arts': ['Architecture', 'Dance', 'Film', 'Jazz', 'Musicals', 'Opera', 'Photography', 'Misc Arts'],
  'Social Science': ['Anthropology', 'Economics', 'Linguistics', 'Psychology', 'Sociology', 'Other Social Science'],
};

// The subcategory (or, for literature genres, category) an alternate subcategory belongs to.
export function altParent(alt) {
  for (const [parent, alts] of Object.entries(ALT_SUBCATEGORIES)) if (alts.includes(alt)) return parent;
  return null;
}

// What each QB Reader difficulty level means, with typical tournaments at that level.
export const DIFFICULTY_INFO = {
  1: 'Very accessible clues and famous answers. Middle school tournaments (e.g. MSNCT).',
  2: 'Beginner and novice high school sets. Mostly well-known answers with gentle clues.',
  3: 'Typical local high school tournaments. Standard canon, clear giveaways.',
  4: 'Tougher high school sets. Deeper canon and harder lead-ins.',
  5: 'National high school championships (e.g. HSNCT, PACE NSC).',
  6: 'Entry-level college (●). Roughly ACF Fall difficulty.',
  7: 'Medium college (●●). Between ACF Fall and Regionals, e.g. ACF Winter.',
  8: 'Standard college (●●●). ACF Regionals level.',
  9: 'Hardest regular college level (●●●●). ACF Nationals, ICT.',
  10: 'Open — beyond college nationals, written for top adult players (e.g. Chicago Open).',
};

export const DIFFICULTIES = {
  1: 'Middle school', 2: 'Easy HS', 3: 'Regular HS', 4: 'Hard HS', 5: 'National HS',
  6: 'Easy college', 7: 'Medium college', 8: 'Regionals', 9: 'Nationals', 10: 'Open',
};
