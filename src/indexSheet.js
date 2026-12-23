import { ROOT } from './paths.js';

/**
 * Serene full-screen linen Art-Book Index opened by tapping the TOSS OF TIME masthead.
 * Keeps the main homepage uncluttered with zero extra corner buttons.
 */
export function mountIndexSheet({ active = 'toss', onOpenGallery, onOpen, onClose, canOpen } = {}) {
  const wordmark = document.getElementById('wordmark');
  if (!wordmark) return null;

  let sheet = document.getElementById('index-sheet');
  if (!sheet) {
    sheet = document.createElement('section');
    sheet.id = 'index-sheet';
    sheet.className = 'index-sheet';
    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('aria-modal', 'true');
    sheet.setAttribute('aria-hidden', 'true');
    sheet.setAttribute('aria-labelledby', 'idx-title');

    const chambers = [
      { id: 'toss', roman: 'I', title: 'The Toss', sub: 'Travel back through twenty-one centuries', href: `${ROOT}` },
      { id: 'bet', roman: 'II', title: 'Settle a Bet', sub: 'Let a random century decide between two choices', href: `${ROOT}bet/` },
      { id: 'mint', roman: 'III', title: 'The Royal Mint', sub: 'Strike a coin in your name & toss it', href: `${ROOT}mint/` },
      { id: 'gallery', roman: 'IV', title: 'The Collection', sub: 'All twenty-one coins, first to twenty-first', href: `${ROOT}?view=gallery` },
    ];

    sheet.innerHTML = `
      <div class="index-scroll">
        <div class="index-inner">
          <div class="index-eyebrow"><span>Index</span><span class="sep" aria-hidden="true">·</span><span class="deva">सूची</span></div>
          <h2 id="idx-title" class="sr-only">Chambers of Toss of Time</h2>
          <nav class="index-list" aria-label="Site chambers">
            ${chambers.map((c, i) => `
              <a class="index-item${c.id === active ? ' current' : ''}" data-chamber="${c.id}" href="${c.href}" style="--i:${i}">
                <span class="idx-roman">${c.roman}</span>
                <span class="idx-copy">
                  <strong>${c.title}${c.id === active ? '<i class="idx-dot" aria-label="Current page"></i>' : ''}</strong>
                  <span>${c.sub}</span>
                </span>
                <span class="idx-arrow" aria-hidden="true">${c.id === active ? '' : '→'}</span>
              </a>
            `).join('')}
          </nav>
          <p class="index-foot">One hand · Twenty-one centuries · First to twenty-first</p>
        </div>
      </div>
      <div class="top-scrim" aria-hidden="true"></div>
      <button class="icon-btn mini close" id="index-close" type="button" aria-label="Close index">
        <span class="btn-disc">
          <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
          </svg>
        </span>
      </button>
    `;
    document.body.appendChild(sheet);
  }

  let opened = false;
  let pushedHistory = false;

  function showUI() {
    opened = true;
    sheet.classList.add('open');
    sheet.setAttribute('aria-hidden', 'false');
    document.body.classList.add('in-index');
    wordmark.setAttribute('aria-expanded', 'true');
    if (typeof onOpen === 'function') onOpen();
    sheet.querySelector('#index-close')?.focus({ preventScroll: true });
  }

  function hideUI() {
    if (!opened) return;
    opened = false;
    pushedHistory = false;
    sheet.classList.remove('open');
    sheet.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('in-index');
    wordmark.setAttribute('aria-expanded', 'false');
    if (typeof onClose === 'function') onClose();
    wordmark.focus({ preventScroll: true });
  }

  function open() {
    if (opened) return;
    if (typeof canOpen === 'function' && !canOpen()) return;
    try {
      history.pushState({ ...(history.state || {}), v: 'index' }, '', location.href);
      pushedHistory = true;
    } catch {
      pushedHistory = false;
    }
    showUI();
  }

  function close() {
    if (!opened) return;
    if (pushedHistory && history.state?.v === 'index') {
      history.back();
    } else {
      hideUI();
    }
  }

  wordmark.addEventListener('click', (e) => {
    e.stopPropagation();
    if (opened) close();
    else open();
  });

  sheet.querySelector('#index-close')?.addEventListener('click', (e) => {
    e.stopPropagation();
    close();
  });

  sheet.addEventListener('click', (e) => {
    const link = e.target.closest('.index-item');
    if (!link) return;
    const ch = link.dataset.chamber;
    if (ch === active) {
      e.preventDefault();
      close();
      return;
    }
    if (ch === 'gallery' && typeof onOpenGallery === 'function') {
      e.preventDefault();
      // Replace the index history slot cleanly and hand off to the Collection view
      hideUI();
      if (history.state?.v === 'index') history.replaceState({ v: 'home' }, '', location.href);
      onOpenGallery();
    }
  });

  window.addEventListener('popstate', () => {
    if (opened) hideUI();
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && opened) close();
  });

  return {
    open,
    close,
    isOpen: () => opened,
  };
}
