// Control de acceso local COMERCIANTE. Las contraseñas se derivan con PBKDF2; nunca se guardan en texto claro.
export const PERMISSIONS = Object.freeze([
 'dashboard.view','products.view','products.manage','sales.view','sales.create','sales.refund',
 'sellers.view','sellers.manage','purchases.view','purchases.manage','expenses.view','expenses.manage',
 'cash.close','reports.view','ledger.view','tax.view','backup.manage','connections.manage','users.manage'
]);
export const ROLE_LABELS = Object.freeze({
 admin:'Administrador', manager:'Gerente', cashier:'Cajero', stock:'Almacenero', accountant:'Contador', seller:'Vendedor', custom:'Personalizado'
});
const sets={
 admin:PERMISSIONS,
 manager:['dashboard.view','products.view','products.manage','sales.view','sales.create','sales.refund','sellers.view','sellers.manage','purchases.view','purchases.manage','expenses.view','expenses.manage','cash.close','reports.view','ledger.view','tax.view','backup.manage','connections.manage'],
 cashier:['dashboard.view','products.view','sales.view','sales.create','cash.close'],
 stock:['dashboard.view','products.view','products.manage','purchases.view','purchases.manage'],
 accountant:['dashboard.view','sales.view','purchases.view','expenses.view','reports.view','ledger.view','tax.view','backup.manage'],
 seller:['dashboard.view','products.view','sales.view','sales.create']
};
export const DEFAULT_ROLES=Object.freeze(Object.fromEntries(Object.entries(sets).map(([k,v])=>[k,Object.freeze([...v])])));
export function permissionsFor(user){if(!user||user.active!==true)return [];if(user.role==='admin')return [...PERMISSIONS];const allowed=user.role==='custom'?PERMISSIONS:(DEFAULT_ROLES[user.role]||[]);return [...new Set((user.permissions||[]).filter(p=>allowed.includes(p)))];}
export function can(user,permission){return permissionsFor(user).includes(permission);}
export function validateUser(user){if(!user||typeof user!=='object')throw new Error('Usuario inválido.');if(typeof user.id!=='string'||!user.id.trim())throw new Error('Identificador de usuario inválido.');if(typeof user.username!=='string'||!/^[a-zA-Z0-9._-]{3,32}$/.test(user.username))throw new Error('El usuario debe tener entre 3 y 32 caracteres: letras, números, punto, guion o guion bajo.');if(typeof user.name!=='string'||!user.name.trim())throw new Error('Falta el nombre completo.');if(!ROLE_LABELS[user.role]||!Array.isArray(user.permissions))throw new Error('Rol o permisos inválidos.');if(user.permissions.some(p=>!PERMISSIONS.includes(p)))throw new Error('Se encontró un permiso desconocido.');if(user.role==='custom'&&user.permissions.length===0)throw new Error('Un rol personalizado debe tener al menos un permiso.');if(user.role!=='admin'&&user.role!=='custom'&&user.permissions.some(p=>!DEFAULT_ROLES[user.role].includes(p)))throw new Error('El rol contiene permisos que no le corresponden.');if(typeof user.active!=='boolean')throw new Error('Estado de usuario inválido.');if(typeof user.passwordSalt!=='string'||typeof user.passwordHash!=='string')throw new Error('Credenciales incompletas.');return true;}
export function validateUserList(users){if(!Array.isArray(users))throw new Error('La lista de usuarios está dañada.');const names=new Set(),ids=new Set();for(const u of users){validateUser(u);const n=u.username.toLowerCase();if(names.has(n)||ids.has(u.id))throw new Error('Hay usuarios o identificadores duplicados.');names.add(n);ids.add(u.id);}if(users.length&&!users.some(u=>u.role==='admin'&&u.active))throw new Error('Debe existir al menos un administrador activo.');return true;}
const encoder=new TextEncoder();
function toHex(bytes){return [...new Uint8Array(bytes)].map(x=>x.toString(16).padStart(2,'0')).join('');}
export async function hashPassword(password,saltHex){if(typeof password!=='string'||password.length<10)throw new Error('La contraseña debe tener al menos 10 caracteres.');const salt=saltHex?Uint8Array.from(saltHex.match(/.{2}/g)||[],x=>parseInt(x,16)):crypto.getRandomValues(new Uint8Array(16));const key=await crypto.subtle.importKey('raw',encoder.encode(password),'PBKDF2',false,['deriveBits']);const bits=await crypto.subtle.deriveBits({name:'PBKDF2',salt,iterations:210000,hash:'SHA-256'},key,256);return {passwordSalt:toHex(salt),passwordHash:toHex(bits)};}
export async function verifyPassword(password,user){if(!user||typeof password!=='string')return false;try{const h=await hashPassword(password,user.passwordSalt);return h.passwordHash===user.passwordHash;}catch{return false;}}
export function makeUser({id,username,name,role,permissions,passwordSalt,passwordHash,sellerId,active=true}){const u={id,username:username.trim(),name:name.trim(),role,permissions:role==='admin'?[...PERMISSIONS]:[...new Set(permissions||DEFAULT_ROLES[role]||[])],passwordSalt,passwordHash,...(sellerId?{sellerId}:{}),active,createdAt:new Date().toISOString()};validateUser(u);return u;}
