import QRCode from 'qrcode';
import { Capacitor } from '@capacitor/core';
import { CapacitorBarcodeScanner } from '@capacitor/barcode-scanner';
// Android usa el escáner nativo ZXing para evitar las limitaciones de cámara del WebView.
import JsBarcode from 'jsbarcode';
import { calculateCostSheet, createCostSheet } from './cost-sheet.js';
import { calculateBreakEven } from './break-even.js';
import { createProduct, upsertProduct, findProductByScan, nextInternalSku, validateImageFile, startCameraScanner, decodeImageFile, expiryStatus, consumeExpiryLots, assertPerishableSaleAllowed } from './catalog.js';
import { createBook, addProduct, updateProductMaster, sale, saleCart, purchase, expense, dailyIPV, saveDailyClosing, trialBalance } from './accounting.js';
import { listProductsLocal, saveProductLocal, deleteProductLocal, replaceProductsLocal } from './local-store.js';
import { validateBackupPayload } from './backup-core.js';
import { downloadLedgerExcel } from './ledger-excel.js';
import { buildBusinessReport, downloadBusinessReportExcel } from './business-reports.js';
import { calculateTcpAnnualTax, calculateTcpMonthlyTaxes, calculateTcpSocialSecurity, TCP_TAX_RULES } from './tax-core.js';
import { registerTaxObligation, payTaxObligation } from './accounting.js';
import { PERMISSIONS, ROLE_LABELS, DEFAULT_ROLES, can, validateUserList, hashPassword, verifyPassword, makeUser } from './roles-core.js';
import { initializeStoreRegistry, addStore, STORE_REGISTRY_KEY, ACTIVE_STORE_KEY, scopedStoreKey } from './stores-core.js';

const $ = id => document.getElementById(id);
const brandSplash=$('brandSplash');
if(brandSplash){
 const enterButton=$('enterFromSplash');
 const hideBrandSplash=()=>{brandSplash.classList.add('is-hidden');window.setTimeout(()=>brandSplash.remove(),350);};
 enterButton?.addEventListener('click',hideBrandSplash,{once:true});
}
const storeState = initializeStoreRegistry(localStorage);
let storeRegistry = storeState.registry;
let activeStoreId = storeState.activeId;
globalThis.__COMERCIANTE_STORE_ID__ = activeStoreId;
const storeGet = key => localStorage.getItem(scopedStoreKey(activeStoreId, key));
const storeSet = (key, value) => localStorage.setItem(scopedStoreKey(activeStoreId, key), value);
function renderStoreSelector(){const select=$('storeSelector');if(!select)return;select.replaceChildren(...storeRegistry.stores.map(s=>{const option=document.createElement('option');option.value=s.id;option.textContent=s.name;return option;}));select.value=activeStoreId;select.disabled=storeRegistry.stores.length<2;const add=$('addStore');if(add)add.disabled=storeRegistry.stores.length>=3;}
$('storeSelector')?.addEventListener('change',e=>{const next=e.target.value;if(!storeRegistry.stores.some(s=>s.id===next))return;if(!confirm('Cambiar de tienda. Se abrirán sus datos independientes. ¿Continuar?')){e.target.value=activeStoreId;return;}localStorage.setItem(ACTIVE_STORE_KEY,next);location.reload();});
$('addStore')?.addEventListener('click',()=>{try{const name=prompt('Nombre de la nueva tienda (máximo 3 en total):');if(name===null)return;storeRegistry=addStore(storeRegistry,name);localStorage.setItem(STORE_REGISTRY_KEY,JSON.stringify(storeRegistry));const created=storeRegistry.stores[storeRegistry.stores.length-1];localStorage.setItem(ACTIVE_STORE_KEY,created.id);location.reload();}catch(err){alert(err.message);}});
renderStoreSelector();
const today = () => { const d=new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };
let products = [], currentImage = null, stopScan = null, scannerTarget = 'inventory';
const SELLERS_KEY='comerciante-sellers-v1';
let sellers=(()=>{try{const v=JSON.parse(storeGet(SELLERS_KEY)||'[]');return Array.isArray(v)?v:[];}catch{return [];}})();
const saveSellers=()=>storeSet(SELLERS_KEY,JSON.stringify(sellers));
function renderSellers(){const list=$('sellerList');if(!list)return;list.innerHTML=sellers.length?sellers.map(x=>'<article class="invoice-row"><div><b>'+esc(x.name)+'</b><small>'+esc(x.code||'Sin código')+' · '+(x.active?'Activo':'Inactivo')+'</small></div><button type="button" data-seller-toggle="'+esc(x.id)+'">'+(x.active?'Desactivar':'Activar')+'</button></article>').join(''):'<p class="muted">No hay vendedores registrados.</p>';document.querySelectorAll('[data-seller-toggle]').forEach(b=>b.onclick=()=>{const x=sellers.find(v=>v.id===b.dataset.sellerToggle);if(!x)return;x.active=!x.active;saveSellers();renderSellers();renderSellerOptions();});}
function renderSellerOptions(){const el=$('posSeller');if(!el)return;const selected=el.value;const available=sellers.filter(x=>x.active&&(currentUser?.role!=='seller'||x.id===currentUser.sellerId));el.innerHTML='<option value="">Sin asignar</option>'+available.map(x=>'<option value="'+esc(x.id)+'">'+esc(x.name)+'</option>').join('');if(currentUser?.role==='seller'){el.value=available.some(x=>x.id===currentUser.sellerId)?currentUser.sellerId:'';el.disabled=true;}else{el.disabled=false;if(available.some(x=>x.id===selected))el.value=selected;}}
$('sellerForm')?.addEventListener('submit',e=>{e.preventDefault();const name=$('sellerName').value.trim(),code=$('sellerCode').value.trim();if(!name)return alert('Escribe el nombre del vendedor.');if(sellers.some(x=>x.name.toLocaleLowerCase()===name.toLocaleLowerCase()))return alert('Ya existe un vendedor con ese nombre.');if(code&&sellers.some(x=>x.code.toLocaleLowerCase()===code.toLocaleLowerCase()))return alert('Ese código ya está asignado.');sellers.push({id:crypto.randomUUID(),name,code,active:true,createdAt:new Date().toISOString()});saveSellers();e.target.reset();renderSellers();renderSellerOptions();renderUserSellerOptions();});

let book = JSON.parse(storeGet('comerciante-book') || 'null') || createBook({date:today()});
const saveBook = () => storeSet('comerciante-book', JSON.stringify(book));
const money = n => new Intl.NumberFormat('es-ES',{minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(n||0));
const esc = s => String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

const AUTH_ENABLED_KEY='comerciante-auth-enabled-v1';const AUTH_DEFAULT_OFF_MIGRATION='comerciante-auth-default-off-v1';if(localStorage.getItem(AUTH_DEFAULT_OFF_MIGRATION)!=='1'){localStorage.setItem(AUTH_ENABLED_KEY,'0');localStorage.setItem(AUTH_DEFAULT_OFF_MIGRATION,'1');}const authEnabled=()=>localStorage.getItem(AUTH_ENABLED_KEY)==='1';
const USERS_KEY='comerciante-users-v1';let users=(()=>{try{return JSON.parse(localStorage.getItem(USERS_KEY)||'[]')}catch{return []}})();let currentUser=null;
const saveUsers=()=>{validateUserList(users);localStorage.setItem(USERS_KEY,JSON.stringify(users));};
const viewPermission={dashboard:'dashboard.view',statistics:'reports.view',products:'products.view',productForm:'products.manage',costSheets:'products.view',perishables:'products.view',invoices:'sales.view',sales:'sales.view',sellers:'sellers.view',purchases:'purchases.view',expenses:'expenses.view',reports:'reports.view',ledger:'ledger.view',tax:'tax.view',backup:'backup.manage',connections:'connections.manage',users:'users.manage',settings:'users.manage'};
const permNames={'dashboard.view':'Ver resumen','products.view':'Ver artículos','products.manage':'Administrar inventario','sales.view':'Ver ventas','sales.create':'Registrar ventas','sales.refund':'Anular/devolver ventas','sellers.view':'Ver vendedores','sellers.manage':'Administrar vendedores','purchases.view':'Ver compras','purchases.manage':'Registrar compras','expenses.view':'Ver gastos','expenses.manage':'Registrar gastos','cash.close':'Cerrar caja','reports.view':'Ver IPV e informes','ledger.view':'Ver libro mayor','tax.view':'Ver ONAT','backup.manage':'Gestionar copias','connections.manage':'Gestionar conexiones','users.manage':'Administrar usuarios'};
function setAuthMode(setup){
 $('authTitle').textContent=setup?'Crear administrador principal':'Iniciar sesión';
 $('authHelp').textContent=setup?'Completa los cuatro campos para crear la cuenta que controlará todos los accesos.':'Introduce tu usuario y contraseña.';
 $('setupNameWrap').hidden=!setup;$('setupConfirmWrap').hidden=!setup;
 $('setupName').required=setup;$('authConfirm').required=setup;
 $('authUsername').minLength=3;$('authUsername').maxLength=32;$('authUsername').pattern='[A-Za-z0-9._-]{3,32}';
 $('authPassword').minLength=setup?10:0;
 $('authPassword').autocomplete=setup?'new-password':'current-password';
 $('authSubmit').textContent=setup?'Crear administrador':'Entrar';
 $('authHint').textContent=setup?'Usuario: 3–32 caracteres (letras, números, punto, guion o guion bajo). Contraseña: mínimo 10 caracteres.':'';
}
function renderUserSellerOptions(selected=''){const el=$('newUserSeller');if(!el)return;el.innerHTML='<option value="">Selecciona el vendedor vinculado</option>'+sellers.filter(x=>x.active).map(x=>'<option value="'+esc(x.id)+'">'+esc(x.name)+'</option>').join('');if(sellers.some(x=>x.id===selected&&x.active))el.value=selected;}
function renderPermissionChecks(){ $('customPermissions').innerHTML='<b>Permisos personalizados</b><div class="permission-list">'+PERMISSIONS.map(p=>'<label class="checkline"><input type="checkbox" value="'+p+'"> '+permNames[p]+'</label>').join('')+'</div>'; }
let editingUserId=null;
function resetUserForm(){editingUserId=null;$('userForm').reset();$('newUsername').disabled=false;$('newUserPassword').required=true;$('newUserPassword').minLength=10;$('userFormTitle').textContent='Crear usuario';$('userSubmit').textContent='Crear usuario';$('cancelUserEdit').hidden=true;$('newUserRole').dispatchEvent(new Event('change'));}
function renderUsers(){const el=$('userList');if(!el)return;el.innerHTML=users.map(u=>'<article class="invoice-row"><div><b>'+esc(u.name)+'</b><small>@'+esc(u.username)+' · '+ROLE_LABELS[u.role]+' · '+(u.active?'Activo':'Inactivo')+' · '+u.permissions.length+' permisos</small></div><div class="actions"><button type="button" data-user-edit="'+esc(u.id)+'" '+(u.id===currentUser?.id?'disabled':'')+'>Editar</button><button type="button" data-user-toggle="'+esc(u.id)+'" '+(u.id===currentUser?.id?'disabled':'')+'>'+(u.active?'Desactivar':'Activar')+'</button></div></article>').join('')||'<p class="muted">No hay usuarios.</p>';document.querySelectorAll('[data-user-edit]').forEach(b=>b.onclick=()=>{const u=users.find(x=>x.id===b.dataset.userEdit);if(!u||u.id===currentUser?.id)return;editingUserId=u.id;$('newUserName').value=u.name;$('newUsername').value=u.username;$('newUsername').disabled=true;$('newUserRole').value=u.role;$('newUserPassword').value='';$('newUserPassword').required=false;$('newUserPassword').minLength=0;$('userFormTitle').textContent='Editar usuario · '+u.username;$('userSubmit').textContent='Guardar cambios';$('cancelUserEdit').hidden=false;$('newUserRole').dispatchEvent(new Event('change'));renderUserSellerOptions(u.sellerId||'');$('customPermissions').querySelectorAll('input[type=checkbox]').forEach(c=>c.checked=u.permissions.includes(c.value));$('userForm').scrollIntoView({behavior:'smooth',block:'start'});});document.querySelectorAll('[data-user-toggle]').forEach(b=>b.onclick=()=>{const u=users.find(x=>x.id===b.dataset.userToggle);if(!u)return;if(u.role==='admin'&&u.active&&users.filter(x=>x.role==='admin'&&x.active).length===1)return alert('No puedes desactivar el último administrador.');u.active=!u.active;saveUsers();renderUsers();});}
function canOpenView(name){return name==='reports'?(can(currentUser,'reports.view')||can(currentUser,'cash.close')):(!viewPermission[name]||can(currentUser,viewPermission[name]));}
function applyAccess(){
 document.body.classList.remove('locked');$('authGate').hidden=true;
 document.querySelectorAll('.nav').forEach(b=>{b.hidden=!canOpenView(b.dataset.view);});
 let label=$('currentSession');
 if(!label){label=document.createElement('span');label.id='currentSession';label.className='pill';$('connection').replaceWith(label);}
 let action=$('securityAction');
 if(!action){action=document.createElement('button');action.id='securityAction';action.type='button';document.querySelector('header').append(action);}
 if(authEnabled()){
  action.textContent='Cerrar sesión';
  action.onclick=()=>{currentUser=null;document.body.classList.add('locked');$('authGate').hidden=false;$('authPassword').value='';$('authUsername').value='';setAuthMode(false);};
  label.textContent=currentUser.name+' · '+ROLE_LABELS[currentUser.role];
 }else{
  label.textContent='Acceso local sin contraseña';
  action.textContent='Activar contraseña';
  action.onclick=()=>{localStorage.setItem(AUTH_ENABLED_KEY,'1');currentUser=null;if(authEnabled()){
 document.body.classList.add('locked');$('authGate').hidden=false;setAuthMode(!users.length);
}else{
 currentUser={id:'local-owner',username:'local',name:'Administrador local',role:'admin',permissions:[...PERMISSIONS],active:true};
 applyAccess();
}$('authPassword').value='';$('authUsername').value='';$('setupName').value='';};
 }
}
function blockUnauthorized(e){if(!currentUser)return;const t=e.target.closest('button,input[type=submit],form');if(!t)return;let p=null;const sec=t.closest('.view');if(t.matches('form'))p=({userForm:'users.manage',sellerForm:'sellers.manage',productEditor:'products.manage',purchaseForm:'purchases.manage',expenseForm:'expenses.manage',costSheetForm:'products.manage',taxObligationForm:'tax.view',taxAnnualForm:'tax.view',taxMonthlyForm:'tax.view',taxSocialForm:'tax.view'})[t.id]||null;else if(['newProduct','deleteProduct','makeQr','makeBar','scanForm','scanOpen'].includes(t.id))p='products.manage';else if(t.id==='completeSale'||t.id==='scanSale'||t.id==='clearCart')p='sales.create';else if(t.id==='runReport')p=can(currentUser,'reports.view')?'reports.view':'cash.close';else if(t.id==='saveClosing')p='cash.close';else if(t.dataset.userToggle||t.dataset.userEdit)p='users.manage';else if(t.dataset.sellerToggle)p='sellers.manage';else if(['exportBackup','importBackup','emailBackup'].includes(t.id))p='backup.manage';else if(t.dataset.view)p=viewPermission[t.dataset.view];else if(t.dataset.go)p=viewPermission[t.dataset.go];if(!p&&sec)p=viewPermission[sec.id];if(p&&!can(currentUser,p)){e.preventDefault();e.stopImmediatePropagation();alert('Tu usuario no tiene permiso para realizar esta acción.');}}
document.addEventListener('click',blockUnauthorized,true);document.addEventListener('submit',blockUnauthorized,true);
$('newUserRole').addEventListener('change',()=>{$('customPermissions').hidden=$('newUserRole').value!=='custom';$('newUserSellerWrap').hidden=$('newUserRole').value!=='seller';});renderPermissionChecks();renderUserSellerOptions();
$('cancelUserEdit').addEventListener('click',resetUserForm);
$('userForm').addEventListener('submit',async e=>{e.preventDefault();try{const role=$('newUserRole').value,username=$('newUsername').value.trim(),sellerId=$('newUserSeller').value,permissions=role==='custom'?[...$('customPermissions').querySelectorAll('input:checked')].map(x=>x.value):role==='admin'?[...PERMISSIONS]:[...(DEFAULT_ROLES[role]||[])];if(editingUserId){const u=users.find(x=>x.id===editingUserId);if(!u||u.id===currentUser?.id)throw new Error('No se puede editar esta sesión.');if(role==='custom'&&!permissions.length)throw new Error('Selecciona al menos un permiso para el rol personalizado.');if(role==='seller'&&!sellerId)throw new Error('Vincula esta cuenta con un vendedor activo.');const next={...u,name:$('newUserName').value.trim(),role,permissions,sellerId:role==='seller'?sellerId:null};if($('newUserPassword').value)Object.assign(next,await hashPassword($('newUserPassword').value));const index=users.findIndex(x=>x.id===editingUserId);users[index]=next;saveUsers();resetUserForm();renderUsers();alert('Usuario actualizado correctamente. Debe iniciar sesión nuevamente para aplicar los cambios.');}else{if(users.some(u=>u.username.toLowerCase()===username.toLowerCase()))throw new Error('Ese usuario ya existe.');if(role==='custom'&&!permissions.length)throw new Error('Selecciona al menos un permiso para el rol personalizado.');if(role==='seller'&&!sellerId)throw new Error('Vincula esta cuenta con un vendedor activo.');const cred=await hashPassword($('newUserPassword').value);users.push(makeUser({id:crypto.randomUUID(),username,name:$('newUserName').value,role,permissions,sellerId:role==='seller'?sellerId:undefined,...cred}));saveUsers();resetUserForm();renderUsers();alert('Usuario creado correctamente.');}}catch(err){alert(err.message);}});
$('authForm').addEventListener('submit',async e=>{
 e.preventDefault();const submit=$('authSubmit');$('authError').textContent='';
 if(submit.disabled)return;submit.disabled=true;submit.textContent='Procesando…';
 try{
  const username=$('authUsername').value.trim(),password=$('authPassword').value;
  if(!users.length){
   const name=$('setupName').value.trim();
   if(!name)throw new Error('Escribe el nombre del administrador.');
   if(!/^[A-Za-z0-9._-]{3,32}$/.test(username))throw new Error('El usuario debe tener entre 3 y 32 caracteres: letras, números, punto, guion o guion bajo.');
   if(password.length<10)throw new Error('La contraseña debe tener al menos 10 caracteres.');
   if(password!==$('authConfirm').value)throw new Error('Las contraseñas no coinciden.');
   if(!globalThis.crypto?.subtle)throw new Error('Este dispositivo no permite crear la clave segura. Actualiza Android System WebView y vuelve a abrir la aplicación.');
   const cred=await hashPassword(password);
   const u=makeUser({id:globalThis.crypto.randomUUID?crypto.randomUUID():Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join(''),username,name,role:'admin',permissions:[...PERMISSIONS],...cred});
   users=[u];saveUsers();currentUser=u;
  }else{
   const u=users.find(x=>x.username.toLowerCase()===username.toLowerCase()&&x.active);
   if(!u||!await verifyPassword(password,u))throw new Error('Usuario o contraseña incorrectos.');
   currentUser=u;
  }
  applyAccess();renderUsers();
  try{await load();}catch(loadError){console.error('COMERCIANTE: error al cargar los datos',loadError);alert('Acceso correcto. Algunos datos no pudieron cargarse: '+(loadError?.message||loadError));}
 }catch(err){$('authError').textContent=err?.message||'No se pudo completar la configuración. Revisa los datos e inténtalo de nuevo.';}
 finally{submit.disabled=false;submit.textContent=users.length?'Entrar':'Crear administrador';}
});
if(authEnabled()){document.body.classList.add('locked');$('authGate').hidden=false;setAuthMode(!users.length);}else{currentUser={id:'local-owner',username:'local',name:'Administrador local',role:'admin',permissions:[...PERMISSIONS],active:true};applyAccess();}

function view(name){if(!canOpenView(name)){alert('No tienes permiso para abrir este módulo.');return;}document.querySelectorAll('.view').forEach(x=>x.classList.toggle('active',x.id===name));document.querySelectorAll('.nav').forEach(x=>x.classList.toggle('active',x.dataset.view===name));window.scrollTo(0,0);if(name==='products')renderProducts();if(name==='costSheets')renderCostSheetHistory();if(name==='perishables')renderPerishables();if(name==='invoices')renderInvoices();if(name==='sales')renderSales();if(name==='purchases')renderPurchases();if(name==='expenses')renderExpenses();if(name==='dashboard')renderDashboard();if(name==='statistics')renderStatistics();if(name==='ledger')renderLedger();if(name==='tax')renderTaxModule();if(name==='sellers')renderSellers();if(name==='users')renderUsers();}
const sideNav=$('sideNavigation'),sideToggle=$('sidebarToggle');if(sideToggle&&sideNav){sideToggle.addEventListener('click',()=>{const opened=document.body.classList.toggle('sidebar-open');sideToggle.setAttribute('aria-expanded',String(opened));sideToggle.setAttribute('aria-label',opened?'Cerrar menú lateral':'Abrir menú lateral');});sideNav.addEventListener('click',e=>{if(e.target.closest('.nav')&&window.matchMedia('(max-width: 760px)').matches){document.body.classList.remove('sidebar-open');sideToggle.setAttribute('aria-expanded','false');sideToggle.setAttribute('aria-label','Abrir menú lateral');}});}document.querySelectorAll('[data-view]').forEach(b=>b.addEventListener('click',()=>view(b.dataset.view)));
document.querySelectorAll('[data-go]').forEach(b=>b.addEventListener('click',()=>view(b.dataset.go)));
async function load(){renderSellerOptions();products=await listProductsLocal();for(const p of products){if(!book.products[p.sku])addProduct(book,{sku:p.sku,name:p.name,qty:p.stock,unitCost:p.cost,salePrice:p.price});else p.stock=book.products[p.sku].qty;await saveProductLocal(p);}saveBook();renderDashboard();if($('sales')?.classList.contains('active'))renderPosCatalog();}
function renderDashboard(){ $('statProducts').textContent=products.length;$('statStock').textContent=money(products.reduce((a,p)=>a+Number(p.stock||0),0));$('statSales').textContent=book.sales.length;const alerts=products.filter(p=>p.perishable).flatMap(p=>{const s=expiryStatus(p,today());return [...s.alerts.map(l=>({name:p.name,...l})),...(s.untracked>0?[{name:p.name,status:'SIN FECHA',qty:s.untracked}]:[])];});const expired=alerts.filter(x=>x.status==='VENCIDO').length,soon=alerts.filter(x=>x.status==='POR VENCER').length,untracked=alerts.filter(x=>x.status==='SIN FECHA').length;const box=$('expiryDashboard');if(box){box.hidden=!alerts.length;box.innerHTML=alerts.length?`<b>⚠ Control de vencimientos</b><p>${expired} vencido(s) · ${soon} próximo(s) a vencer · ${untracked} sin fecha</p><button type="button" id="openExpiry" class="primary">Revisar perecederos</button>`:'';const btn=$('openExpiry');if(btn)btn.onclick=()=>view('perishables');}}
function renderProducts(){const q=$('searchProduct').value.trim().toLowerCase();const list=products.filter(p=>[p.name,p.sku,p.barcode,p.qrValue].some(v=>String(v||'').toLowerCase().includes(q)));$('productList').innerHTML=list.length?list.map(p=>`<article class="product"><div>${p.image?`<img src="${p.image}" alt="">`:'<div class="placeholder">▦</div>'}</div><div class="details"><b>${esc(p.name)}</b><small>${esc(p.sku||'Sin SKU')} · Stock: ${money(p.stock)}</small><small>${esc(p.barcode||'Sin código de barras')}</small></div><div class="amount">${money(p.price)}</div><button data-edit="${esc(p.id)}">Editar</button></article>`).join(''):'<div class="panel muted">No hay artículos todavía. Pulsa «Nuevo» para comenzar.</div>';document.querySelectorAll('[data-edit]').forEach(b=>b.onclick=()=>editProduct(b.dataset.edit));}
$('searchProduct').addEventListener('input',renderProducts);
function resetEditor(){ $('productEditor').reset();$('pSku').disabled=false;$('pId').value='';$('pSku').value=nextInternalSku(products);$('pStock').value='0';$('pCost').value='0';$('pPrice').value='0';$('pMin').value='0';$('pImage').value='';$('pPerishable').checked=false;$('pIvaEnabled').checked=false;$('pIvaRate').value='0';currentImage=null;$('imagePreview').hidden=true;$('photoHint').hidden=false;$('qrPreview').hidden=true;$('barPreview').hidden=true;$('deleteProduct').hidden=true;$('formTitle').textContent='Nuevo artículo';$('pQr').value='';$('pBarcode').value=''; }
$('newProduct').onclick=()=>{resetEditor();view('productForm');};
function editProduct(id){const p=products.find(x=>x.id===id);if(!p)return;resetEditor();$('formTitle').textContent='Editar artículo';$('pId').value=p.id;$('pSku').disabled=true;$('pName').value=p.name;$('pDescription').value=p.description||'';$('pSku').value=p.sku;$('pBarcode').value=p.barcode||'';$('pQr').value=p.qrValue||'';$('pCost').value=p.cost;$('pPrice').value=p.price;$('pStock').value=p.stock;$('pMin').value=p.minStock;$('pCategory').value=p.category||'';$('pPerishable').checked=Boolean(p.perishable);$('pIvaEnabled').checked=Boolean(p.ivaEnabled);$('pIvaRate').value=String(p.ivaRate??0);currentImage=p.image||null;if(currentImage){$('imagePreview').src=currentImage;$('imagePreview').hidden=false;$('photoHint').hidden=true;}$('deleteProduct').hidden=false;view('productForm');}
$('pImage').onchange=async e=>{const f=e.target.files[0];if(!f)return;try{validateImageFile(f);currentImage=await new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(r.result);r.onerror=rej;r.readAsDataURL(f)});$('imagePreview').src=currentImage;$('imagePreview').hidden=false;$('photoHint').hidden=true;}catch(err){alert(err.message);e.target.value='';}};
$('makeQr').onclick=async()=>{let value=$('pQr').value.trim()||`COMERCIANTE:${$('pId').value||$('pSku').value}`;$('pQr').value=value;try{$('qrPreview').src=await QRCode.toDataURL(value,{width:300,margin:2});$('qrPreview').hidden=false;}catch(e){alert(e.message)}};
$('makeBar').onclick=()=>{const value=$('pBarcode').value.trim()||$('pSku').value.trim();if(!value){alert('Escribe primero un código interno o de barras');return;}if(!$('pBarcode').value)$('pBarcode').value=value;try{JsBarcode($('barPreview'),value,{format:'CODE128',displayValue:true,margin:8,height:65});$('barPreview').hidden=false;}catch(e){alert('No se pudo generar el código: '+e.message)}};
$('productEditor').onsubmit=async e=>{e.preventDefault();try{const id=$('pId').value||crypto.randomUUID();const input={id,name:$('pName').value,description:$('pDescription').value,sku:$('pSku').value.trim(),barcode:$('pBarcode').value.trim()||$('pSku').value.trim(),qrValue:$('pQr').value.trim()||('COMERCIANTE:'+$('pSku').value.trim()),image:currentImage,category:$('pCategory').value,cost:$('pCost').value,price:$('pPrice').value,stock:$('pStock').value,minStock:$('pMin').value,perishable:$('pPerishable').checked,ivaEnabled:$('pIvaEnabled').checked,ivaRate:Number($('pIvaRate').value||0),expiryLots:products.find(x=>x.id===id)?.expiryLots||[]};const next=upsertProduct(products,input);const p=next.find(x=>x.id===id);updateProductMaster(book,{sku:p.sku,name:p.name,qty:Number(p.stock),unitCost:Number(p.cost),salePrice:Number(p.price),date:today()});saveBook();await saveProductLocal(p);products=next;renderDashboard();view('products');}catch(err){alert(err.message)}};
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
function cartBreakdown(){return cart.reduce((tot,x)=>{const p=products.find(v=>v.sku===x.sku),base=Math.round(x.qty*x.price*100),rate=p?.ivaEnabled?Number(p.ivaRate||0):0,tax=rate?Math.round(base*rate/100):0;tot.subtotal+=base/100;tot.tax+=tax/100;return tot;},{subtotal:0,tax:0,get total(){return this.subtotal+this.tax;}});}
function cartSum(){return cartBreakdown().total;}
function renderCart(resetTender=false){
 $('cartLines').innerHTML=cart.length?cart.map((x,i)=>{const p=products.find(v=>v.sku===x.sku);return `<div class="cartline"><div class="cartdesc"><b>${esc(x.name||p?.name||x.sku)}</b><small>Stock: ${money(p?.stock||0)} · ${money(x.price)} c/u${p?.ivaEnabled?' · IVA '+Number(p.ivaRate||0)+'%':''}</small></div><label class="cartqty">Cant.<input data-cartqty="${i}" type="number" min="0.0001" step="0.0001" max="${p?.stock||0}" value="${x.qty}"></label><strong>${money(x.qty*x.price*(1+(p?.ivaEnabled?Number(p.ivaRate||0)/100:0)))}</strong><button type="button" data-remove="${i}" aria-label="Quitar">×</button></div>`}).join(''):'<p class="muted">Añade artículos para comenzar.</p>';
 const totals=cartBreakdown(),total=totals.total;$('cartSubtotal').textContent=money(totals.subtotal);$('cartTax').textContent=money(totals.tax);$('cartTotal').textContent=money(total);if($('posMethod').value==='Crédito')$('posReceived').value='0';else if(resetTender||!cart.length)$('posReceived').value=cart.length?total.toFixed(2):'0';$('posChange').textContent=money(Math.max(0,Number($('posReceived').value||0)-total));$('completeSale').disabled=!cart.length;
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
  if(currentUser?.role==='seller'&&!sellers.some(x=>x.id===currentUser.sellerId&&x.active))throw new Error('Esta cuenta de vendedor no tiene una ficha activa vinculada. Solicita al administrador que la revise.');
  const date=$('saleDate').value,method=$('posMethod').value,total=cartSum(),tender=Number($('posReceived').value);
  if(!date||!Number.isFinite(tender)||tender<0)throw new Error('Revisa la fecha y el importe recibido.');
  if(method==='Crédito'&&tender!==0)throw new Error('Para ventas a crédito, el importe recibido debe ser cero.');
  if(method!=='Efectivo'&&tender>total+0.000001)throw new Error('El importe recibido no puede superar el total en cobros que no sean efectivo.');
  const applied=method==='Crédito'?0:Math.min(tender,total);
  for(const line of cart){const p=products.find(x=>x.sku===line.sku);if(!p||line.qty>Number(p.stock))throw new Error('Stock insuficiente para '+(p?.name||line.sku));if(p.perishable)assertPerishableSaleAllowed(p,line.qty,today());}
  const customer=$('posCustomer').value.trim(),warranty=$('posWarranty').value.trim();
  const selectedSeller=sellers.find(x=>x.id===$('posSeller').value&&x.active);
  const invoice=saleCart(book,{date,lines:cart.map(x=>{const p=products.find(v=>v.sku===x.sku);return {sku:x.sku,qty:x.qty,unitPrice:x.price,ivaEnabled:Boolean(p?.ivaEnabled),ivaRate:Number(p?.ivaRate||0)};}),received:tender,method,customer,warranty,seller:selectedSeller?.name||''});
  for(const line of cart){const p=products.find(x=>x.sku===line.sku);if(p.perishable)consumeExpiryLots(p,line.qty,today());p.stock=book.products[line.sku].qty;await saveProductLocal(p);}
  saveBook();renderDashboard();renderPosCatalog();
  const receiptId=invoice.id,change=invoice.change;
  $('receiptPrint').innerHTML=renderInvoiceReceipt(invoice);
  cart=[];renderCart();renderRecent();$('posSearch').focus();
  if(confirm('Venta registrada. ¿Imprimir comprobante?'))window.print();
 }catch(err){alert(err.message);}
};
function renderPerishables(){const rows=[];for(const p of products.filter(x=>x.perishable)){const s=expiryStatus(p,today());for(const lot of s.lots)rows.push({name:p.name,sku:p.sku,...lot});if(s.untracked>0)rows.push({name:p.name,sku:p.sku,batch:'Sin lote',expiry:'—',qty:s.untracked,status:'SIN FECHA',daysLeft:null});}rows.sort((a,b)=>(a.expiry||'9999').localeCompare(b.expiry||'9999'));$('expiryList').innerHTML=rows.length?rows.map(x=>`<article class="expiryrow"><div><b>${esc(x.name)}</b><small>${esc(x.sku)} · Lote: ${esc(x.batch||'—')}</small></div><div><b>${esc(x.expiry)}</b><small>${money(x.qty)} unidades</small></div><strong class="expiry-${x.status==='VIGENTE'?'ok':x.status==='POR VENCER'?'soon': 'bad'}">${x.status==='VIGENTE'?'Vigente':x.status==='POR VENCER'?'Vence en '+x.daysLeft+' días':x.status==='VENCIDO'?'VENCIDO':'Sin fecha'}</strong></article>`).join(''):'<p class="muted">No hay artículos perecederos registrados. Marca los artículos perecederos en su ficha para activar este control.</p>';}
function renderInvoices(){const q=$('invoiceSearch').value.trim().toLowerCase();const list=(book.invoices||[]).slice().reverse().filter(x=>[x.id,x.customer,x.date].some(v=>String(v||'').toLowerCase().includes(q)));$('invoiceList').innerHTML=list.length?list.map(x=>`<article class="invoice-row"><div><b>${esc(x.id)}</b><small>${esc(x.date)} · ${esc(x.customer||'Consumidor final')} · ${esc(x.method)}</small></div><strong>${money(x.total/100)}</strong><button type="button" data-print-invoice="${esc(x.id)}">Imprimir</button></article>`).join(''):'<p class="muted">No hay facturas que coincidan con la búsqueda.</p>';document.querySelectorAll('[data-print-invoice]').forEach(b=>b.onclick=()=>printInvoice(b.dataset.printInvoice));}
function renderInvoiceReceipt(invoice){
 const lines=(invoice.lines||[]).map(x=>`<tr><td>${esc(x.name||products.find(p=>p.sku===x.sku)?.name||x.sku)}<small>${esc(x.sku)}${x.taxRate?` · IVA ${x.taxRate}%`:''}</small></td><td class="receipt-qty">${money(x.qty)}</td><td class="receipt-money">${money(x.unitPrice/100)}</td><td class="receipt-money">${money(x.lineTotal/100)}</td></tr>`).join('');
 return `<article class="receiptinner"><header class="receipt-brand"><h2>COMERCIANTE</h2><p>FACTURA / COMPROBANTE DE VENTA</p></header><p><b>Factura:</b> ${esc(invoice.id)}<br><b>Fecha:</b> ${esc(invoice.date)}<br><b>Cliente:</b> ${esc(invoice.customer||'Consumidor final')}<br><b>Vendedor:</b> ${esc(invoice.seller||'Sin asignar')}</p><table class="receipt-table"><thead><tr><th>Artículo</th><th>Cant.</th><th>Precio</th><th>Importe</th></tr></thead><tbody>${lines}</tbody></table><p>Subtotal: ${money((invoice.subtotal??invoice.total)/100)} CUP<br>IVA: ${money((invoice.taxTotal||0)/100)} CUP</p><h3 class="receipt-total">TOTAL: ${money(invoice.total/100)} CUP</h3><p><b>Forma de pago:</b> ${esc(invoice.method)}<br><b>Recibido:</b> ${money(invoice.tender/100)} CUP<br><b>Aplicado:</b> ${money(invoice.received/100)} CUP<br>${invoice.method==='Efectivo'?'<b>Cambio:</b> '+money(invoice.change/100)+' CUP':'<b>Saldo pendiente:</b> '+money(invoice.balance/100)+' CUP'}</p>${invoice.warranty?'<p class="receipt-warranty"><b>Garantía / condiciones:</b><br>${esc(invoice.warranty)}</p>':''}<p class="receipt-thanks">Gracias por su compra.</p></article>`;
}
function printInvoice(id){const invoice=(book.invoices||[]).find(x=>x.id===id);if(!invoice)return alert('No se encontró la factura.');view('sales');$('receiptPrint').innerHTML=renderInvoiceReceipt(invoice);window.print();}
$('invoiceSearch').addEventListener('input',renderInvoices);
function renderRecent(){ $('recentSales').innerHTML=book.sales.slice(-8).reverse().map(s=>{const p=products.find(x=>x.sku===s.sku);return `<p>${esc(p?.name||s.sku)} · ${s.qty} · ${money(s.total/100)} · ${esc(s.date)}</p>`}).join('')||'<p class="muted">Todavía no hay ventas.</p>'; }


function renderStatistics(){
 refreshStatsSellers();
 const from=$('statsFrom').value,to=$('statsTo').value,seller=$('statsSeller').value;
 const report=buildBusinessReport(book,{from,to,seller});
 const s=report.summary;
 const metrics=[['Ventas (total con IVA)',s.sales],['Ventas netas',s.netSales],['IVA repercutido',s.ivaCollected],['Costo de ventas',s.cost],['Utilidad bruta',s.grossProfit],['Gastos',s.expenses],['Resultado operativo estimado',s.operatingResult],['Compras',s.purchases],['Unidades vendidas',s.unitsSold],['Valor del inventario',s.stockValue],['Entradas de caja',s.cashIn],['Salidas de caja',s.cashOut],['Flujo neto de caja',s.cashNet],['Operaciones de venta',s.saleCount]];
 $('statsMetrics').innerHTML=metrics.map(([k,v])=>'<article class="metric"><small>'+esc(k)+'</small><strong>'+((typeof v==='number'&&['Unidades vendidas','Operaciones de venta'].includes(k))?money(v):money(v)+' CUP')+'</strong></article>').join('');
 const table=(headers,rows)=>'<div class="tablewrap"><table><thead><tr>'+headers.map(h=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody>'+rows+'</tbody></table></div>';
 $('statsDaily').innerHTML=table(['Fecha','Ventas','Compras','Gastos','Utilidad bruta','Unidades'],report.daily.map(x=>'<tr><td>'+esc(x.date)+'</td><td>'+money(x.sales)+'</td><td>'+money(x.purchases||0)+'</td><td>'+money(x.expenses||0)+'</td><td>'+money(x.profit)+'</td><td>'+money(x.units)+'</td></tr>').join('')||'<tr><td colspan="6">Sin movimientos en el período.</td></tr>');
 const products=report.topProducts;
 $('statsProducts').innerHTML=table(['Artículo','Unidades vendidas','Ventas','Utilidad'],products.map(x=>'<tr><td>'+esc(x.product)+'</td><td>'+money(x.units)+'</td><td>'+money(x.sales)+' CUP</td><td>'+money(x.profit)+' CUP</td></tr>').join('')||'<tr><td colspan="4">Sin ventas en el período.</td></tr>');
 $('statsSellers').innerHTML=table(['Vendedor','Unidades','Ventas','Utilidad'],report.sellers.map(x=>'<tr><td>'+esc(x.seller)+'</td><td>'+money(x.units)+'</td><td>'+money(x.sales)+' CUP</td><td>'+money(x.profit)+' CUP</td></tr>').join('')||'<tr><td colspan="4">Sin ventas asignadas en el período.</td></tr>');
 $('statsExpenses').innerHTML=table(['Fecha','Concepto','Total','Pagado','Pendiente'],report.expenses.map(x=>'<tr><td>'+esc(x.date)+'</td><td>'+esc(x.description)+'</td><td>'+money(x.total)+'</td><td>'+money(x.paid)+'</td><td>'+money(x.payable)+'</td></tr>').join('')||'<tr><td colspan="5">Sin gastos en el período.</td></tr>');
 $('statsLowProducts').innerHTML=table(['Menor rotación','Unidades','Ventas'],[...products].sort((a,b)=>a.units-b.units).slice(0,10).map(x=>'<tr><td>'+esc(x.product)+'</td><td>'+money(x.units)+'</td><td>'+money(x.sales)+' CUP</td></tr>').join('')||'<tr><td colspan="3">Sin datos.</td></tr>');
}
['statsFrom','statsTo','statsSeller'].forEach(id=>$(id).addEventListener('change',renderStatistics));
$('statsRefresh').addEventListener('click',renderStatistics);
$('statsExport').addEventListener('click',async()=>{try{await downloadBusinessReportExcel(book,{from:$('statsFrom').value,to:$('statsTo').value,seller:$('statsSeller').value});}catch(e){alert('No se pudo exportar el informe: '+(e?.message||e));}});
$('statsFrom').value=new Date(new Date().getFullYear(),new Date().getMonth(),1).toISOString().slice(0,10);
$('statsTo').value=today();
function refreshStatsSellers(){const selected=$('statsSeller').value;const names=[...new Set((book.invoices||[]).map(x=>x.seller).filter(Boolean))];$('statsSeller').innerHTML='<option value="">Todos los vendedores</option>'+names.map(n=>'<option value="'+esc(n)+'">'+esc(n)+'</option>').join('');if(names.includes(selected))$('statsSeller').value=selected;}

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

// Conteo físico de billetes: sincroniza el total con el cierre de caja.
const cashCountInputs=[...document.querySelectorAll('.cash-denomination')];
const cashCountFormat=value=>new Intl.NumberFormat('es-ES',{minimumFractionDigits:2,maximumFractionDigits:2}).format(value)+' CUP';
function updateCashCount(){let total=0;for(const input of cashCountInputs){const denomination=Number(input.dataset.denomination)||0;const quantity=Math.max(0,Math.floor(Number(input.value)||0));const subtotal=denomination*quantity;total+=subtotal;const output=document.querySelector('[data-cash-subtotal="'+denomination+'"]');if(output)output.textContent=cashCountFormat(subtotal);}const totalNode=$('cashCountTotal');if(totalNode)totalNode.textContent=cashCountFormat(total);const counted=$('countedCash');if(counted)counted.value=total.toFixed(2);try{storeSet('cash-denomination-count',JSON.stringify(Object.fromEntries(cashCountInputs.map(input=>[input.dataset.denomination,Math.max(0,Math.floor(Number(input.value)||0))]))));}catch{}}
try{const saved=JSON.parse(storeGet('cash-denomination-count')||'{}');for(const input of cashCountInputs){if(Number.isFinite(Number(saved[input.dataset.denomination])))input.value=String(Math.max(0,Math.floor(Number(saved[input.dataset.denomination]))));}}catch{}
cashCountInputs.forEach(input=>input.addEventListener('input',updateCashCount));
$('clearCashCount')?.addEventListener('click',()=>{cashCountInputs.forEach(input=>input.value='0');updateCashCount();});
updateCashCount();
$('reportDate').value=today();$('runReport').onclick=()=>{try{const r=dailyIPV(book,$('reportDate').value,Number($('openingCash').value),Number($('countedCash').value));const vals=[['Ventas (total con IVA)',r.sales],['Ventas netas',r.netSales??r.sales-r.ivaCollected],['IVA recaudado',r.ivaCollected||0],['Cobros del día',r.collections],['Ventas a crédito',r.creditSales],['Costo de ventas',r.costOfSales],['Utilidad bruta',r.grossProfit],['Compras',r.purchases],['Gastos',r.expenses],['Efectivo esperado',r.expectedCash],['Efectivo contado',r.countedCash],['Diferencia',r.difference]];$('reportResult').innerHTML=vals.map(([k,v])=>`<article class="metric"><small>${k}</small><strong>${money(v)}</strong></article>`).join('')+`<article class="metric"><small>Estado de caja</small><strong>${r.cashStatus}</strong></article>`;const tb=trialBalance(book);$('trialBalance').innerHTML=`Debe: ${money(tb.totalDebit)} · Haber: ${money(tb.totalCredit)} · Diferencia: ${money(tb.difference)} · ${tb.balanced?'Balanceado':'REVISAR'}`;}catch(e){alert(e.message)}};
$('saveClosing').onclick=()=>{try{const date=$('reportDate').value;if(!date)throw new Error('Selecciona la fecha del cierre.');const record=saveDailyClosing(book,{date,openingCash:Number($('openingCash').value),countedCash:Number($('countedCash').value)});saveBook();alert('Cierre guardado: '+record.cashStatus+' · Diferencia '+money(record.difference)+' CUP.');}catch(e){alert(e.message)}};
function createBackupFile(){const payload={app:'COMERCIANTE',version:'0.3.6',exportedAt:new Date().toISOString(),products,book,costSheets,sellers,users};return new File([JSON.stringify(payload,null,2)],`COMERCIANTE-respaldo-${today()}.json`,{type:'application/json'});}
function downloadBackup(file){const url=URL.createObjectURL(file),a=document.createElement('a');a.href=url;a.download=file.name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
$('exportBackup').onclick=()=>downloadBackup(createBackupFile());
$('connectionEmailBackup').onclick=()=>$('emailBackup').click();
$('emailBackup').onclick=async()=>{const file=createBackupFile();try{if(navigator.share&&navigator.canShare&&navigator.canShare({files:[file]})){await navigator.share({files:[file],title:'Respaldo COMERCIANTE',text:'Copia de seguridad de la base de datos COMERCIANTE. Guárdala en un lugar seguro.'});return;}downloadBackup(file);const subject=encodeURIComponent('Respaldo COMERCIANTE '+today()),body=encodeURIComponent('Adjunta a este correo el archivo COMERCIANTE-respaldo descargado. Conserva este respaldo en un lugar seguro.');window.location.href=`mailto:?subject=${subject}&body=${body}`;alert('Se descargó el respaldo. Adjunta el archivo descargado al correo que se abrió.');}catch(err){if(err.name!=='AbortError')alert('No se pudo compartir automáticamente. Usa «Descargar copia completa» y adjunta el archivo a un correo.');}};
$('importBackup').onchange=async e=>{const f=e.target.files[0];if(!f)return;try{const data=JSON.parse(await f.text());validateBackupPayload(data);if(data.users!==undefined)validateUserList(data.users);if(!confirm('El respaldo pasó las comprobaciones básicas. Esto reemplazará el catálogo y los movimientos actuales. ¿Continuar?'))return;await replaceProductsLocal(data.products);products=data.products;book=data.book;saveBook();costSheets=Array.isArray(data.costSheets)?data.costSheets:[];storeSet(COST_SHEET_KEY,JSON.stringify(costSheets));sellers=Array.isArray(data.sellers)?data.sellers:[];saveSellers();if(Array.isArray(data.users)){validateUserList(data.users);users=data.users;saveUsers();renderUsers();}renderSellerOptions();renderSellers();renderCostSheetHistory();renderDashboard();alert('Copia restaurada correctamente.');}catch(err){alert('No se pudo restaurar: '+err.message)}e.target.value='';};
function updateScannedCode(value){
 $('manualCode').value=value;
 const found=findProductByScan(products,value);
 $('createScannedProduct').hidden=Boolean(found)||scannerTarget==='sales';
 $('scanStatus').textContent=found?'Artículo encontrado: '+found.name+'. Pulsa «Buscar artículo».':scannerTarget==='sales'?'Código no registrado. Vuelve a enfocar o selecciona un artículo del catálogo.':'Código leído, pero no está registrado. Puedes crear la ficha con este código.';
}
async function openScanner(target='inventory'){
 scannerTarget=target;
 $('manualCode').value='';
 $('createScannedProduct').hidden=true;
 $('scanner').hidden=false;
 $('scanStatus').textContent='Iniciando lector de códigos…';
 try{
  stopScan=await startCameraScanner($('camera'),(value,format)=>{
   const found=findProductByScan(products,value);
   updateScannedCode(value);
   if(found){
    $('scanner').hidden=true;stopScan?.();stopScan=null;
    if(scannerTarget==='sales')addToCart(found);else editProduct(found.id);
    return true;
   }
   return true; // Un código desconocido también se acepta para poder crear su ficha.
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
let costSheets=(()=>{try{const value=JSON.parse(storeGet(COST_SHEET_KEY)||'[]');return Array.isArray(value)?value:[];}catch{return [];}})();
const csFields={purchaseTotal:'csPurchase',transport:'csTransport',handling:'csHandling',packaging:'csPackaging',otherCosts:'csOther',yieldUnits:'csYield',targetMargin:'csMargin'};
function costSheetInput(){const values={};for(const [key,id] of Object.entries(csFields))values[key]=Number($(id).value);return values;}
function renderCostSheetCalculation(){try{const r=calculateCostSheet(costSheetInput());$('csTotal').textContent=money(r.totalCost);$('csUnitCost').textContent=money(r.unitCost);$('csSalePrice').textContent=money(r.salePrice);$('csProfit').textContent=money(r.unitProfit);$('csActualMargin').textContent=money(r.actualMargin)+' %';$('csError').hidden=true;return r;}catch(e){$('csError').textContent=e.message;$('csError').hidden=false;return null;}}
function renderCostSheetHistory(){const box=$('costSheetHistory');if(!box)return;box.innerHTML=costSheets.length?costSheets.slice().reverse().map(x=>`<article class="cost-history"><div><b>${esc(x.name)}</b><small>${esc(x.code||'Sin código')} · ${esc(x.unit)} · ${esc(String(x.createdAt||'').slice(0,10))}</small></div><div><small>Costo unitario</small><strong>${money(x.unitCost)}</strong></div><div><small>Precio sugerido</small><strong>${money(x.salePrice)}</strong></div></article>`).join(''):'<p class="muted">Todavía no hay fichas guardadas.</p>';}
Object.values(csFields).forEach(id=>$(id).addEventListener('input',renderCostSheetCalculation));
$('costSheetForm').addEventListener('submit',e=>{e.preventDefault();try{const result=renderCostSheetCalculation();if(!result)return;const sheet=createCostSheet({name:$('csName').value,code:$('csCode').value,unit:$('csUnit').value,...costSheetInput()});costSheets.push(sheet);storeSet(COST_SHEET_KEY,JSON.stringify(costSheets));renderCostSheetHistory();alert('Ficha de costo guardada. No se modificó la contabilidad ni el inventario.');}catch(err){alert(err.message);}});
$('costSheetForm').addEventListener('reset',()=>setTimeout(renderCostSheetCalculation,0));
renderCostSheetCalculation();


/* ONAT TCP: estimación fiscal y obligaciones registradas en el libro diario/mayor. */
const TAX_PROFILE_KEY='comerciante-tcp-tax-profile';
let taxProfile=(()=>{try{return JSON.parse(storeGet(TAX_PROFILE_KEY)||'{}')||{};}catch{return {};}})();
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
$('saveTaxProfile').onclick=()=>{taxProfile={activity:$('taxActivity').value.trim()};storeSet(TAX_PROFILE_KEY,JSON.stringify(taxProfile));alert('Perfil tributario guardado.');};
$('taxAnnualForm').onsubmit=e=>{e.preventDefault();try{
 lastTaxEstimate=calculateTcpAnnualTax({grossIncome:Number($('taxGross').value),businessExpenses:Number($('taxExpenses').value),documentedExpenses:Number($('taxDocumented').value),otherDeductions:Number($('taxOtherDeductions').value),advances:Number($('taxAdvances').value),withholdings:Number($('taxWithholdings').value),approvedIncentiveCredit:Number($('taxApprovedIncentive').value),earlyPayment:$('taxEarlyBonus').checked});
 const r=lastTaxEstimate,el=$('taxAnnualResult');el.hidden=false;
 el.innerHTML='<h3>Resultado orientativo · CUP</h3><div class="reportgrid">'+[['Ingresos brutos',r.grossIncome],['Mínimo exento',r.minimumExempt],['Gastos deducibles',r.deductibleExpenses],['Otras deducciones',r.otherDeductions],['Base imponible',r.taxableBase],['Impuesto antes de bonificación',r.taxBeforeBonus],['Bonificación por pronto pago',r.bonus],['Incentivos fiscales aprobados',r.approvedIncentiveCredit],['Cuotas y retenciones',r.credits],['Saldo estimado',r.balance],['Crédito a favor',r.excessCredits]].map(([k,v])=>'<article class="metric"><small>'+k+'</small><strong>'+money(v)+'</strong></article>').join('')+'</div><p class="muted">Gastos justificados: '+(r.evidenceRatio*100).toFixed(1)+'% · Escala progresiva aplicada por tramos.</p>'+(r.warning?'<p class="form-error">'+esc(r.warning)+'</p>':'')+'<p class="muted">No es una declaración oficial. Verifica límites de gastos, ingresos no incluidos y anticipos con tu ONAT.</p><button type="button" id="taxPostAnnual">Registrar saldo estimado como obligación</button>';
 $('taxPostAnnual').onclick=()=>{if(r.balance<=0)return alert('No existe saldo estimado pendiente para registrar.');if(!confirm('¿Registrar '+money(r.balance)+' CUP como obligación estimada de IRP? Verifica antes que el cálculo coincida con tu liquidación.'))return;try{const doc=registerTaxObligation(book,{date:today(),code:'IRP-ANUAL',description:'Impuesto sobre Ingresos Personales TCP · estimación anual',period:today().slice(0,4),value:r.balance});saveBook();renderTaxObligations();alert('Obligación registrada: '+doc);}catch(err){alert(err.message);}};
 }catch(err){alert(err.message);}};

$('taxMonthlyForm').onsubmit=e=>{e.preventDefault();try{const r=calculateTcpMonthlyTaxes({grossIncome:Number($('taxMonthGross').value),exemptCommissionIncome:Number($('taxExemptCommissions').value),electronicPayment:$('taxElectronic').checked});const period=$('taxMonth').value;const box=$('taxMonthlyResult');box.innerHTML=[['Impuesto ventas/servicios · 10%',r.salesServicesTax],['IRP anticipado · 5% sobre exceso de 3 260 CUP',r.incomeTaxAdvance],['Bonificación electrónica · 3%',r.totalBonus],['Total mensual estimado',r.totalAfterBonus]].map(([k,v])=>'<article class="metric"><small>'+k+'</small><strong>'+money(v)+'</strong></article>').join('')+'<p class="muted">Ingresos gravados para ventas/servicios: '+money(r.taxableSalesServicesIncome)+' CUP. IRP anticipado calculado sobre ingresos totales del mes por encima de 3 260 CUP.</p><button type="button" id="postMonthlySalesTax">Registrar ventas/servicios</button> <button type="button" id="postMonthlyAdvanceTax">Registrar anticipo IRP</button>';const add=(code,desc,value)=>{if(value<=0)return alert('El importe es cero; no se creó obligación.');const doc=registerTaxObligation(book,{date:today(),code,description:desc,period,value});saveBook();renderTaxObligations();alert('Obligación registrada: '+doc);};$('postMonthlySalesTax').onclick=()=>add('VENTAS-SERVICIOS','Impuesto mensual sobre ventas y servicios · TCP',r.salesServicesAfterBonus);$('postMonthlyAdvanceTax').onclick=()=>add('IRP-ANTICIPO','Pago anticipado mensual de IRP · TCP',r.incomeAdvanceAfterBonus);}catch(err){alert(err.message);}};

$('taxSocialForm').onsubmit=e=>{e.preventDefault();try{const r=calculateTcpSocialSecurity({selectedMonthlyBase:Number($('taxSocialBase').value),months:Number($('taxSocialMonths').value)});$('taxSocialResult').innerHTML=[['Base mensual seleccionada',r.selectedMonthlyBase],['Contribución mensual · 20%',r.monthlyContribution],['Total del período',r.periodContribution]].map(([k,v])=>'<article class="metric"><small>'+k+'</small><strong>'+money(v)+'</strong></article>').join('')+'<button type="button" id="postSocialTax">Registrar obligación trimestral</button>';$('postSocialTax').onclick=()=>{const doc=registerTaxObligation(book,{date:today(),code:'SEG-SOCIAL-TCP',description:'Contribución especial de Seguridad Social · titular TCP',period:today().slice(0,7),value:r.periodContribution});saveBook();renderTaxObligations();alert('Obligación registrada: '+doc);};}catch(err){alert(err.message);}};
function renderTaxObligations(){const rows=book.taxObligations||[];$('taxObligationList').innerHTML=rows.length?'<h3>Libro de obligaciones</h3><div class="tablewrap"><table><thead><tr><th>Fecha / período</th><th>Concepto</th><th>Determinado</th><th>Pagado</th><th>Pendiente</th><th>Acción</th></tr></thead><tbody>'+rows.slice().reverse().map(x=>'<tr><td>'+esc(x.date)+'<br>'+esc(x.period)+'</td><td>'+esc(x.description)+'<br><small>'+esc(x.id)+'</small></td><td>'+money(x.value/100)+'</td><td>'+money(x.paid/100)+'</td><td>'+money(x.balance/100)+'</td><td>'+(x.balance>0?'<button type="button" data-taxpay="'+esc(x.id)+'">Registrar pago</button>':'Pagado')+'</td></tr>').join('')+'</tbody></table></div>':'<p class="muted">Todavía no hay obligaciones tributarias registradas.</p>';
 document.querySelectorAll('[data-taxpay]').forEach(b=>b.onclick=()=>{const ob=rows.find(x=>x.id===b.dataset.taxpay);if(!ob)return;const amountValue=prompt('Saldo pendiente: '+money(ob.balance/100)+' CUP. Importe del pago:');if(amountValue===null)return;const value=Number(amountValue);const method=prompt('Forma de pago: escribe Efectivo, Transferencia o Tarjeta','Transferencia')||'Transferencia';const electronicPayment=confirm('¿Se pagó por un canal electrónico elegible para la bonificación del 3%?');try{const doc=payTaxObligation(book,{date:today(),obligationId:ob.id,value,method,electronicPayment});saveBook();renderTaxObligations();alert('Pago registrado en contabilidad: '+doc);}catch(err){alert(err.message);}});
}
$('taxObligationForm').onsubmit=e=>{e.preventDefault();try{const doc=registerTaxObligation(book,{date:$('taxObligationDate').value,code:$('taxCode').value,description:$('taxDescription').value||$('taxCode').selectedOptions[0].textContent,period:$('taxPeriod').value,value:Number($('taxObligationValue').value)});saveBook();e.target.reset();$('taxObligationDate').value=today();$('taxPeriod').value=today().slice(0,7);renderTaxObligations();alert('Obligación incorporada al libro diario y mayor: '+doc);}catch(err){alert(err.message);}};

function refreshSettingsSecurity(){const state=$('settingsSecurityState'),button=$('settingsSecurityToggle');if(!state||!button)return;state.textContent=authEnabled()?'Seguridad activada.':'Seguridad desactivada: entrada directa.';button.textContent=authEnabled()?'Desactivar seguridad':'Activar seguridad';}
$('settingsSecurityToggle')?.addEventListener('click',()=>{if(authEnabled()){if(currentUser?.role!=='admin')return alert('Solo el administrador puede cambiar esta configuración.');if(!confirm('¿Desactivar el inicio de sesión con contraseña? La aplicación volverá a abrir directamente.'))return;localStorage.setItem(AUTH_ENABLED_KEY,'0');currentUser={id:'local-owner',username:'local',name:'Administrador local',role:'admin',permissions:[...PERMISSIONS],active:true};applyAccess();refreshSettingsSecurity();}else{const action=$('securityAction');if(action)action.click();else alert('El control de seguridad no está disponible.');}});
$('settingsStoreButton')?.addEventListener('click',()=>{$('storeSelector')?.focus();$('storeSelector')?.click();});
$('settingsScreenButton')?.addEventListener('click',async()=>{try{if(!document.fullscreenElement&&document.documentElement.requestFullscreen){await document.documentElement.requestFullscreen();$('settingsScreenButton').textContent='Salir de pantalla completa';}else if(document.exitFullscreen){await document.exitFullscreen();$('settingsScreenButton').textContent='Pantalla completa';}}catch{alert('El modo de pantalla completa no está disponible en este dispositivo.');}});
document.addEventListener('fullscreenchange',()=>{const b=$('settingsScreenButton');if(b)b.textContent=document.fullscreenElement?'Salir de pantalla completa':'Pantalla completa';});
refreshSettingsSecurity();
if('serviceWorker' in navigator && location.protocol.startsWith('http'))navigator.serviceWorker.register('./sw.js').catch(()=>{});
if(currentUser)load().catch(e=>alert('No se pudo abrir el almacenamiento local: '+e.message));
