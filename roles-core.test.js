import test from 'node:test';
import assert from 'node:assert/strict';
import {PERMISSIONS,DEFAULT_ROLES,permissionsFor,can,validateUserList,hashPassword,verifyPassword,makeUser} from './roles-core.js';
const admin={id:'a',username:'admin',name:'Admin',role:'admin',permissions:[...PERMISSIONS],passwordSalt:'00',passwordHash:'00',active:true};
test('roles predefinidos respetan el principio de mínimo privilegio',()=>{for(const role of Object.keys(DEFAULT_ROLES)){const u={...admin,role,permissions:DEFAULT_ROLES[role]};assert.deepEqual(permissionsFor(u),DEFAULT_ROLES[role]);}assert.equal(can({...admin,role:'seller',permissions:DEFAULT_ROLES.seller},'users.manage'),false);});
test('administrador activo tiene control completo y usuario inactivo no tiene permisos',()=>{assert.equal(permissionsFor(admin).length,PERMISSIONS.length);assert.deepEqual(permissionsFor({...admin,active:false}),[]);});
test('permisos personalizados descartan permisos desconocidos y duplicados',()=>{const u={...admin,role:'custom',permissions:['sales.view','sales.view','inventado']};assert.deepEqual(permissionsFor(u),['sales.view']);});
test('lista positiva exige administrador activo y nombres únicos',()=>{assert.equal(validateUserList([admin]),true);});
test('lista negativa rechaza duplicados y ausencia de administrador activo',()=>{assert.throws(()=>validateUserList([admin,{...admin,id:'b'}]),/duplicados/);assert.throws(()=>validateUserList([{...admin,active:false}]),/administrador activo/);});
test('contraseña se deriva con salt y verifica positivo/negativo',async()=>{const h=await hashPassword('Clave-segura-2026');const u=makeUser({id:'u1',username:'cajero01',name:'Cajero Uno',role:'cashier',permissions:DEFAULT_ROLES.cashier,...h});assert.equal(await verifyPassword('Clave-segura-2026',u),true);assert.equal(await verifyPassword('otra-clave',u),false);assert.notEqual(u.passwordHash,'Clave-segura-2026');});
test('contraseña débil y nombre de usuario inválido se rechazan',async()=>{await assert.rejects(()=>hashPassword('12345'),/10 caracteres/);assert.throws(()=>makeUser({id:'x',username:'a',name:'X',role:'seller',permissions:[],passwordSalt:'00',passwordHash:'00'}),/usuario debe/);});

test('los roles fijos no pueden ampliar privilegios fuera de su matriz',()=>{const u={...admin,role:'cashier',permissions:[...DEFAULT_ROLES.cashier,'users.manage','backup.manage']};assert.deepEqual(permissionsFor(u),DEFAULT_ROLES.cashier);assert.equal(can(u,'users.manage'),false);});
test('un rol personalizado requiere al menos un permiso',()=>{assert.throws(()=>makeUser({id:'z',username:'custom01',name:'Personalizado',role:'custom',permissions:[],passwordSalt:'00',passwordHash:'00'}),/al menos un permiso/);});

test('la cuenta de vendedor conserva el vínculo con su ficha',async()=>{const h=await hashPassword('Clave-segura-2026');const u=makeUser({id:'seller-user',username:'vendedor01',name:'Vendedor Uno',role:'seller',permissions:DEFAULT_ROLES.seller,sellerId:'seller-1',...h});assert.equal(u.sellerId,'seller-1');});
