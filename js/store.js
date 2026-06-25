// store.js — доменный слой поверх db + seed + progression.
// Программа и каталог упражнений редактируемы: правка сохраняется как override в kv,
// чтение берёт override либо исходные seed-данные.

import * as DB from './db.js';
import { PROGRAM, EXERCISE_TEMPLATES, EQUIPMENT_INCREMENT, MUSCLES, SCHEMA_VERSION } from './seed.js';
import { e1rm, sessionE1rm, bestSet, isHardSet, suggestNext, tonnage } from './progression.js';

const clone = (x) => (typeof structuredClone === 'function' ? structuredClone(x) : JSON.parse(JSON.stringify(x)));

const DEFAULT_SETTINGS = {
  unit: 'kg',
  theme: 'dark',
  defaultTargetRir: PROGRAM.defaultTargetRir ?? 2,
  restAutostart: true,
  sound: true,
  vibrate: true,
};

const DEFAULT_STATE = {
  lastRoutineId: null,       // id последней завершённой тренировки (для ротации)
  currentPhaseIndex: 0,      // фаза объёма (0..phases.length-1)
  programStartDate: null,    // ISO, когда начали (для подсказки недели)
};

// ---- настройки и состояние ----
export async function getSettings() {
  const s = await DB.kvGet('settings');
  return { ...DEFAULT_SETTINGS, ...(s || {}) };
}
export async function saveSettings(patch) {
  const cur = await getSettings();
  const next = { ...cur, ...patch };
  await DB.kvSet('settings', next);
  return next;
}

// Черновик активной тренировки (переживает перезагрузку). Без аргумента — чтение,
// с аргументом — запись (null очищает).
export async function kvDraft(value) {
  if (value === undefined) return DB.kvGet('draft');
  await DB.kvSet('draft', value);
  return value;
}

export async function getState() {
  const s = await DB.kvGet('state');
  return { ...DEFAULT_STATE, ...(s || {}) };
}
export async function saveState(patch) {
  const cur = await getState();
  const next = { ...cur, ...patch };
  await DB.kvSet('state', next);
  return next;
}

// ---- программа и каталог ----
export async function getProgram() {
  const o = await DB.kvGet('program');
  return o || clone(PROGRAM);
}
export async function saveProgram(p) {
  await DB.kvSet('program', p);
  return p;
}

export async function getTemplates() {
  const o = await DB.kvGet('templates');
  return o || clone(EXERCISE_TEMPLATES);
}
export async function saveTemplates(list) {
  await DB.kvSet('templates', list);
  return list;
}
export async function templateMap() {
  const list = await getTemplates();
  return Object.fromEntries(list.map(t => [t.id, t]));
}

export function incrementFor(tpl) {
  if (tpl && Number.isFinite(tpl.inc)) return tpl.inc;
  return EQUIPMENT_INCREMENT[tpl?.equipment] ?? 2.5;
}

// ---- фаза и ротация ----
export async function currentSets() {
  const [program, state] = await Promise.all([getProgram(), getState()]);
  const idx = Math.min(state.currentPhaseIndex || 0, program.phases.length - 1);
  return program.phases[idx]?.sets ?? 3;
}

export async function nextRoutine() {
  const [program, state] = await Promise.all([getProgram(), getState()]);
  const routines = program.routines;
  if (!routines.length) return null;
  if (!state.lastRoutineId) return routines[0];
  const i = routines.findIndex(r => r.id === state.lastRoutineId);
  return routines[(i + 1) % routines.length];
}

export async function getRoutine(id) {
  const program = await getProgram();
  return program.routines.find(r => r.id === id) || null;
}

// Развёрнутая тренировка для экрана: элементы + данные шаблона + цель + подсказка + прошлый результат.
export async function expandRoutine(routineId) {
  const [routine, tmap, settings, sets, sessions] = await Promise.all([
    getRoutine(routineId), templateMap(), getSettings(), currentSets(), DB.sessionsAll(),
  ]);
  if (!routine) return null;
  const items = routine.items.map((it, idx) => {
    const tpl = tmap[it.templateId] || { id: it.templateId, name: it.templateId, muscle: '', equipment: 'barbell', repMin: 8, repMax: 12, restSec: 120, notes: '' };
    const last = lastPerformanceFrom(sessions, it.templateId);
    const target = {
      repMin: it.repMin ?? tpl.repMin,
      repMax: it.repMax ?? tpl.repMax,
      targetRir: settings.defaultTargetRir,
      inc: incrementFor(tpl),
    };
    const lastTop = last ? topWorkingSet(last.sets) : null;
    const suggestion = suggestNext(lastTop ? { weight: lastTop.weight, reps: lastTop.reps, rir: lastTop.rir } : null, target);
    return {
      index: idx,
      templateId: tpl.id,
      name: tpl.name,
      muscle: tpl.muscle,
      equipment: tpl.equipment,
      notes: tpl.notes,
      restSec: tpl.restSec,
      superset: it.superset || null,
      target,
      plannedSets: sets,
      last,           // {date, sets}
      suggestion,     // {action, weight, ...}
    };
  });
  return { id: routine.id, title: routine.title, focus: routine.focus, items, plannedSets: sets };
}

// ---- история и производные ----
function topWorkingSet(sets) {
  // верхний рабочий подход (по e1RM) для подсказки следующей тренировки
  const b = bestSet(sets);
  if (b) return b;
  // fallback: последний НЕ разминочный подход (разминку не выдаём за рабочий вес)
  for (let i = (sets ? sets.length : 0) - 1; i >= 0; i--) {
    if (sets[i].type !== 'warmup') return sets[i];
  }
  return null;
}

// Пересчёт кэшируемых производных упражнения из его подходов.
function computeDerived(ex) {
  ex.e1rm = sessionE1rm(ex.sets);
  ex.tonnage = tonnage(ex.sets);
  ex.hardSets = (ex.sets || []).filter(s => isHardSet(s)).length;
  return ex;
}

function lastPerformanceFrom(sessions, templateId) {
  const withEx = [];
  for (const s of sessions) {
    const ex = (s.exercises || []).find(e => e.templateId === templateId);
    if (!ex) continue;
    const done = (ex.sets || []).filter(x => x.done);
    if (!done.length) continue;
    withEx.push({ date: s.date, sets: done });
  }
  withEx.sort((a, b) => new Date(b.date) - new Date(a.date));
  return withEx[0] || null;
}

export async function lastPerformance(templateId) {
  const sessions = await DB.sessionsAll();
  return lastPerformanceFrom(sessions, templateId);
}

export async function saveSession(session) {
  for (const ex of session.exercises || []) computeDerived(ex);
  await DB.sessionPut(session);            // бросит при quota/iOS-вытеснении — ловим в UI
  await saveState({ lastRoutineId: session.routineId });
  return session;
}

export async function listSessions() {
  const all = await DB.sessionsAll();
  return all.sort((a, b) => new Date(b.date) - new Date(a.date));
}

export const deleteSession = DB.sessionDelete;

// Недельный объём (рабочие подходы) по основным мышцам за последние `days` дней.
export async function weeklyVolume(refMs = Date.now(), days = 7) {
  const [sessions, tmap] = await Promise.all([DB.sessionsAll(), templateMap()]);
  const from = refMs - days * 86400000;
  const vol = Object.fromEntries(MUSCLES.map(m => [m.key, 0]));
  for (const s of sessions) {
    const t = new Date(s.date).getTime();
    if (t < from || t > refMs) continue;
    for (const ex of s.exercises || []) {
      const tpl = tmap[ex.templateId];
      if (!tpl || !tpl.muscle) continue;
      const hard = (ex.sets || []).filter(x => isHardSet(x)).length;
      if (hard) vol[tpl.muscle] = (vol[tpl.muscle] || 0) + hard;
    }
  }
  return vol;
}

// Ряд e1RM по упражнению для графика: [{t, y}] по возрастанию даты.
export async function e1rmSeries(templateId) {
  const sessions = await DB.sessionsAll();
  const pts = [];
  for (const s of sessions) {
    const ex = (s.exercises || []).find(e => e.templateId === templateId);
    if (!ex) continue;
    const y = sessionE1rm(ex.sets); // считаем из подходов, не доверяя возможно устаревшему кэшу
    if (y != null) pts.push({ t: new Date(s.date).getTime(), y });
  }
  pts.sort((a, b) => a.t - b.t);
  return pts;
}

// Все упражнения, по которым есть история (для выбора в графике прогресса).
export async function exercisesWithHistory() {
  const [sessions, tmap] = await Promise.all([DB.sessionsAll(), templateMap()]);
  const ids = new Set();
  for (const s of sessions) for (const ex of s.exercises || []) {
    if ((ex.sets || []).some(x => x.done)) ids.add(ex.templateId);
  }
  return [...ids].map(id => ({ id, name: tmap[id]?.name || id }));
}

// ---- экспорт / импорт / сброс ----
export async function exportData() {
  const [settings, state, program, templates, sessions] = await Promise.all([
    getSettings(), getState(), DB.kvGet('program'), DB.kvGet('templates'), DB.sessionsAll(),
  ]);
  return {
    app: 'zal',
    schemaVersion: SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    settings, state,
    program: program || null,     // null = используются дефолтные seed-данные
    templates: templates || null,
    sessions,
  };
}

function validateImport(obj) {
  if (!obj || obj.app !== 'zal') throw new Error('Не похоже на бэкап «Зал».');
  if (obj.schemaVersion != null && obj.schemaVersion > SCHEMA_VERSION)
    throw new Error('Бэкап сделан более новой версией приложения. Обнови приложение.');
  if (obj.program != null && (typeof obj.program !== 'object' || !Array.isArray(obj.program.routines) || !Array.isArray(obj.program.phases)))
    throw new Error('В бэкапе повреждена программа.');
  if (obj.templates != null && !Array.isArray(obj.templates))
    throw new Error('В бэкапе повреждён каталог упражнений.');
  if (obj.sessions != null) {
    if (!Array.isArray(obj.sessions)) throw new Error('В бэкапе повреждён список тренировок.');
    for (const s of obj.sessions)
      if (!s || typeof s !== 'object' || !s.id || !Array.isArray(s.exercises))
        throw new Error('В бэкапе повреждена запись тренировки.');
  }
}

export async function importData(obj, { replace = true } = {}) {
  validateImport(obj); // бросает ДО любых разрушающих операций — база не будет обрезана на битом бэкапе
  const sessions = (obj.sessions || []).map(s => {
    const c = clone(s);
    for (const ex of c.exercises || []) computeDerived(ex); // пересчёт кэша из подходов
    return c;
  });
  if (replace) await DB.sessionsClear();
  if (obj.settings) await DB.kvSet('settings', obj.settings);
  if (obj.state) await DB.kvSet('state', obj.state);
  if (obj.program) await DB.kvSet('program', obj.program);
  if (obj.templates) await DB.kvSet('templates', obj.templates);
  for (const s of sessions) await DB.sessionPut(s);
  return sessions.length;
}

export async function wipeAll() {
  await DB.sessionsClear();
  await DB.kvSet('program', null);
  await DB.kvSet('templates', null);
  await DB.kvSet('state', clone(DEFAULT_STATE));
}

export { MUSCLES };
