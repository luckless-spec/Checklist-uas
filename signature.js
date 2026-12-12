// Panel de firma con el dedo (Pointer Events). Devuelve PNG transparente recortado.
export function openSignaturePad({ title = 'Firma', savedSignature = null } = {}) {
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.className = 'sig-modal';
    wrap.innerHTML = `
      <div class="sig-box">
        <div class="sig-head"><strong>${title}</strong><span>Firme con el dedo dentro del recuadro</span></div>
        <div class="sig-area"><canvas></canvas><div class="sig-line"></div></div>
        <div class="sig-actions">
          <button type="button" data-a="cancel" class="btn ghost">Cancelar</button>
          <button type="button" data-a="clear" class="btn ghost">Borrar</button>
          ${savedSignature ? '<button type="button" data-a="saved" class="btn ghost">Usar mi firma guardada</button>' : ''}
          <button type="button" data-a="ok" class="btn primary">Aceptar</button>
        </div>
      </div>`;
    document.body.appendChild(wrap);
    document.body.classList.add('no-scroll');
    const canvas = wrap.querySelector('canvas');
    const area = wrap.querySelector('.sig-area');
    const ctx = canvas.getContext('2d');
    let drawn = false, last = null;
    const dpr = Math.max(2, window.devicePixelRatio || 1);
    function size() {
      const r = area.getBoundingClientRect();
      canvas.width = r.width * dpr; canvas.height = r.height * dpr;
      canvas.style.width = r.width + 'px'; canvas.style.height = r.height + 'px';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#0b1f5c';
      drawn = false;
    }
    size();
    const onResize = () => size();
    window.addEventListener('resize', onResize);
    const pt = (e) => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top, p: e.pressure || 0.5 }; };
    canvas.addEventListener('pointerdown', (e) => { e.preventDefault(); canvas.setPointerCapture(e.pointerId); last = pt(e); ctx.beginPath(); ctx.arc(last.x, last.y, 1.2, 0, 7); ctx.fillStyle = '#0b1f5c'; ctx.fill(); drawn = true; });
    canvas.addEventListener('pointermove', (e) => {
      if (!last) return; e.preventDefault();
      const events = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
      for (const ev of events) {
        const p = pt(ev);
        ctx.lineWidth = 1.6 + p.p * 2;
        ctx.beginPath(); ctx.moveTo(last.x, last.y); ctx.lineTo(p.x, p.y); ctx.stroke();
        last = p;
      }
    });
    const end = () => { last = null; };
    canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
    function close(val) { window.removeEventListener('resize', onResize); document.body.classList.remove('no-scroll'); wrap.remove(); resolve(val); }
    wrap.addEventListener('click', (e) => {
      const a = e.target.closest('button')?.dataset.a;
      if (a === 'cancel') close(null);
      if (a === 'clear') size();
      if (a === 'saved') close(savedSignature);
      if (a === 'ok') { if (!drawn) { area.classList.add('shake'); setTimeout(() => area.classList.remove('shake'), 400); return; } close(trim(canvas)); }
    });
  });
}
function trim(canvas) {
  const ctx = canvas.getContext('2d');
  const { width: w, height: h } = canvas;
  const d = ctx.getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = 0, y1 = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 10) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  const pad = 8; x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(w - 1, x1 + pad); y1 = Math.min(h - 1, y1 + pad);
  const out = document.createElement('canvas');
  out.width = x1 - x0 + 1; out.height = y1 - y0 + 1;
  out.getContext('2d').drawImage(canvas, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
  return out.toDataURL('image/png');
}
