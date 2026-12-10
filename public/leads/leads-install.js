/*
 * Lead Desk offline + install wiring (slice 7).
 * The shell calls initLeadDeskOffline({ onRunSweep }) once. Everything here
 * is user-triggered: install prompts are never auto-popped, a queued sweep
 * never auto-runs when the connection returns, and a service-worker update
 * only applies when the user taps Reload.
 */

export function isStandalone(nav = globalThis.navigator, win = globalThis) {
  if (nav && nav.standalone === true) return true; // iOS home-screen app
  return Boolean(
    win.matchMedia && win.matchMedia('(display-mode: standalone)').matches
  );
}

export function isIosSafari(nav = globalThis.navigator) {
  const ua = (nav && nav.userAgent) || '';
  const ios = /iPad|iPhone|iPod/.test(ua);
  const safari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua);
  return ios && safari;
}

export function parseShareTarget(search = '') {
  const params = new URLSearchParams(search);
  const title = (params.get('shared_title') || '').trim();
  const text = (params.get('shared_text') || '').trim();
  const url = (params.get('shared_url') || '').trim();
  if (!title && !text && !url) return null;
  return { title, text, url };
}

export function manualLeadFromShare(share, now = new Date()) {
  const quote = (share.text || share.title || share.url || '').slice(0, 280);
  return {
    id: `manual-${now.getTime()}`,
    source: 'manual',
    url: share.url || '',
    author: '',
    title: share.title || '',
    quote,
    postedAt: null,
    retrievedAt: now.toISOString(),
    status: 'New',
    example: false,
  };
}

/* Creates a manual lead from a share-target visit, only after the user
 * confirms. `confirmShare` and `saveLead` are injectable for tests. */
export async function handleShareTarget({
  search = globalThis.location ? globalThis.location.search : '',
  confirmShare = (share) =>
    globalThis.confirm(
      `Save this as a manual lead?\n\n${share.title || share.text || share.url}`
    ),
  saveLead = async (lead) => {
    const { dbPut } = await import('./leads-db.js');
    return dbPut('leads', lead);
  },
} = {}) {
  const share = parseShareTarget(search);
  if (!share) return null;
  if (!confirmShare(share)) return null;
  const lead = manualLeadFromShare(share);
  await saveLead(lead);
  if (globalThis.history && globalThis.location) {
    globalThis.history.replaceState(null, '', '/leads/');
  }
  return lead;
}

function el(tag, text, styles) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  Object.assign(node.style, styles || {});
  return node;
}

const BAR = {
  position: 'fixed', left: '12px', right: '12px', bottom: '12px', zIndex: '60',
  display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap',
  background: '#0e2a33', color: '#e8f4f1', border: '1px solid #1d4a55',
  borderRadius: '12px', padding: '10px 14px', fontFamily: 'system-ui, sans-serif',
  fontSize: '14px', boxShadow: '0 8px 28px rgba(0,0,0,.45)',
};
const BTN = {
  minHeight: '44px', padding: '0 16px', borderRadius: '10px', cursor: 'pointer',
  border: '1px solid #2b6a78', background: '#123a45', color: '#7df0d4',
  fontWeight: '600', fontSize: '14px',
};

export function registerLeadDeskSW(onUpdateReady) {
  if (!('serviceWorker' in navigator)) return Promise.resolve(null);
  return navigator.serviceWorker
    .register('/leads/leads-sw.js', { scope: '/leads/' })
    .then((registration) => {
      registration.addEventListener('updatefound', () => {
        const worker = registration.installing;
        if (!worker) return;
        worker.addEventListener('statechange', () => {
          if (worker.state === 'installed' && navigator.serviceWorker.controller) {
            if (onUpdateReady) onUpdateReady(registration);
          }
        });
      });
      return registration;
    })
    .catch(() => null);
}

export function initLeadDeskOffline({ onRunSweep } = {}) {
  if (typeof document === 'undefined') return;
  let deferredInstall = null;
  let sweepQueued = false;

  const bar = el('div', '', BAR);
  bar.hidden = true;
  bar.setAttribute('role', 'status');
  document.body.appendChild(bar);

  function showBar(message, actions) {
    bar.replaceChildren(el('span', message));
    for (const [label, handler] of actions) {
      const button = el('button', label, BTN);
      button.type = 'button';
      button.addEventListener('click', handler);
      bar.appendChild(button);
    }
    bar.hidden = false;
  }
  function hideBar() { bar.hidden = true; }

  function showOffline() {
    showBar('Offline — showing saved leads; sweeps need a connection.', [
      ['Run when back online', () => {
        sweepQueued = true;
        showBar('Sweep queued. It will not run until you tap Run sweep.', [
          ['Dismiss', hideBar],
        ]);
      }],
      ['Dismiss', hideBar],
    ]);
  }

  window.addEventListener('offline', showOffline);
  window.addEventListener('online', () => {
    if (sweepQueued && onRunSweep) {
      // Never auto-run: the user taps to start the queued sweep.
      showBar('Back online. Your queued sweep is ready.', [
        ['Run sweep', () => { sweepQueued = false; hideBar(); onRunSweep(); }],
        ['Dismiss', () => { sweepQueued = false; hideBar(); }],
      ]);
    } else {
      hideBar();
    }
  });
  if (!navigator.onLine) showOffline();

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredInstall = event;
    if (isStandalone()) return;
    showBar('Install Lead Desk for offline saved leads.', [
      ['Install Lead Desk', async () => {
        hideBar();
        deferredInstall.prompt();
        await deferredInstall.userChoice;
        deferredInstall = null;
      }],
      ['Not now', hideBar],
    ]);
  });
  window.addEventListener('appinstalled', () => {
    deferredInstall = null;
    hideBar();
  });

  if (isIosSafari() && !isStandalone() &&
      !localStorage.getItem('leads-ios-install-dismissed')) {
    showBar('Install Lead Desk: tap Share, then Add to Home Screen.', [
      ['Dismiss', () => {
        localStorage.setItem('leads-ios-install-dismissed', '1');
        hideBar();
      }],
    ]);
  }

  let reloading = false;
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloading) return;
      reloading = true;
      window.location.reload();
    });
  }
  registerLeadDeskSW((registration) => {
    showBar('New version ready — Reload', [
      ['Reload', () => {
        if (registration.waiting) {
          registration.waiting.postMessage({ type: 'SKIP_WAITING' });
        }
      }],
      ['Later', hideBar],
    ]);
  });

  handleShareTarget().catch(() => null);
}
