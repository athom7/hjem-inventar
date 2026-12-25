// Start-up, shared state and hash routing. Views get `ctx` and draw into <main id="view">; every change to
// the inventory goes through ctx.commit(), which saves to IndexedDB and redraws.

import { createDoc, validateDoc } from './model/inventory.js';
import { backupDue } from './model/stats.js';
import * as db from './data/db.js';
import { h } from './ui/dom.js';
import { emptyState, showSelected } from './ui/widgets.js';
import { confirmDialog } from './ui/dialog.js';
import { renderHome } from './ui/planview.js';
import { renderPlanEdit } from './ui/planedit.js';
import { renderRoom } from './ui/room.js';
import { renderCapture } from './ui/capture.js';
import { renderTriage, resetTriage } from './ui/triage.js';
import { renderLists } from './ui/lists.js';
import { renderSettings } from './ui/settings.js';
import { renderQuickstart } from './ui/quickstart.js';
import { renderWalk } from './ui/walk.js';
import { exportBackup } from './ui/actions.js';

const VIEWS = { home: renderHome, plan: renderPlanEdit, room: renderRoom, capture: renderCapture, triage: renderTriage, lists: renderLists, settings: renderSettings, quickstart: renderQuickstart, walk: renderWalk };
const NAV_OF = { home: 'home', plan: 'home', room: 'home', capture: 'home', quickstart: 'home', walk: 'home', triage: 'triage', lists: 'lists', settings: 'settings' };
const PREFS_KEY = 'hjem-inventar-prefs';

const view = document.getElementById('view');
const titleEl = document.getElementById('title');
const backBtn = document.getElementById('back');
const bannersEl = document.getElementById('banners');
const toastEl = document.getElementById('toast');

let cleanup = null;
let renderedHash = null;
let saving = Promise.resolve();
let saveQueued = false;
let saveFailed = false;
let persistAsked = false;
let backupBannerHidden = false;
let updateReady = false;
const scrollOf = new Map(); // hash → scroll position when the view was left, used by the back button
let goingBack = false;

// Per-device conveniences (selected floor, filter). Not inventory data, so localStorage is fine.
function loadPrefs() {
  try {
    return JSON.parse(localStorage.getItem(PREFS_KEY)) ?? {};
  } catch {
    return {};
  }
}

const ctx = {
  doc: null,
  images: new Map(), // imageId → object URL of the stored floor-plan image
  prefs: loadPrefs(),
  installPrompt: null,

  // `render: false` saves without redrawing: the walk-through keeps its microphone running and updates itself.
  commit(change, { render: redraw = true } = {}) {
    const result = change(ctx.doc);
    save();
    if (redraw) render();
    return result;
  },
  replaceDoc(doc) {
    ctx.doc = doc;
    save();
    render();
  },
  go(hash) {
    if (location.hash === hash || (hash === '#/' && location.hash === '')) render();
    else location.hash = hash;
  },
  render,
  setTitle(text, backHash = null) {
    titleEl.textContent = text;
    document.title = text === 'Hjem-inventar' ? text : `${text} · Hjem-inventar`;
    backBtn.hidden = !backHash;
    backBtn.onclick = backHash ? () => { goingBack = true; location.hash = backHash; } : null;
  },
  setPref(key, value, rerender = false) {
    ctx.prefs[key] = value;
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(ctx.prefs));
    } catch { /* private mode: the choice just isn't remembered */ }
    if (rerender) render();
  },
  // `action` = { label, onClick } adds a button, e.g. to undo.
  toast(message, action = null) {
    const hide = () => toastEl.classList.remove('show', 'has-action');
    toastEl.replaceChildren(h('span', { text: message }), action
      ? h('button', { type: 'button', class: 'toast-btn', text: action.label, onclick: () => { hide(); action.onClick(); } })
      : '');
    toastEl.classList.add('show');
    toastEl.classList.toggle('has-action', !!action);
    clearTimeout(toastEl.timer);
    toastEl.timer = setTimeout(hide, action ? 7000 : 4000);
  },
};

// Changes made while a save is waiting its turn are included in it, so a burst of changes is written once.
function save() {
  if (!saveQueued) {
    saveQueued = true;
    saving = saving
      .then(() => {
        saveQueued = false;
        return db.saveDoc(ctx.doc);
      })
      .then(() => setSaveFailed(false), () => setSaveFailed(true));
  }
  if (!persistAsked) {
    persistAsked = true;
    db.requestPersist();
  }
}

function setSaveFailed(failed) {
  if (saveFailed === failed) return;
  saveFailed = failed;
  renderBanners(route()[0]);
}

function route() {
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  switch (parts[0]) {
    case 'room': return parts[2] === 'capture' ? ['capture', { roomId: parts[1] }] : ['room', { roomId: parts[1] }];
    case 'plan': return ['plan', { floorId: parts[1] }];
    case 'triage': return ['triage', { roomId: parts[1] ?? null }];
    case 'lists': return ['lists', { decision: parts[1] ?? 'trash' }];
    case 'settings': return ['settings', {}];
    case 'quickstart': return ['quickstart', {}];
    case 'walk': return ['walk', {}];
    default: return ['home', {}];
  }
}

function render() {
  const [name, params] = route();
  const sameView = renderedHash === location.hash;
  if (!sameView) scrollOf.set(renderedHash || '#/', lastScroll);
  const pageScroll = sameView ? window.scrollY : (goingBack && scrollOf.get(location.hash)) || 0;
  goingBack = false;
  const planScroll = sameView ? view.querySelector('.plan-wrap') : null;
  const planPos = planScroll ? [planScroll.scrollLeft, planScroll.scrollTop] : null;

  cleanup?.();
  cleanup = null;
  if (name !== 'triage') resetTriage();
  renderedHash = location.hash;

  view.replaceChildren();
  renderBanners(name);
  const result = VIEWS[name](view, ctx, params);
  if (typeof result === 'function') cleanup = result;

  for (const a of document.querySelectorAll('[data-nav]')) {
    const current = a.dataset.nav === NAV_OF[name];
    a.classList.toggle('selected', current);
    if (current) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  view.querySelectorAll('.chips, .tabs').forEach(showSelected);
  window.scrollTo(0, pageScroll);
  lastScroll = window.scrollY;
  const wrap = view.querySelector('.plan-wrap');
  if (wrap && planPos) [wrap.scrollLeft, wrap.scrollTop] = planPos;
}

function renderBanners(name) {
  bannersEl.replaceChildren();
  if (saveFailed) {
    bannersEl.append(banner(
      'De seneste ændringer er ikke gemt. Er telefonens lager fuldt? Tag en backup nu.',
      h('button', { type: 'button', class: 'btn btn-small btn-primary', text: 'Prøv igen', onclick: save }),
      null,
      true,
    ));
  }
  if (name !== 'home') return;
  if (updateReady) {
    bannersEl.append(banner(
      'Appen er opdateret.',
      h('button', { type: 'button', class: 'btn btn-small', text: 'Genindlæs', onclick: () => saving.then(() => location.reload()) }),
      () => { updateReady = false; renderBanners(name); },
    ));
  }
  if (!ctx.doc.items.length) return;
  const due = backupDue(ctx.doc);
  if (due.due && !backupBannerHidden) {
    bannersEl.append(banner(
      due.never ? `Du har ikke taget backup endnu, og der er ${ctx.doc.items.length} poster.` : `Det er ${due.daysSince} dage siden sidste backup.`,
      h('button', { type: 'button', class: 'btn btn-small btn-primary', text: 'Tag backup', onclick: () => exportBackup(ctx) }),
      () => { backupBannerHidden = true; render(); },
      true,
    ));
  }
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  if (!standalone && !ctx.prefs.installHintHidden) {
    bannersEl.append(banner(
      'Installér appen på hjemmeskærmen, så browseren ikke rydder dine data.',
      h('a', { class: 'btn btn-small', href: '#/settings', text: 'Sådan' }),
      () => ctx.setPref('installHintHidden', true, true),
    ));
  }
}

const banner = (text, action, onClose, warn = false) => h('div', { class: ['banner', warn && 'banner-warn'], role: 'status' },
  h('p', { text }), action,
  onClose ? h('button', { type: 'button', class: 'btn btn-small btn-quiet', 'aria-label': 'Luk', text: '✕', onclick: onClose }) : null);

addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  ctx.installPrompt = e;
  if (ctx.doc && route()[0] === 'settings') render();
});

// The scroll position is gone by the time hashchange fires (the browser may already have moved), so keep it up to date.
let lastScroll = 0;
addEventListener('scroll', () => { if (renderedHash === location.hash) lastScroll = window.scrollY; }, { passive: true });

async function start() {
  try {
    const stored = await db.loadDoc();
    ctx.doc = stored ? validateDoc(stored) : createDoc();
  } catch (err) {
    renderLoadError(err);
    return;
  }
  await Promise.all(ctx.doc.floors.filter((f) => f.imageId).map(async (f) => {
    try {
      const blob = await db.getImage(f.imageId);
      if (blob) ctx.images.set(f.imageId, URL.createObjectURL(blob));
    } catch { /* shown as "image missing" on the plan */ }
  }));
  addEventListener('hashchange', render);
  render();
}

// The inventory is there but could not be read. Never go on with an empty one: the first change would be saved
// on top of the real data. The menu is hidden, so the only ways on are to try again or to start over on purpose.
function renderLoadError(err) {
  document.querySelector('.tabbar').hidden = true;
  const startOver = async () => {
    const ok = await confirmDialog({
      title: 'Start med et tomt inventar?',
      message: 'Det, der ligger på telefonen nu, bliver overskrevet. Har du en backup, kan du gendanne den bagefter under Indstillinger.',
      ok: 'Start forfra',
      danger: true,
    });
    if (!ok) return;
    try {
      await db.saveDoc(createDoc());
      location.reload();
    } catch {
      ctx.toast('Det lykkedes ikke. Luk appen helt, og åbn den igen.');
    }
  };
  view.replaceChildren(emptyState(
    'Dine data kunne ikke åbnes',
    'Appen har ikke ændret eller slettet noget. Prøv igen. Hjælper det ikke, så luk appen helt og åbn den igen.',
    h('button', { type: 'button', class: 'btn btn-primary', text: 'Prøv igen', onclick: () => location.reload() }),
    h('button', { type: 'button', class: 'btn btn-quiet', text: 'Start forfra …', onclick: startOver }),
  ), h('p', { class: 'about muted', text: `Fejl: ${err?.message || err}` }));
}

if ('serviceWorker' in navigator) {
  // A new version has taken over. This page still runs the old one, so offer to reload. Not on the very first visit.
  const hadVersion = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadVersion) return;
    updateReady = true;
    if (ctx.doc) renderBanners(route()[0]);
  });
  navigator.serviceWorker.register('./sw.js')
    .then((reg) => {
      // An installed app can stay open in the background for weeks: look for a new version when it is shown again.
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') reg.update().catch(() => {});
      });
    })
    .catch(() => { /* still works online */ });
}

start();
