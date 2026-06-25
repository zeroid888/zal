// app.js — роутинг, экраны, логирование тренировки, регистрация service worker.
import * as Store from './store.js';
import { MUSCLE_LABEL, MUSCLES } from './seed.js';
import { e1rm, fmtWeight, suggestNext, linregSlopePerDay } from './progression.js';
import { drawLineChart, drawVolumeBars } from './charts.js';
import { createRestTimer, primeAudio } from './timer.js';

// ---------- DOM helpers ----------
function h(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const k in attrs) {
    const v = attrs[k];
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'html') e.innerHTML = v;
    else if (k === 'dataset') Object.assign(e.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    e.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return e;
}
const $ = (s, r = document) => r.querySelector(s);
const app = () => $('#app');
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Date.now() + '-' + Math.round(Math.random() * 1e9));
const fmtDateTime = (iso) => new Date(iso).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const fmtDate = (iso) => new Date(iso).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: '2-digit' });

function toast(msg, ms = 2200) {
  const t = h('div', { class: 'toast' }, msg);
  document.body.append(t);
  requestAnimationFrame(() => t.classList.add('show'));
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 250); }, ms);
}

// ---------- draft autosave (debounced) ----------
let draftTimer = null;
function persistDraft(session) {
  if (draftTimer) clearTimeout(draftTimer);
  draftTimer = setTimeout(() => {
    draftTimer = null;
    Store.kvDraft(session).catch(() => toast('Не удалось сохранить черновик (память?). Сделай бэкап.', 3500));
  }, 300);
}
function cancelDraftWrite() { if (draftTimer) { clearTimeout(draftTimer); draftTimer = null; } }

// ---------- rest timer (sticky) ----------
let restTimer = null;
function mountRestBar() {
  const bar = $('#restbar');
  const disp = $('#restbar-time');
  restTimer = createRestTimer(disp, {
    onDone: () => {
      bar.classList.add('done'); flash();
      setTimeout(() => { bar.classList.remove('done'); bar.classList.add('hidden'); }, 1500);
    },
  });
  $('#rest-minus').addEventListener('click', () => restTimer.add(-15));
  $('#rest-plus').addEventListener('click', () => restTimer.add(15));
  $('#rest-skip').addEventListener('click', () => { restTimer.stop(); bar.classList.add('hidden'); });
}
function startRest(sec) {
  const bar = $('#restbar');
  bar.classList.remove('hidden');
  restTimer.start(sec);
}
function flash() {
  const f = h('div', { class: 'flash' });
  document.body.append(f);
  setTimeout(() => f.remove(), 600);
}

// ---------- bottom nav ----------
const TABS = [
  { route: '#/today', label: 'Сегодня', icon: '🏋' },
  { route: '#/history', label: 'История', icon: '📋' },
  { route: '#/progress', label: 'Прогресс', icon: '📈' },
  { route: '#/settings', label: 'Ещё', icon: '⚙' },
];
function renderNav(active) {
  const nav = $('#nav');
  nav.innerHTML = '';
  for (const t of TABS) {
    const on = active.startsWith(t.route);
    nav.append(h('a', { href: t.route, class: 'navbtn' + (on ? ' active' : '') },
      h('span', { class: 'navicon' }, t.icon), h('span', { class: 'navlabel' }, t.label)));
  }
}

// ---------- settings cache ----------
let SETTINGS = null;
async function settings() { if (!SETTINGS) SETTINGS = await Store.getSettings(); return SETTINGS; }

// =================================================================
// SCREEN: Today
// =================================================================
async function screenToday() {
  const root = h('div', { class: 'screen' });
  const [next, state, program, draft] = await Promise.all([
    Store.nextRoutine(), Store.getState(), Store.getProgram(), Store.kvDraft(),
  ]);
  const phase = program.phases[Math.min(state.currentPhaseIndex || 0, program.phases.length - 1)];

  root.append(h('header', { class: 'apphead' },
    h('h1', {}, 'Зал'),
    h('div', { class: 'sub' }, program.title)));

  // продолжить незавершённую
  if (draft && draft.exercises) {
    const doneCount = draft.exercises.reduce((a, e) => a + e.sets.filter(s => s.done).length, 0);
    root.append(h('div', { class: 'card accent' },
      h('div', { class: 'card-title' }, 'Незавершённая тренировка'),
      h('div', { class: 'muted' }, `${draft.title} · ${doneCount} подходов отмечено`),
      h('div', { class: 'row gap' },
        h('a', { class: 'btn primary', href: '#/session' }, 'Продолжить'),
        h('button', { class: 'btn ghost', onclick: async () => { await Store.kvDraft(null); go('#/today'); } }, 'Сбросить'))));
  }

  // следующая по ротации
  root.append(h('div', { class: 'card' },
    h('div', { class: 'card-label' }, 'Следующая тренировка'),
    h('div', { class: 'card-title big' }, next.title),
    h('div', { class: 'muted' }, next.focus),
    h('div', { class: 'chips' },
      h('span', { class: 'chip' }, `Фаза: недели ${phase.weeks}`),
      h('span', { class: 'chip' }, `${phase.sets} рабочих подхода`)),
    h('button', { class: 'btn primary lg', onclick: () => startSession(next.id) }, 'Начать тренировку')));

  // выбрать другую
  const pick = h('div', { class: 'card' }, h('div', { class: 'card-label' }, 'Выбрать другую'));
  const grid = h('div', { class: 'grid2' });
  for (const r of program.routines) {
    grid.append(h('button', { class: 'tile', onclick: () => startSession(r.id) },
      h('div', { class: 'tile-title' }, r.title),
      h('div', { class: 'tile-sub muted' }, r.focus)));
  }
  pick.append(grid);
  root.append(pick);

  root.append(h('div', { class: 'row gap wrap mt' },
    h('a', { class: 'btn ghost', href: '#/program' }, 'Изменить программу'),
    h('span', { class: 'muted small' }, program.principles?.failure || '')));

  return root;
}

// ---------- session lifecycle ----------
async function startSession(routineId) {
  const existing = await Store.kvDraft();
  if (existing && existing.exercises) {
    if (!confirm('Есть незавершённая тренировка. Начать новую и потерять её?')) { go('#/session'); return; }
  }
  primeAudio();
  const ex = await Store.expandRoutine(routineId);
  const session = {
    id: uuid(),
    date: new Date().toISOString(),
    routineId: ex.id,
    title: ex.title,
    notes: '',
    exercises: ex.items.map(it => {
      const last = it.last;
      const sets = [];
      for (let i = 0; i < it.plannedSets; i++) {
        const prev = last && last.sets[i];
        const top = last && last.sets.length ? last.sets[last.sets.length - 1] : null;
        const w = it.suggestion?.weight ?? (prev ? prev.weight : (top ? top.weight : ''));
        const reps = (prev ? prev.reps : (it.suggestion?.targetRep ?? it.target.repMax));
        sets.push({ weight: w === '' ? '' : Number(w), reps: Number(reps) || it.target.repMax, rir: null, type: 'normal', done: false });
      }
      return {
        templateId: it.templateId, name: it.name, muscle: it.muscle, restSec: it.restSec,
        superset: it.superset, notes: it.notes, target: it.target,
        suggestion: it.suggestion, last: it.last, sets,
      };
    }),
  };
  await Store.kvDraft(session);
  go('#/session');
}

// =================================================================
// SCREEN: Active session (logging)
// =================================================================
async function screenSession() {
  const session = await Store.kvDraft();
  if (!session || !session.exercises) {
    const root = h('div', { class: 'screen' }, h('div', { class: 'card' },
      h('div', {}, 'Нет активной тренировки.'), h('a', { class: 'btn primary mt', href: '#/today' }, 'К началу')));
    return root;
  }
  const set = await settings();
  restTimer.setSettings(set);

  const root = h('div', { class: 'screen' });
  root.append(h('header', { class: 'apphead row between' },
    h('div', {}, h('h1', { class: 'sm' }, session.title), h('div', { class: 'sub' }, fmtDate(session.date))),
    h('button', { class: 'btn ghost sm', onclick: () => cancelSession() }, 'Отменить')));

  const persist = () => persistDraft(session);

  session.exercises.forEach((ex) => {
    root.append(exerciseCard(ex, set, persist));
  });

  // заметка к тренировке
  root.append(h('div', { class: 'card' },
    h('div', { class: 'card-label' }, 'Заметка к тренировке'),
    h('textarea', { class: 'ta', placeholder: 'самочувствие, что менял…', oninput: (e) => { session.notes = e.target.value; persist(); } }, session.notes || '')));

  root.append(h('button', { class: 'btn primary lg mb-safe', onclick: () => finishSession(session) }, 'Завершить тренировку'));
  return root;
}

function exerciseCard(ex, set, persist) {
  const card = h('div', { class: 'card exercise' });
  const sg = ex.superset ? h('span', { class: 'chip ss' }, 'суперсет') : null;
  card.append(h('div', { class: 'row between top' },
    h('div', {}, h('div', { class: 'card-title' }, ex.name),
      h('div', { class: 'chips' },
        h('span', { class: 'chip muted' }, MUSCLE_LABEL[ex.muscle] || ex.muscle),
        h('span', { class: 'chip muted' }, `цель ${ex.target.repMin}-${ex.target.repMax}`),
        sg)),
  ));

  if (ex.suggestion && ex.suggestion.note) {
    card.append(h('div', { class: 'hint ' + ex.suggestion.action }, suggestionIcon(ex.suggestion.action) + ' ' + ex.suggestion.note));
  }
  if (ex.last) {
    const lastStr = ex.last.sets.map(s => `${fmtWeight(s.weight)}×${s.reps}`).join('  ');
    card.append(h('div', { class: 'muted small' }, `Прошлый раз (${fmtDate(ex.last.date)}): ${lastStr}`));
  }
  if (ex.notes) {
    card.append(h('details', { class: 'notes' }, h('summary', {}, 'Техника'), h('div', { class: 'muted small' }, ex.notes)));
  }

  card.append(h('div', { class: 'setshead' },
    h('span', { class: 'h-done' }),
    h('span', { class: 'h-w' }, `вес, ${set.unit}`),
    h('span', { class: 'h-r' }, 'повторы'),
    h('span', { class: 'h-rir' }, 'RIR')));

  const setsWrap = h('div', { class: 'sets' });
  const rerender = () => { setsWrap.innerHTML = ''; ex.sets.forEach((s, i) => setsWrap.append(setRow(ex, i, set, persist, rerender))); };
  rerender();
  card.append(setsWrap);

  card.append(h('div', { class: 'row gap wrap setbtns' },
    h('button', { class: 'btn ghost sm', onclick: () => { const l = ex.sets[ex.sets.length - 1]; ex.sets.push({ weight: l ? l.weight : '', reps: l ? l.reps : ex.target.repMax, rir: null, type: 'normal', done: false }); persist(); rerender(); } }, '+ подход'),
    h('button', { class: 'btn ghost sm', onclick: () => { ex.sets.unshift({ weight: '', reps: ex.target.repMin, rir: null, type: 'warmup', done: false }); persist(); rerender(); } }, '+ разминка'),
    ex.sets.length > 1 ? h('button', { class: 'btn ghost sm', onclick: () => { ex.sets.pop(); persist(); rerender(); } }, '− подход') : null));
  return card;
}

function suggestionIcon(a) {
  return a === 'increase' ? '⬆' : a === 'deload' ? '⬇' : a === 'calibrate' ? '◷' : '→';
}

function workingNumber(ex, i) {
  let n = 0;
  for (let k = 0; k <= i; k++) if (ex.sets[k].type !== 'warmup') n++;
  return n;
}

function setRow(ex, i, set, persist, rerender) {
  const s = ex.sets[i];
  const inc = ex.target.inc || 2.5;

  const weightInput = h('input', { class: 'num', type: 'number', inputmode: 'decimal', step: inc, placeholder: '–', value: s.weight === '' ? '' : s.weight,
    onchange: (e) => { s.weight = e.target.value === '' ? '' : Number(e.target.value); persist(); } });
  const repsInput = h('input', { class: 'num', type: 'number', inputmode: 'numeric', step: 1, value: s.reps,
    onchange: (e) => { s.reps = Number(e.target.value) || 0; persist(); } });

  const stepW = (d) => { const cur = Number(s.weight) || 0; s.weight = Math.max(0, Math.round((cur + d * inc) * 100) / 100); weightInput.value = s.weight; persist(); };
  const stepR = (d) => { s.reps = Math.max(0, (Number(s.reps) || 0) + d); repsInput.value = s.reps; persist(); };

  const rir = h('select', { class: 'rir', onchange: (e) => { s.rir = e.target.value === '' ? null : Number(e.target.value); persist(); } },
    h('option', { value: '', selected: s.rir == null }, '–'),
    ...[0, 1, 2, 3, 4].map(n => h('option', { value: n, selected: s.rir === n }, String(n))));

  const label = s.type === 'warmup' ? 'W' : workingNumber(ex, i);
  const doneBtn = h('button', {
    class: 'chk' + (s.done ? ' on' : '') + (s.type === 'warmup' ? ' warm' : ''),
    'aria-pressed': s.done ? 'true' : 'false',
    'aria-label': (s.type === 'warmup' ? 'разминочный подход' : `подход ${label}`) + (s.done ? ' выполнен' : ''),
  }, s.done ? '✓' : String(label));

  const row = h('div', { class: 'setrow' + (s.done ? ' done' : '') + (s.type === 'warmup' ? ' warmup' : '') },
    doneBtn,
    h('div', { class: 'stepper' }, h('button', { class: 'step', 'aria-label': 'минус вес', onclick: () => stepW(-1) }, '−'), weightInput, h('button', { class: 'step', 'aria-label': 'плюс вес', onclick: () => stepW(1) }, '+')),
    h('div', { class: 'stepper' }, h('button', { class: 'step', 'aria-label': 'минус повтор', onclick: () => stepR(-1) }, '−'), repsInput, h('button', { class: 'step', 'aria-label': 'плюс повтор', onclick: () => stepR(1) }, '+')),
    rir);

  // Отметка подхода обновляет строку точечно (без полной перерисовки списка),
  // иначе на телефоне теряется фокус и сворачивается клавиатура при вводе соседнего поля.
  doneBtn.addEventListener('click', () => {
    s.done = !s.done;
    persist();
    row.classList.toggle('done', s.done);
    doneBtn.classList.toggle('on', s.done);
    doneBtn.setAttribute('aria-pressed', s.done ? 'true' : 'false');
    doneBtn.textContent = s.done ? '✓' : String(label);
    if (s.done && set.restAutostart && s.type !== 'warmup') startRest(ex.restSec || 120);
  });

  return row;
}

async function cancelSession() {
  if (!confirm('Отменить тренировку? Введённые подходы не сохранятся.')) return;
  cancelDraftWrite();
  await Store.kvDraft(null);
  go('#/today');
}

async function finishSession(session) {
  const anyDone = session.exercises.some(e => e.sets.some(s => s.done));
  if (!anyDone) { toast('Отметь хотя бы один подход'); return; }
  // оставляем только отмеченные подходы, чистим временные поля
  const clean = {
    id: session.id, date: session.date, routineId: session.routineId, title: session.title, notes: session.notes || '',
    exercises: session.exercises.map(ex => ({
      templateId: ex.templateId, muscle: ex.muscle,
      sets: ex.sets.filter(s => s.done).map(s => ({ weight: Number(s.weight) || 0, reps: Number(s.reps) || 0, rir: s.rir, type: s.type || 'normal', done: true })),
    })).filter(ex => ex.sets.length),
  };
  cancelDraftWrite();
  try {
    await Store.saveSession(clean);     // пишет сессию первой
  } catch (err) {
    // запись не прошла (нет места/iOS-вытеснение) — НЕ стираем черновик, честно говорим
    toast('Не удалось сохранить (нет места?). Выгрузи бэкап в Настройках и освободи память. Черновик цел.', 5000);
    return;
  }
  await Store.kvDraft(null);            // черновик стираем только после успешной записи сессии
  toast('Тренировка сохранена');
  go('#/history/' + clean.id);
}

// =================================================================
// SCREEN: History
// =================================================================
async function screenHistory() {
  const root = h('div', { class: 'screen' });
  root.append(h('header', { class: 'apphead' }, h('h1', {}, 'История')));
  const sessions = await Store.listSessions();
  if (!sessions.length) {
    root.append(h('div', { class: 'card muted' }, 'Пока пусто. Заверши первую тренировку.'));
    return root;
  }
  for (const s of sessions) {
    const setsN = s.exercises.reduce((a, e) => a + e.sets.length, 0);
    const ton = s.exercises.reduce((a, e) => a + (e.tonnage || 0), 0);
    root.append(h('a', { class: 'card row between link', href: '#/history/' + s.id },
      h('div', {}, h('div', { class: 'card-title' }, s.title), h('div', { class: 'muted small' }, fmtDateTime(s.date))),
      h('div', { class: 'right muted small' }, `${s.exercises.length} упр · ${setsN} подх`, h('div', {}, `${ton} кг тоннаж`))));
  }
  return root;
}

async function screenSessionView(id) {
  const root = h('div', { class: 'screen' });
  const s = (await Store.listSessions()).find(x => x.id === id);
  const tmap = await Store.templateMap();
  if (!s) { root.append(h('div', { class: 'card' }, 'Не найдено', h('a', { class: 'btn mt', href: '#/history' }, 'Назад'))); return root; }
  root.append(h('header', { class: 'apphead row between' },
    h('div', {}, h('h1', { class: 'sm' }, s.title), h('div', { class: 'sub' }, fmtDateTime(s.date))),
    h('a', { class: 'btn ghost sm', href: '#/history' }, 'Назад')));
  for (const ex of s.exercises) {
    const tpl = tmap[ex.templateId];
    const rows = ex.sets.map((st, i) => h('div', { class: 'setrow view' },
      h('span', { class: 'idx' }, i + 1),
      h('span', {}, `${fmtWeight(st.weight)} ${SETTINGS?.unit || 'кг'} × ${st.reps}`),
      st.rir != null ? h('span', { class: 'muted small' }, `RIR ${st.rir}`) : null,
      st.type === 'warmup' ? h('span', { class: 'chip muted' }, 'разм') : null));
    root.append(h('div', { class: 'card' },
      h('div', { class: 'card-title' }, tpl?.name || ex.templateId),
      h('div', { class: 'muted small' }, `e1RM ${ex.e1rm ?? '—'} · ${ex.hardSets ?? ex.sets.length} рабочих`),
      ...rows));
  }
  if (s.notes) root.append(h('div', { class: 'card' }, h('div', { class: 'card-label' }, 'Заметка'), h('div', { class: 'muted' }, s.notes)));
  root.append(h('button', { class: 'btn ghost', onclick: async () => { if (confirm('Удалить эту тренировку?')) { await Store.deleteSession(s.id); go('#/history'); } } }, 'Удалить'));
  return root;
}

// =================================================================
// SCREEN: Progress
// =================================================================
let progressExId = null;
async function screenProgress() {
  const root = h('div', { class: 'screen' });
  root.append(h('header', { class: 'apphead' }, h('h1', {}, 'Прогресс')));
  const set = await settings();

  // --- недельный объём ---
  const vol = await Store.weeklyVolume(Date.now(), 7);
  const volData = MUSCLES.map(m => ({ label: m.label, value: Math.round(vol[m.key] || 0), mev: m.mev, mav: m.mav, mrv: m.mrv }));
  const volCard = h('div', { class: 'card' },
    h('div', { class: 'card-title' }, 'Недельный объём по мышцам'),
    h('div', { class: 'muted small' }, 'Рабочие подходы за последние 7 дней. Зелёная зона = MEV…MAV.'));
  const volCanvas = h('canvas', { class: 'chart vol' });
  volCard.append(volCanvas);
  volCard.append(h('div', { class: 'legend' },
    h('span', { class: 'lg under' }, 'ниже минимума'),
    h('span', { class: 'lg ok' }, 'в норме'),
    h('span', { class: 'lg over' }, 'выше MAV')));
  root.append(volCard);

  // --- тренд e1RM по упражнению ---
  const exs = await Store.exercisesWithHistory();
  const trendCard = h('div', { class: 'card' }, h('div', { class: 'card-title' }, 'Тренд силы (e1RM)'));
  if (!exs.length) {
    trendCard.append(h('div', { class: 'muted' }, 'Появится после нескольких тренировок.'));
  } else {
    if (!progressExId || !exs.find(e => e.id === progressExId)) progressExId = exs[0].id;
    const c = h('canvas', { class: 'chart line' });
    const stat = h('div', { class: 'muted small' });
    const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent');
    // перерисовка графика точечно при смене упражнения (без полной пересборки экрана)
    const drawTrend = async (exId) => {
      progressExId = exId;
      const pts = await Store.e1rmSeries(exId);
      drawLineChart(c, pts, { color: accent });
      if (pts.length >= 2) {
        const slope = linregSlopePerDay(pts) * 7;
        const sign = slope > 0.05 ? '↗' : slope < -0.05 ? '↘' : '→';
        stat.textContent = `${pts.length} точек · тренд ${sign} ${slope >= 0 ? '+' : ''}${slope.toFixed(1)} ${set.unit}/нед`;
      } else stat.textContent = 'Нужно ≥2 тренировки для тренда.';
    };
    const sel = h('select', { class: 'sel', 'aria-label': 'упражнение для графика', onchange: (e) => drawTrend(e.target.value) },
      ...exs.map(e => h('option', { value: e.id, selected: e.id === progressExId }, e.name)));
    trendCard.append(sel, c, stat);
    setTimeout(() => drawTrend(progressExId), 0);
  }
  root.append(trendCard);

  setTimeout(() => drawVolumeBars(volCanvas, volData), 0);
  return root;
}

// =================================================================
// SCREEN: Settings + export/import
// =================================================================
async function screenSettings() {
  const root = h('div', { class: 'screen' });
  root.append(h('header', { class: 'apphead' }, h('h1', {}, 'Настройки')));
  const set = await settings();

  const upd = async (patch) => { SETTINGS = await Store.saveSettings(patch); if (patch.theme) applyTheme(patch.theme); restTimer.setSettings(SETTINGS); };

  root.append(h('div', { class: 'card' },
    settingRow('Единицы', toggle(['kg', 'lb'], set.unit, v => upd({ unit: v }))),
    settingRow('Целевой RIR', toggle([1, 2, 3], set.defaultTargetRir, v => upd({ defaultTargetRir: Number(v) }))),
    settingRow('Автостарт таймера', switchBtn(set.restAutostart, v => upd({ restAutostart: v }))),
    settingRow('Звук таймера', switchBtn(set.sound, v => upd({ sound: v }))),
    settingRow('Вибрация', switchBtn(set.vibrate, v => upd({ vibrate: v }))),
    settingRow('Тема', toggle(['dark', 'light'], set.theme, v => upd({ theme: v })))));

  root.append(h('div', { class: 'card' },
    h('div', { class: 'card-title' }, 'Программа'),
    h('div', { class: 'muted small' }, 'Редактировать тренировки и упражнения, сменить фазу объёма.'),
    h('a', { class: 'btn ghost mt', href: '#/program' }, 'Открыть редактор программы')));

  // экспорт/импорт
  root.append(h('div', { class: 'card' },
    h('div', { class: 'card-title' }, 'Резервная копия'),
    h('div', { class: 'muted small' }, 'Локальные данные могут вытесняться (особенно на iPhone). Делай бэкап регулярно.'),
    h('div', { class: 'row gap wrap mt' },
      h('button', { class: 'btn', onclick: exportBackup }, 'Выгрузить бэкап'),
      h('label', { class: 'btn' }, 'Загрузить бэкап',
        h('input', { type: 'file', accept: 'application/json', style: 'display:none', onchange: importBackup })))));

  root.append(h('div', { class: 'card danger' },
    h('div', { class: 'card-title' }, 'Сброс'),
    h('div', { class: 'muted small' }, 'Удалить всю историю и вернуть программу к исходной.'),
    h('button', { class: 'btn ghost danger mt', onclick: async () => { if (confirm('Точно стереть все данные?')) { await Store.wipeAll(); SETTINGS = null; toast('Сброшено'); go('#/today'); } } }, 'Стереть всё')));

  root.append(h('div', { class: 'muted small center mt' }, 'Зал · персональный трекер · оффлайн'));
  return root;
}

function settingRow(label, control) { return h('div', { class: 'setting' }, h('span', {}, label), control); }
function toggle(opts, cur, on) {
  const wrap = h('div', { class: 'segmented' });
  const btns = opts.map((o) => {
    const b = h('button', { class: 'seg' + (String(o) === String(cur) ? ' on' : ''), 'aria-pressed': String(o) === String(cur) ? 'true' : 'false' }, String(o));
    b.addEventListener('click', () => {
      on(o);
      btns.forEach((x) => { x.classList.remove('on'); x.setAttribute('aria-pressed', 'false'); });
      b.classList.add('on'); b.setAttribute('aria-pressed', 'true');
    });
    wrap.append(b);
    return b;
  });
  return wrap;
}
function switchBtn(cur, on) {
  const b = h('button', { class: 'switch' + (cur ? ' on' : ''), role: 'switch', 'aria-checked': cur ? 'true' : 'false' });
  b.addEventListener('click', () => { cur = !cur; b.classList.toggle('on', cur); b.setAttribute('aria-checked', cur ? 'true' : 'false'); on(cur); });
  return b;
}

async function exportBackup() {
  const data = await Store.exportData();
  const json = JSON.stringify(data, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: `zal-backup-${new Date().toISOString().slice(0, 10)}.json` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast('Бэкап выгружен');
}
async function importBackup(e) {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const obj = JSON.parse(await file.text());
    if (!confirm('Заменить текущие данные данными из бэкапа?')) return;
    const n = await Store.importData(obj, { replace: true });
    SETTINGS = null;
    toast(`Импортировано: ${n} тренировок`);
    go('#/today');
  } catch (err) { toast('Ошибка импорта: ' + err.message, 3500); }
}

// =================================================================
// SCREEN: Program editor
// =================================================================
async function screenProgram() {
  const root = h('div', { class: 'screen' });
  const [program, state, templates] = await Promise.all([Store.getProgram(), Store.getState(), Store.getTemplates()]);
  const tmap = Object.fromEntries(templates.map(t => [t.id, t]));
  root.append(h('header', { class: 'apphead row between' },
    h('h1', { class: 'sm' }, 'Программа'),
    h('a', { class: 'btn ghost sm', href: '#/today' }, 'Готово')));

  // фаза объёма
  const phaseCard = h('div', { class: 'card' }, h('div', { class: 'card-title' }, 'Фаза объёма'),
    h('div', { class: 'muted small' }, 'Сколько рабочих подходов на упражнение сейчас.'));
  const phWrap = h('div', { class: 'segmented wide' });
  program.phases.forEach((p, idx) => phWrap.append(h('button', { class: 'seg' + (idx === state.currentPhaseIndex ? ' on' : ''),
    onclick: async () => { await Store.saveState({ currentPhaseIndex: idx }); go('#/program'); } }, `Нед ${p.weeks}: ${p.sets}×`)));
  phaseCard.append(phWrap);
  root.append(phaseCard);

  // тренировки
  for (const r of program.routines) {
    const card = h('div', { class: 'card' });
    card.append(h('div', { class: 'card-title' }, r.title));
    const list = h('div', { class: 'edlist' });
    r.items.forEach((it, i) => {
      const tpl = tmap[it.templateId];
      list.append(h('div', { class: 'edrow' },
        h('div', { class: 'grow' }, h('div', {}, tpl?.name || it.templateId),
          h('div', { class: 'muted small' }, `${MUSCLE_LABEL[tpl?.muscle] || ''} · ${it.repMin ?? tpl?.repMin}-${it.repMax ?? tpl?.repMax}${it.superset ? ' · суперсет' : ''}`)),
        h('button', { class: 'iconbtn', title: 'вверх', onclick: () => moveItem(program, r.id, i, -1) }, '↑'),
        h('button', { class: 'iconbtn', title: 'вниз', onclick: () => moveItem(program, r.id, i, 1) }, '↓'),
        h('button', { class: 'iconbtn danger', title: 'убрать', onclick: () => removeItem(program, r.id, i) }, '×')));
    });
    card.append(list);
    card.append(h('button', { class: 'btn ghost sm', onclick: () => addExerciseDialog(program, r.id, templates) }, '+ упражнение'));
    root.append(card);
  }

  root.append(h('div', { class: 'card' },
    h('button', { class: 'btn ghost danger', onclick: async () => { if (confirm('Вернуть программу к исходной (история останется)?')) { await Store.saveProgram(null); await Store.saveTemplates(null); go('#/program'); } } }, 'Сбросить программу к исходной')));
  return root;
}

async function moveItem(program, routineId, i, dir) {
  const r = program.routines.find(x => x.id === routineId);
  const j = i + dir;
  if (j < 0 || j >= r.items.length) return;
  [r.items[i], r.items[j]] = [r.items[j], r.items[i]];
  await Store.saveProgram(program); go('#/program');
}
async function removeItem(program, routineId, i) {
  const r = program.routines.find(x => x.id === routineId);
  r.items.splice(i, 1);
  await Store.saveProgram(program); go('#/program');
}
async function addExerciseDialog(program, routineId, templates) {
  const opts = templates.slice().sort((a, b) => a.name.localeCompare(b.name));
  const pick = prompt('Добавить упражнение. Введи номер:\n' + opts.map((t, i) => `${i + 1}. ${t.name}`).join('\n'));
  const idx = Number(pick) - 1;
  if (!Number.isInteger(idx) || idx < 0 || idx >= opts.length) return;
  const r = program.routines.find(x => x.id === routineId);
  r.items.push({ templateId: opts[idx].id });
  await Store.saveProgram(program); go('#/program');
}

// =================================================================
// Router
// =================================================================
async function render() {
  const hash = location.hash || '#/today';
  renderNav(hash);
  let view;
  try {
    if (hash.startsWith('#/today')) view = await screenToday();
    else if (hash.startsWith('#/session')) view = await screenSession();
    else if (hash.startsWith('#/history/')) view = await screenSessionView(decodeURIComponent(hash.split('/')[2]));
    else if (hash.startsWith('#/history')) view = await screenHistory();
    else if (hash.startsWith('#/progress')) view = await screenProgress();
    else if (hash.startsWith('#/program')) view = await screenProgram();
    else if (hash.startsWith('#/settings')) view = await screenSettings();
    else view = await screenToday();
  } catch (err) {
    view = h('div', { class: 'screen' }, h('div', { class: 'card danger' }, 'Ошибка экрана: ' + err.message));
    console.error(err);
  }
  const root = app();
  root.innerHTML = '';
  root.append(view);
  root.scrollTo ? root.scrollTo(0, 0) : (root.scrollTop = 0);
}

function go(hash) { if (location.hash === hash) render(); else location.hash = hash; }
window.addEventListener('hashchange', render);

// =================================================================
// Theme + boot
// =================================================================
function applyTheme(theme) { document.documentElement.dataset.theme = theme || 'dark'; }

async function boot() {
  const set = await settings();
  applyTheme(set.theme);
  mountRestBar();
  await render();
  registerSW();
  requestPersist();
}

async function requestPersist() {
  try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch {}
}

function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  // был ли контроллер на момент загрузки: если нет — это первая установка, перезагружать не нужно
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('./sw.js').then((reg) => {
    // воркер уже мог встать в waiting на прошлом визите — покажем плашку сразу
    if (reg.waiting && navigator.serviceWorker.controller) showUpdate(reg);
    reg.addEventListener('updatefound', () => {
      const nw = reg.installing;
      nw && nw.addEventListener('statechange', () => {
        if (nw.state === 'installed' && navigator.serviceWorker.controller) showUpdate(reg);
      });
    });
  }).catch(() => {});
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloaded) return; // не перезагружаемся на первой установке
    reloaded = true;
    location.reload();
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') navigator.serviceWorker.getRegistration().then(r => r && r.update()); });
}

function showUpdate(reg) {
  const bar = h('div', { class: 'update' }, 'Доступно обновление ',
    h('button', { class: 'btn sm primary', onclick: () => { reg.waiting && reg.waiting.postMessage('skipWaiting'); } }, 'Обновить'));
  document.body.append(bar);
}

boot();
