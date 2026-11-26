/* LeadMitra CRM - IndexedDB wrapper */
(function (root) {
  'use strict';
  const DB_NAME = 'leadmitra-crm';
  const VERSION = 1;
  const STORES = ['leads', 'activities', 'tasks', 'policies', 'templates', 'kv'];
  let dbp = null;

  function open(idb) {
    idb = idb || root.indexedDB;
    if (dbp) return dbp;
    dbp = new Promise((resolve, reject) => {
      const req = idb.open(DB_NAME, VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        STORES.forEach(s => {
          if (!db.objectStoreNames.contains(s)) {
            const os = db.createObjectStore(s, { keyPath: s === 'kv' ? 'key' : 'id' });
            if (['activities', 'tasks', 'policies'].includes(s)) os.createIndex('leadId', 'leadId', { unique: false });
          }
        });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbp;
  }
  function tx(store, mode, fn) {
    return open().then(db => new Promise((resolve, reject) => {
      const t = db.transaction(store, mode); const os = t.objectStore(store); let result;
      const r = fn(os); if (r && 'onsuccess' in r) r.onsuccess = () => { result = r.result; };
      t.oncomplete = () => resolve(result); t.onerror = () => reject(t.error); t.onabort = () => reject(t.error);
    }));
  }
  const DB = {
    STORES, open,
    all: s => tx(s, 'readonly', os => os.getAll()).then(r => r || []),
    get: (s, k) => tx(s, 'readonly', os => os.get(k)),
    put: (s, v) => tx(s, 'readwrite', os => os.put(v)).then(() => v),
    del: (s, k) => tx(s, 'readwrite', os => os.delete(k)),
    clear: s => tx(s, 'readwrite', os => os.clear()),
    bulkPut: (s, arr) => tx(s, 'readwrite', os => { arr.forEach(v => os.put(v)); }),
    bulkDel: (s, keys) => tx(s, 'readwrite', os => { keys.forEach(k => os.delete(k)); }),
    async dump() { const out = {}; for (const s of STORES) out[s] = await DB.all(s); return out; },
    async restore(data) { for (const s of STORES) { await DB.clear(s); if (Array.isArray(data[s])) await DB.bulkPut(s, data[s]); } }
  };
  root.DB = DB;
  if (typeof module === 'object' && module.exports) module.exports = DB;
})(typeof self !== 'undefined' ? self : this);
