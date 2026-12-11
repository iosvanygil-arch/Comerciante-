import ExcelJS from 'exceljs';

const cup = value => Number(value || 0) / 100;
const inRange = (date, from, to) => (!from || date >= from) && (!to || date <= to);
const sorted = values => [...values].sort((a,b)=>String(a.date||'').localeCompare(String(b.date||'')));

export function buildBusinessReport(book, { from = '', to = '', seller = '' } = {}) {
  const products = book?.products || {};
  const invoices = book?.invoices || [];
  const sellerBySale = new Map();
  for (const invoice of invoices) for (const saleId of invoice.saleIds || []) sellerBySale.set(saleId, invoice.seller || '');
  const sales = sorted((book?.sales || []).filter(x => inRange(String(x.date || ''), from, to)).map(x => {
    const product = products[x.sku] || {};
    return {
      date: String(x.date || ''), document: String(x.invoiceId || x.id || ''),
      sku: String(x.sku || ''), product: String(product.name || x.sku || 'Artículo'),
      quantity: Number(x.qty || 0), total: cup(x.total), net: cup(x.net ?? x.total), tax: cup(x.tax || 0), cost: cup(x.cogs),
      profit: cup(x.profit ?? ((x.total || 0) - (x.cogs || 0))),
      seller: String(sellerBySale.get(x.id) || x.seller || 'Sin asignar'),
      method: String(x.method || '')
    };
  })).filter(x => !seller || x.seller === seller);

  const purchases = sorted((book?.purchases || []).filter(x => inRange(String(x.date || ''), from, to)).map(x => ({
    date:String(x.date || ''), document:String(x.id || ''), product:String(products[x.sku]?.name || x.sku || ''),
    sku:String(x.sku || ''), quantity:Number(x.qty || 0), total:cup(x.total), paid:cup(x.paid), payable:cup(x.payable)
  })));
  const expenses = sorted((book?.expenses || []).filter(x => inRange(String(x.date || ''), from, to)).map(x => ({
    date:String(x.date || ''), document:String(x.id || ''), description:String(x.description || ''),
    total:cup(x.value), paid:cup(x.paid), payable:cup(x.payable)
  })));
  const inventory = Object.values(products).map(p => ({
    sku:String(p.sku || ''), product:String(p.name || p.sku || ''), quantity:Number(p.qty || 0),
    unitCost:cup(p.unitCost), stockValue:cup(Math.round(Number(p.qty || 0) * Number(p.unitCost || 0))),
    salePrice:cup(p.salePrice), potentialSales:cup(Math.round(Number(p.qty || 0) * Number(p.salePrice || 0)))
  })).sort((a,b)=>a.product.localeCompare(b.product,'es'));
  const cash = sorted((book?.cashMoves || []).filter(x => inRange(String(x.date || ''), from, to)).map(x => ({
    date:String(x.date || ''), document:String(x.doc || ''), direction:String(x.direction || ''),
    account:String(x.account || ''), method:String(x.method || ''), amount:cup(x.value)
  })));
  const journal = [];
  for (const entry of book?.journal || []) {
    if (!inRange(String(entry.date || ''), from, to)) continue;
    for (const line of entry.lines || []) journal.push({
      date:String(entry.date || ''), document:String(entry.doc || ''), account:String(line.account || ''),
      debit:cup(line.debit), credit:cup(line.credit)
    });
  }
  const sum = (rows, key) => rows.reduce((n,x)=>n+Number(x[key] || 0),0);
  const dailyMap = new Map();
  for (const row of sales) {
    const item = dailyMap.get(row.date) || {date:row.date,sales:0,net:0,iva:0,cost:0,profit:0,units:0};
    item.sales += row.total; item.net += row.net; item.iva += row.tax; item.cost += row.cost; item.profit += row.profit; item.units += row.quantity;
    dailyMap.set(row.date,item);
  }
  for (const row of purchases) {
    const item = dailyMap.get(row.date) || {date:row.date,sales:0,cost:0,profit:0,units:0};
    item.purchases = (item.purchases || 0) + row.total; dailyMap.set(row.date,item);
  }
  for (const row of expenses) {
    const item = dailyMap.get(row.date) || {date:row.date,sales:0,cost:0,profit:0,units:0};
    item.expenses = (item.expenses || 0) + row.total; dailyMap.set(row.date,item);
  }
  const daily = [...dailyMap.values()].sort((a,b)=>a.date.localeCompare(b.date));
  const productMap = new Map();
  for (const row of sales) {
    const item = productMap.get(row.sku) || {sku:row.sku,product:row.product,units:0,sales:0,profit:0};
    item.units += row.quantity; item.sales += row.total; item.profit += row.profit; productMap.set(row.sku,item);
  }
  const topProducts = [...productMap.values()].sort((a,b)=>b.sales-a.sales);
  const sellerMap = new Map();
  for (const row of sales) {
    const item = sellerMap.get(row.seller) || {seller:row.seller,sales:0,units:0,profit:0};
    item.sales += row.total; item.units += row.quantity; item.profit += row.profit; sellerMap.set(row.seller,item);
  }
  const sellers = [...sellerMap.values()].sort((a,b)=>b.sales-a.sales);
  const cashIn = sum(cash.filter(x=>x.direction==='in'), 'amount');
  const cashOut = sum(cash.filter(x=>x.direction==='out'), 'amount');
  const salesTotal = sum(sales,'total'), netSalesTotal = sum(sales,'net'), ivaTotal = sum(sales,'tax'), costTotal = sum(sales,'cost'), profitTotal = sum(sales,'profit');
  const purchaseTotal = sum(purchases,'total'), expenseTotal = sum(expenses,'total');
  const fiscal = journal.filter(x=>/iva|tribut|onat|impuesto/i.test(x.account));
  return {
    filters:{from,to,seller}, sales, purchases, expenses, inventory, cash, journal, fiscal, daily, topProducts, sellers,
    summary:{
      sales:salesTotal, netSales:netSalesTotal, ivaCollected:ivaTotal, cost:costTotal, grossProfit:profitTotal, purchases:purchaseTotal, expenses:expenseTotal,
      operatingResult:profitTotal-expenseTotal, cashIn, cashOut, cashNet:cashIn-cashOut,
      stockUnits:sum(inventory,'quantity'), stockValue:sum(inventory,'stockValue'), inventoryPotential:sum(inventory,'potentialSales'),
      saleCount:sales.length, unitsSold:sum(sales,'quantity'), purchaseCount:purchases.length, expenseCount:expenses.length
    }
  };
}

function addTable(workbook, name, columns, rows) {
  const sheet = workbook.addWorksheet(name, {views:[{state:'frozen',ySplit:1}]});
  sheet.columns = columns;
  for (const row of rows) sheet.addRow(row);
  sheet.autoFilter = {from:'A1',to:sheet.getColumn(sheet.columnCount).letter + Math.max(1,rows.length+1)};
  sheet.getRow(1).font = {bold:true,color:{argb:'FFFFFFFF'}};
  sheet.getRow(1).fill = {type:'pattern',pattern:'solid',fgColor:{argb:'FF245B8F'}};
  sheet.getRow(1).alignment = {vertical:'middle',horizontal:'center',wrapText:true};
  sheet.getRow(1).height = 26;
  for (let i=2;i<=sheet.rowCount;i++) if(i%2===0) sheet.getRow(i).fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFF3F8FD'}};
  return sheet;
}

export function buildBusinessWorkbook(book, options = {}) {
  const report = buildBusinessReport(book, options);
  const wb = new ExcelJS.Workbook();
  wb.creator='COMERCIANTE'; wb.subject='Informes y estadísticas del negocio'; wb.title='Informes COMERCIANTE';
  const summary = wb.addWorksheet('Resumen');
  summary.columns=[{header:'Indicador',key:'name',width:34},{header:'Valor (CUP / unidades)',key:'value',width:24}];
  const labels=[
    ['Ventas (total cobrado)',report.summary.sales],['Ventas netas sin IVA',report.summary.netSales],['IVA repercutido',report.summary.ivaCollected],['Costo de ventas',report.summary.cost],['Utilidad bruta',report.summary.grossProfit],
    ['Gastos',report.summary.expenses],['Resultado operativo estimado',report.summary.operatingResult],
    ['Compras',report.summary.purchases],['Entradas de caja',report.summary.cashIn],['Salidas de caja',report.summary.cashOut],
    ['Flujo neto de caja',report.summary.cashNet],['Unidades en inventario',report.summary.stockUnits],
    ['Valor del inventario al costo',report.summary.stockValue],['Ventas potenciales del inventario',report.summary.inventoryPotential],
    ['Cantidad de ventas',report.summary.saleCount],['Unidades vendidas',report.summary.unitsSold]
  ];
  labels.forEach(([name,value])=>summary.addRow({name,value}));
  summary.getRow(1).font={bold:true,color:{argb:'FFFFFFFF'}};
  summary.getRow(1).fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF245B8F'}};
  for(let i=2;i<=summary.rowCount;i++) if(i<=10) summary.getCell(i,2).numFmt='#,##0.00;[Red]-#,##0.00';
  summary.addRow({name:'Desde',value:options.from||'Todas las fechas'});
  summary.addRow({name:'Hasta',value:options.to||'Todas las fechas'});
  summary.addRow({name:'Vendedor',value:options.seller||'Todos'});
  addTable(wb,'Ventas',[
    {header:'Fecha',key:'date',width:14},{header:'Documento',key:'document',width:22},{header:'SKU',key:'sku',width:18},
    {header:'Artículo',key:'product',width:30},{header:'Cantidad',key:'quantity',width:14},{header:'Venta total CUP',key:'total',width:18},{header:'Venta neta CUP',key:'net',width:18},{header:'IVA CUP',key:'tax',width:14},
    {header:'Costo CUP',key:'cost',width:17},{header:'Utilidad CUP',key:'profit',width:17},{header:'Vendedor',key:'seller',width:22},{header:'Cobro',key:'method',width:16}
  ],report.sales);
  addTable(wb,'Compras',[
    {header:'Fecha',key:'date',width:14},{header:'Documento',key:'document',width:22},{header:'SKU',key:'sku',width:18},
    {header:'Artículo',key:'product',width:30},{header:'Cantidad',key:'quantity',width:14},{header:'Total CUP',key:'total',width:17},
    {header:'Pagado CUP',key:'paid',width:17},{header:'Pendiente CUP',key:'payable',width:18}
  ],report.purchases);
  addTable(wb,'Gastos',[
    {header:'Fecha',key:'date',width:14},{header:'Documento',key:'document',width:22},{header:'Descripción',key:'description',width:34},
    {header:'Total CUP',key:'total',width:17},{header:'Pagado CUP',key:'paid',width:17},{header:'Pendiente CUP',key:'payable',width:18}
  ],report.expenses);
  addTable(wb,'Inventario',[
    {header:'SKU',key:'sku',width:18},{header:'Artículo',key:'product',width:30},{header:'Existencias',key:'quantity',width:16},
    {header:'Costo unitario CUP',key:'unitCost',width:20},{header:'Valor al costo CUP',key:'stockValue',width:20},
    {header:'Precio venta CUP',key:'salePrice',width:20},{header:'Venta potencial CUP',key:'potentialSales',width:22}
  ],report.inventory);
  addTable(wb,'Vendedores',[
    {header:'Vendedor',key:'seller',width:24},{header:'Ventas CUP',key:'sales',width:18},{header:'Unidades',key:'units',width:14},{header:'Utilidad CUP',key:'profit',width:18}
  ],report.sellers);
  addTable(wb,'Caja',[
    {header:'Fecha',key:'date',width:14},{header:'Documento',key:'document',width:22},{header:'Movimiento',key:'direction',width:16},
    {header:'Cuenta',key:'account',width:20},{header:'Método',key:'method',width:18},{header:'Importe CUP',key:'amount',width:18}
  ],report.cash);
  addTable(wb,'Contabilidad',[
    {header:'Fecha',key:'date',width:14},{header:'Documento',key:'document',width:22},{header:'Cuenta',key:'account',width:34},
    {header:'Debe CUP',key:'debit',width:18},{header:'Haber CUP',key:'credit',width:18}
  ],report.journal);
  addTable(wb,'Tributos e IVA',[
    {header:'Fecha',key:'date',width:14},{header:'Documento',key:'document',width:22},{header:'Cuenta',key:'account',width:34},
    {header:'Debe CUP',key:'debit',width:18},{header:'Haber CUP',key:'credit',width:18}
  ],report.fiscal);
  for(const sheet of wb.worksheets) {
    for(let col=1;col<=sheet.columnCount;col++) {
      const header=String(sheet.getCell(1,col).value||'').toLowerCase();
      if(header.includes('cup')||['venta','costo','utilidad','importe','debe','haber','saldo','valor al costo'].some(x=>header.includes(x))) sheet.getColumn(col).numFmt='#,##0.00;[Red]-#,##0.00';
    }
  }
  return wb;
}

export async function downloadBusinessReportExcel(book, options = {}) {
  const workbook=buildBusinessWorkbook(book,options);
  const buffer=await workbook.xlsx.writeBuffer();
  const blob=new Blob([buffer],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
  const url=URL.createObjectURL(blob), link=document.createElement('a');
  link.href=url; link.download='COMERCIANTE-Informes-'+new Date().toISOString().slice(0,10)+'.xlsx'; link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
  return workbook.worksheets.length;
}
