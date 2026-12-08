#!/usr/bin/env node
/*
  Prueba integral del beneficio «mes 13 gratuito» con la API REAL de Stripe en
  MODO DE PRUEBA y relojes de prueba (Test Clocks). Solo TEST.

    node scripts/pagos-test/escenario-mes13.mjs --plan                  (sin red)
    (con red: anteponer NODE_USE_ENV_PROXY=1 para que fetch de Node pase por el proxy que inyecta la clave)
    node scripts/pagos-test/escenario-mes13.mjs --ejecutar              (ciclo de 14 meses)
    node scripts/pagos-test/escenario-mes13.mjs --ejecutar --devolucion (más el caso de una devolución antes del mes 13)
    Opciones: --conservar (no borra los relojes al terminar)
              --informe RUTA.md (guarda el resultado en Markdown)

  Qué usa:
  - Stripe: la API real en modo de prueba. Dinero simulado, tarjeta 4242
    (pm_card_visa). Cada escenario va en su propio reloj de prueba, que se
    borra al final y arrastra consigo a su cliente y su suscripción.
  - Base de datos: SQLite LOCAL en memoria, con todas las migraciones del
    repositorio. NUNCA toca ninguna base D1 de Cloudflare, ni la de pruebas
    ni la de producción.
  - Código: el mismo de producción. Procesa los eventos con
    procesarEvento() del webhook del sitio, que relee todo de la API de Stripe,
    y con la revisión horaria del panel (revisionFidelidad).
  - Permisos mínimos: el «sitio» corre sin FIDELIDAD_STRIPE_DESDE_WEBHOOK.
    Quien pone o retira el cupón es la revisión horaria del «panel».

  Credencial: una clave restringida de PRUEBA guardada como secreto de red de
  la sesión para api.stripe.com (nunca en el código, el chat ni archivos).
  Permisos de esa clave (todo lo demás en None):
    Write: Test clocks, Customers, PaymentMethods, Subscriptions, Coupons, Refunds
    Read:  Prices, Products, Invoices, Charges, Balance, PaymentIntents, Disputes

  Protecciones: se detiene si Stripe responde en modo real, si el precio no es
  de 24.99 CAD al mes o si la base no es la local en memoria.

  Webhooks: los objetos de los relojes también generan eventos hacia el
  webhook de PRUEBAS de la vista previa, que no conoce la membresía local:
  quedan como alerta «sin membresía» en la base de PRUEBAS. Al borrar los
  relojes desaparecen de Stripe, y el verificador no los reporta.
*/
import { writeFileSync } from "node:fs";

export const PASOS = [
  ["0", "Protecciones: Stripe en modo de prueba; precio de PRUEBA `premium_mensual_cad` = 24.99 CAD mensual; base SQLite local en memoria"],
  ["1", "Membresía Premium de pago local (enlace de pago) + reloj de prueba + cliente ficticio con tarjeta 4242"],
  ["2", "Suscripción con metadata.membership_id → primer cobro inmediato de $24.99 (sin prueba, sin cupón, sin factura de $0)"],
  ["3", "Avance del reloj mes a mes (meses 2 a 12) → 12 facturas pagadas de $24.99 CAD con cargo; eventos procesados por el webhook del sitio"],
  ["4", "Sitio con permisos mínimos: el beneficio queda «pendiente» y no escribe en Stripe → revisión horaria del panel: cupón 100 % «once» puesto"],
  ["5", "Mes 13: factura de $0.00 pagada, sin cargo ni intento de pago; el cliente sigue con 12 cargos; beneficio «consumido»; suscripción activa"],
  ["6", "Mes 14: vuelve el precio normal ($24.99 con cargo); total de los 13 primeros meses = $299.88; sin un segundo mes gratis"],
  ["7", "(--devolucion) Segundo reloj: 12 pagadas → cupón puesto → devolución de la 7.ª → la revisión horaria retira el cupón → el mes 13 se cobra (12.ª elegible) → la revisión lo vuelve a poner → el mes 14 sale por $0"],
  ["8", "Limpieza: borrar los relojes de prueba (y con ellos clientes y suscripciones)"],
];

const args = process.argv.slice(2);
if (import.meta.url === `file://${process.argv[1]}`) {
  if (!args.includes("--ejecutar")) {
    console.log("Plan (no se ejecuta nada):\n" + PASOS.map(([n, t]) => `  ${n}. ${t}`).join("\n"));
  } else {
    const i = args.indexOf("--informe");
    await ejecutar({ devolucion: args.includes("--devolucion"), conservar: args.includes("--conservar"), informe: i >= 0 ? args[i + 1] : null });
  }
}

/* `apiBase` solo lo usa el ensayo sin red (tests/pagos-escenario-mes13.test.mjs),
   que simula Stripe y sus relojes; la ejecución real siempre usa api.stripe.com. */
export async function ejecutar({ devolucion = false, conservar = false, informe = null, apiBase = undefined, esperaMs = 2000 } = {}) {
  const { stripeRequest } = await import("../../functions/_lib/stripe.js");
  const P = await import("../../functions/_lib/pagos.js");
  const F = await import("../../functions/_lib/fidelidad.js");
  const { fakeD1 } = await import("../../tests/helpers/fake-cloudflare.mjs");
  const { resumen } = await import("../../admin-worker/src/facturacion.js");

  const lineas = [];
  const log = (t) => { console.log(t); lineas.push(t); };
  let fallos = 0;
  const comprobar = (ok, texto) => { if (!ok) fallos++; log(`${ok ? "✔" : "✖"} ${texto}`); return ok; };
  const corrida = new Date().toISOString().replace(/\D/g, "").slice(0, 14);
  const baseEnv = {
    STRIPE_SECRET_KEY: process.env.STRIPE_SECRET_KEY || "rk_test_InyectadaPorElProxyDeRed000000",
    PAGOS_MODO: "test",
    PAGOS_ABIERTOS: "1",
    STRIPE_WEBHOOK_SECRET: "whsec_local_no_se_usa",
    ...(apiBase ? { STRIPE_API_BASE: apiBase } : {}),
  };
  const st = (m, path, params = {}, key) => stripeRequest(baseEnv, m, path, params, key ? { idempotencyKey: `escenario-mes13-${corrida}-${key}` } : {});
  const relojes = [];

  /* 0. Protecciones */
  const bal = await st("GET", "/v1/balance");
  if (bal.livemode) throw new Error("Stripe en modo REAL: detenido");
  const price = process.env.STRIPE_PRICE_ID
    ? await st("GET", `/v1/prices/${process.env.STRIPE_PRICE_ID}`)
    : ((await st("GET", "/v1/prices", { lookup_keys: ["premium_mensual_cad"], active: true, limit: 1 })).data || [])[0] || {};
  if (price.livemode || price.unit_amount !== 2499 || price.currency !== "cad" || !price.recurring || price.recurring.interval !== "month" || price.recurring.interval_count !== 1) throw new Error("El precio de PRUEBA no es 24.99 CAD mensual: detenido");
  log(`# Escenario mes 13 en Stripe TEST (${new Date().toISOString()})`);
  comprobar(true, `0. Modo de prueba; precio ${price.id} = 24.99 CAD/mes (tax_behavior: ${price.tax_behavior || "sin definir"}); base local en memoria`);

  try {
    const r1 = await ciclo("A", { conDevolucion: false });
    let r2 = null;
    if (devolucion) r2 = await ciclo("B", { conDevolucion: true });
    log("");
    log(`Resultado: ${fallos ? `${fallos} comprobación(es) FALLIDA(S)` : "todas las comprobaciones correctas"}`);
    return { fallos, r1, r2 };
  } finally {
    if (!conservar) {
      for (const c of relojes) {
        await st("DELETE", `/v1/test_helpers/test_clocks/${c}`).then(() => log(`8. Reloj ${c} borrado (cliente y suscripción incluidos)`)).catch((e) => log(`8. No se pudo borrar el reloj ${c}: ${e.status || e.message}`));
      }
    } else log(`8. Relojes conservados: ${relojes.join(", ")}`);
    if (informe) writeFileSync(informe, lineas.join("\n") + "\n");
  }

  /* ------------------------------------------------------------------ */
  async function ciclo(nombre, { conDevolucion }) {
    log("");
    log(`## Escenario ${nombre}${conDevolucion ? " (devolución antes del mes 13)" : " (ciclo completo de 14 meses)"}`);
    const db = fakeD1();
    const env = { ...baseEnv, PAGOS_DB: db, STRIPE_PRICE_ID: price.id };
    const raw = db._db;
    const appId = `SOL-${corrida.slice(0, 8)}-MES13${nombre}`;
    raw.prepare(
      `INSERT INTO business_applications (id, idempotency_key, created_at, updated_at, status, name, category, city, province, representative, summary, email, image_kind, image_key, image_type, image_bytes, consent_version, consent_at, notes)
       VALUES (?, ?, ?, ?, 'en_revision', ?, 'servicios', 'Calgary', 'Alberta', 'Prueba', 'Escenario de prueba', 'mes13-prueba@example.com', 'logo', 'k', 'image/png', 10, 'v', ?, 'Plan Premium ($24.99).')`
    ).run(appId, "idem-" + appId, new Date().toISOString(), new Date().toISOString(), `Empresa ficticia mes 13 ${nombre}`, new Date().toISOString());
    const link = await P.crearEnlacePago(db, { applicationId: appId, actor: "escenario-mes13" });
    const mid = link.membershipId;

    /* 1. Reloj + cliente + tarjeta */
    const ahora = Math.floor(Date.now() / 1000);
    const reloj = await st("POST", "/v1/test_helpers/test_clocks", { frozen_time: ahora, name: `pdm-mes13-${nombre}-${corrida}` }, `reloj-${nombre}`);
    relojes.push(reloj.id);
    const cliente = await st("POST", "/v1/customers", { test_clock: reloj.id, name: `Empresa ficticia mes 13 ${nombre}`, email: "mes13-prueba@example.com", payment_method: "pm_card_visa", invoice_settings: { default_payment_method: "pm_card_visa" }, metadata: { escenario: "mes13", membership_id: mid } }, `cliente-${nombre}`);
    comprobar(!cliente.livemode, `1. Reloj ${reloj.id}, cliente ${cliente.id} con tarjeta 4242; membresía local ${mid}`);

    /* 2. Suscripción: primer cobro inmediato */
    const sub = await st("POST", "/v1/subscriptions", { customer: cliente.id, items: [{ price: price.id }], metadata: { membership_id: mid, escenario: "mes13" }, payment_behavior: "error_if_incomplete" }, `sub-${nombre}`);
    let n = 0;
    const evento = (type, object) => P.procesarEvento(env, db, { id: `evt_local_${nombre}_${++n}`, type, livemode: false, created: Math.floor(Date.now() / 1000), api_version: "2025-01-27.acacia", data: { object } });
    await evento("customer.subscription.created", { id: sub.id, object: "subscription" });
    const vistas = new Set();
    const procesarFacturas = async () => {
      const lista = ((await st("GET", "/v1/invoices", { subscription: sub.id, limit: 100 })).data || []).reverse();
      const nuevas = [];
      for (const inv of lista) {
        if (vistas.has(inv.id) || inv.status === "draft") continue;
        vistas.add(inv.id);
        nuevas.push(inv);
        if (inv.status === "paid") await evento("invoice.paid", { id: inv.id, object: "invoice", subscription: sub.id, billing_reason: inv.billing_reason });
      }
      await evento("customer.subscription.updated", { id: sub.id, object: "subscription" });
      return nuevas;
    };
    const [primera] = await procesarFacturas();
    comprobar(sub.status === "active" && !sub.trial_end && !(sub.discounts || []).length, `2. Suscripción ${sub.id} activa, sin prueba gratuita ni descuento`);
    comprobar(primera && primera.billing_reason === "subscription_create" && primera.amount_paid === 2499 && primera.currency === "cad" && !!primera.charge, `2. Mes 1: factura ${primera && primera.number} pagada por $${((primera && primera.amount_paid) || 0) / 100} CAD con cargo ${primera && primera.charge}`);

    /* Avanza el reloj hasta pasada la próxima renovación y procesa sus facturas */
    const avanzarMes = async () => {
      const s = await st("GET", `/v1/subscriptions/${sub.id}`);
      const destino = s.current_period_end + 2 * 3600; /* el borrador se finaliza ~1 h después */
      await st("POST", `/v1/test_helpers/test_clocks/${reloj.id}/advance`, { frozen_time: destino });
      for (let i = 0; i < 90; i++) {
        const c = await st("GET", `/v1/test_helpers/test_clocks/${reloj.id}`);
        if (c.status === "ready") break;
        if (c.status === "internal_failure") throw new Error("El reloj de prueba falló");
        await new Promise((r) => setTimeout(r, esperaMs));
      }
      return procesarFacturas();
    };

    /* 3. Meses 2 a 12 */
    const pagadas = [primera];
    for (let mes = 2; mes <= 12; mes++) {
      const nuevas = await avanzarMes();
      const f = nuevas.find((x) => x.billing_reason === "subscription_cycle");
      pagadas.push(f);
      if (!f || f.status !== "paid" || f.amount_paid !== 2499 || !f.charge) comprobar(false, `3. Mes ${mes}: factura inesperada ${JSON.stringify(f && { id: f.id, status: f.status, amount_paid: f.amount_paid })}`);
    }
    comprobar(pagadas.length === 12 && pagadas.every((f) => f && f.status === "paid" && f.amount_paid === 2499 && f.charge), `3. 12 mensualidades pagadas de $24.99 CAD, cada una con su cargo`);
    const cargos12 = ((await st("GET", "/v1/charges", { customer: cliente.id, limit: 100 })).data || []).filter((c) => c.paid && c.status === "succeeded");
    comprobar(cargos12.length === 12 && cargos12.every((c) => c.amount === 2499 && c.currency === "cad"), `3. Stripe registra 12 cargos de $24.99 CAD`);

    /* 4. El sitio no escribe; la revisión horaria del panel pone el cupón */
    const l4 = raw.prepare("SELECT * FROM billing_loyalty WHERE stripe_subscription_id = ?").get(sub.id);
    comprobar(l4 && l4.status === "pendiente" && l4.eligible_count === 12, `4. Beneficio decidido por el webhook del sitio: ${l4 && l4.status} (${l4 && l4.eligible_count} elegibles), sin escribir en Stripe`);

    if (conDevolucion) {
      await F.revisionFidelidad(env, db, { puedeCobrar: P.puedeCobrar });
      const septima = pagadas[6];
      const re = await st("POST", "/v1/refunds", { charge: septima.charge, reason: "requested_by_customer", metadata: { escenario: "mes13" } }, `devolucion-${nombre}`);
      await evento("charge.refunded", { id: septima.charge, object: "charge", payment_intent: septima.payment_intent, amount_refunded: 2499 });
      const antes = raw.prepare("SELECT status FROM billing_loyalty WHERE stripe_subscription_id = ?").get(sub.id).status;
      comprobar(re.status === "succeeded" && antes === "aplicado", `7. Devolución de PRUEBA ${re.id} de la 7.ª mensualidad: el sitio la registra y deja el retiro a la revisión horaria (beneficio ${antes})`);
      const rv = await F.revisionFidelidad(env, db, { puedeCobrar: P.puedeCobrar });
      const s7 = await st("GET", `/v1/subscriptions/${sub.id}`, { expand: ["discounts"] });
      comprobar(rv.retiradas === 1 && !(s7.discounts || []).length, `7. Revisión horaria: cupón retirado de la suscripción (11 elegibles)`);
      const [trece] = (await avanzarMes()).filter((x) => x.billing_reason === "subscription_cycle");
      comprobar(trece && trece.amount_paid === 2499 && !!trece.charge, `7. Mes 13 cobrado ($24.99): completa de nuevo 12 elegibles`);
      await F.revisionFidelidad(env, db, { puedeCobrar: P.puedeCobrar });
      const [catorce] = (await avanzarMes()).filter((x) => x.billing_reason === "subscription_cycle");
      comprobar(catorce && catorce.total === 0 && catorce.amount_paid === 0 && !catorce.charge && catorce.status === "paid", `7. Mes 14: factura ${catorce && catorce.number} por $0.00, sin cargo (beneficio concedido de nuevo, una sola vez)`);
      const l7 = raw.prepare("SELECT status FROM billing_loyalty WHERE stripe_subscription_id = ?").get(sub.id);
      comprobar(l7.status === "consumido", `7. Beneficio ${l7.status}; alertas de cobro indebido: ${raw.prepare("SELECT COUNT(*) n FROM billing_audit WHERE action = 'alerta_critica_cobro_mes_gratuito'").get().n}`);
      return { reloj: reloj.id, suscripcion: sub.id };
    }

    const rv = await F.revisionFidelidad(env, db, { puedeCobrar: P.puedeCobrar });
    const s4 = await st("GET", `/v1/subscriptions/${sub.id}`, { expand: ["discounts"] });
    const d = (s4.discounts || [])[0];
    comprobar(rv.aplicadas === 1 && d && d.coupon && d.coupon.id === F.cuponId(env) && d.coupon.percent_off === 100 && d.coupon.duration === "once", `4. Revisión horaria del panel: cupón ${d && d.coupon && d.coupon.id} (100 %, once) puesto en la suscripción`);
    const rv2 = await F.revisionFidelidad(env, db, { puedeCobrar: P.puedeCobrar });
    comprobar(rv2.aplicadas === 0 && rv2.reaplicadas === 0, `4. Repetir la revisión no hace nada más (idempotente)`);

    /* 5. Mes 13 */
    const [trece] = (await avanzarMes()).filter((x) => x.billing_reason === "subscription_cycle");
    comprobar(trece && trece.status === "paid" && trece.total === 0 && trece.amount_paid === 0, `5. Mes 13: factura ${trece && trece.number} pagada por $0.00 (subtotal $${((trece && trece.subtotal) || 0) / 100}, descuento del cupón)`);
    comprobar(trece && !trece.charge && !trece.payment_intent, `5. Mes 13: sin cargo ni intento de pago`);
    const cargos13 = ((await st("GET", "/v1/charges", { customer: cliente.id, limit: 100 })).data || []).filter((c) => c.paid);
    comprobar(cargos13.length === 12, `5. El cliente sigue con ${cargos13.length} cargos: ninguno en el mes gratuito`);
    const l5 = raw.prepare("SELECT * FROM billing_loyalty WHERE stripe_subscription_id = ?").get(sub.id);
    const s5 = await st("GET", `/v1/subscriptions/${sub.id}`, { expand: ["discounts"] });
    comprobar(l5.status === "consumido" && l5.free_invoice_id === trece.id && s5.status === "active" && !(s5.discounts || []).length, `5. Beneficio consumido (comprobante ${trece.number}); suscripción ${s5.status}; el cupón «once» ya no está`);

    /* 6. Mes 14 */
    const [catorce] = (await avanzarMes()).filter((x) => x.billing_reason === "subscription_cycle");
    comprobar(catorce && catorce.status === "paid" && catorce.amount_paid === 2499 && !!catorce.charge, `6. Mes 14: vuelve el precio normal, factura ${catorce && catorce.number} por $24.99 con cargo`);
    const filas = raw.prepare("SELECT amount_paid FROM billing_invoices WHERE stripe_subscription_id = ? ORDER BY period_start").all(sub.id);
    const total13 = filas.slice(0, 13).reduce((t, f) => t + f.amount_paid, 0);
    comprobar(filas.length === 14 && total13 === 29988, `6. Primeros 13 meses: $${(total13 / 100).toFixed(2)} CAD (12 × $24.99 + $0.00)`);
    const unaVez = raw.prepare("SELECT COUNT(*) n FROM billing_audit WHERE action = 'fidelidad_mes_gratuito'").get().n;
    const alertas = raw.prepare("SELECT action, COUNT(*) n FROM billing_audit WHERE action LIKE 'alerta%' GROUP BY action").all();
    comprobar(unaVez === 1 && !alertas.some((a) => /cobro_mes_gratuito|factura_cero|cupon/.test(a.action)), `6. Un solo mes gratuito; alertas: ${alertas.length ? alertas.map((a) => `${a.action}=${a.n}`).join(", ") : "ninguna"}`);
    const panel = await resumen(db, {});
    log(`   Panel (local): ingresos ${panel.ingresos} ¢, facturas de $0: ${panel.facturas_cero}, beneficios consumidos: ${panel.fidelidad && panel.fidelidad.consumidos}`);
    return { reloj: reloj.id, suscripcion: sub.id, total13 };
  }
}
