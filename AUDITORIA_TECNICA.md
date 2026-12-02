# Auditoría técnica COMERCIANTE — 1 de diciembre de 2026

## Alcance revisado
Se inspeccionó el árbol completo del repositorio (43 archivos) y los módulos principales: aplicación/interfaz, contabilidad, catálogo y escáner, copias, almacenamiento local, roles, sincronización, Libro Mayor/Excel, punto de equilibrio, fichas de costo, tributos, PWA, Electron y workflows Android/Windows.

## Correcciones aplicadas en esta revisión
- **Cálculo tributario anual:** el campo de incentivo fiscal aprobado llegaba al cálculo, pero no reducía el impuesto ni se devolvía en el resultado. Ahora se aplica como crédito hasta el límite del impuesto después de la bonificación por pronto pago y se informa el importe realmente aplicado.
- **Pruebas tributarias:** se añadieron casos para comprobar el crédito aprobado, el saldo cero y el límite máximo del crédito.
- **Bonificación tributaria mensual:** al registrar las obligaciones, la interfaz guardaba el impuesto bruto aunque mostraba el resultado con la bonificación electrónica del 3%. Ahora registra los importes netos que muestra el cálculo.
- **Cierre de caja y permisos:** calcular el IPV guardaba el cierre automáticamente y mezclaba permisos de consulta con permiso de cierre. Ahora calcular el IPV no guarda el cierre; existe una acción separada que exige `cash.close`, y los importes negativos de fondo/arqueo se rechazan.
- **Modo web sin conexión:** el service worker estaba en la raíz del proyecto y Vite no lo copiaba automáticamente a producción. Se trasladó a `public/sw.js` y se añadió una comprobación de `dist/sw.js` en los workflows web y Android.
- **Workflow Windows:** antes solo se ejecutaban las pruebas de Windows para una lista parcial de archivos; ahora cualquier cambio de código (excepto Markdown) activa la validación y empaquetado, evitando omitir módulos como roles, copias, sincronización o catálogo.
- **Documentación:** README actualizado para no presentar como listas funciones que siguen pendientes y explicar la firma Android, impresión y sincronización.

## Evidencia automatizada disponible
- Workflow web del commit `579cb1bbbc119fb994a29989045998bd01886241`: **success**, incluyó pruebas automatizadas y build web. Ejecución: https://github.com/iosvanygil-arch/Comerciante-/actions/runs/46654762814
- Commit de corrección de filtros Windows: `82e53d460bd91c3aada9185bb3d1ca866f432cf2`.
- Ejecuciones del commit de auditoría más reciente:
  - Web: https://github.com/iosvanygil-arch/Comerciante-/actions/runs/46654883579
  - Android: https://github.com/iosvanygil-arch/Comerciante-/actions/runs/46654883499
  - Windows: https://github.com/iosvanygil-arch/Comerciante-/actions/runs/46654883442
  En el momento de redactar este informe estaban en ejecución; no se declara éxito hasta que terminen.

## Hallazgos que siguen abiertos
1. **Firma/actualización Android:** se genera APK debug. Aunque el identificador está fijado en `com.comerciante.local` y el versionCode se incrementa, el runner no garantiza una clave de firma persistente. Para actualizaciones sobre una instalación existente se necesita una clave privada permanente guardada como secreto de GitHub y una compilación release firmada. No se debe compartir la clave ni incluirla en un repositorio público.
2. **Impresión Android:** los comprobantes llaman a `window.print()`. No hay evidencia de un puente/plugin nativo probado en Capacitor Android. La impresión física sigue pendiente.
3. **Escáner:** ZXing contempla formatos QR y barras y existe lectura desde fotografía, pero hace falta prueba con códigos físicos en el teléfono y en Windows.
4. **Sincronización local:** `sync-core.js` valida y fusiona paquetes, pero no existe todavía el servicio Wi-Fi, emparejamiento ni conexión del paquete al almacenamiento real. La pantalla informa que está en desarrollo.
5. **Persistencia:** catálogo en IndexedDB y libro/usuarios/vendedores en almacenamiento local del navegador. Las copias exportables son esenciales antes de restaurar o cambiar de dispositivo; no hay sincronización automática.
6. **Pruebas físicas:** no se puede confirmar desde GitHub que el APK se instale, que la impresora responda, que la cámara enfoque o que el instalador Windows funcione en un equipo real.

## No declarar terminado
La compilación automatizada valida sintaxis, pruebas y empaquetado, pero no certifica funcionamiento físico. No se debe entregar el APK como versión final hasta resolver la firma estable, terminar la ejecución Android y probar instalación/actualización, escáner, impresión y conservación de datos en el dispositivo.


## Ampliación de tres tiendas — 2 de diciembre de 2026
- Se añadió registro local de hasta tres tiendas, selector y separación de libros contables, vendedores, fichas de costo y perfil tributario.
- El catálogo de cada tienda usa una base IndexedDB independiente. Se añadió migración del catálogo antiguo a la base de la tienda principal para evitar que los artículos existentes queden invisibles.
- Se añadieron pruebas de registro, límite y migración de claves de almacenamiento.
- Hallazgo corregido: una cadena con saltos de línea escapados en `local-store.js` rompía la sintaxis; se corrigió.
- Hallazgo corregido: el test de nombre duplicado se ejecutaba después del límite de tres y comprobaba el error equivocado; se cambió el orden de validación.
- **Pendiente:** confirmar el resultado de las ejecuciones posteriores a estas correcciones, probar el cambio de tienda en navegador/Android, añadir permisos por tienda, informe consolidado, incluir registro de tiendas en copias y verificar la restauración multi-tienda.
- La ampliación no está certificada hasta completar las pruebas automáticas y físicas.
