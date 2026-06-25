// progression.js — оценка e1RM и двухосевая double progression с гейтом по RIR.
// Чистые функции без побочных эффектов, чтобы их можно было покрыть тестами.

// Повторы «до отказа» = сделанные + запас (RIR). Нужны для оценки 1ПМ.
export function repsToFailure(reps, rir) {
  const extra = Number.isFinite(rir) ? Math.max(0, rir) : 0;
  return reps + extra;
}

export function epley(weight, reps) {
  return weight * (1 + reps / 30);
}

// Brzycki разлетается у 37 повторов, поэтому ограничиваем применение малыми повторами.
export function brzycki(weight, reps) {
  if (reps >= 37) return null;
  return (weight * 36) / (37 - reps);
}

// Оценка 1ПМ (e1RM). Epley на всём гипертрофийном диапазоне: монотонно и без
// скачка на стыке формул (Brzycki завышает на высоких повторах, потому не мешаем).
export function e1rm(weight, reps, rir) {
  if (!weight || !reps) return null;
  const r = repsToFailure(reps, rir);
  if (r <= 1) return round1(weight);
  return round1(epley(weight, r));
}

export function round1(x) {
  return Math.round(x * 10) / 10;
}

// Округление к шагу оборудования. dir: 'nearest' | 'up' | 'down'.
export function roundToIncrement(x, inc, dir = 'nearest') {
  if (!inc || inc <= 0) return round1(x);
  const q = x / inc;
  const n = dir === 'up' ? Math.ceil(q - 1e-9)
          : dir === 'down' ? Math.floor(q + 1e-9)
          : Math.round(q);
  return round1(n * inc);
}

// Аккуратный вывод веса: 60, 62.5, без хвостовых нулей.
export function fmtWeight(x) {
  if (x == null) return '';
  return (Math.round(x * 100) / 100).toString();
}

// Подсказка на следующую тренировку по последнему рабочему подходу упражнения.
// last:   { weight, reps, rir }   (rir может быть null)
// target: { repMin, repMax, targetRir, inc }
// -> { action, weight, repMin, repMax, targetRep, note }
export function suggestNext(last, target) {
  const repMin = target.repMin;
  const repMax = target.repMax;
  const targetRir = Number.isFinite(target.targetRir) ? target.targetRir : 2;
  const inc = target.inc || 2.5;

  // Нет истории (нет последнего рабочего подхода с повторами) — калибровка.
  if (!last || !last.reps) {
    return {
      action: 'calibrate',
      weight: null, repMin, repMax,
      note: `Первый раз: подбери вес на ~${Math.round((repMin + repMax) / 2)} повторов, оставив 3-4 в запасе.`,
    };
  }

  const rirKnown = last.rir != null;
  const effRir = rirKnown ? last.rir : targetRir;
  const bodyweight = last.weight === 0 || last.weight == null;

  // Упражнения со своим весом: прогрессируем повторами, вес не трогаем.
  if (bodyweight) {
    if (last.reps >= repMax && (!rirKnown || last.rir <= targetRir)) {
      return { action: 'increase', weight: 0, repMin, repMax, targetRep: last.reps + 1,
        note: `Свой вес: добавь повтор, цель ${last.reps + 1}.` };
    }
    const tr = Math.min(repMax, last.reps + 1);
    return { action: 'hold', weight: 0, repMin, repMax, targetRep: tr, note: `Свой вес, цель ${tr} повторов.` };
  }

  // Верх диапазона, но RIR не отмечен: не гадаем про близость к отказу, держим и просим RIR.
  if (last.reps >= repMax && !rirKnown) {
    return { action: 'hold', weight: last.weight, repMin, repMax, targetRep: repMax,
      note: `Тот же вес ${fmtWeight(last.weight)}. Отметь RIR, чтобы понять, добавлять ли вес.` };
  }

  // 1) Добавить вес: добил верх диапазона и запас не больше целевого.
  if (last.reps >= repMax && effRir <= targetRir) {
    let newW = roundToIncrement(last.weight + inc, inc, 'nearest');
    if (newW <= last.weight) newW = roundToIncrement(last.weight + inc, inc, 'up');
    const over = (last.reps - repMax) + (targetRir - effRir); // насколько перевыполнил
    if (over >= 2) {
      const raw = last.weight * (1 + 0.04 * over); // ~4% веса на повтор перевыполнения
      const scaled = roundToIncrement(raw, inc, 'up');
      if (scaled > newW) newW = scaled;
    }
    return {
      action: 'increase',
      weight: newW, repMin, repMax, targetRep: repMin,
      note: `Добавь вес до ${fmtWeight(newW)}, начни с ${repMin} повторов.`,
    };
  }

  // 2) Откат: не добрал низ диапазона. Скидка ограничена и не опускает вес ниже шага.
  if (last.reps < repMin) {
    const deltaReps = Math.min(repMin - last.reps, 5); // не больше ~20% скидки
    const newW = Math.max(inc, roundToIncrement(last.weight * (1 - 0.04 * deltaReps), inc, 'down'));
    return {
      action: 'deload',
      weight: newW, repMin, repMax, targetRep: repMin,
      note: `Снизь вес до ${fmtWeight(newW)} и снова набирай повторы.`,
    };
  }

  // 3) Держим вес, добиваем повтор (или подходим ближе к отказу, если запас велик).
  const targetRep = Math.min(repMax, last.reps + 1);
  const note = (last.reps >= repMax)
    ? `Тот же вес ${fmtWeight(last.weight)}: доведи до RIR ${targetRir} (сейчас был больше запас).`
    : `Тот же вес ${fmtWeight(last.weight)}, цель ${targetRep} повторов.`;
  return { action: 'hold', weight: last.weight, repMin, repMax, targetRep, note };
}

// Лучший рабочий подход по e1RM (а не по абсолютному весу: 100x5 сильнее 105x1).
export function bestSet(sets) {
  let best = null, bestE = -1;
  for (const s of sets || []) {
    if (!s.done) continue;
    if (s.type && s.type !== 'normal' && s.type !== 'failure') continue;
    const e = e1rm(s.weight, s.reps, s.rir);
    if (e != null && e > bestE) { bestE = e; best = s; }
  }
  return best;
}

export function sessionE1rm(sets) {
  const b = bestSet(sets);
  return b ? e1rm(b.weight, b.reps, b.rir) : null;
}

// Тоннаж рабочих подходов (вторичная метрика).
export function tonnage(sets) {
  let t = 0;
  for (const s of sets || []) {
    if (!s.done) continue;
    if (s.type && s.type !== 'normal' && s.type !== 'failure') continue;
    t += (s.weight || 0) * (s.reps || 0);
  }
  return Math.round(t);
}

// Рабочий подход = засчитанный, доведён достаточно близко к отказу (rir<=порог).
export function isHardSet(s, rirThreshold = 3) {
  if (!s.done) return false;
  if (s.type && s.type !== 'normal' && s.type !== 'failure') return false;
  if (s.rir == null) return true; // не отметил запас — считаем рабочим
  return s.rir <= rirThreshold;
}

// Линейный тренд (МНК) по точкам [{t, y}], t в мс. Возвращает наклон в единицах/день.
export function linregSlopePerDay(points) {
  const pts = (points || []).filter(p => p.y != null);
  const n = pts.length;
  if (n < 2) return 0;
  const t0 = pts[0].t;
  const xs = pts.map(p => (p.t - t0) / 86400000); // дни
  const ys = pts.map(p => p.y);
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0, den = 0;
  for (let i = 0; i < n; i++) { num += (xs[i] - mx) * (ys[i] - my); den += (xs[i] - mx) ** 2; }
  return den === 0 ? 0 : num / den;
}
