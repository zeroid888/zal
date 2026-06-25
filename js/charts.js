// charts.js — лёгкие графики на нативном canvas (без зависимостей).

const CSS = getComputedStyle(document.documentElement);
function cssVar(name, fallback) {
  const v = CSS.getPropertyValue(name).trim();
  return v || fallback;
}

function prep(canvas) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth || canvas.parentElement.clientWidth || 320;
  const h = canvas.clientHeight || 180;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return { ctx, w, h };
}

function fmtDate(ms) {
  const d = new Date(ms);
  return d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' });
}

// Линия тренда e1RM. points: [{t, y}] по возрастанию t.
export function drawLineChart(canvas, points, opts = {}) {
  const { ctx, w, h } = prep(canvas);
  const fg = cssVar('--text', '#e8eaed');
  const muted = cssVar('--muted', '#9aa0a6');
  const accent = opts.color || cssVar('--accent', '#7cc4ff');
  const grid = cssVar('--line', '#2a2f3a');

  if (!points || points.length === 0) {
    ctx.fillStyle = muted;
    ctx.font = '13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Нет данных', w / 2, h / 2);
    return;
  }

  const padL = 38, padR = 12, padT = 14, padB = 22;
  const x0 = padL, x1 = w - padR, y0 = padT, y1 = h - padB;

  const ys = points.map(p => p.y);
  let minY = Math.min(...ys), maxY = Math.max(...ys);
  if (minY === maxY) { minY -= 1; maxY += 1; }
  const padY = (maxY - minY) * 0.12;
  minY -= padY; maxY += padY;
  const ts = points.map(p => p.t);
  const minT = Math.min(...ts), maxT = Math.max(...ts);
  const spanT = (maxT - minT) || 1;

  const X = (t) => x0 + ((t - minT) / spanT) * (x1 - x0);
  const Y = (y) => y1 - ((y - minY) / (maxY - minY)) * (y1 - y0);

  // сетка по Y (3 линии) + подписи
  ctx.strokeStyle = grid; ctx.fillStyle = muted;
  ctx.lineWidth = 1; ctx.font = '11px system-ui, sans-serif'; ctx.textAlign = 'right';
  for (let i = 0; i <= 3; i++) {
    const val = minY + (i / 3) * (maxY - minY);
    const yy = Y(val);
    ctx.beginPath(); ctx.moveTo(x0, yy); ctx.lineTo(x1, yy); ctx.stroke();
    ctx.fillText(Math.round(val).toString(), x0 - 6, yy + 3);
  }

  // линия
  ctx.strokeStyle = accent; ctx.lineWidth = 2; ctx.beginPath();
  points.forEach((p, i) => { const xx = X(p.t), yy = Y(p.y); i ? ctx.lineTo(xx, yy) : ctx.moveTo(xx, yy); });
  ctx.stroke();

  // точки
  ctx.fillStyle = accent;
  points.forEach(p => { ctx.beginPath(); ctx.arc(X(p.t), Y(p.y), 3, 0, Math.PI * 2); ctx.fill(); });

  // подписи дат по краям
  ctx.fillStyle = muted; ctx.font = '11px system-ui, sans-serif';
  ctx.textAlign = 'left'; ctx.fillText(fmtDate(minT), x0, h - 6);
  if (points.length > 1) { ctx.textAlign = 'right'; ctx.fillText(fmtDate(maxT), x1, h - 6); }
}

// Горизонтальные бары недельного объёма с зонами MEV/MAV.
// data: [{label, value, mev, mav, mrv}]
export function drawVolumeBars(canvas, data) {
  const rowH = 26, gap = 8, padT = 6, padL = 96, padR = 36;
  const h = padT * 2 + data.length * rowH + (data.length - 1) * gap;
  canvas.style.height = h + 'px';
  const { ctx, w } = prep(canvas);

  const muted = cssVar('--muted', '#9aa0a6');
  const fg = cssVar('--text', '#e8eaed');
  const under = cssVar('--warn', '#e0b341');
  const ok = cssVar('--good', '#5bbf73');
  const over = cssVar('--bad', '#e0734f');
  const track = cssVar('--line', '#2a2f3a');

  const maxScale = Math.max(20, ...data.map(d => Math.max(d.value, d.mav + 2)));
  const x0 = padL, x1 = w - padR;
  const X = (v) => x0 + (v / maxScale) * (x1 - x0);

  ctx.font = '12px system-ui, sans-serif';
  data.forEach((d, i) => {
    const y = padT + i * (rowH + gap);
    const cy = y + rowH / 2;

    // подпись мышцы
    ctx.fillStyle = fg; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText(d.label, 4, cy);

    // трек
    ctx.fillStyle = track;
    roundRect(ctx, x0, y + 5, x1 - x0, rowH - 10, 5); ctx.fill();

    // зона MEV..MAV (мягкая подложка)
    if (d.mav > 0) {
      ctx.fillStyle = 'rgba(91,191,115,0.16)';
      const zx = X(Math.max(d.mev, 0)), zw = X(d.mav) - zx;
      ctx.fillRect(zx, y + 5, Math.max(0, zw), rowH - 10);
    }

    // бар
    let color = ok;
    if (d.value < d.mev) color = under;
    else if (d.value > d.mav) color = over;
    ctx.fillStyle = color;
    const bw = Math.max(0, X(d.value) - x0);
    if (bw > 0) { roundRect(ctx, x0, y + 5, bw, rowH - 10, 5); ctx.fill(); }

    // метки mev/mav (тонкие риски)
    ctx.strokeStyle = muted; ctx.lineWidth = 1;
    [d.mev, d.mav].forEach(m => {
      if (m <= 0) return;
      const mx = X(m);
      ctx.beginPath(); ctx.moveTo(mx, y + 3); ctx.lineTo(mx, y + rowH - 3); ctx.stroke();
    });

    // значение
    ctx.fillStyle = fg; ctx.textAlign = 'left';
    ctx.fillText(String(d.value), x1 + 6, cy);
  });
}

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, h / 2, w / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}
