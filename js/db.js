// db.js — минимальная промис-обёртка над IndexedDB (без внешних зависимостей).
// Журнал тренировок хранится здесь (не в localStorage: тот синхронный и мал).

const DB_NAME = 'zal';
const DB_VERSION = 1;
let _dbPromise = null;

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const d = req.result;
      if (!d.objectStoreNames.contains('kv')) {
        d.createObjectStore('kv', { keyPath: 'k' });
      }
      if (!d.objectStoreNames.contains('sessions')) {
        const s = d.createObjectStore('sessions', { keyPath: 'id' });
        s.createIndex('by_date', 'date');
      }
    };
    req.onblocked = () => {}; // другая вкладка держит старую версию: дождёмся её закрытия
    req.onsuccess = () => {
      const d = req.result;
      // если соединение закрылось (iOS-вытеснение, versionchange) — сбросим кэш, чтобы переоткрыть
      d.onversionchange = () => { try { d.close(); } catch {} _dbPromise = null; };
      d.onclose = () => { _dbPromise = null; };
      resolve(d);
    };
    req.onerror = () => { _dbPromise = null; reject(req.error); };
  });
}

export function db() {
  if (!_dbPromise) _dbPromise = openDB();
  return _dbPromise;
}

function reqP(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

// --- key/value (настройки, состояние, переопределения программы) ---
export async function kvGet(k) {
  const d = await db();
  const rec = await reqP(d.transaction('kv').objectStore('kv').get(k));
  return rec ? rec.v : undefined;
}

export async function kvSet(k, v) {
  const d = await db();
  const tx = d.transaction('kv', 'readwrite');
  tx.objectStore('kv').put({ k, v });
  return txDone(tx);
}

// --- сессии ---
export async function sessionPut(s) {
  const d = await db();
  const tx = d.transaction('sessions', 'readwrite');
  tx.objectStore('sessions').put(s);
  return txDone(tx);
}

export async function sessionGet(id) {
  const d = await db();
  return reqP(d.transaction('sessions').objectStore('sessions').get(id));
}

export async function sessionDelete(id) {
  const d = await db();
  const tx = d.transaction('sessions', 'readwrite');
  tx.objectStore('sessions').delete(id);
  return txDone(tx);
}

export async function sessionsAll() {
  const d = await db();
  const all = await reqP(d.transaction('sessions').objectStore('sessions').getAll());
  return all || [];
}

export async function sessionsClear() {
  const d = await db();
  const tx = d.transaction('sessions', 'readwrite');
  tx.objectStore('sessions').clear();
  return txDone(tx);
}
