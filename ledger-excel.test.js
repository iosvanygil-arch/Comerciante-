import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareLedgerRows, buildLedgerWorkbook } from './ledger-excel.js';

test('prepara saldos acumulados independientes por cuenta', () => {
  const book = { journal: [
    { date: '2026-01-01', doc: 'A-1', lines: [{ account: 'Caja', debit: 10000, credit: 0 }, { account: 'Capital', debit: 0, credit: 10000 }] },
    { date: '2026-01-02', doc: 'A-2', lines: [{ account: 'Caja', debit: 0, credit: 2500 }, { account: 'Ventas', debit: 0, credit: 2500 }] }
  ] };
  const rows = prepareLedgerRows(book);
  assert.equal(rows.find(x => x.account === 'Caja' && x.document === 'A-2').balance, 75);
  assert.equal(rows.find(x => x.account === 'Capital').balance, -100);
  assert.equal(rows.find(x => x.account === 'Ventas').balance, -25);
});

test('filtra por cuenta y texto de comprobante', () => {
  const book = { journal: [
    { date: '2026-01-01', doc: 'VENTA-1', lines: [{ account: 'Caja', debit: 500, credit: 0 }] },
    { date: '2026-01-02', doc: 'GASTO-1', lines: [{ account: 'Caja', debit: 0, credit: 100 }] }
  ] };
  const filtered = prepareLedgerRows(book, { account: 'Caja', query: 'gasto' });\n  assert.equal(filtered.length, 1);\n  assert.equal(filtered[0].balance, 4);
});

test('crea libro Excel con hoja mayor y resumen', () => {
  const workbook = buildLedgerWorkbook({ journal: [] });
  assert.ok(workbook.getWorksheet('Libro Mayor'));
  assert.ok(workbook.getWorksheet('Resumen por cuenta'));
});
