export const STORE_REGISTRY_KEY = 'comerciante-stores-v1';
export const ACTIVE_STORE_KEY = 'comerciante-active-store-v1';
export const MAX_STORES = 3;
const LEGACY_KEYS = ['comerciante-book','comerciante-sellers-v1','comerciante-cost-sheets-v1','comerciante-tax-profile-v1'];

export function normalizeStoreRegistry(value) {
  if (!value || !Array.isArray(value.stores)) return { version: 1, stores: [{ id: 'store-1', name: 'Tienda principal', createdAt: new Date(0).toISOString() }] };
  const stores = value.stores.slice(0, MAX_STORES).filter(s => s && typeof s.id === 'string' && s.id && typeof s.name === 'string' && s.name.trim());
  if (!stores.length) stores.push({ id: 'store-1', name: 'Tienda principal', createdAt: new Date(0).toISOString() });
  const ids = new Set();
  for (const store of stores) {
    if (ids.has(store.id)) throw new Error('Hay identificadores de tienda duplicados.');
    ids.add(store.id);
    store.name = store.name.trim();
  }
  return { version: 1, stores };
}

export function scopedStoreKey(storeId, key) {
  if (!storeId || !key) throw new Error('Falta identificar la tienda o el dato.');
  return 'comerciante:store:' + storeId + ':' + key;
}

export function initializeStoreRegistry(storage) {
  let registry;
  try { registry = normalizeStoreRegistry(JSON.parse(storage.getItem(STORE_REGISTRY_KEY) || 'null')); }
  catch { registry = normalizeStoreRegistry(null); }
  storage.setItem(STORE_REGISTRY_KEY, JSON.stringify(registry));
  let activeId = storage.getItem(ACTIVE_STORE_KEY);
  if (!registry.stores.some(s => s.id === activeId)) activeId = registry.stores[0].id;
  // Migrate the existing single-store data once, without touching shared user credentials.
  if (activeId === 'store-1') {
    for (const key of LEGACY_KEYS) {
      const scoped = scopedStoreKey(activeId, key);
      if (storage.getItem(scoped) === null && storage.getItem(key) !== null) {
        storage.setItem(scoped, storage.getItem(key));
      }
    }
  }
  storage.setItem(ACTIVE_STORE_KEY, activeId);
  return { registry, activeId };
}

export function addStore(registry, name, id = 'store-' + Date.now()) {
  const clean = String(name || '').trim();
  if (!clean) throw new Error('Escribe el nombre de la tienda.');
  if (registry.stores.length >= MAX_STORES) throw new Error('COMERCIANTE permite administrar hasta 3 tiendas.');
  if (registry.stores.some(s => s.name.toLocaleLowerCase() === clean.toLocaleLowerCase())) throw new Error('Ya existe una tienda con ese nombre.');
  return { version: 1, stores: [...registry.stores, { id, name: clean, createdAt: new Date().toISOString() }] };
}
