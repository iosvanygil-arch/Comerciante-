import QRCode from 'qrcode';
import JsBarcode from 'jsbarcode';
import { calculateCostSheet, createCostSheet } from './cost-sheet.js';
import { calculateBreakEven } from './break-even.js';
import { createProduct, upsertProduct, findProductByScan, nextInternalSku, validateImageFile, startCameraScanner, decodeImageFile, expiryStatus, consumeExpiryLots, assertPerishableSaleAllowed } from './catalog.js';
import { createBook, addProduct, updateProductMaster, sale, saleCart, purchase, expense, dailyIPV, saveDailyClosing, trialBalance } from './accounting.js';
import { listProductsLocal, saveProductLocal, deleteProductLocal, replaceProductsLocal } from './local-store.js';
import { validateBackupPayload } from './backup-core.js';
import { downloadLedgerExcel } from './ledger-excel.js';
import { calculateTcpAnnualTax, calculateTcpMonthlyTaxes, calculateTcpSocialSecurity, TCP_TAX_RULES } from './tax-core.js';
import { registerTaxObligation, payTaxObligation } from './accounting.js';
import { PERMISSIONS, ROLE_LABELS, DEFAULT_ROLES, can, validateUserList, hashPassword, verifyPassword, makeUser } from './roles-core.js';

const $ = id => document.getElementById(id);
const today = () => { const d=new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };
let products = [], currentImage = null, stopScan = null, scannerTarget = 'inventory';
const SELLERS_KEY='comerciante-sellers-v1';
let sellers=(()=>{try{const v=JSON.parse(localStorage.getItem(SELLERS_KEY)||'[]');return Array.isArray(v)?v:[];}catch{return [];}})();
const saveSellers=()=>localStorage.setItem(SELLERS_KEY,JSON.stringify(sellers));
function renderSellers(){const list=$('sellerList');if(!list)return;list.innerHTML=sellers.length?sellers.map(x=>'<article class="invoice-row"><div><b>'+esc(x.name)+'</b><small>'+esc(x.code||'Sin código')+' · '+(x.active?'Activo':'Inactivo')+'</small></div><button type="button" data-seller-toggle="'+esc(x.id)+'">'+(x.active?'Desactivar':'Activar')+'</button></article>').join(''):'<p class="muted">No hay vendedores registrados.</p>';document.querySelectorAll('[data-seller-toggle]').forEach(b=>b.onclick=()=>{const x=sellers.find(v=>v.id===b.dataset.sellerToggle);if(!x)return;x.active=!x.active;saveSellers();renderSellers();renderSellerOptions();});}
function renderSellerOptions(){const el=$('posSeller');if(!el)return;const selected=el.value;el.innerHTML='<option value="">Sin asignar</option>'+sellers.filter(x=>x.active).map(x=>'<option value="'+esc(x.id)+'">'+esc(x.name)+'</option>').join('');if(sellers.some(x=>x.id===selected&&x.active))el.value=selected;}
$('sellerForm')?.addEventListener('submit',e=>{e.preventDefault();const name=$('sellerName').value.trim(),code=$('sellerCode').value.trim();if(!name)return alert('Escribe el nombre del vendedor.');if(sellers.some(x=>x.name.toLocaleLowerCase()===name.toLocaleLowerCase()))return alert('Ya existe un vendedor con ese nombre.');if(code&&sellers.some(x=>x.code.toLocaleLowerCase()===code.toLocaleLowerCase()))return alert('Ese código ya está asignado.');sellers.push({id:crypto.randomUUID(),name,code,active:true,createdAt:new Date().toISOString()});saveSellers();e.target.reset();renderSellers();renderSellerOptions();});

let book = JSON.parse(localStorage.getItem('comerciante-book') || 'null') || createBook({date:today()});
const saveBook = () => localStorage.setItem('comerciante-book', JSON.stringify(book));
const money = n => new Intl.NumberFormat('es-ES',{minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(n||0));
const esc = s => String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

const USERS_KEY='comerciante-users-v1';let users=(()=>{try{return JSON.parse(localStorage.getItem(USERS_KEY)||'[]')}catch{return []}})();let currentUser=null;
const saveUsers=()=>{validateUserList(users);localStorage.setItem(USERS_KEY,JSON.stringify(users));};
const viewPermission={dashboard:'dashboard.view',products:'products.view',productForm:'products.manage',costSheets:'products.view',perishables:'products.view',invoices:'sales.view',sales:'sales.view',sellers:'sellers.view',purchases:'purchases.view',expenses:'expenses.view',reports:'reports.view',ledger:'ledger.view',tax:'tax.view',backup:'backup.manage',connections:'connections.manage',users:'users.manage'};
const permNames={'dashboard.view':'Ver resumen','products.view':'Ver artículos','products.manage':'Administrar inventario','sales.view':'Ver ventas','sales.create':'Registrar ventas','sales.refund':'Anular/devolver ventas','sellers.view':'Ver vendedores','sellers.manage':'Administrar vendedores','purchases.view':'Ver compras','purchases.manage':'Registrar compras','expenses.view':'Ver gastos','expenses.manage':'Registrar gastos','cash.close':'Cerrar caja','reports.view':'Ver IPV e informes','ledger.view':'Ver libro mayor','tax.view':'Ver ONAT','backup.manage':'Gestionar copias','connections.manage':'Gestionar conexiones','users.manage':'Administrar usuarios'};
function setAuthMode(setup){$('authTitle').textContent=setup?'Crear administrador principal':'Iniciar sesión';$('authHelp').textContent=setup?'Crea la cuenta que controlará todos los accesos.':'Introduce tu usuario y contraseña.';$('setupNameWrap').hidden=!setup;$('setupConfirmWrap').hidden=!setup;$('authSubmit').textContent=setup?'Crear administrador':'Entrar';$('authHint').textContent=setup?'Contraseña mínima: 10 caracteres. No existe clave predeterminada.':'';}
function renderPermissionChecks(){ $('customPermissions').innerHTML='<b>Permisos personalizados</b><div class="permission-list">'+PERMISSIONS.map(p=>'<label class="checkline"><input type="checkbox" value="'+p+'"> '+permNames[p]+'</label>').join('')+'</div>'; }
function renderUsers(){const el=$('userList');if(!el)return;el.innerHTML=users.map(u=>'<article class="invoice-row"><div><b>'+esc(u.name)+'</b><small>@'+esc(u.username)+' · '+ROLE_LABELS[u.role]+' · '+(u.active?'Activo':'Inactivo')+' · '+u.permissions.length+' permisos</small></div><button type="button" data-user-toggle="'+esc(u.id)+'" '+(u.id===currentUser?.id?'disabled':'')+'>'+(u.active?'Desactivar':'Activar')+'</button></article>').join('')||'<p class="muted">No hay usuarios.</p>';document.querySelectorAll('[data-user-toggle]').forEach(b=>b.onclick=()=>{const u=users.find(x=>x.id===b.dataset.userToggle);if(!u)return;if(u.role==='admin'&&u.active&&users.filter(x=>x.role==='admin'&&x.active).length===1)return alert('No puedes desactivar el último administrador.');u.active=!u.active;saveUsers();renderUsers();});}
function applyAccess(){document.body.classList.remove('locked');$('authGate').hidden=true;document.querySelectorAll('.nav').forEach(b=>{const p=viewPermission[b.dataset.view];b.hidden=Boolean(p&&!can(currentUser,p));});let label=$('currentSession');if(!label){label=document.createElement('span');label.id='currentSession';label.className='pill';$('connection').replaceWith(label);const out=document.createElement('button');out.id='logoutButton';out.type='button';out.textContent='Cerrar sesión';document.querySelector('header').append(out);out.onclick=()=>{currentUser=null;document.body.classList.add('locked');$('authGate').hidden=false;$('authPassword').value='';$('authUsername').value='';setAuthMode(false);};}label.textContent=currentUser.name+' · '+ROLE_LABELS[currentUser.role];}
function blockUnauthorized(e){if(!currentUser)return;const t=e.target.closest('button,input[type=submit],form');if(!t)return;let p=null;const sec=t.closest('.view');if(t.matches('form'))p=({userForm:'users.manage',sellerForm:'sellers.manage',productEditor:'products.manage',purchaseForm:'purchases.manage',expenseForm:'expenses.manage',costSheetForm:'products.manage',taxObligationForm:'tax.view',taxAnnualForm:'tax.view',taxMonthlyForm:'tax.view',taxSocialForm:'tax.view'})[t.id]||null;else if(['newProduct','deleteProduct','makeQr','makeBar','scanForm','scanOpen'].includes(t.id))p='products.manage';else if(t.id==='completeSale'||t.id==='scanSale'||t.id==='clearCart')p='sales.create';else if(t.dataset.userToggle)p='users.manage';else if(t.dataset.sellerToggle)p='sellers.manage';else if(['exportBackup','importBackup','emailBackup'].includes(t.id))p='backup.manage';else if(t.dataset.view)p=viewPermission[t.dataset.view];else if(t.dataset.go)p=viewPermission[t.dataset.go];if(!p&&sec)p=viewPermission[sec.id];if(p&&!can(currentUser,p)){e.preventDefault();e.stopImmediatePropagation();alert('Tu usuario no tiene permiso para realizar esta acción.');}}
document.addEventListener('click',blockUnauthorized,true);document.addEventListener('submit',blockUnauthorized,true);
$('newUserRole').addEventListener('change',()=>{$('customPermissions').hidden=$('newUserRole').value!=='custom';});renderPermissionChecks();
$('userForm').addEventListener('submit',async e=>{e.preventDefault();try{const role=$('newUserRole').value,username=$('newUsername').value.trim();if(users.some(u=>u.username.toLowerCase()===username.toLowerCase()))throw new Error('Ese usuario ya existe.');const cred=await hashPassword($('newUserPassword').value);const permissions=role==='custom'?[...$('customPermissions').querySelectorAll('input:checked')].map(x=>x.value):role==='admin'?[...PERMISSIONS]:[...(DEFAULT_ROLES[role]||[])];users.push(makeUser({id:crypto.randomUUID(),username,name:$('newUserName').value,role,permissions,...cred}));saveUsers();e.target.reset();$('customPermissions').hidden=true;renderUsers();alert('Usuario creado correctamente.');}catch(err){alert(err.message);}});
$('authForm').addEventListener('submit',async e=>{e.preventDefault();$('authError').textContent='';try{if(!users.length){if($('authPassword').value!==$('authConfirm').value)throw new Error('Las contraseñas no coinciden.');const cred=await hashPassword($('authPassword').value);const u=makeUser({id:crypto.randomUUID(),username:$('authUsername').value,name:$('setupName').value,role:'admin',permissions:[...PERMISSIONS],...cred});users=[u];saveUsers();currentUser=u;}else{const u=users.find(x=>x.username.toLowerCase()===$('authUsername').value.trim().toLowerCase()&&x.active);if(!u||!await verifyPassword($('authPassword').value,u))throw new Error('Usuario o contraseña incorrectos.');currentUser=u;}applyAccess();renderUsers();await load();}catch(err){$('authError').textContent=err.message;}});
document.body.classList.add('locked');$('authGate').hidden=false;setAuthMode(!users.length);

function view(name){const p=viewPermission[name];if(p&&!can(currentUser,p)){alert('No tienes permiso para abrir este módulo.');return;}document.querySelectorAll('.view').forEach(x=>x.classList.toggle('active',x.id===name));document.querySelectorAll('.nav').forEach(x=>x.classList.toggle('active',x.dataset.view===name));window.scrollTo(0,0);if(name==='products')renderProducts();if(name==='costSheets')renderCostSheetHistory();if(name==='perishables')renderPerishables();if(name==='invoices')renderInvoices();if(name==='sales')renderSales();if(name==='purchases')renderPurchases();if(name==='expenses')renderExpenses();if(name==='dashboard')renderDashboard();if(name==='ledger')renderLedger();if(name==='tax')renderTaxModule();if(name==='sellers')renderSellers();if(name==='users')renderUsers();}
document.querySelectorAll('[data-view]').forEach(b=>b.addEventListener('click',()=>view(b.dataset.view)));
document.querySelectorAll('[data-go]').forEach(b=>b.addEventListener('click',()=>view(b.dataset.go)));
async function load(){renderSellerOptions();products=await listProductsLocal();for(const p of products){if(!book.products[p.sku])addProduct(book,{sku:p.sku,name:p.name,qty:p.stock,unitCost:p.cost,salePrice:p.price});else p.stock=book.products[p.sku].qty;await saveProductLocal(p);}saveBook();renderDashboard();if($('sales')?.classList.contains('active'))renderPosCatalog();}
function renderDashboard(){ $('statProducts').textContent=products.length;$('statStock').textContent=money(products.reduce((a,p)=>a+Number(p.stock||0),0));$('statSales').textContent=book.sales.length;const alerts=products.filter(p=>p.perishable).flatMap(p=>{const s=expiryStatus(p,today());return [...s.alerts.map(l=>({name:p.name,...l})),...(s.untracked>0?[{name:p.name,status:'SIN FECHA',qty:s.untracked}]:[])];});const expired=alerts.filter(x=>x.status==='VENCIDO').length,soon=alerts.filter(x=>x.status==='POR VENCER').length,untracked=alerts.filter(x=>x.status==='SIN FECHA').length;const box=$('expiryDashboard');if(box){box.hidden=!alerts.length;box.innerHTML=alerts.length?`<b>⚠ Control de vencimientos</b><p>${expired} vencido(s) · ${soon} próximo(s) a vencer · ${untracked} sin fecha</p><button type="button" id="openExpiry" class="primary">Revisar perecederos</button>`:'';const btn=$('openExpiry');if(btn)btn.onclick=()=>view('perishables');}}
function renderProducts(){const q=$('searchProduct').value.trim().toLowerCase();const list=products.filter(p=>[p.name,p.sku,p.barcode,p.qrValue].some(v=>String(v||'').toLowerCase().includes(q)));$('productList').innerHTML=list.length?list.map(p=>`<article class="product"><div>${p.image?`<img src="${p.image}" alt="">`:'<div class="placeholder">▦</div>'}</div><div class="details"><b>${esc(p.name)}</b><small>${esc(p.sku||'Sin SKU')} · Stock: ${money(p.stock)}</small><small>${esc(p.barcode||'Sin código de barras')}</small></div><div class="amount">${money(p.price)}</div><button data-edit="${esc(p.id)}">Editar</button></article>`).join(''):'<div class="panel muted">No hay artículos todavía. Pulsa «Nuevo» para comenzar.</div>';document.querySelectorAll('[data-edit]').forEach(b=>b.onclick=()=>editProduct(b.dataset.edit));}
$('searchProduct').addEventListener('input',renderProducts);
function resetEditor(){ $('productEditor').reset();$('pSku').disabled=false;$('pId').value='';$('pSku').value=nextInternalSku(products);$('pStock').value='0';$('pCost').value='0';$('pPrice').value='0';$('pMin').value='0';$('pImage').value='';$('pPerishable').checked=false;currentImage=null;$('imagePreview').hidden=true;$('photoHint').hidden=false;$('qrPreview').hidden=true;$('barPreview').hidden=true;$('deleteProduct').hidden=true;$('formTitle').textContent='Nuevo artículo';$('pQr').value='';$('pBarcode').value=''; }
$('newProduct').onclick=()=>{resetEditor();view('productForm');};
function editProduct(id){const p=products.find(x=>x.id===id);if(!p)return;resetEditor();$('formTitle').textContent='Editar artículo';$('pId').value=p.id;$('pSku').disabled=true;$('pName').value=p.name;$('pDescription').value=p.description||'';$('pSku').value=p.sku;$('pBarcode').value=p.barcode||'';$('pQr').value=p.qrValue||'';$('pCost').value=p.cost;$('pPrice').value=p.price;$('pStock').value=p.stock;$('pMin').value=p.minStock;$('pCategory').value=p.category||'';$('pPerishable').checked=Boolean(p.perishable);currentImage=p.image||null;if(currentImage){$('imagePreview').src=currentImage;$('imagePreview').hidden=false;$('photoHint').hidden=true;}$('deleteProduct').hidden=false;view('productForm');}
$('pImage').onchange=async e=>{const f=e.target.files[0];if(!f)return;try{validateImageFile(f);currentImage=await new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(r.result);r.onerror=rej;r.readAsDataURL(f)});$('imagePreview').src=currentImage;$('imagePreview').hidden=false;$('photoHint').hidden=true;}catch(err){alert(err.message);e.target.value='';}};
$('makeQr').onclick=async()=>{let value=$('pQr').value.trim()||`COMERCIANTE:${$('pId').value||$('pSku').value}`;$('pQr').value=value;try{$('qrPreview').src=await QRCode.toDataURL(value,{width:300,margin:2});$('qrPreview').hidden=false;}catch(e){alert(e.message)}};
$('makeBar').onclick=()=>{const value=$('pBarcode').value.trim()||$('pSku').value.trim();if(!value){alert('Escribe primero un código interno o de barras');return;}if(!$('pBarcode').value)$('pBarcode').value=value;try{JsBarcode($('barPreview'),value,{format:'CODE128',displayValue:true,margin:8,height:65});$('barPreview').hidden=false;}catch(e){alert('No se pudo generar el código: '+e.message)}};
$('productEditor').onsubmit=async e=>{e.preventDefault();try{const id=$('pId').value||crypto.randomUUID();const input={id,name:$('pName').value,description:$('pDescription').value,sku:$('pSku').value.trim(),barcode:$('pBarcode').value.trim()||$('pSku').value.trim(),qrValue:$('pQr').value.trim()||('COMERCIANTE:'+$('pSku').value.trim()),image:currentImage,category:$('pCategory').value,cost:$('pCost').value,price:$('pPrice').value,stock:$('pStock').value,minStock:$('pMin').value,perishable:$('pPerishable').checked,expiryLots:products.find(x=>x.id===id)?.expiryLots||[]};const next=upsertProduct(products,input);const p=next.find(x=>x.id===id);updateProductMaster(book,{sku:p.sku,name:p.name,qty:Number(p.stock),unitCost:Number(p.cost),salePrice:Number(p.price),date:today()});saveBook();await saveProductLocal(p);products=next;renderDashboard();view('products');}catch(err){alert(err.message)}};
$('deleteProduct').onclick=async()=>{const id=$('pId').value;if(!confirm('¿Eliminar este artículo del catálogo? Los movimientos contables ya registrados no se borrarán.'))return;await deleteProductLocal(id);products=products.filter(p=>p.id!==id);view('products');};
function renderPurchases(){ $('purchaseProduct').innerHTML='<option value="">Selecciona un artículo</option>'+products.map(p=>`<option value="${esc(p.sku)}">${esc(p.name)} · stock ${money(p.stock)}</option>`).join('');$('purchaseDate').value=today();$('purchaseCost').value='';$('purchasePaid').value='';$('purchaseBatch').value='';$('purchaseExpiry').value=''; }
$('purchaseForm').onsubmit=async e=>{e.preventDefault();try{const sku=$('purchaseProduct').value,p=products.find(x=>x.sku===sku);if(!p)throw new Error('Selecciona un artículo');const date=$('purchaseDate').value,qty=Number($('purchaseQty').value),cost=Number($('purchaseCost').value),paid=Number($('purchasePaid').value),expiry=$('purchaseExpiry').value;if(p.perishable&&!expiry)throw new Error('Indica la fecha de vencimiento para este artículo perecedero.');if(expiry&&expiry<date)throw new Error('El vencimiento no puede ser anterior a la fecha de compra.');const doc=purchase(book,{date,sku,qty,unitCost:cost,paid,method:$('purchaseMethod').value});if(expiry){p.expiryLots??=[];p.expiryLots.push({batch:$('purchaseBatch').value.trim(),expiry,qty});}p.stock=book.products[sku].qty;p.cost=book.products[sku].unitCost/100;await saveProductLocal(p);saveBook();renderDashboard();renderPurchases();alert(`Compra registrada: ${doc}`);}catch(err){alert(err.message)}};
function renderExpenses(){ $('expenseDate').value=today(); }
$('expenseForm').onsubmit=e=>{e.preventDefault();try{const doc=expense(book,{date:$('expenseDate').value,description:$('expenseDescription').value,value:Number($('expenseValue').value),paid:Number($('expensePaid').value),method:$('expenseMethod').value});saveBook();e.target.reset();$('expenseDate').value=today();alert(`Gasto registrado: ${doc}`);}catch(err){alert(err.message)}};
let cart=[];
function renderSales(){
 $('saleDate').value=today(); $('posSearch').value=''; $('posCustomer').value=''; $('posWarranty').value='';
 cart=[]; renderCart(); renderRecent(); renderPosCatalog(); $('posSearch').focus();
}
function renderPosCatalog(){
 const grid=$('posCatalog'),filter=$('posCategoryFilter');
 if(!grid||!filter)return;
 const previous=filter.value;
 const categories=[...new Set(products.map(p=>String(p.category||'').trim()).filter(Boolean))].sort((x,y)=>x.localeCompare(y,'es'));
 filter.innerHTML='<option value="">Todas las categorías</option>'+categories.map(x=>'<option value="'+esc(x)+'">'+esc(x)+'</option>').join('');
 if(categories.includes(previous))filter.value=previous;
 const tabs=$('posCategoryTabs');
 if(tabs){
  const choices=['Todas',...categories];
  tabs.innerHTML=choices.map((name,index)=>'<button type="button" class="pos-category-tab '+((index===0&&!filter.value)||(index>0&&filter.value===name)?'active':'')+'" data-pos-category="'+(index===0?'':esc(name))+'" aria-pressed="'+((index===0&&!filter.value)||(index>0&&filter.value===name))+'">'+esc(name)+'</button>').join('');
  tabs.querySelectorAll('[data-pos-category]').forEach(button=>button.onclick=()=>{filter.value=button.dataset.posCategory;renderPosCatalog();});
 }
 const category=filter.value,q=($('posSearch').value||'').trim().toLowerCase();
 const visible=products.filter(p=>(!category||String(p.category||'').trim()===category)&&(!q||[p.name,p.sku,p.barcode,p.qrValue].some(v=>String(v||'').toLowerCase().includes(q))));
 grid.innerHTML=visible.length?visible.map(p=>'<article class="pos-product-card"><button type="button" class="pos-product-image" data-pos-product="'+esc(p.id)+'" '+(Number(p.stock)<=0?'disabled':'')+' aria-label="Añadir '+esc(p.name)+'"><span class="pos-product-photo">'+(p.image?'<img loading="lazy" src="'+p.image+'" alt="'+esc(p.name)+'">':'<span class="pos-placeholder">▦</span>')+'</span><span class="pos-product-name">'+esc(p.name)+'</span></button><strong class="pos-product-price">'+money(p.price)+'</strong><small>Existencia: '+money(p.stock)+'</small><div class="pos-quick-qty"><label>Cant.<input type="number" min="0.0001" step="0.0001" max="'+Math.max(0,Number(p.stock)||0)+'" value="1" data-pos-qty="'+esc(p.id)+'" aria-label="Cantidad de '+esc(p.name)+'"></label><button type="button" class="primary" data-pos-add="'+esc(p.id)+'" '+(Number(p.stock)<=0?'disabled':'')+'>Añadir</button></div></article>').join(''):'<p class="muted">No hay artículos disponibles con ese filtro. Comprueba que estén registrados y tengan existencias.</p>';
 grid.querySelectorAll('[data-pos-product]').forEach(b=>b.onclick=()=>addToCart(products.find(p=>p.id===b.dataset.posProduct),1));
 grid.querySelectorAll('[data-pos-add]').forEach(b=>b.onclick=()=>{const p=products.find(x=>x.id===b.dataset.posAdd),q=Number(grid.querySelector('[data-pos-qty="'+b.dataset.posAdd+'"]')?.value||1);addToCart(p,q);});
}
$('posCategoryFilter').onchange=renderPosCatalog;
function addToCart(p,quantity=1){
 if(!p) return;
 const wasEmpty=cart.length===0;
 const amount=Number(quantity);
 if(!Number.isFinite(amount)||amount<=0)return alert('Introduce una cantidad válida.');
 const line=cart.find(x=>x.sku===p.sku);
 if(line){if(line.qty+amount>Number(p.stock))return alert('No hay existencias suficientes.');line.qty+=amount;}
 else {if(Number(p.stock)<=0)return alert('Artículo sin existencias.');if(amount>Number(p.stock))return alert('La cantidad supera las existencias.');cart.push({sku:p.sku,qty:amount,price:Number(p.price)});}
 renderCart(wasEmpty);$('posSearch').value='';$('posMatches').innerHTML='';$('posSearch').focus();
}
function cartSum(){return cart.reduce((n,x)=>n+x.qty*x.price,0);}
function renderCart(resetTender=false){
 $('cartLines').innerHTML=cart.length?cart.map((x,i)=>{const p=products.find(v=>v.sku===x.sku);return `<div class="cartline"><div class="cartdesc"><b>${esc(x.name||p?.name||x.sku)}</b><small>Stock: ${money(p?.stock||0)} · ${money(x.price)} c/u</small></div><label class="cartqty">Cant.<input data-cartqty="${i}" type="number" min="0.0001" step="0.0001" max="${p?.stock||0}" value="${x.qty}"></label><strong>${money(x.qty*x.price)}</strong><button type="button" data-remove="${i}" aria-label="Quitar">×</button></div>`}).join(''):'<p class="muted">Añade artículos para comenzar.</p>';
 const total=cartSum();$('cartTotal').textContent=money(total);if($('posMethod').value==='Crédito')$('posReceived').value='0';else if(resetTender||!cart.length)$('posReceived').value=cart.length?total.toFixed(2):'0';$('posChange').textContent=money(Math.max(0,Number($('posReceived').value||0)-total));$('completeSale').disabled=!cart.length;
 document.querySelectorAll('[data-cartqty]').forEach(el=>el.onchange=()=>{const i=Number(el.dataset.cartqty),q=Number(el.value),p=products.find(v=>v.sku===cart[i]?.sku);if(!p||!Number.isFinite(q)||q<=0||q>p.stock){alert('Cantidad inválida o superior al stock.');renderCart();return;}cart[i].qty=q;renderCart();});
 document.querySelectorAll('[data-remove]').forEach(el=>el.onclick=()=>{cart.splice(Number(el.dataset.remove),1);renderCart();});
}
$('posSearch').oninput=()=>{const q=$('posSearch').value.trim().toLowerCase();if(!q){$('posMatches').innerHTML='';renderPosCatalog();return;}const matches=products.filter(p=>[p.name,p.sku,p.barcode,p.qrValue].some(v=>String(v||'').toLowerCase().includes(q))).slice(0,8);$('posMatches').innerHTML=matches.map(p=>`<button type="button" class="posmatch" data-addsku="${esc(p.sku)}"><span><b>${esc(p.name)}</b><small>${esc(p.sku)} · stock ${money(p.stock)}</small></span><strong>${money(p.price)}</strong></button>`).join('')||'<p class="muted">No se encontró el artículo.</p>';document.querySelectorAll('[data-addsku]').forEach(b=>b.onclick=()=>addToCart(products.find(p=>p.sku===b.dataset.addsku)));renderPosCatalog();};
$('posSearch').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();const p=findProductByScan(products,$('posSearch').value.trim())||products.find(x=>x.name.toLowerCase()===$('posSearch').value.trim().toLowerCase());if(p)addToCart(p);}};
$('posReceived').oninput=()=>{$('posChange').textContent=money(Math.max(0,Number($('posReceived').value||0)-cartSum()));};
$('posMethod').onchange=()=>{if($('posMethod').value==='Crédito')$('posReceived').value='0';else $('posReceived').value=cartSum().toFixed(2);$('posChange').textContent=money(Math.max(0,Number($('posReceived').value||0)-cartSum()));};
$('clearCart').onclick=()=>{if(cart.length&&!confirm('¿Vaciar el carrito?'))return;cart=[];renderCart();};
$('completeSale').onclick=async()=>{
 try{
  if(!cart.length)throw new Error('El carrito está vacío.');
  const date=$('saleDate').value,method=$('posMethod').value,total=cartSum(),tender=Number($('posReceived').value);
  if(!date||!Number.isFinite(tender)||tender<0)throw new Error('Revisa la fecha y el importe recibido.');
  if(method==='Crédito'&&tender!==0)throw new Error('Para ventas a crédito, el importe recibido debe ser cero.');
  if(method!=='Efectivo'&&tender>total+0.000001)throw new Error('El importe recibido no puede superar el total en cobros que no sean efectivo.');
  const applied=method==='Crédito'?0:Math.min(tender,total);
  for(const line of cart){const p=products.find(x=>x.sku===line.sku);if(!p||line.qty>Number(p.stock))throw new Error('Stock insuficiente para '+(p?.name||line.sku));if(p.perishable)assertPerishableSaleAllowed(p,line.qty,today());}
  const customer=$('posCustomer').value.trim(),warranty=$('posWarranty').value.trim();
  const selectedSeller=sellers.find(x=>x.id===$('posSeller').value&&x.active);
  const invoice=saleCart(book,{date,lines:cart.map(x=>({sku:x.sku,qty:x.qty,unitPrice:x.price})),received:tender,method,customer,warranty,seller:selectedSeller?.name||''});
  for(const line of cart){const p=products.find(x=>x.sku===line.sku);if(p.perishable)consumeExpiryLots(p,line.qty,today());p.stock=book.products[line.sku].qty;await saveProductLocal(p);}
  saveBook();renderDashboard();renderPosCatalog();
  const receiptId=invoice.id,change=invoice.change;
  $('receiptPrint').innerHTML=`<div class="receiptinner"><h2>COMERCIANTE</h2><p>COMPROBANTE DE VENTA</p><p>Fecha: ${esc(date)}<br>Factura: ${esc(receiptId)}<br>Vendedor: ${esc(invoice.seller||'Sin asignar')}<br>Cliente: ${esc(customer||'Consumidor final')}</p><hr>${cart.map(x=>{const p=products.find(v=>v.sku===x.sku);return `<p>${esc(p?.name||x.sku)}<br>${x.qty} × ${money(x.price)} = <b>${money(x.qty*x.price)}</b></p>`}).join('')}<hr><h3>TOTAL: ${money(total)}</h3><p>Forma de cobro: ${esc(method)}<br>Recibido: ${money(invoice.tender/100)}<br>Aplicado: ${money(invoice.received/100)}<br>${method==='Efectivo'?'Cambio: '+money(change/100):'Saldo pendiente: '+money(invoice.balance/100)}</p>${warranty?'<p>Garantía: '+esc(warranty)+'</p>':''}<p>Gracias por su compra.</p></div>`;
  cart=[];renderCart();renderRecent();$('posSearch').focus();
  if(confirm('Venta registrada. ¿Imprimir comprobante?'))window.print();
 }catch(err){alert(err.message);}
};
function renderPerishables(){const rows=[];for(const p of products.filter(x=>x.perishable)){const s=expiryStatus(p,today());for(const lot of s.lots)rows.push({name:p.name,sku:p.sku,...lot});if(s.untracked>0)rows.push({name:p.name,sku:p.sku,batch:'Sin lote',expiry:'—',qty:s.untracked,status:'SIN FECHA',daysLeft:null});}rows.sort((a,b)=>(a.expiry||'9999').localeCompare(b.expiry||'9999'));$('expiryList').innerHTML=rows.length?rows.map(x=>`<article class="expiryrow"><div><b>${esc(x.name)}</b><small>${esc(x.sku)} · Lote: ${esc(x.batch||'—')}</small></div><div><b>${esc(x.expiry)}</b><small>${money(x.qty)} unidades</small></div><strong class="expiry-${x.status==='VIGENTE'?'ok':x.status==='POR VENCER'?'soon': 'bad'}">${x.status==='VIGENTE'?'Vigente':x.status==='POR VENCER'?'Vence en '+x.daysLeft+' días':x.status==='VENCIDO'?'VENCIDO':'Sin fecha'}</strong></article>`).join(''):'<p class="muted">No hay artículos perecederos registrados. Marca los artículos perecederos en su ficha para activar este control.</p>';}
function renderInvoices(){const q=$('invoiceSearch').value.trim().toLowerCase();const list=(book.invoices||[]).slice().reverse().filter(x=>[x.id,x.customer,x.date].some(v=>String(v||'').toLowerCase().includes(q)));$('invoiceList').innerHTML=list.length?list.map(x=>`<article class="invoice-row"><div><b>${esc(x.id)}</b><small>${esc(x.date)} · ${esc(x.customer||'Consumidor final')} · ${esc(x.method)}</small></div><strong>${money(x.total/100)}</strong><button type="button" data-print-invoice="${esc(x.id)}">Imprimir</button></article>`).join(''):'<p class="muted">No hay facturas que coincidan con la búsqueda.</p>';document.querySelectorAll('[data-print-invoice]').forEach(b=>b.onclick=()=>printInvoice(b.dataset.printInvoice));}
function printInvoice(id){const invoice=(book.invoices||[]).find(x=>x.id===id);if(!invoice)return alert('No se encontró la factura.');view('sales');const lines=(invoice.lines||[]).map(x=>{const p=products.find(v=>v.sku===x.sku);return `<p>${esc(x.name||p?.name||x.sku)}<br>${x.qty} × ${money(x.unitPrice/100)} = <b>${money(x.lineTotal/100)}</b></p>`;}).join('');$('receiptPrint').innerHTML=`<div class="receiptinner"><h2>COMERCIANTE</h2><p>FACTURA / COMPROBANTE DE VENTA</p><p>Fecha: ${esc(invoice.date)}<br>Factura: ${esc(invoice.id)}<br>Vendedor: ${esc(invoice.seller||'Sin asignar')}<br>Cliente: ${esc(invoice.customer||'Consumidor final')}</p><hr>${lines}<hr><h3>TOTAL: ${money(invoice.total/100)}</h3><p>Forma de cobro: ${esc(invoice.method)}<br>Recibido: ${money(invoice.tender/100)}<br>Aplicado: ${money(invoice.received/100)}<br>${invoice.method==='Efectivo'?'Cambio: '+money(invoice.change/100):'Saldo pendiente: '+money(invoice.balance/100)}</p>${invoice.warranty?'<p>Garantía: '+esc(invoice.warranty)+'</p>':''}<p>Gracias por su compra.</p></div>`;window.print();}
$('invoiceSearch').addEventListener('input',renderInvoices);
function renderRecent(){ $('recentSales').innerHTML=book.sales.slice(-8).reverse().map(s=>{const p=products.find(x=>x.sku===s.sku);return `<p>${esc(p?.name||s.sku)} · ${s.qty} · ${money(s.total/100)} · ${esc(s.date)}</p>`}).join('')||'<p class="muted">Todavía no hay ventas.</p>'; }

function renderLedger(){
 const selector=$('ledgerAccount'), chosen=selector.value, query=$('ledgerSearch').value.trim().toLowerCase();
 const tb=trialBalance(book), names=Object.keys(tb.accounts).sort((x,y)=>x.localeCompare(y,'es'));
 selector.innerHTML='<option value="">Todas las cuentas</option>'+names.map(n=>'<option value="'+esc(n)+'">'+esc(n)+'</option>').join('');selector.value=names.includes(chosen)?chosen:'';
 const account=selector.value;
 const allEntries=[];
 for(const j of book.journal||[])for(const line of j.lines||[])allEntries.push({date:j.date,doc:j.doc,account:line.account,debit:line.debit||0,credit:line.credit||0});
 allEntries.sort((x,y)=>String(x.date).localeCompare(String(y.date))||String(x.doc).localeCompare(String(y.doc))||String(x.account).localeCompare(String(y.account),'es'));
 const runningByAccount=new Map();
 const balancedEntries=allEntries.map(x=>{const running=(runningByAccount.get(x.account)||0)+x.debit-x.credit;runningByAccount.set(x.account,running);return {...x,running};});
 const entries=balancedEntries.filter(x=>(!account||x.account===account)&&(!query||String(x.date+' '+x.doc+' '+x.account).toLowerCase().includes(query)));
 const rows=entries.map(x=>{const bal=Math.abs(x.running)/100,side=x.running>0?'Deudor':x.running<0?'Acreedor':'Saldado';return '<tr><td>'+esc(x.date)+'</td><td>'+esc(x.doc)+'</td><td>'+esc(x.account)+'</td><td class="num">'+(x.debit?money(x.debit/100):'—')+'</td><td class="num">'+(x.credit?money(x.credit/100):'—')+'</td><td class="num"><b>'+money(bal)+'</b><small class="balance-side">'+side+'</small></td></tr>';}).join('');
 $('ledgerRows').innerHTML=rows;$('ledgerEmpty').hidden=entries.length>0;
 $('ledgerTitle').textContent=account?'Cuenta: '+account:'Movimientos de todas las cuentas';$('ledgerCount').textContent=entries.length+' movimientos';
 const deb=entries.reduce((n,x)=>n+x.debit,0),cred=entries.reduce((n,x)=>n+x.credit,0),net=account?(runningByAccount.get(account)||0):0;
 $('ledgerSummary').innerHTML=[['Movimientos',entries.length],['Total Debe',money(deb/100)],['Total Haber',money(cred/100)],[account?'Saldo de la cuenta':'Cuentas con saldo',account?money(Math.abs(net)/100)+' '+(net>0?'Deudor':net<0?'Acreedor':'Saldado'):[...runningByAccount.values()].filter(v=>v!==0).length]].map(([k,v])=>'<article class="metric"><small>'+k+'</small><strong>'+v+'</strong></article>').join('');
 $('ledgerFoot').innerHTML='<tr><th colspan="3">Totales del filtro</th><th class="num">'+money(deb/100)+'</th><th class="num">'+money(cred/100)+'</th><th class="num">'+(account?money(Math.abs(net)/100):'—')+'</th></tr>';
}
$('ledgerAccount').addEventListener('change',renderLedger);
$('ledgerSearch').addEventListener('input',renderLedger);
$('exportLedgerExcel').addEventListener('click',async()=>{try{await downloadLedgerExcel(book,{account:$('ledgerAccount').value,query:$('ledgerSearch').value});}catch(error){alert('No se pudo generar el Libro Mayor en Excel: '+(error?.message||error));}});

$('breakEvenForm').addEventListener('submit',e=>{e.preventDefault();try{const r=calculateBreakEven({fixedCosts:Number($('beFixedCosts').value),sellingPrice:Number($('beSellingPrice').value),variableCost:Number($('beVariableCost').value)});$('breakEvenResult').innerHTML=[['Margen de contribución por unidad',money(r.contributionPerUnit)+' CUP'],['Margen de contribución',money(r.contributionMarginRatio*100)+' %'],['Unidades mínimas para no perder',r.breakEvenUnits],['Ventas necesarias',money(r.breakEvenSales)+' CUP'],['Punto exacto antes de redondear',money(r.exactBreakEvenUnits)+' unidades']].map(([k,v])=>'<article class="metric"><small>'+k+'</small><strong>'+v+'</strong></article>').join('');}catch(err){$('breakEvenResult').innerHTML='<p class="form-error">'+esc(err.message)+'</p>';}});
$('reportDate').value=today();$('runReport').onclick=()=>{try{const r=dailyIPV(book,$('reportDate').value,Number($('openingCash').value),Number($('countedCash').value));const vals=[['Ventas',r.sales],['Cobros del día',r.collections],['Ventas a crédito',r.creditSales],['Costo de ventas',r.costOfSales],['Utilidad bruta',r.grossProfit],['Compras',r.purchases],['Gastos',r.expenses],['Efectivo esperado',r.expectedCash],['Efectivo contado',r.countedCash],['Diferencia',r.difference]];$('reportResult').innerHTML=vals.map(([k,v])=>`<article class="metric"><small>${k}</small><strong>${money(v)}</strong></article>`).join('')+`<article class="metric"><small>Estado de caja</small><strong>${r.cashStatus}</strong></article>`;const tb=trialBalance(book);$('trialBalance').innerHTML=`Debe: ${money(tb.totalDebit)} · Haber: ${money(tb.totalCredit)} · Diferencia: ${money(tb.difference)} · ${tb.balanced?'Balanceado':'REVISAR'}`;saveDailyClosing(book,{date:r.date,openingCash:Number($('openingCash').value),countedCash:Number($('countedCash').value)});saveBook();}catch(e){alert(e.message)}};
function createBackupFile(){const payload={app:'COMERCIANTE',version:'0.3.6',exportedAt:new Date().toISOString(),products,book,costSheets,sellers};return new File([JSON.stringify(payload,null,2)],`COMERCIANTE-respaldo-${today()}.json`,{type:'application/json'});}
function downloadBackup(file){const url=URL.createObjectURL(file),a=document.createElement('a');a.href=url;a.download=file.name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
$('exportBackup').onclick=()=>downloadBackup(createBackupFile());
$('connectionEmailBackup').onclick=()=>$('emailBackup').click();
$('emailBackup').onclick=async()=>{const file=createBackupFile();try{if(navigator.share&&navigator.canShare&&navigator.canShare({files:[file]})){await navigator.share({files:[file],title:'Respaldo COMERCIANTE',text:'Copia de seguridad de la base de datos COMERCIANTE. Guárdala en un lugar seguro.'});return;}downloadBackup(file);const subject=encodeURIComponent('Respaldo COMERCIANTE '+today()),body=encodeURIComponent('Adjunta a este correo el archivo COMERCIANTE-respaldo descargado. Conserva este respaldo en un lugar seguro.');window.location.href=`mailto:?subject=${subject}&body=${body}`;alert('Se descargó el respaldo. Adjunta el archivo descargado al correo que se abrió.');}catch(err){if(err.name!=='AbortError')alert('No se pudo compartir automáticamente. Usa «Descargar copia completa» y adjunta el archivo a un correo.');}};
$('importBackup').onchange=async e=>{const f=e.target.files[0];if(!f)return;try{const data=JSON.parse(await f.text());validateBackupPayload(data);if(!confirm('El respaldo pasó las comprobaciones básicas. Esto reemplazará el catálogo y los movimientos actuales. ¿Continuar?'))return;await replaceProductsLocal(data.products);products=data.products;book=data.book;saveBook();costSheets=Array.isArray(data.costSheets)?data.costSheets:[];localStorage.setItem(COST_SHEET_KEY,JSON.stringify(costSheets));sellers=Array.isArray(data.sellers)?data.sellers:[];saveSellers();renderSellerOptions();renderSellers();renderCostSheetHistory();renderDashboard();alert('Copia restaurada correctamente.');}catch(err){alert('No se pudo restaurar: '+err.message)}e.target.value='';};
function updateScannedCode(value){
 $('manualCode').value=value;
 const found=findProductByScan(products,value);
 $('createScannedProduct').hidden=Boolean(found)||scannerTarget==='sales';
 $('scanStatus').textContent=found?'Artículo encontrado: '+found.name+'. Pulsa «Buscar artículo».':scannerTarget==='sales'?'Código no registrado. Vuelve a enfocar o selecciona un artículo del catálogo.':'Código leído, pero no está registrado. Puedes crear la ficha con este código.';
}
async function openScanner(target='inventory'){
 scannerTarget=target;$('scanner').hidden=false;$('manualCode').value='';$('createScannedProduct').hidden=true;$('scanStatus').textContent='Solicitando cámara…';
 try{
  stopScan=await startCameraScanner($('camera'),(value,format)=>{
   const found=findProductByScan(products,value);
   updateScannedCode(value);
   if(found){
    $('scanner').hidden=true;stopScan?.();stopScan=null;
    if(scannerTarget==='sales')addToCart(found);else editProduct(found.id);
    return true;
   }
   return false;
  },err=>{$('scanStatus').textContent=err.message;});
  if(!$('manualCode').value)$('scanStatus').textContent='Cámara activa. Enfoca el código completo.';
 }catch(e){$('scanStatus').textContent=e.message;}
}
$('scanOpen').onclick=()=>openScanner('inventory');
$('scanForm').onclick=()=>openScanner('inventory');
$('scanSale').onclick=()=>openScanner('sales');
$('closeScanner').onclick=()=>{$('scanner').hidden=true;stopScan?.();stopScan=null;};
$('manualSearch').onclick=()=>{
 const value=$('manualCode').value.trim(),p=findProductByScan(products,value);
 if(p){$('scanner').hidden=true;stopScan?.();stopScan=null;if(scannerTarget==='sales'){view('sales');addToCart(p);}else editProduct(p.id);}
 else {updateScannedCode(value);$('scanStatus').textContent='No se encontró ese código en el catálogo.';}
};
$('createScannedProduct').onclick=()=>{
 const value=$('manualCode').value.trim();if(!value)return;
 stopScan?.();stopScan=null;$('scanner').hidden=true;
 resetEditor();$('pBarcode').value=value;$('pQr').value=value;view('productForm');
};
$('scanPhoto').onchange=async e=>{
 const file=e.target.files?.[0];if(!file)return;
 try{const value=await decodeImageFile(file);updateScannedCode(value);$('scanStatus').textContent=findProductByScan(products,value)?'Artículo encontrado en la fotografía. Pulsa «Buscar artículo».':'Código detectado en la fotografía. Puedes crear la ficha con este código.';}
 catch(err){$('scanStatus').textContent=err.message||'No se pudo leer el código de la fotografía.';}
 finally{e.target.value='';}
};

/* Fichas de costo: almacenamiento separado, sin tocar el libro contable. */
const COST_SHEET_KEY='comerciante-cost-sheets';
let costSheets=(()=>{try{const value=JSON.parse(localStorage.getItem(COST_SHEET_KEY)||'[]');return Array.isArray(value)?value:[];}catch{return [];}})();
const csFields={purchaseTotal:'csPurchase',transport:'csTransport',handling:'csHandling',packaging:'csPackaging',otherCosts:'csOther',yieldUnits:'csYield',targetMargin:'csMargin'};
function costSheetInput(){const values={};for(const [key,id] of Object.entries(csFields))values[key]=Number($(id).value);return values;}
function renderCostSheetCalculation(){try{const r=calculateCostSheet(costSheetInput());$('csTotal').textContent=money(r.totalCost);$('csUnitCost').textContent=money(r.unitCost);$('csSalePrice').textContent=money(r.salePrice);$('csProfit').textContent=money(r.unitProfit);$('csActualMargin').textContent=money(r.actualMargin)+' %';$('csError').hidden=true;return r;}catch(e){$('csError').textContent=e.message;$('csError').hidden=false;return null;}}
function renderCostSheetHistory(){const box=$('costSheetHistory');if(!box)return;box.innerHTML=costSheets.length?costSheets.slice().reverse().map(x=>`<article class="cost-history"><div><b>${esc(x.name)}</b><small>${esc(x.code||'Sin código')} · ${esc(x.unit)} · ${esc(String(x.createdAt||'').slice(0,10))}</small></div><div><small>Costo unitario</small><strong>${money(x.unitCost)}</strong></div><div><small>Precio sugerido</small><strong>${money(x.salePrice)}</strong></div></article>`).join(''):'<p class="muted">Todavía no hay fichas guardadas.</p>';}
Object.values(csFields).forEach(id=>$(id).addEventListener('input',renderCostSheetCalculation));
$('costSheetForm').addEventListener('submit',e=>{e.preventDefault();try{const result=renderCostSheetCalculation();if(!result)return;const sheet=createCostSheet({name:$('csName').value,code:$('csCode').value,unit:$('csUnit').value,...costSheetInput()});costSheets.push(sheet);localStorage.setItem(COST_SHEET_KEY,JSON.stringify(costSheets));renderCostSheetHistory();alert('Ficha de costo guardada. No se modificó la contabilidad ni el inventario.');}catch(err){alert(err.message);}});
$('costSheetForm').addEventListener('reset',()=>setTimeout(renderCostSheetCalculation,0));
renderCostSheetCalculation();


/* ONAT TCP: estimación fiscal y obligaciones registradas en el libro diario/mayor. */
const TAX_PROFILE_KEY='comerciante-tcp-tax-profile';
let taxProfile=(()=>{try{return JSON.parse(localStorage.getItem(TAX_PROFILE_KEY)||'{}')||{};}catch{return {};}})();
let lastTaxEstimate=null;
function renderTaxModule(){
 const currentMonth=today().slice(0,7);
 const monthSales=book.sales.filter(x=>String(x.date||'').startsWith(currentMonth)).reduce((n,x)=>n+Number(x.total||0),0)/100;
 if(!$('taxMonthGross').value)$('taxMonthGross').value=monthSales.toFixed(2);
 $('taxActivity').value=taxProfile.activity||'';
 $('taxPeriod').value ||= today().slice(0,7);
 $('taxMonth').value ||= today().slice(0,7);
 $('taxObligationDate').value ||= today();
 const year=today().slice(0,4);
 const yearSales=book.sales.filter(x=>String(x.date||'').startsWith(year)).reduce((n,x)=>n+Number(x.total||0),0)/100;
 const yearCogs=book.sales.filter(x=>String(x.date||'').startsWith(year)).reduce((n,x)=>n+Number(x.cogs||0),0)/100;
 const yearExpenses=book.expenses.filter(x=>String(x.date||'').startsWith(year)).reduce((n,x)=>n+Number(x.value||0),0)/100;
 if(!$('taxGross').value)$('taxGross').value=yearSales.toFixed(2);
 if(!$('taxExpenses').value)$('taxExpenses').value=(yearCogs+yearExpenses).toFixed(2);
 $('taxAdvances').value=((book.taxPayments||[]).filter(x=>x.code==='IRP-ANTICIPO'&&String(x.date||'').startsWith(year)).reduce((n,x)=>n+Number(x.value||0),0)/100).toFixed(2);
 renderTaxObligations();
}
$('saveTaxProfile').onclick=()=>{taxProfile={activity:$('taxActivity').value.trim()};localStorage.setItem(TAX_PROFILE_KEY,JSON.stringify(taxProfile));alert('Perfil tributario guardado.');};
$('taxAnnualForm').onsubmit=e=>{e.preventDefault();try{
 lastTaxEstimate=calculateTcpAnnualTax({grossIncome:Number($('taxGross').value),businessExpenses:Number($('taxExpenses').value),documentedExpenses:Number($('taxDocumented').value),otherDeductions:Number($('taxOtherDeductions').value),advances:Number($('taxAdvances').value),withholdings:Number($('taxWithholdings').value),approvedIncentiveCredit:Number($('taxApprovedIncentive').value),earlyPayment:$('taxEarlyBonus').checked});
 const r=lastTaxEstimate,el=$('taxAnnualResult');el.hidden=false;
 el.innerHTML='<h3>Resultado orientativo · CUP</h3><div class="reportgrid">'+[['Ingresos brutos',r.grossIncome],['Mínimo exento',r.minimumExempt],['Gastos deducibles',r.deductibleExpenses],['Otras deducciones',r.otherDeductions],['Base imponible',r.taxableBase],['Impuesto antes de bonificación',r.taxBeforeBonus],['Bonificación por pronto pago',r.bonus],['Incentivos fiscales aprobados',r.approvedIncentiveCredit],['Cuotas y retenciones',r.credits],['Saldo estimado',r.balance],['Crédito a favor',r.excessCredits]].map(([k,v])=>'<article class="metric"><small>'+k+'</small><strong>'+money(v)+'</strong></article>').join('')+'</div><p class="muted">Gastos justificados: '+(r.evidenceRatio*100).toFixed(1)+'% · Escala progresiva aplicada por tramos.</p>'+(r.warning?'<p class="form-error">'+esc(r.warning)+'</p>':'')+'<p class="muted">No es una declaración oficial. Verifica límites de gastos, ingresos no incluidos y anticipos con tu ONAT.</p><button type="button" id="taxPostAnnual">Registrar saldo estimado como obligación</button>';
 $('taxPostAnnual').onclick=()=>{if(r.balance<=0)return alert('No existe saldo estimado pendiente para registrar.');if(!confirm('¿Registrar '+money(r.balance)+' CUP como obligación estimada de IRP? Verifica antes que el cálculo coincida con tu liquidación.'))return;try{const doc=registerTaxObligation(book,{date:today(),code:'IRP-ANUAL',description:'Impuesto sobre Ingresos Personales TCP · estimación anual',period:today().slice(0,4),value:r.balance});saveBook();renderTaxObligations();alert('Obligación registrada: '+doc);}catch(err){alert(err.message);}};
 }catch(err){alert(err.message);}};

$('taxMonthlyForm').onsubmit=e=>{e.preventDefault();try{const r=calculateTcpMonthlyTaxes({grossIncome:Number($('taxMonthGross').value),exemptCommissionIncome:Number($('taxExemptCommissions').value),electronicPayment:$('taxElectronic').checked});const period=$('taxMonth').value;const box=$('taxMonthlyResult');box.innerHTML=[['Impuesto ventas/servicios · 10%',r.salesServicesTax],['IRP anticipado · 5% sobre exceso de 3 260 CUP',r.incomeTaxAdvance],['Bonificación electrónica · 3%',r.totalBonus],['Total mensual estimado',r.totalAfterBonus]].map(([k,v])=>'<article class="metric"><small>'+k+'</small><strong>'+money(v)+'</strong></article>').join('')+'<p class="muted">Ingresos gravados para ventas/servicios: '+money(r.taxableSalesServicesIncome)+' CUP. IRP anticipado calculado sobre ingresos totales del mes por encima de 3 260 CUP.</p><button type="button" id="postMonthlySalesTax">Registrar ventas/servicios</button> <button type="button" id="postMonthlyAdvanceTax">Registrar anticipo IRP</button>';const add=(code,desc,value)=>{if(value<=0)return alert('El importe es cero; no se creó obligación.');const doc=registerTaxObligation(book,{date:today(),code,description:desc,period,value});saveBook();renderTaxObligations();alert('Obligación registrada: '+doc);};$('postMonthlySalesTax').onclick=()=>add('VENTAS-SERVICIOS','Impuesto mensual sobre ventas y servicios · TCP',r.salesServicesTax);$('postMonthlyAdvanceTax').onclick=()=>add('IRP-ANTICIPO','Pago anticipado mensual de IRP · TCP',r.incomeTaxAdvance);}catch(err){alert(err.message);}};

$('taxSocialForm').onsubmit=e=>{e.preventDefault();try{const r=calculateTcpSocialSecurity({selectedMonthlyBase:Number($('taxSocialBase').value),months:Number($('taxSocialMonths').value)});$('taxSocialResult').innerHTML=[['Base mensual seleccionada',r.selectedMonthlyBase],['Contribución mensual · 20%',r.monthlyContribution],['Total del período',r.periodContribution]].map(([k,v])=>'<article class="metric"><small>'+k+'</small><strong>'+money(v)+'</strong></article>').join('')+'<button type="button" id="postSocialTax">Registrar obligación trimestral</button>';$('postSocialTax').onclick=()=>{const doc=registerTaxObligation(book,{date:today(),code:'SEG-SOCIAL-TCP',description:'Contribución especial de Seguridad Social · titular TCP',period:today().slice(0,7),value:r.periodContribution});saveBook();renderTaxObligations();alert('Obligación registrada: '+doc);};}catch(err){alert(err.message);}};
function renderTaxObligations(){const rows=book.taxObligations||[];$('taxObligationList').innerHTML=rows.length?'<h3>Libro de obligaciones</h3><div class="tablewrap"><table><thead><tr><th>Fecha / período</th><th>Concepto</th><th>Determinado</th><th>Pagado</th><th>Pendiente</th><th>Acción</th></tr></thead><tbody>'+rows.slice().reverse().map(x=>'<tr><td>'+esc(x.date)+'<br>'+esc(x.period)+'</td><td>'+esc(x.description)+'<br><small>'+esc(x.id)+'</small></td><td>'+money(x.value/100)+'</td><td>'+money(x.paid/100)+'</td><td>'+money(x.balance/100)+'</td><td>'+(x.balance>0?'<button type="button" data-taxpay="'+esc(x.id)+'">Registrar pago</button>':'Pagado')+'</td></tr>').join('')+'</tbody></table></div>':'<p class="muted">Todavía no hay obligaciones tributarias registradas.</p>';
 document.querySelectorAll('[data-taxpay]').forEach(b=>b.onclick=()=>{const ob=rows.find(x=>x.id===b.dataset.taxpay);if(!ob)return;const amountValue=prompt('Saldo pendiente: '+money(ob.balance/100)+' CUP. Importe del pago:');if(amountValue===null)return;const value=Number(amountValue);const method=prompt('Forma de pago: escribe Efectivo, Transferencia o Tarjeta','Transferencia')||'Transferencia';const electronicPayment=confirm('¿Se pagó por un canal electrónico elegible para la bonificación del 3%?');try{const doc=payTaxObligation(book,{date:today(),obligationId:ob.id,value,method,electronicPayment});saveBook();renderTaxObligations();alert('Pago registrado en contabilidad: '+doc);}catch(err){alert(err.message);}});
}
$('taxObligationForm').onsubmit=e=>{e.preventDefault();try{const doc=registerTaxObligation(book,{date:$('taxObligationDate').value,code:$('taxCode').value,description:$('taxDescription').value||$('taxCode').selectedOptions[0].textContent,period:$('taxPeriod').value,value:Number($('taxObligationValue').value)});saveBook();e.target.reset();$('taxObligationDate').value=today();$('taxPeriod').value=today().slice(0,7);renderTaxObligations();alert('Obligación incorporada al libro diario y mayor: '+doc);}catch(err){alert(err.message);}};

if('serviceWorker' in navigator && location.protocol.startsWith('http'))navigator.serviceWorker.register('./sw.js').catch(()=>{});
if(currentUser)load().catch(e=>alert('No se pudo abrir el almacenamiento local: '+e.message));
