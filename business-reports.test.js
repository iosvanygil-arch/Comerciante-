import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBusinessReport, buildBusinessWorkbook } from './business-reports.js';

test('builds filtered sales, inventory, expenses and cash summaries', () => {
  const book={
    products:{A:{sku:'A',name:'Arroz',qty:8,unitCost:500,salePrice:800}},
    sales:[{id:'V1',invoiceId:'F1',date:'2026-12-01',sku:'A',qty:2,total:1600,cogs:1000,profit:600,method:'Efectivo'}],
    invoices:[{id:'F1',seller:'Ana',saleIds:['V1']}],
    purchases:[{id:'C1',date:'2026-12-01',sku:'A',qty:3,total:1500,paid:1500,payable:0}],
    expenses:[{id:'G1',date:'2026-12-01',description:'Transporte',value:200,paid:200,payable:0}],
    cashMoves:[{date:'2026-12-01',doc:'V1',direction:'in',account:'Caja',method:'Efectivo',value:1600},{date:'2026-12-01',doc:'G1',direction:'out',account:'Caja',method:'Efectivo',value:200}],
    journal:[{date:'2026-12-01',doc:'V1',lines:[{account:'Ventas',debit:0,credit:1600},{account:'Tributos por pagar: IVA',debit:0,credit:100}]}]
  };
  const report=buildBusinessReport(book,{from:'2026-12-01',to:'2026-12-01'});
  assert.equal(report.summary.sales,16);
  assert.equal(report.summary.grossProfit,6);
  assert.equal(report.summary.expenses,2);
  assert.equal(report.summary.operatingResult,4);
  assert.equal(report.summary.stockValue,40);
  assert.equal(report.summary.cashNet,14);
  assert.equal(report.sellers[0].seller,'Ana');
  assert.equal(report.fiscal.length,1);
  assert.equal(report.daily[0].purchases,15);
  assert.equal(buildBusinessReport(book,{from:'2026-12-02'}).sales.length,0);
});

test('creates an Excel workbook with separate business sheets', () => {
  const wb=buildBusinessWorkbook({products:{},sales:[],purchases:[],expenses:[],cashMoves:[],journal:[]});
  assert.ok(wb.getWorksheet('Resumen'));
  assert.ok(wb.getWorksheet('Ventas'));
  assert.ok(wb.getWorksheet('Inventario'));
  assert.ok(wb.getWorksheet('Tributos e IVA'));
});


test('el informe separa IVA repercutido de las ventas netas',()=>{
 const book={products:{A:{sku:'A',name:'Producto',qty:1,unitCost:300,salePrice:1000}},sales:[{id:'V1',date:'2026-12-02',sku:'A',qty:1,total:1100,net:1000,tax:100,cogs:300,profit:700}],invoices:[],purchases:[],expenses:[],cashMoves:[],journal:[]};
 const report=buildBusinessReport(book,{from:'2026-12-02',to:'2026-12-02'});
 assert.equal(report.summary.sales,11);assert.equal(report.summary.netSales,10);assert.equal(report.summary.ivaCollected,1);assert.equal(report.summary.grossProfit,7);
});
