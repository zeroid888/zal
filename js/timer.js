// timer.js — таймер отдыха: обратный отсчёт, звук, вибрация, Screen Wake Lock.
// Всё с фичадетектом и тихой деградацией на iOS.

let audioCtx = null;
function ensureAudio() {
  if (audioCtx) return audioCtx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  audioCtx = new AC();
  return audioCtx;
}

// Резюмировать аудиоконтекст нужно внутри пользовательского жеста (тап по кнопке).
export function primeAudio() {
  const ac = ensureAudio();
  if (ac && ac.state === 'suspended') ac.resume().catch(() => {});
}

function beep() {
  const ac = ensureAudio();
  if (!ac) return;
  if (ac.state === 'suspended') ac.resume().catch(() => {});
  const now = ac.currentTime;
  [0, 0.18].forEach((off) => {
    const o = ac.createOscillator();
    const g = ac.createGain();
    o.type = 'sine';
    o.frequency.value = 880;
    g.gain.setValueAtTime(0.0001, now + off);
    g.gain.exponentialRampToValueAtTime(0.25, now + off + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, now + off + 0.14);
    o.connect(g).connect(ac.destination);
    o.start(now + off);
    o.stop(now + off + 0.16);
  });
}

export function createRestTimer(displayEl, opts = {}) {
  let remaining = 0;
  let total = 0;
  let handle = null;
  let wakeLock = null;
  let onTick = opts.onTick || (() => {});
  let onDone = opts.onDone || (() => {});
  let settings = opts.settings || { sound: true, vibrate: true };

  async function requestWake() {
    try {
      if ('wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen');
    } catch { wakeLock = null; }
  }
  function releaseWake() {
    try { wakeLock && wakeLock.release(); } catch {}
    wakeLock = null;
  }
  // перезапрос wake lock при возврате на вкладку
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && handle) requestWake();
  });

  function render() {
    if (!displayEl) return;
    const mm = Math.floor(Math.max(0, remaining) / 60);
    const ss = Math.max(0, remaining) % 60;
    displayEl.textContent = `${mm}:${ss.toString().padStart(2, '0')}`;
    onTick(remaining, total);
  }

  function tick() {
    remaining -= 1;
    render();
    if (remaining <= 0) finish();
  }

  function finish() {
    stop(false);
    if (settings.sound) beep();
    if (settings.vibrate && 'vibrate' in navigator) navigator.vibrate([120, 60, 120]);
    onDone();
  }

  function start(seconds) {
    primeAudio();
    total = seconds; remaining = seconds;
    if (handle) clearInterval(handle);
    handle = setInterval(tick, 1000);
    render();
    requestWake();
  }

  function add(seconds) {
    if (!handle && remaining <= 0) { start(Math.max(1, seconds)); return; }
    remaining = Math.max(1, remaining + seconds);
    if (remaining > total) total = remaining;
    render();
  }

  function stop(clearDisplay = true) {
    if (handle) clearInterval(handle);
    handle = null;
    releaseWake();
    if (clearDisplay) { remaining = 0; total = 0; render(); }
  }

  function isRunning() { return !!handle; }
  function setSettings(s) { settings = { ...settings, ...s }; }

  render();
  return { start, add, stop, isRunning, setSettings, get remaining() { return remaining; } };
}
