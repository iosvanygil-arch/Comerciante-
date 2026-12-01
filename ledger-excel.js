import ExcelJS from 'exceljs';

export function prepareLedgerRows(book, { account = '', query = '' } = {}) {
  const needle = String(query || '').trim().toLocaleLowerCase('es');
  const allRows = [];
  for (const journal of book?.journal || []) {
    for (const line of journal.lines || []) {
      allRows.push({
        date: String(journal.date || ''),
        document: String(journal.doc || ''),
        account: String(line.account || ''),
        description: String(line.description || line.memo || ''),
        debit: Number(line.debit || 0) / 100,
        credit: Number(line.credit || 0) / 100
      });
    }
  }
  allRows.sort((a, b) => a.date.localeCompare(b.date) || a.document.localeCompare(b.document) || a.account.localeCompare(b.account, 'es'));
  const balances = new Map();
  const withBalances = allRows.map(row => {
    const balance = (balances.get(row.account) || 0) + Math.round(row.debit * 100) - Math.round(row.credit * 100);
    balances.set(row.account, balance);
    return { ...row, balance: balance / 100, nature: balance > 0 ? 'Deudor' : balance < 0 ? 'Acreedor' : 'Saldado' };
  });
  return withBalances.filter(row => {
    if (account && row.account !== account) return false;
    const haystack = String([row.date, row.document, row.account, row.description].join(' ')).toLocaleLowerCase('es');
    return !needle || haystack.includes(needle);
  });
}

export function buildLedgerWorkbook(book, options = {}) {
  const rows = prepareLedgerRows(book, options);
  const completeRows = prepareLedgerRows(book);
  const finalBalances = new Map();
  for (const row of completeRows) finalBalances.set(row.account, row.balance);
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
    const item = groups.get(row.account) || { account: row.account, debit: 0, credit: 0 };
    item.debit += row.debit;
    item.credit += row.credit;
    groups.set(row.account, item);
  }
  for (const item of [...groups.values()].sort((a, b) => a.account.localeCompare(b.account, 'es'))) {
    item.balance = finalBalances.get(item.account) || 0;
    summary.addRow({ ...item, nature: item.balance > 0 ? 'Deudor' : item.balance < 0 ? 'Acreedor' : 'Saldado' });
  }
  const total = rows.reduce((acc, row) => ({ debit: acc.debit + row.debit, credit: acc.credit + row.credit }), { debit: 0, credit: 0 });
  summary.addRow({ account: 'TOTALES', debit: total.debit, credit: total.credit, balance: null, nature: '' });
  summary.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  summary.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF245B8F' } };
  for (const col of ['B', 'C', 'D']) summary.getColumn(col).numFmt = '#,##0.00;[Red]-#,##0.00';
  summary.getRow(summary.rowCount).font = { bold: true };

  // Balance de comprobación completo: independiente de los filtros del mayor.
  const trial = workbook.addWorksheet('Balance de comprobación', { views: [{ state: 'frozen', ySplit: 1 }] });
  trial.columns = [
    { header: 'Cuenta', key: 'account', width: 34 },
    { header: 'Total Debe (CUP)', key: 'debit', width: 20 },
    { header: 'Total Haber (CUP)', key: 'credit', width: 20 },
    { header: 'Saldo Deudor (CUP)', key: 'debitBalance', width: 22 },
    { header: 'Saldo Acreedor (CUP)', key: 'creditBalance', width: 22 }
  ];
  const trialAccounts = new Map();
  for (const row of completeRows) {
    const item = trialAccounts.get(row.account) || { account: row.account, debit: 0, credit: 0 };
    item.debit += row.debit;
    item.credit += row.credit;
    trialAccounts.set(row.account, item);
  }
  let trialDebit = 0, trialCredit = 0, totalDebit = 0, totalCredit = 0;
  for (const item of [...trialAccounts.values()].sort((a, b) => a.account.localeCompare(b.account, 'es'))) {
    const balance = item.debit - item.credit;
    const debitBalance = Math.max(0, balance), creditBalance = Math.max(0, -balance);
    totalDebit += item.debit; totalCredit += item.credit;
    trialDebit += debitBalance; trialCredit += creditBalance;
    trial.addRow({ ...item, debitBalance, creditBalance });
  }
  trial.addRow({ account: 'TOTALES', debit: totalDebit, credit: totalCredit, debitBalance: trialDebit, creditBalance: trialCredit });
  trial.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  trial.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF245B8F' } };
  for (const col of ['B', 'C', 'D', 'E']) trial.getColumn(col).numFmt = '#,##0.00;[Red]-#,##0.00';
  trial.getRow(trial.rowCount).font = { bold: true };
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
