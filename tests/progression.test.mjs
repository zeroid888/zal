// Тесты движка прогрессии. Запуск: node tests/progression.test.mjs
import { suggestNext, e1rm, roundToIncrement, bestSet, repsToFailure } from '../js/progression.js';

let pass = 0, fail = 0;
function eq(name, got, exp) {
  const ok = JSON.stringify(got) === JSON.stringify(exp);
  if (ok) { pass++; console.log('  ok  ', name); }
  else { fail++; console.log('  FAIL', name, '\n       got', JSON.stringify(got), '\n       exp', JSON.stringify(exp)); }
}
function approx(name, got, exp, tol = 0.05) {
  const ok = got != null && Math.abs(got - exp) <= tol;
  if (ok) { pass++; console.log('  ok  ', name); }
  else { fail++; console.log('  FAIL', name, 'got', got, 'exp', exp); }
}

const T = { repMin: 10, repMax: 12, targetRir: 2, inc: 2.5 };

console.log('roundToIncrement');
eq('up 54->55', roundToIncrement(54, 2.5, 'up'), 55);
eq('down 55.2->55', roundToIncrement(55.2, 2.5, 'down'), 55);
eq('nearest 62.5', roundToIncrement(62.5, 2.5, 'nearest'), 62.5);

console.log('e1rm (Epley на всём диапазоне)');
eq('1 rep = weight', e1rm(100, 1, 0), 100);
approx('5 reps Epley', e1rm(100, 5, 0), 116.7);
approx('10 reps Epley', e1rm(100, 10, 0), 133.3);
approx('rir adds reps', e1rm(100, 8, 2), 133.3); // 8+2=10 -> Epley
eq('repsToFailure', repsToFailure(8, 2), 10);

console.log('suggestNext: increase (верх диапазона, RIR<=target)');
{
  const r = suggestNext({ weight: 60, reps: 12, rir: 2 }, T);
  eq('action', r.action, 'increase');
  eq('weight 62.5', r.weight, 62.5);
  eq('targetRep -> repMin', r.targetRep, 10);
}

console.log('suggestNext: increase с большим перевыполнением и низким RIR');
{
  const r = suggestNext({ weight: 50, reps: 15, rir: 1 }, T); // over=(15-12)+(2-1)=4 -> +16%
  eq('action', r.action, 'increase');
  eq('weight scaled to 60', r.weight, 60);
}

console.log('suggestNext: hold (середина диапазона -> +1 повтор)');
{
  const r = suggestNext({ weight: 60, reps: 11, rir: 2 }, T);
  eq('action', r.action, 'hold');
  eq('weight same', r.weight, 60);
  eq('targetRep +1', r.targetRep, 12);
}

console.log('suggestNext: верх диапазона, но запас велик -> держим, доводим до RIR');
{
  const r = suggestNext({ weight: 60, reps: 12, rir: 4 }, T); // effRir 4 > target 2 -> не добавляем
  eq('action', r.action, 'hold');
  eq('weight same', r.weight, 60);
}

console.log('suggestNext: deload (не добрал низ)');
{
  const r = suggestNext({ weight: 60, reps: 8, rir: 0 }, T); // delta=2 -> 60*0.92=55.2 -> вниз к 55
  eq('action', r.action, 'deload');
  eq('weight 55', r.weight, 55);
}

console.log('suggestNext: первый раз (нет истории)');
{
  const r = suggestNext(null, T);
  eq('action calibrate', r.action, 'calibrate');
  eq('weight null', r.weight, null);
}

console.log('suggestNext: свой вес (weight 0) прогрессирует повторами, не застревает');
{
  const TB = { repMin: 12, repMax: 15, targetRir: 2, inc: 2.5 };
  const up = suggestNext({ weight: 0, reps: 15, rir: 2 }, TB);
  eq('bw increase action', up.action, 'increase');
  eq('bw weight stays 0', up.weight, 0);
  eq('bw +1 rep', up.targetRep, 16);
  const hold = suggestNext({ weight: 0, reps: 13, rir: 2 }, TB);
  eq('bw hold action', hold.action, 'hold');
  eq('bw hold +1 rep', hold.targetRep, 14);
}

console.log('suggestNext: верх диапазона без отметки RIR -> держим, просим RIR');
{
  const r = suggestNext({ weight: 60, reps: 12, rir: null }, T);
  eq('action hold', r.action, 'hold');
  eq('weight same', r.weight, 60);
}

console.log('suggestNext: deload не опускает вес ниже шага');
{
  const TB = { repMin: 12, repMax: 15, targetRir: 2, inc: 2.5 };
  const r = suggestNext({ weight: 2.5, reps: 5, rir: 0 }, TB); // большой недобор
  eq('action deload', r.action, 'deload');
  eq('weight >= inc', r.weight, 2.5);
}

console.log('bestSet: по e1RM, а не по абсолютному весу');
{
  const sets = [
    { weight: 105, reps: 1, rir: 0, type: 'normal', done: true },
    { weight: 100, reps: 5, rir: 0, type: 'normal', done: true },
  ];
  const b = bestSet(sets);
  eq('best = 100x5', [b.weight, b.reps], [100, 5]); // e1RM 112.5 > 105
}

console.log('\nИтог:', pass, 'ok,', fail, 'fail');
process.exit(fail ? 1 : 0);
