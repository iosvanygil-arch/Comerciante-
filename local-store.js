const DB_NAME = 'comerciante-local';
const DB_VERSION = 1;
// Cada tienda usa su propia base IndexedDB para aislar inventarios.
const STORE = 'products';

function readLegacyProducts() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    let newlyCreated = false;
    request.onupgradeneeded = () => { newlyCreated = true; };
    request.onsuccess = () => {
      const db = request.result;
      if (newlyCreated || !db.objectStoreNames.contains(STORE)) {
        db.close();
        if (newlyCreated) {
          const remove = indexedDB.deleteDatabase(DB_NAME);
          remove.onsuccess = remove.onerror = remove.onblocked = () => resolve([]);
        } else resolve([]);
        return;
      }
      const tx = db.transaction(STORE, 'readonly');
      const get = tx.objectStore(STORE).getAll();
      get.onsuccess = () => { const rows = get.result || []; db.close(); resolve(rows); };
      get.onerror = () => { db.close(); reject(get.error || new Error('No se pudo leer el catálogo anterior')); };
    };
    request.onerror = () => reject(request.error || new Error('No se pudo abrir el catálogo anterior'));
  });
}

function openDb() {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) return reject(new Error('IndexedDB no está disponible en este navegador'));
    const storeId = globalThis.__COMERCIANTE_STORE_ID__ || 'store-1';
    const request = indexedDB.open(DB_NAME + '-' + storeId, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
    };
    request.onsuccess = async () => {
      const db = request.result;
      try {
        if (storeId === 'store-1') {
          const countTx = db.transaction(STORE, 'readonly');
          const countReq = countTx.objectStore(STORE).count();
          const count = await new Promise((res, rej) => {
            countReq.onsuccess = () => res(countReq.result);
            countReq.onerror = () => rej(countReq.error);
          });
          if (count === 0) {
            const legacy = await readLegacyProducts();
            if (legacy.length) {
              await new Promise((res, rej) => {
                const tx = db.transaction(STORE, 'readwrite');
                for (const product of legacy) tx.objectStore(STORE).put(product);
                tx.oncomplete = res;
                tx.onerror = () => rej(tx.error || new Error('No se pudo migrar el catálogo anterior'));
                tx.onabort = () => rej(tx.error || new Error('Migración del catálogo cancelada'));
              });
            }
          }
        }
        resolve(db);
      } catch (error) { db.close(); reject(error); }
    };
    request.onerror = () => reject(request.error || new Error('No se pudo abrir la base local'));
  });
}

export async function saveProductLocal(product) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(product);
    tx.oncomplete = () => { db.close(); resolve(product); };
    tx.onerror = () => { db.close(); reject(tx.error || new Error('No se pudo guardar el artículo')); };
    tx.onabort = () => { db.close(); reject(tx.error || new Error('Guardado cancelado')); };
  });
}

export async function listProductsLocal() {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const request = tx.objectStore(STORE).getAll();
    request.onsuccess = () => { const result = request.result; db.close(); resolve(result); };
    request.onerror = () => { db.close(); reject(request.error || new Error('No se pudo leer el catálogo')); };
  });
}

export async function deleteProductLocal(id) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(id);
    tx.oncomplete = () => { db.close(); resolve(true); };
    tx.onerror = () => { db.close(); reject(tx.error || new Error('No se pudo eliminar el artículo')); };
  });
}


// Reemplazo de catálogo en una sola transacción: si una escritura falla,
// IndexedDB revierte también el borrado inicial y conserva los datos previos.
export async function replaceProductsLocal(products) {
  if (!Array.isArray(products)) throw new Error('El catálogo de restauración no es válido');
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    store.clear();
    for (const product of products) store.put(product);
    tx.oncomplete = () => { db.close(); resolve(true); };
    tx.onerror = () => { db.close(); reject(tx.error || new Error('No se pudo restaurar el catálogo')); };
    tx.onabort = () => { db.close(); reject(tx.error || new Error('Restauración cancelada; se conservaron los datos anteriores')); };
  });
}
