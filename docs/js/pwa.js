// Installable-app support: registers the service worker and runs the header's Install button.
// Chrome/Edge/Android hand us an install prompt; iPhone and iPad Safari need the Share menu, so
// there the button explains how instead.
import { h, modal } from './util.js?v=cd920e85';

const standalone = () =>
  matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

const ua = navigator.userAgent;
const isIOS = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

function iosHelp() {
  modal('Install QB Study', h('div', { class: 'stack' },
    h('p', { style: 'margin:0' }, 'Add QB Study to your Home Screen to open it full-screen like an app:'),
    h('ol', { class: 'install-steps' },
      h('li', null, 'Tap the ', h('b', null, 'Share'), ' button (the square with an arrow) in the browser toolbar.'),
      h('li', null, 'Scroll down and tap ', h('b', null, 'Add to Home Screen'), '.'),
      h('li', null, 'Tap ', h('b', null, 'Add'), '.')),
    h('p', { class: 'muted small', style: 'margin:0' }, 'Your decks and progress stay synced with your account.')));
}

export function initPwa(btn) {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js?v=cd920e85').catch(() => { /* still works as a normal site */ });
  }
  if (!btn || standalone()) return;

  let deferred = null;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e;
    btn.hidden = false;
  });
  window.addEventListener('appinstalled', () => { deferred = null; btn.hidden = true; });

  if (isIOS) btn.hidden = false;

  btn.addEventListener('click', async () => {
    if (deferred) {
      deferred.prompt();
      const { outcome } = await deferred.userChoice.catch(() => ({}));
      // Chrome only allows one prompt per event; it fires a new one if installing is offered again.
      deferred = null;
      btn.hidden = outcome === 'accepted' || !isIOS;
      return;
    }
    if (isIOS) iosHelp();
  });
}
