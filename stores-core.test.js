import test from 'node:test';
import assert from 'node:assert/strict';
import { addStore, initializeStoreRegistry, normalizeStoreRegistry, scopedStoreKey } from './stores-core.js';

function memoryStorage(seed = {}) {
  const data = new Map(Object.entries(seed));
  return { getItem: k => data.has(k) ? data.get(k) : null, setItem: (k,v) => data.set(k,String(v)), data };
}

test('migrates legacy single-store records into the main store without moving shared users', () => {
  const storage = memoryStorage({ 'comerciante-book': '{"sales":[]}', 'comerciante-users-v1': '[{"id":"admin"}]' });
  const state = initializeStoreRegistry(storage);
  assert.equal(state.activeId, 'store-1');
  assert.equal(storage.getItem(scopedStoreKey('store-1','comerciante-book')), '{"sales":[]}');
  assert.equal(storage.getItem('comerciante-users-v1'), '[{"id":"admin"}]');
});

test('allows at most three uniquely named stores', () => {
  let registry = normalizeStoreRegistry(null);
  registry = addStore(registry, 'Sucursal 2', 'store-2');
  registry = addStore(registry, 'Sucursal 3', 'store-3');
  assert.throws(() => addStore(registry, 'Sucursal 4'), /hasta 3 tiendas/);
  assert.throws(() => addStore(registry, 'sucursal 2'), /Ya existe/);
});

test('rejects duplicate store identifiers in saved registry', () => {
  assert.throws(() => normalizeStoreRegistry({ stores: [{id:'x',name:'A'},{id:'x',name:'B'}] }), /duplicados/);
});
