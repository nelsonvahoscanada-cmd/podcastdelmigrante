# Pagos Premium en producción: procedimiento operativo

**Estado (08-12-2026):**
- §2 (respaldo) **ejecutado** con la autorización n.º 1, por el método de solo lectura de §2.5.
- §3 (migraciones 0006, 0007 y 0008) **ejecutado** con la autorización n.º 2. Las comprobaciones posteriores son correctas: datos y esquema originales idénticos, objetos de facturación creados y 0 movimientos.
- Todo lo demás está preparado y **no ejecutado**.
- Cada bloque marcado 🔒 necesita la autorización expresa de la Dirección en el momento de ejecutarlo.
- El registro con el marcador, las huellas y los recuentos está en el repositorio interno (`directorio/pagos-registro-lanzamiento.md`), no aquí.

Documentos relacionados:
- `pagos-lanzamiento.md`: plan general;
- `pagos-migracion-produccion.md`: detalle de las migraciones;
- `pagos-activacion-live.md`: interruptor y piloto.

Base de producción: `podcastdelmigrante-directorio` (`de6b6950-eab9-4cba-827a-599b76156084`).

---

## 1. Configuraciones manuales ya realizadas (confirmadas por la Dirección)

| # | Dónde | Qué | Estado |
|---|---|---|---|
| 1 | Cloudflare (sitio y panel) | Credenciales LIVE (`STRIPE_SECRET_KEY`, clave restringida) guardadas como *Secret* | ✅ |
| 2 | Worker `podcastdelmigrante-admin` → Production | `BILLING_ADMIN_EMAILS` como *Secret*; el panel funciona | ✅ |
| 3 | Stripe LIVE → portal del cliente | Activo, con cancelación **al final del período**, sin pausa voluntaria y sin cupones de retención | ✅ |
| 4 | Pages `podcastdelmigrante` → Production | `STRIPE_PORTAL_LOGIN_URL`, guardada como *Text* | ✅ |
| 5 | Stripe LIVE → correos | «Send finalized invoices and credit notes» activado. Sirve para las facturas de pago manual, no afecta al cobro automático | ✅ |
| 6 | Stripe LIVE → correos | **No existe** opción de correo de confirmación de cancelación. La confirmación se ve en el portal (ver §6) | ✅ asumido en los textos |
| 7 | Stripe TEST → webhook | Activo con los 15 eventos | ✅ |
| 8 | Claude | Claves temporales revocadas y secretos de red eliminados. El último secreto (`d1-lectura-pruebas`) se comprobó revocado (401) | ✅ |
| 9 | Dirección | eRadio Global Corp. **no está registrada** en GST/HST (por debajo del umbral). Opción A: precio final $24.99 CAD y Stripe Tax desactivado | ✅ 08-12-2026 |

**Pendiente de confirmar (no bloquea el piloto):**
- correo de soporte visible en Stripe (*Public business information*);
- `tax_behavior` del precio LIVE (§5).

---

## 2. 🔒 Respaldo de D1 antes de migrar

Se hace desde la carpeta del repositorio, con la sesión de Wrangler de la Dirección (`npx wrangler whoami` muestra la cuenta correcta).

**Hacerlo en un momento de poco tráfico:** mientras dura la exportación, D1 puede retener las demás consultas a esa base. La base es pequeña, así que la espera será de segundos.

### 2.1 Marcador de recuperación (Time Travel)
```
npx wrangler d1 time-travel info podcastdelmigrante-directorio
```
- Anotar el **bookmark** y la hora, en UTC, en el informe del lanzamiento.
- Time Travel conserva 30 días en el plan de pago (7 en el gratuito).

### 2.2 Copia exportable
```
npx wrangler d1 export podcastdelmigrante-directorio --remote --output=respaldo-directorio-AAAAMMDD-HHMM.sql
sha256sum respaldo-directorio-AAAAMMDD-HHMM.sql > respaldo-directorio-AAAAMMDD-HHMM.sql.sha256
```
- Guardar los dos archivos **solo** en el almacenamiento privado de la Dirección.
- **Nunca** subirlos a GitHub, al chat ni al correo: contienen datos personales de solicitantes.

### 2.3 Integridad y recuentos de la base en producción (solo lectura)
```
npx wrangler d1 execute podcastdelmigrante-directorio --remote --command "PRAGMA quick_check"
npx wrangler d1 execute podcastdelmigrante-directorio --remote --command "PRAGMA foreign_key_check"
npx wrangler d1 execute podcastdelmigrante-directorio --remote --command "SELECT 'business_applications' t, COUNT(*) n FROM business_applications UNION ALL SELECT 'application_events', COUNT(*) FROM application_events UNION ALL SELECT 'deletion_requests', COUNT(*) FROM deletion_requests UNION ALL SELECT 'business_invitations', COUNT(*) FROM business_invitations UNION ALL SELECT 'business_memberships', COUNT(*) FROM business_memberships UNION ALL SELECT 'membership_events', COUNT(*) FROM membership_events"
```
Resultado esperado:
- `quick_check` = `ok`;
- `foreign_key_check` sin filas;
- seis recuentos, que se anotan.

Si D1 rechaza algún `PRAGMA`, se anota y vale la comprobación local de §2.4.

### 2.4 Prueba de restauración local (no toca producción)
```
sha256sum -c respaldo-directorio-AAAAMMDD-HHMM.sql.sha256
python3 -c "import sqlite3,sys; c=sqlite3.connect('prueba-restauracion.db'); c.executescript(open(sys.argv[1],encoding='utf-8').read()); print(c.execute('PRAGMA integrity_check').fetchone()[0]); [print(t, c.execute(f'SELECT COUNT(*) FROM {t}').fetchone()[0]) for t in ['business_applications','application_events','deletion_requests','business_invitations','business_memberships','membership_events']]" respaldo-directorio-AAAAMMDD-HHMM.sql
```
(Con `sqlite3` instalado, sirve también `sqlite3 prueba-restauracion.db < respaldo….sql`.)

Resultado esperado:
- `ok`;
- los seis recuentos **idénticos** a §2.3.

Después se borra `prueba-restauracion.db`. **Cualquier diferencia detiene el proceso.**

### 2.5 Método usado el 08-12-2026: respaldo lógico de solo lectura

La exportación nativa (§2.2) requiere el permiso D1 Write. Por decisión de la Dirección se usó otro método, con un token temporal **D1 Read**:

1. Marcador de Time Travel al inicio y al final. Deben coincidir, lo que demuestra que no hubo escrituras durante la copia.
2. Esquema completo leído de `sqlite_master`: tablas, índices, triggers, vistas y `sqlite_sequence`.
3. Todas las filas leídas con `quote()`, que conserva el tipo exacto de cada valor, en una única petición por lotes.
4. Una segunda lectura independiente.
5. Archivo `.sql` restaurable, que se restaura en local con `integrity_check` y `foreign_key_check`.
6. Huella SHA-256 de cada tabla, que debe ser igual en la lectura 1, la lectura 2 y la restauración.
7. Entrega cifrada (7z AES-256 con nombres cifrados) a la Dirección y borrado de las copias del contenedor.

**Para restaurar el `.sql` en D1:**
- siempre en una base **nueva**;
- quitar antes las líneas `BEGIN TRANSACTION;` y `COMMIT;`, que D1 no admite.

---

## 3. 🔒 Migraciones 0006, 0007 y 0008

Solo después de §2 completo. Son **aditivas**: no tocan solicitudes, historial, membresías ni datos bilingües.

```
npx wrangler d1 execute podcastdelmigrante-directorio --remote --command "SELECT (SELECT COUNT(*) FROM sqlite_master WHERE name LIKE 'billing_%') AS objetos_billing, (SELECT COUNT(*) FROM business_applications) AS solicitudes, (SELECT COUNT(*) FROM business_memberships) AS membresias"
npx wrangler d1 execute podcastdelmigrante-directorio --remote --file db/directorio/0006_facturacion.sql
npx wrangler d1 execute podcastdelmigrante-directorio --remote --file db/directorio/0007_suscripcion_contratada.sql
npx wrangler d1 execute podcastdelmigrante-directorio --remote --file db/directorio/0008_fidelidad_mes13.sql
```

**Antes de aplicar:**
- `objetos_billing` debe ser 0.

**Después de aplicar:**
- ejecutar la consulta de comprobación de `pagos-migracion-produccion.md` §3;
- valores esperados: 11 tablas, 4 triggers, `indice_0007=1`, `indice_antiguo=0`, 5 protegidos, 5 parámetros, 0 movimientos;
- solicitudes y membresías iguales a las de antes;
- repetir los seis recuentos de §2.3: deben ser idénticos;
- con el mismo método de §2.5, solo lectura, comparar la huella de cada una de las 6 tablas existentes y la de las membresías de los perfiles protegidos con el registro del respaldo. Deben ser idénticas.

**Vuelta atrás:** la de `pagos-migracion-produccion.md` §4. Antes de cualquier cobro, `DROP` de los objetos `billing_*`, que están vacíos. El bookmark solo como último recurso.

---

## 4. Orden de fusión y despliegue (todo 🔒)

| Paso | Acción | Comprobación |
|---|---|---|
| 1 | §2 respaldo y §3 migraciones | Recuentos idénticos |
| 2 | Fusionar PR #143 (pagos y panel) | `/pago` muestra «cerrado»; el sitio bilingüe no cambia |
| 3 | Pages Production: binding `PAGOS_DB` → `podcastdelmigrante-directorio`; `STRIPE_PRICE_ID`; `PAGOS_SITE_ORIGIN = https://podcastdelmigrante.com`; **sin** `PAGOS_ABIERTOS` | — |
| 4 | Fusionar PR #148 (activación) y definir `PAGOS_MODO = live` en Pages Production | `/pagos/estado` responde 503 mientras falte el secreto del webhook |
| 5 | Stripe LIVE: crear el webhook con los 15 eventos (`pagos-lanzamiento.md` paso 6) y guardar `STRIPE_WEBHOOK_SECRET` como *Secret* en Pages Production. Nuevo despliegue | «Send test webhook» → 200 y registrado en `billing_events` |
| 6 | Fusionar PR #149 (panel de producción) | Facturación abre sin error; los crons aparecen en el Worker |
| 7 | Piloto (§7) | Cobro, recibo, conciliación y devolución correctos |
| 8 | Fusionar PR #150 (textos ES/EN), tras la revisión jurídica | e2e de precios e i18n contra producción |
| 9 | Apertura: `PAGOS_ABIERTOS = 1` | — |

El panel (#149) **solo** se fusiona después de §3. Si se fusionara antes, Facturación responde 503 («Facturación sin migrar en esta base») y los crons no hacen nada. No hay error ni escritura.

---

## 5. Verificar `tax_behavior` del precio LIVE sin credenciales LIVE

La pantalla de edición del precio no muestra el campo cuando Stripe Tax está desactivado. Se puede verificar en solo lectura desde el Dashboard, con la sesión de la Dirección y sin crear claves:

1. Stripe Dashboard en **modo real** → abrir **Workbench** (barra inferior).
2. **Inspector:** pegar `price_1UhgY82YP6njtwDVQ6ll5XY0` y leer `tax_behavior`.
   - Alternativa: pestaña **Shell** → `stripe prices retrieve price_1UhgY82YP6njtwDVQ6ll5XY0`, que es solo lectura.
3. Comprobar también: `unit_amount = 2499`, `currency = cad`, `recurring.interval = month` y `active = true`.

Con la opción A, el valor de `tax_behavior` **no afecta a ningún cobro**, porque `STRIPE_AUTOMATIC_TAX` no está definido y Stripe Tax está desactivado. Importa solo para el futuro:
- si vale `unspecified`, se podrá fijar más adelante;
- una vez fijado (`inclusive` o `exclusive`), Stripe ya no deja cambiarlo; si hiciera falta, se crea un precio nuevo.

Si algún día hay que cobrar impuestos:
- decidir con el contador entre `exclusive` (24.99 + impuestos) e `inclusive`;
- avisar a los clientes con antelación, como dicen los términos;
- solo entonces definir `STRIPE_AUTOMATIC_TAX`.

---

## 6. Cancelaciones y factura de $0: qué ve el cliente

| Situación | Qué garantiza Stripe | Qué dicen nuestros textos |
|---|---|---|
| Cancelación | Confirmación y fecha de fin en el **portal**. No hay correo de confirmación configurable | «El portal te muestra la confirmación y la fecha en que termina tu membresía» |
| Factura de $0 del mes 13 | Visible y descargable en el **portal**. Stripe **no** envía correo de facturas de $0 con cobro automático | «Puedes consultarla en el portal seguro de Stripe… puede no enviarse por correo» |
| Cobro mensual | Recibo por correo, si el correo de recibos está activado en LIVE | «Stripe te envía por correo un recibo» |
| Devolución | Recibo de devolución por correo | «Stripe envía un recibo de la devolución» |
| Recordatorio de renovación | No garantizado | No se promete («puede enviarte») |

---

## 7. 🔒 Primer cobro real controlado (sin abrir las ventas)

1. Panel de producción → generar el enlace **solo** para la solicitud interna de eRadio Global Corp. (`SOL-…`).
2. Pages Production: `PAGOS_ABIERTOS = piloto` y `PAGOS_PILOTO = SOL-…`. Nuevo despliegue.
3. Comprobar que otro enlace cualquiera responde «no disponible» (503) y que las páginas públicas siguen hablando de «solicitud».
4. Pagar **$24.99 CAD** con la tarjeta de la empresa. Después, comprobar:
   - factura pagada en Stripe y en el panel;
   - recibo por correo;
   - suscripción «al día»;
   - auditoría.
5. Panel → **Conciliar**, y el verificador en modo lectura: sin diferencias.
6. Devolución desde el panel, con la autorización humana del administrador financiero. Comprobar la devolución en Stripe, el recibo de la devolución y que la mensualidad no cuenta para el mes 13.
7. Cancelar la suscripción de prueba desde el portal y comprobar que la confirmación aparece allí.
8. **Cerrar:** borrar `PAGOS_ABIERTOS` (o poner `0`) y `PAGOS_PILOTO`, y hacer un nuevo despliegue. El webhook **sigue** procesando la devolución, la cancelación y cualquier evento de esa suscripción.

---

## 8. Cerrar las ventas no bloquea lo que ya existe

- `PAGOS_ABIERTOS` controla **solo** `/pagos/enlace` y `/pagos/checkout`, es decir, las contrataciones nuevas.
- El webhook y `/pagos/estado` dependen únicamente de que la configuración esté completa (`ready`). Con las ventas cerradas siguen procesando:
  - renovaciones, pagos fallidos y facturas;
  - devoluciones y disputas;
  - cancelaciones y el beneficio del mes 13.
- Los crons del panel (conciliación diaria `17 9 * * *` y mes 13 cada hora `47 * * * *`) no dependen del interruptor.

Lo comprueban las pruebas del PR #148: «ventas cerradas…» y «modo piloto…».

---

## 9. Recuperar eventos del webhook

**Lo que hace Stripe (no hay que suponer más):**
- Con el endpoint **activo**, Stripe reintenta durante unos **3 días** las entregas que fallan.
- Si el endpoint está **desactivado o borrado**, Stripe **no** entrega los eventos de ese intervalo. **Reactivarlo no los reenvía.** Solo continúan los reintentos que aún estaban pendientes.
- Los eventos se pueden consultar y reenviar a mano durante **30 días**.

**Procedimiento tras una caída del sitio, un error 5xx o un endpoint desactivado:**
1. Anotar el intervalo afectado, en UTC.
2. Stripe Dashboard (modo real) → **Workbench → Webhooks** → el endpoint → **Event deliveries**. Filtrar las fallidas y **Resend** cada una. El webhook es idempotente (`billing_events`): reenviar un evento ya procesado no duplica nada.
3. Si el endpoint estuvo desactivado, en **Workbench → Events** buscar los eventos de los 15 tipos dentro del intervalo y reenviarlos al endpoint.
4. Panel → **Conciliar**: lee de Stripe las suscripciones y facturas de los últimos 35 días y recupera facturas, devoluciones y disputas que falten.
5. Verificador en modo lectura y comparación del panel con Stripe: suscripciones activas, facturas pagadas y devoluciones del intervalo.
6. Anotar el incidente en el informe de operaciones.

**Por eso, en la reversión se prefiere cerrar las ventas (`PAGOS_ABIERTOS=0`) antes que desactivar el endpoint.**

---

## 10. Reversión (de menor a mayor impacto)

| Nivel | Acción | Efecto |
|---|---|---|
| 1 | `PAGOS_ABIERTOS=0` (o borrarla) en Pages | Nadie nuevo puede contratar; renovaciones, devoluciones y eventos **siguen** |
| 2 | Revertir el PR #150 (textos) | Vuelven los textos anteriores; los pagos no cambian |
| 3 | Revertir el PR #148 (activación) o `PAGOS_MODO=test` | Toda llamada LIVE falla antes de salir; el webhook LIVE responde 400 o 503 → **recuperar los eventos con §9** al volver |
| 4 | Comentar `[triggers]` del panel | Paran los crons; los beneficios pendientes quedan en D1 |
| 5 | Desactivar el endpoint en Stripe | **Evitar.** Los eventos de ese intervalo no se reenvían solos (§9) |
| 6 | Restaurar D1 con el bookmark de §2.1 | **Último recurso**: pierde todo lo escrito después, también los registros financieros. Solo con la aprobación de la Dirección |

Las suscripciones activas se pausan o cancelan desde Stripe solo por decisión expresa de la Dirección. **Nunca** se borran registros financieros.
