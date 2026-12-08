// Catálogo de productos local-first. La imagen se conserva como Blob/DataURL en la base local.
import { BrowserMultiFormatReader } from '@zxing/browser';
import { Capacitor } from '@capacitor/core';
import { CapacitorBarcodeScanner } from '@capacitor/barcode-scanner';
import * as zxingModule from '@zxing/library';
const zxingLibrary = zxingModule.default ?? zxingModule;
const { BarcodeFormat, DecodeHintType } = zxingLibrary;

const scanHints = new Map([
  [DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.QR_CODE, BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E, BarcodeFormat.CODE_128, BarcodeFormat.CODE_39, BarcodeFormat.ITF, BarcodeFormat.CODABAR, BarcodeFormat.DATA_MATRIX, BarcodeFormat.PDF_417, BarcodeFormat.AZTEC]],
  [DecodeHintType.TRY_HARDER, true]
]);
const makeReader = () => new BrowserMultiFormatReader(scanHints, { delayBetweenScanAttempts: 140 });
const clean = (v) => String(v ?? '').trim();

export function createProduct({ id, name, sku = '', barcode = '', qrValue = '', image = null, description = '', category = '', unit = 'unidad', cost = 0, price = 0, stock = 0, minStock = 0, perishable = false, expiryLots = [] }) {
  const product = {
    id: clean(id) || globalThis.crypto?.randomUUID?.() || 'prod-' + Date.now(),
    name: clean(name), sku: clean(sku), barcode: clean(barcode), qrValue: clean(qrValue),
    image, description: clean(description), category: clean(category), unit: clean(unit) || 'unidad',
    cost: Number(cost), price: Number(price), stock: Number(stock), minStock: Number(minStock),
    perishable: Boolean(perishable), expiryLots: Array.isArray(expiryLots) ? expiryLots.map(l => ({ batch: clean(l.batch), expiry: clean(l.expiry), qty: Number(l.qty) })).filter(l => /^\d{4}-\d{2}-\d{2}$/.test(l.expiry) && Number.isFinite(Date.parse(l.expiry + 'T00:00:00Z')) && Number.isFinite(l.qty) && l.qty > 0) : [],
    updatedAt: new Date().toISOString()
  };
  if (!product.name) throw new Error('El nombre del artículo es obligatorio');
  if (![product.cost, product.price, product.stock, product.minStock, ...product.expiryLots.map(l => l.qty)].every(Number.isFinite)) throw new Error('Hay valores numéricos inválidos');
  if (product.cost < 0 || product.price < 0 || product.stock < 0 || product.minStock < 0) throw new Error('Costo, precio y existencias no pueden ser negativos');
  if (product.image && !(product.image instanceof Blob) && typeof product.image !== 'string') throw new Error('La imagen debe ser un archivo o una referencia local');
  return product;
}

export function upsertProduct(products, input) {
  const next = createProduct(input);
  const duplicate = products.find(p => p.id !== next.id && ((next.sku && p.sku === next.sku) || (next.barcode && p.barcode === next.barcode)));
  if (duplicate) throw new Error('El SKU o código de barras ya pertenece a otro artículo');
  const index = products.findIndex(p => p.id === next.id);
  const result = products.slice();
  if (index < 0) result.push(next); else result[index] = next;
  return result;
}

export function findProductByScan(products, value) {
  const code = clean(value);
  if (!code) return null;
  return products.find(p => p.barcode === code || p.sku === code || p.qrValue === code) ?? null;
}

export function nextInternalSku(products, prefix = 'ESH') {
  const nums = products.map(p => new RegExp('^' + prefix + '-(\\d+)$').exec(p.sku || '')).filter(Boolean).map(m => Number(m[1]));
  return prefix + '-' + String(Math.max(0, ...nums) + 1).padStart(6, '0');
}

export function validateImageFile(file) {
  if (!file || !/^image\/(jpeg|png|webp|gif)$/.test(file.type)) throw new Error('Formato de imagen no admitido. Usa JPG, PNG, WEBP o GIF');
  if (file.size > 8 * 1024 * 1024) throw new Error('La imagen supera el límite de 8 MB');
  return true;
}

// Escaneo nativo Android con ML Kit y respaldo ZXing Browser para web/escritorio.
export async function startCameraScanner(video, onCode, onError = () => {}) {
  const isAndroid = Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  let stopped = false;
  const stopScanner = () => {
    stopped = true;
    try { video?.pause?.(); } catch {}
    try { video?.srcObject?.getTracks?.().forEach(track => track.stop()); } catch {}
    if (video) video.srcObject = null;
  };

  if (isAndroid) {
    try {
      // El plugin nativo cierra su pantalla después de cada lectura.
      // Si el código no está en el inventario, vuelve a abrir el lector
      // para permitir escanear otro sin salir del flujo.
      while (!stopped) {
        const result = await CapacitorBarcodeScanner.scanBarcode({
          hint: 17,
          cameraDirection: 1,
          scanOrientation: 3,
          scanInstructions: 'Centra el código completo y espera la lectura',
          scanButton: true,
          scanText: 'Escanear',
          cancelButtonAccessibilityLabel: 'Cancelar escaneo',
          android: { scanningLibrary: 'mlkit' }
        });
        if (stopped) break;
        const value = String(result?.ScanResult ?? '').trim();
        if (!value) break; // El usuario canceló o cerró el lector.
        const accepted = onCode(value, result?.format ?? 'UNKNOWN');
        if (accepted !== false) break;
      }
      return stopScanner;
    } catch (error) {
      if (stopped || /cancel|dismiss|closed/i.test(String(error?.message ?? ''))) return stopScanner;
      // Algunos WebView/dispositivos no registran el plugin nativo.
      // En ese caso se intenta el lector continuo ZXing del navegador.
      onError(error);
    }
  }

  if (!navigator.mediaDevices?.getUserMedia || !navigator.mediaDevices?.enumerateDevices) {
    throw new Error('No está disponible la cámara. Comprueba el permiso de cámara de COMERCIANTE.');
  }

  const reader = makeReader();
  let controls = null, stream = null, lastCode = '';
  try {
    video.setAttribute('playsinline', '');
    video.setAttribute('autoplay', '');
    video.muted = true;

    // Solicita permiso primero; después libera la cámara para que ZXing
    // pueda abrir el dispositivo trasero con sus propios controles.
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }
    });
    if (stopped) { stream.getTracks().forEach(track => track.stop()); return stopScanner; }
    stream.getTracks().forEach(track => track.stop());
    stream = null;

    const cameras = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput');
    if (!cameras.length) throw new Error('No se encontró ninguna cámara de vídeo.');
    const rear = cameras.find(d => /back|rear|environment|trasera|posterior/i.test(d.label));
    controls = await reader.decodeFromVideoDevice(
      rear?.deviceId || cameras[cameras.length - 1].deviceId,
      video,
      (result, error) => {
        if (stopped) return;
        if (result) {
          const value = String(result.getText?.() ?? '').trim();
          if (!value || value === lastCode) return;
          lastCode = value;
          if (onCode(value, result.getBarcodeFormat?.() ?? 'UNKNOWN') !== false) stopScanner();
        } else if (error && !['NotFoundException', 'ChecksumException', 'FormatException'].includes(error.name)) {
          onError(error);
        }
      }
    );
    await video.play().catch(() => {});
    return stopScanner;
  } catch (error) {
    stopScanner();
    const name = error?.name || '';
    const message = name === 'NotAllowedError' || name === 'PermissionDeniedError'
      ? 'Android bloqueó el permiso de cámara. Actívalo en Ajustes > Aplicaciones > COMERCIANTE > Permisos.'
      : name === 'NotFoundError' ? 'No se encontró una cámara trasera disponible.'
      : name === 'NotReadableError' ? 'La cámara está ocupada por otra aplicación. Ciérrala y vuelve a intentarlo.'
      : (error?.message || 'No se pudo iniciar el lector de códigos.');
    throw new Error(message);
  } finally {
    try { controls?.stop?.(); } catch {}
    try { stream?.getTracks?.().forEach(track => track.stop()); } catch {}
  }
}

// Lector de códigos desde una fotografía: alternativa cuando Android WebView bloquea getUserMedia.
export async function decodeImageFile(file) {
  if (!file || !/^image\//.test(file.type)) throw new Error('Selecciona una fotografía JPG, PNG o WEBP.');
  const url = URL.createObjectURL(file);
  try {
    const reader = makeReader();
    const result = await reader.decodeFromImageUrl(url);
    const value = result?.getText?.();
    if (!value) throw new Error('No se detectó ningún QR o código de barras. Acerca el código y vuelve a intentarlo.');
    return value;
  } catch (error) {
    if (error?.message?.includes('No se detectó')) throw error;
    throw new Error('No se pudo leer la imagen. Prueba con más luz, enfoque el código completo o introdúcelo manualmente.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function expiryStatus(product, today = new Date().toISOString().slice(0,10), warningDays = 30) {
  const day = 86400000, now = Date.parse(today + 'T00:00:00Z');
  const lots = (product.expiryLots || []).filter(l => Number(l.qty) > 0).map(l => {
    const delta = Math.ceil((Date.parse(l.expiry + 'T00:00:00Z') - now) / day);
    return { ...l, daysLeft: delta, status: delta < 0 ? 'VENCIDO' : delta <= warningDays ? 'POR VENCER' : 'VIGENTE' };
  }).sort((a,b) => a.expiry.localeCompare(b.expiry));
  const tracked = lots.reduce((n,l)=>n+l.qty,0);
  const availableTracked = lots.filter(l=>l.status!=='VENCIDO').reduce((n,l)=>n+l.qty,0);
  return { lots, tracked, availableTracked, untracked: Math.max(0, Number(product.stock || 0) - tracked), alerts: lots.filter(l=>l.status!=='VIGENTE') };
}

export function assertPerishableSaleAllowed(product, quantity, today = new Date().toISOString().slice(0,10)) {
  if (!product?.perishable) return true;
  const status = expiryStatus(product, today);
  // Every unit sold must belong to a dated, non-expired batch.
  // A product with no batches (or any untracked balance) cannot bypass this guard.
  if (status.availableTracked + 1e-8 < Number(quantity)) {
    throw new Error('No hay lotes vigentes suficientes para ' + product.name + '. Se bloqueó la venta para proteger el control de vencimientos.');
  }
  return true;
}

export function consumeExpiryLots(product, quantity, today = new Date().toISOString().slice(0,10)) {
  let remaining = Number(quantity);
  const status = expiryStatus(product, today);
  if (status.availableTracked + 1e-8 < remaining) throw new Error('No hay lotes vigentes suficientes para ' + product.name + '. Registra lote y vencimiento antes de vender.');
  const next = (product.expiryLots || []).map(l => ({ ...l }));
  for (const lot of next.sort((a,b)=>a.expiry.localeCompare(b.expiry))) {
    if (remaining <= 1e-8) break;
    if (lot.expiry < today || lot.qty <= 0) continue;
    const take = Math.min(lot.qty, remaining);
    lot.qty = Number((lot.qty - take).toFixed(4));
    remaining = Number((remaining - take).toFixed(4));
  }
  product.expiryLots = next.filter(l=>l.qty>1e-8);
  return product;
}
