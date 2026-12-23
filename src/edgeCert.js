import { assetUrl } from './paths.js';
import { sanitizeEngraving, saveEdgeEngraving } from './stats.js';

function loadImage(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function wrapText(ctx, text, x, y, maxWidth, lineHeight) {
  const words = String(text || '').split(/\s+/);
  let line = '';
  let cy = y;
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      ctx.fillText(line, x, cy);
      line = w;
      cy += lineHeight;
    } else {
      line = test;
    }
  }
  if (line) ctx.fillText(line, x, cy);
  return cy;
}

export async function renderEdgeCertificateBlob(coin, { centuryLabel = '', engraving = '' } = {}) {
  try { await document.fonts?.ready; } catch { /* ignore */ }
  const W = 1080;
  const H = 1350;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  // Museum parchment background
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#F6F3EC');
  bg.addColorStop(1, '#EAE3D6');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  const rad = ctx.createRadialGradient(W / 2, H * 0.42, 40, W / 2, H * 0.42, 520);
  rad.addColorStop(0, 'rgba(255, 252, 244, 0.92)');
  rad.addColorStop(1, 'rgba(241, 238, 232, 0)');
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, W, H);

  // Double antique-gold hairline border
  ctx.strokeStyle = 'rgba(168, 128, 48, 0.52)';
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, 48, 48, W - 96, H - 96, 22);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(168, 128, 48, 0.24)';
  ctx.lineWidth = 1;
  drawRoundedRect(ctx, 64, 64, W - 128, H - 128, 16);
  ctx.stroke();

  // Top eyebrow
  ctx.textAlign = 'center';
  ctx.fillStyle = '#9A7428';
  ctx.font = '500 21px "Inter", system-ui, sans-serif';
  ctx.fillText('TOSS OF TIME  ·  EDGE ARCHIVE', W / 2, 138);

  // Small ornamental rule
  ctx.strokeStyle = 'rgba(168, 128, 48, 0.55)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(W / 2 - 48, 164);
  ctx.lineTo(W / 2 + 48, 164);
  ctx.stroke();

  // Main headline
  ctx.fillStyle = '#1D1B18';
  ctx.font = '400 72px "Cormorant Garamond", Georgia, serif';
  ctx.fillText('Landed on Its Edge', W / 2, 258);

  ctx.fillStyle = '#6B6356';
  ctx.font = '500 19px "Inter", system-ui, sans-serif';
  ctx.fillText('1 IN 6,000  ·  MURRAY & TEARE, 1993', W / 2, 306);

  // Coin medallion
  const img = await loadImage(assetUrl(`thumbs/${coin.id}_obv.webp`));
  const cx = W / 2;
  const cy = 540;
  const r = 175;

  // Soft halo behind coin
  const halo = ctx.createRadialGradient(cx, cy, r * 0.4, cx, cy, r * 1.45);
  halo.addColorStop(0, 'rgba(168, 128, 48, 0.16)');
  halo.addColorStop(1, 'rgba(168, 128, 48, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 1.45, 0, Math.PI * 2);
  ctx.fill();

  // Standing-edge shadow
  ctx.fillStyle = 'rgba(35, 25, 10, 0.16)';
  ctx.beginPath();
  ctx.ellipse(cx, cy + r + 18, 42, 8, 0, 0, Math.PI * 2);
  ctx.fill();

  if (img) {
    ctx.save();
    ctx.shadowColor = 'rgba(55, 38, 10, 0.25)';
    ctx.shadowBlur = 34;
    ctx.shadowOffsetY = 14;
    ctx.drawImage(img, cx - r, cy - r, r * 2, r * 2);
    ctx.restore();
  }

  // Coin details
  ctx.fillStyle = '#9A7428';
  ctx.font = '500 20px "Inter", system-ui, sans-serif';
  ctx.fillText(String(centuryLabel || '').toUpperCase(), W / 2, 804);

  ctx.fillStyle = '#1D1B18';
  ctx.font = '400 48px "Cormorant Garamond", Georgia, serif';
  wrapText(ctx, coin.title || 'Historic Indian Coin', W / 2, 864, W - 200, 54);

  // Rim engraving band
  ctx.strokeStyle = 'rgba(29, 27, 24, 0.12)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(220, 962);
  ctx.lineTo(W - 220, 962);
  ctx.moveTo(220, 1110);
  ctx.lineTo(W - 220, 1110);
  ctx.stroke();

  const clean = sanitizeEngraving(engraving);
  ctx.fillStyle = '#7A756C';
  ctx.font = '500 17px "Inter", system-ui, sans-serif';
  ctx.fillText('RIM ENGRAVING', W / 2, 1004);

  ctx.fillStyle = '#1D1B18';
  ctx.font = 'italic 400 42px "Cormorant Garamond", Georgia, serif';
  ctx.fillText(clean ? `“${clean}”` : '“Unbroken Balance”', W / 2, 1064);

  // Date & colophon
  const dateStr = new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
  ctx.fillStyle = '#6B6356';
  ctx.font = '400 22px "Cormorant Garamond", Georgia, serif';
  ctx.fillText(`Recorded ${dateStr}`, W / 2, 1188);

  ctx.fillStyle = '#9A7428';
  ctx.font = '500 18px "Inter", system-ui, sans-serif';
  ctx.fillText('rohithraj.github.io/toss-of-time', W / 2, 1244);

  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}

export function openEdgeCertificateModal(coin, { centuryLabel = '', onSaved } = {}) {
  document.getElementById('edge-cert-modal')?.remove();

  const modal = document.createElement('section');
  modal.id = 'edge-cert-modal';
  modal.className = 'edge-modal open';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-labelledby', 'edge-cert-title');

  const safeTitle = String(coin.title || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const safeCent = String(centuryLabel || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  modal.innerHTML = `
    <div class="edge-card">
      <button class="icon-btn mini edge-close" id="edge-close-btn" type="button" aria-label="Close certificate">
        <span class="btn-disc"><svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" /></svg></span>
      </button>
      <p class="edge-eyebrow">Edge Archive · 1 in 6,000</p>
      <h2 id="edge-cert-title" class="edge-title">Edge Certificate</h2>
      <p class="edge-sub">${safeCent} · ${safeTitle}</p>
      <img class="edge-coin-preview" src="${assetUrl(`thumbs/${coin.id}_obv.webp`)}" alt="" />
      <label class="edge-label" for="edge-engraving">Five-word rim engraving</label>
      <input id="edge-engraving" class="edge-input" type="text" maxlength="42" placeholder="e.g. Witnessed in Bengaluru, 2026" autocomplete="off" />
      <div class="edge-actions">
        <button class="share-btn edge-primary" id="edge-save-btn" type="button">Save &amp; Download PNG</button>
      </div>
      <p class="edge-note" id="edge-note">Stored locally in your Collection archive.</p>
    </div>
  `;
  document.body.appendChild(modal);

  const input = modal.querySelector('#edge-engraving');
  const note = modal.querySelector('#edge-note');
  const saveBtn = modal.querySelector('#edge-save-btn');
  const closeBtn = modal.querySelector('#edge-close-btn');

  const close = () => modal.remove();
  closeBtn.addEventListener('click', close);
  modal.addEventListener('click', (e) => { if (e.target === modal) close(); });

  const onEsc = (e) => {
    if (e.key === 'Escape') {
      close();
      window.removeEventListener('keydown', onEsc);
    }
  };
  window.addEventListener('keydown', onEsc);

  saveBtn.addEventListener('click', async () => {
    saveBtn.disabled = true;
    const engraving = sanitizeEngraving(input.value);
    input.value = engraving;
    saveEdgeEngraving({
      coinId: coin.id,
      coinTitle: coin.title,
      centuryLabel,
      engraving,
    });
    if (typeof onSaved === 'function') onSaved(engraving);

    const blob = await renderEdgeCertificateBlob(coin, { centuryLabel, engraving });
    if (blob) {
      const file = new File([blob], 'toss-of-time-edge-certificate.png', { type: 'image/png' });
      let shared = false;
      if (navigator.share && navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({
            files: [file],
            title: 'Edge Certificate — Toss of Time',
            text: `My coin landed on its edge (1 in 6,000) while travelling back to ${centuryLabel}.`,
          });
          shared = true;
        } catch (err) {
          if (err?.name === 'AbortError') shared = true;
        }
      }
      if (!shared) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'toss-of-time-edge-certificate.png';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
      }
      note.textContent = engraving ? `Engraved “${engraving}” and saved.` : 'Certificate saved.';
    } else {
      note.textContent = 'Engraving saved to your Collection archive.';
    }
    saveBtn.disabled = false;
  });

  setTimeout(() => input.focus(), 60);
  return modal;
}
