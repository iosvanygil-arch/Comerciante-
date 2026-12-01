import ExcelJS from 'exceljs';

export function prepareLedgerRows(book, { account = '', query = '' } = {}) {
  const needle = String(query || '').trim().toLocaleLowerCase('es');
  const rows = [];
  for (const journal of book?.journal || []) {
    for (const line of journal.lines || []) {
      if (account && line.account !== account) continue;
      const haystack = String([journal.date, journal.doc, line.account, line.description || line.memo || ''].join(' ')).toLocaleLowerCase('es');
      if (needle && !haystack.includes(needle)) continue;
      rows.push({
        date: String(journal.date || ''),
        document: String(journal.doc || ''),
        account: String(line.account || ''),
        description: String(line.description || line.memo || ''),
        debit: Number(line.debit || 0) / 100,
        credit: Number(line.credit || 0) / 100
      });
    }
  }
  rows.sort((a, b) => a.date.localeCompare(b.date) || a.document.localeCompare(b.document) || a.account.localeCompare(b.account, 'es'));
  const balances = new Map();
  return rows.map(row => {
    const balance = (balances.get(row.account) || 0) + Math.round(row.debit * 100) - Math.round(row.credit * 100);
    balances.set(row.account, balance);
    return { ...row, balance: balance / 100, nature: balance > 0 ? 'Deudor' : balance < 0 ? 'Acreedor' : 'Saldado' };
  });
}

export function buildLedgerWorkbook(book, options = {}) {
  const rows = prepareLedgerRows(book, options);
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'COMERCIANTE';
  workbook.subject = 'Libro Mayor contable';
  workbook.title = 'Libro Mayor COMERCIANTE';
  workbook.created = new Date();
  const sheet = workbook.addWorksheet('Libro Mayor', { views: [{ state: 'frozen', ySplit: 1 }] });
  sheet.columns = [
    { header: 'Fecha', key: 'date', width: 14 },
    { header: 'Comprobante', key: 'document', width: 22 },
    { header: 'Cuenta', key: 'account', width: 28 },
    { header: 'Descripción', key: 'description', width: 34 },
    { header: 'Debe (CUP)', key: 'debit', width: 17 },
    { header: 'Haber (CUP)', key: 'credit', width: 17 },
    { header: 'Saldo (CUP)', key: 'balance', width: 17 },
    { header: 'Naturaleza', key: 'nature', width: 15 }
  ];
  for (const row of rows) sheet.addRow(row);
  sheet.autoFilter = { from: 'A1', to: 'H' + Math.max(1, rows.length + 1) };
  sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF245B8F' } };
  sheet.getRow(1).alignment = { vertical: 'middle', horizontal: 'center' };
  sheet.getRow(1).height = 24;
  for (const col of ['E', 'F', 'G']) sheet.getColumn(col).numFmt = '#,##0.00;[Red]-#,##0.00';
  sheet.getColumn('A').alignment = { vertical: 'top' };
  sheet.getColumn('B').alignment = { vertical: 'top' };
  sheet.getColumn('C').alignment = { vertical: 'top' };
  sheet.getColumn('D').alignment = { vertical: 'top', wrapText: true };

  const summary = workbook.addWorksheet('Resumen por cuenta', { views: [{ state: 'frozen', ySplit: 1 }] });
  summary.columns = [
    { header: 'Cuenta', key: 'account', width: 32 },
    { header: 'Total Debe (CUP)', key: 'debit', width: 20 },
    { header: 'Total Haber (CUP)', key: 'credit', width: 20 },
    { header: 'Saldo (CUP)', key: 'balance', width: 20 },
    { header: 'Naturaleza', key: 'nature', width: 16 }
  ];
  const groups = new Map();
  for (const row of rows) {
    const item = groups.get(row.account) || { account: row.account, debit: 0, credit: 0, balance: 0 };
    item.debit += row.debit;
    item.credit += row.credit;
    item.balance = row.balance;
    groups.set(row.account, item);
  }
  for (const item of [...groups.values()].sort((a, b) => a.account.localeCompare(b.account, 'es'))) {
    summary.addRow({ ...item, nature: item.balance > 0 ? 'Deudor' : item.balance < 0 ? 'Acreedor' : 'Saldado' });
  }
  const total = rows.reduce((acc, row) => ({ debit: acc.debit + row.debit, credit: acc.credit + row.credit }), { debit: 0, credit: 0 });
  summary.addRow({ account: 'TOTALES', debit: total.debit, credit: total.credit, balance: null, nature: '' });
  for (const ws of [summary]) {
    ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF245B8F' } };
    for (const col of ['B', 'C', 'D']) ws.getColumn(col).numFmt = '#,##0.00;[Red]-#,##0.00';
  }
  summary.getRow(summary.rowCount).font = { bold: true };
  return workbook;
}

export async function downloadLedgerExcel(book, options = {}) {
  const workbook = buildLedgerWorkbook(book, options);
  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'COMERCIANTE-Libro-Mayor-' + new Date().toISOString().slice(0, 10) + '.xlsx';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return rowsCount(workbook);
}

function rowsCount(workbook) {
  return workbook.getWorksheet('Libro Mayor').rowCount - 1;
}
