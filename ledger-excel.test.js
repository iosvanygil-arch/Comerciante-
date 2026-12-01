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
  const filtered = prepareLedgerRows(book, { account: 'Caja', query: 'gasto' });
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].balance, 4);
});

test('crea libro Excel con hoja mayor y resumen', () => {
  const workbook = buildLedgerWorkbook({ journal: [] });
  assert.ok(workbook.getWorksheet('Libro Mayor'));
  assert.ok(workbook.getWorksheet('Resumen por cuenta'));
});


test('incluye balance de comprobación completo aunque el mayor esté filtrado', () => {
  const book = { journal: [
    { date: '2026-01-01', doc: 'APERTURA', lines: [
      { account: 'Caja', debit: 10000, credit: 0 },
      { account: 'Capital', debit: 0, credit: 10000 }
    ] },
    { date: '2026-01-02', doc: 'VENTA-1', lines: [
      { account: 'Caja', debit: 2500, credit: 0 },
      { account: 'Ventas', debit: 0, credit: 2500 }
    ] },
    { date: '2026-01-03', doc: 'GASTO-1', lines: [
      { account: 'Gasto: Luz', debit: 500, credit: 0 },
      { account: 'Caja', debit: 0, credit: 500 }
    ] }
  ] };
  const workbook = buildLedgerWorkbook(book, { account: 'Ventas' });
  const trial = workbook.getWorksheet('Balance de comprobación');
  assert.ok(trial);
  assert.equal(trial.rowCount, 6);
  const totals = trial.getRow(trial.rowCount);
  assert.equal(totals.getCell(2).value, 130);
  assert.equal(totals.getCell(3).value, 130);
  assert.equal(totals.getCell(4).value, 125);
  assert.equal(totals.getCell(5).value, 125);
});
