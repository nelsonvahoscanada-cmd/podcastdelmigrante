# Resultado: prueba integral del mes 13 en Stripe TEST (06-12-2026)

**Resultado: 27 de 27 comprobaciones correctas.** Stripe en modo de prueba, relojes de prueba (Test Clocks), tarjeta ficticia 4242, base SQLite local en memoria. Sin dinero real, sin producción, sin bases D1.

Ejecutado con `NODE_USE_ENV_PROXY=1 node scripts/pagos-test/escenario-mes13.mjs --ejecutar --devolucion` y la clave restringida temporal `escenario-mes13-temporal` (inyectada por el proxy de red; nunca en el código ni en archivos). Los dos relojes se borraron y Stripe confirma que ya no existen (`resource_missing`).

Salida íntegra del script:

```
# Escenario mes 13 en Stripe TEST (2026-12-06T17:48:39.052Z)
✔ 0. Modo de prueba; precio price_1UgDnh2YP6njtwDVETiyCBws = 24.99 CAD/mes (tax_behavior: unspecified); base local en memoria

## Escenario A (ciclo completo de 14 meses)
✔ 1. Reloj clock_1UjjYB2YP6njtwDVCb9ATLZZ, cliente cus_VlG49LZ55JSatb con tarjeta 4242; membresía local MEM-20261206-WUUGP6
✔ 2. Suscripción sub_1UjjYC2YP6njtwDVONiYPuto activa, sin prueba gratuita ni descuento
✔ 2. Mes 1: factura XCBWLKIZ-0001 pagada por $24.99 CAD con cargo ch_3UjjYC2YP6njtwDV0MMYg6qN
✔ 3. 12 mensualidades pagadas de $24.99 CAD, cada una con su cargo
✔ 3. Stripe registra 12 cargos de $24.99 CAD
✔ 4. Beneficio decidido por el webhook del sitio: pendiente (12 elegibles), sin escribir en Stripe
✔ 4. Revisión horaria del panel: cupón pdm-fidelidad-mes-13 (100 %, once) puesto en la suscripción
✔ 4. Repetir la revisión no hace nada más (idempotente)
✔ 5. Mes 13: factura XCBWLKIZ-0013 pagada por $0.00 (subtotal $24.99, descuento del cupón)
✔ 5. Mes 13: sin cargo ni intento de pago
✔ 5. El cliente sigue con 12 cargos: ninguno en el mes gratuito
✔ 5. Beneficio consumido (comprobante XCBWLKIZ-0013); suscripción active; el cupón «once» ya no está
✔ 6. Mes 14: vuelve el precio normal, factura XCBWLKIZ-0014 por $24.99 con cargo
✔ 6. Primeros 13 meses: $299.88 CAD (12 × $24.99 + $0.00)
✔ 6. Un solo mes gratuito; alertas: ninguna
   Panel (local): ingresos 2499 ¢, facturas de $0: 0, beneficios consumidos: 1

## Escenario B (devolución antes del mes 13)
✔ 1. Reloj clock_1Ujjah2YP6njtwDVGerTZXaA, cliente cus_VlG6Q27B5tOKMG con tarjeta 4242; membresía local MEM-20261206-63EH7H
✔ 2. Suscripción sub_1Ujjai2YP6njtwDVA0f0gIkV activa, sin prueba gratuita ni descuento
✔ 2. Mes 1: factura HIUKHOCC-0001 pagada por $24.99 CAD con cargo ch_3Ujjai2YP6njtwDV17PXIsVG
✔ 3. 12 mensualidades pagadas de $24.99 CAD, cada una con su cargo
✔ 3. Stripe registra 12 cargos de $24.99 CAD
✔ 4. Beneficio decidido por el webhook del sitio: pendiente (12 elegibles), sin escribir en Stripe
✔ 7. Devolución de PRUEBA re_3Ujjbn2YP6njtwDV0hKOxIXY de la 7.ª mensualidad: el sitio la registra y deja el retiro a la revisión horaria (beneficio aplicado)
✔ 7. Revisión horaria: cupón retirado de la suscripción (11 elegibles)
✔ 7. Mes 13 cobrado ($24.99): completa de nuevo 12 elegibles
✔ 7. Mes 14: factura HIUKHOCC-0014 por $0.00, sin cargo (beneficio concedido de nuevo, una sola vez)
✔ 7. Beneficio consumido; alertas de cobro indebido: 0

Resultado: todas las comprobaciones correctas
8. Reloj clock_1UjjYB2YP6njtwDVCb9ATLZZ borrado (cliente y suscripción incluidos)
8. Reloj clock_1Ujjah2YP6njtwDVGerTZXaA borrado (cliente y suscripción incluidos)
```
