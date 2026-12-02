# COMERCIANTE — gestión comercial y contable local

Aplicación local-first para Android y Windows. El identificador de aplicación configurado es `com.comerciante.local`.

## Módulos presentes en el código
- Inventario con SKU, código de barras, QR, fotografía y existencias.
- Punto de venta por catálogo visual, búsqueda y lector QR/barras.
- Compras, gastos, ventas, vendedores y facturas con garantía.
- IPV diario, caja, cierres y balance de comprobación.
- Libro Mayor y exportación Excel.
- Punto de equilibrio y fichas de costo.
- Perecederos por lotes, vencimientos y bloqueo de ventas de lotes no vigentes.
- Usuarios, roles y permisos locales.
- Copias completas exportables/restaurables.
- Módulo auxiliar de estimación tributaria TCP.

## Administración de hasta tres tiendas
- Se añadió un selector para crear y alternar entre un máximo de tres tiendas.
- El libro contable, vendedores, fichas de costo, perfil tributario y catálogo IndexedDB se separan por tienda.
- La primera tienda migra los datos anteriores del sistema para conservar el negocio existente.
- Las credenciales de usuarios siguen siendo compartidas; la asignación de permisos y acceso independiente por tienda está pendiente.
- El informe consolidado de las tres tiendas y el respaldo/restauración del conjunto de tiendas están pendientes.

## Datos y funcionamiento local
- El catálogo se almacena en IndexedDB.
- Libro contable, usuarios, vendedores y otras preferencias se almacenan localmente en el dispositivo.
- No se necesita una cuenta en la nube para el uso normal.
- Las copias de seguridad son manuales; guarda una copia externa antes de restaurar o cambiar de dispositivo.
- Los usuarios y permisos no se sincronizan entre dispositivos.
- La sincronización Android–Windows por Wi-Fi **todavía no está implementada**. `sync-core.js` contiene validación/fusión de paquetes, pero no el transporte ni conexión al almacenamiento real.

## Pruebas y compilación
Requiere Node.js 22:

```bash
npm install
npm test
npm run build
```

### Android
GitHub Actions ejecuta pruebas, crea el proyecto Capacitor, añade el permiso de cámara, sincroniza el contenido y compila un APK debug. El identificador esperado es `com.comerciante.local`; el flujo asigna un versionCode creciente a cada ejecución.

**Importante sobre actualizaciones:** el APK debug no tiene una firma de distribución estable garantizada entre ejecuciones de GitHub Actions. Android solo permite actualizar una instalación cuando coinciden el identificador y la firma. Para distribuir actualizaciones sin conflicto se debe configurar una clave privada permanente mediante secretos de GitHub y firmar una compilación release. No se debe desinstalar una versión que contenga datos sin exportar primero un respaldo.

### Windows
El flujo de Windows genera instalador NSIS y versión portable mediante Electron. Deben instalarse y probarse en un equipo Windows real antes de distribuirlos.

## Validaciones físicas pendientes
Las pruebas automatizadas y la compilación no sustituyen estas pruebas:
- Instalar/actualizar en el teléfono Android y comprobar que conserva datos.
- Leer códigos QR y barras reales con la cámara y desde fotografías.
- Imprimir facturas desde Android y Windows; la impresión actual usa `window.print()` y aún no está validada en Capacitor Android.
- Probar el lector, las fotografías y el almacenamiento local en Windows.
- Verificar el icono y la portada en los instaladores finales.
- Probar un intercambio real Android–Windows cuando se implemente el servicio Wi-Fi.

## Seguridad y límites
Los datos permanecen en el dispositivo. Los controles de usuario son una barrera de acceso dentro de la aplicación, no una protección criptográfica contra alguien que tenga control del dispositivo o manipule sus archivos locales. Conserva respaldos protegidos.
