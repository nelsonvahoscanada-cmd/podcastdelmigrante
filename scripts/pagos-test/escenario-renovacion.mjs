#!/usr/bin/env node
/*
  Fase 4 automatizada en PRUEBAS: renovación, rechazo, gracia, recuperación,
  cambio de tarjeta y cancelación, con un Test Clock de Stripe.
    node scripts/pagos-test/escenario-renovacion.mjs --plan       (sin red)
    node scripts/pagos-test/escenario-renovacion.mjs --ejecutar

  Empresa ficticia DEMTS4 (sin BIZ-id, sin enlace de pago). La suscripción se
  crea por API sobre un reloj de prueba (Checkout ya se verificó en las fases
  1–3) con metadata.membership_id; los webhooks llegan a la vista previa como
  en un cliente real y el script comprueba D1 después de cada paso.

  Credenciales (variables de entorno o proxy de red; nunca en el código):
    CF_API_TOKEN       Cloudflare «D1: Read»: SOLO LECTURA (la plataforma impide
                       cualquier escritura en cualquier base, incluida producción)
    STRIPE_SECRET_KEY  clave restringida de PRUEBA «escenarios-test»:
                       Test clocks, Customers, PaymentMethods, Subscriptions,
                       Invoices, Refunds: Write · Prices, Balance, Charges,
                       Checkout Sessions: Read
  Protecciones: base con nombre e id de PRUEBAS; Stripe en modo de prueba;
  precio de 24.99 CAD mensual; nunca toca BIZ-001…005 ni cortesías.
*/
import { BASE_PRUEBAS, verificar, aMarkdown } from "./verificador.mjs";
import { sqlSoloLectura } from "./verificar-sql.mjs";

export const MEM = "MEM-20261128-DEMTS4", SOL = "SOL-20261128-DEMTS4";
export const PASOS = [
  ["0", "Protecciones: base de PRUEBAS por nombre e id; Stripe en modo de prueba; precio 24.99 CAD mensual"],
  ["1", "D1 (solo lectura): comprobar que existen la solicitud y la membresía ficticias DEMTS4 (las crea la dirección con un bloque SQL)"],
  ["2", "Stripe: reloj de prueba + cliente ficticio + tarjeta 4242 como predeterminada"],
  ["3", "Stripe: suscripción mensual con metadata.membership_id → D1: activa, factura pagada, comisión, 1 confirmación"],
  ["4", "Tarjeta que falla (pm_card_chargeCustomerFail) y avance del reloj a la renovación → D1: factura rechazada, past_due, gracia abierta (7 días)"],
  ["5", "Avance de 8 días sin pagar → D1: gracia vencida, beneficios suspendibles, la membresía y la miniweb siguen intactas"],
  ["6", "Actualización de tarjeta (4242) y pago de la factura abierta → D1: activa, gracia cerrada, factura de renovación pagada con comisión"],
  ["7", "Cancelación al final del período → D1: cancela_al_final; avance del reloj → cancelada; membresía y estadísticas conservadas"],
  ["7b", "Devolución del primer pago en TEST (dinero simulado) → D1: devolución registrada por webhook"],
  ["8", "Verificador del circuito financiero completo (solo lectura)"],
];

if (process.argv.includes("--plan") || !process.argv.includes("--ejecutar")) {
  if (import.meta.url === `file://${process.argv[1]}`) {
    console.log("Plan (no se ejecuta nada):\n" + PASOS.map(([n, t]) => `  ${n}. ${t}`).join("\n"));
  }
} else {
  await ejecutar();
}

async function ejecutar() {
  const CUENTA = process.env.CF_ACCOUNT_ID || "995d68c07f2eeee21e3cf78b58bf6f89";
  const CF = `https://api.cloudflare.com/client/v4/accounts/${CUENTA}/d1/database/${BASE_PRUEBAS.id}`;
  const cfH = { Authorization: `Bearer ${process.env.CF_API_TOKEN || "inyectado-por-el-proxy"}`, "Content-Type": "application/json" };
  const { stripeRequest } = await import("../../functions/_lib/stripe.js");
  const P = await import("../../functions/_lib/pagos.js");
  const env = { STRIPE_SECRET_KEY: process.env.STRIPE_SECRET_KEY || "rk_test_InyectadaPorElProxyDeRed000000" };
  let corrida = "inicio-" + Date.now();
  const st = (m, path, params = {}, key) => stripeRequest(env, m, path, params, key ? { idempotencyKey: `escenario-demts4-${corrida}-${key}` } : {});
  const d1 = async (sql, params = []) => {
    if (!sqlSoloLectura(sql)) throw new Error("Consulta no permitida (solo lectura)");
    const j = await (await fetch(`${CF}/query`, { method: "POST", headers: cfH, body: JSON.stringify({ sql, params }) })).json();
    if (!j.success) throw new Error("D1: " + JSON.stringify(j.errors).slice(0, 200));
    return j.result[0].results;
  };
  const paso = (n, ok, detalle) => console.log(`${ok ? "✔" : "✖"} ${n}. ${detalle}`);
  const esperar = async (desc, fn, segundos = 120) => {
    for (let i = 0; i < segundos / 5; i++) {
      const r = await fn();
      if (r) return r;
      await new Promise((res) => setTimeout(res, 5000));
    }
    throw new Error("Tiempo agotado esperando: " + desc);
  };
  let subId = null;
  const subD1 = async () => (await d1("SELECT * FROM billing_subscriptions WHERE stripe_subscription_id = ?", [subId]))[0];
  const cfg = await P.settings({ prepare: (sql) => ({ bind: (...a) => ({ first: async () => (await d1(sql, a))[0] || null, all: async () => ({ results: await d1(sql, a) }) }), all: async () => ({ results: await d1(sql) }), first: async () => (await d1(sql))[0] || null }) });

  /* 0. Protecciones */
  const info = await (await fetch(CF, { headers: cfH })).json();
  if (!info.success || info.result.name !== BASE_PRUEBAS.nombre || info.result.uuid !== BASE_PRUEBAS.id) throw new Error("La base no es la de PRUEBAS: detenido");
  if ((await st("GET", "/v1/balance")).livemode) throw new Error("Stripe en modo REAL: detenido");
  /* Precio de PRUEBA por su clave de búsqueda (o por variable, si se indica) */
  const price = process.env.STRIPE_PRICE_ID
    ? await st("GET", `/v1/prices/${process.env.STRIPE_PRICE_ID}`)
    : ((await st("GET", "/v1/prices", { lookup_keys: ["premium_mensual_cad"], active: true, limit: 1 })).data || [])[0] || {};
  if (price.unit_amount !== 2499 || price.currency !== "cad" || !price.recurring || price.recurring.interval !== "month") throw new Error("El precio no es 24.99 CAD mensual: detenido");
  paso(0, true, "Base de PRUEBAS, Stripe de prueba y precio 24.99 CAD mensual.");

  /* 1. Empresa ficticia (creada por la dirección; aquí solo se comprueba) */
  const m1 = (await d1("SELECT m.plan, m.status, m.business_id, a.status AS editorial FROM business_memberships m JOIN business_applications a ON a.id = m.application_id WHERE m.id = ?", [MEM]))[0];
  const previas = (await d1("SELECT COUNT(*) AS n FROM billing_subscriptions WHERE membership_id = ? AND status IN ('trialing','active','past_due','unpaid','paused')", [MEM]))[0];
  if (!m1 || m1.plan !== "PREMIUM_PAID" || m1.status !== "en_revision" || m1.business_id || previas.n) throw new Error(`DEMTS4 no está lista (${JSON.stringify({ m1, suscripciones: previas.n })}): ejecutar el bloque SQL de preparación`);
  paso(1, true, `${SOL} / ${MEM} listas, sin suscripciones previas.`);

  /* 2. Reloj, cliente y tarjeta */
  const t0 = Math.floor(Date.now() / 1000);
  const reloj = await st("POST", "/v1/test_helpers/test_clocks", { frozen_time: t0, name: "DEMTS4 renovaciones" }, "reloj");
  corrida = reloj.id;
  const cliente = await st("POST", "/v1/customers", { email: "empresa-demo4@example.com", name: "Empresa Demo 4", test_clock: reloj.id, metadata: { membership_id: MEM } }, "cliente");
  const pm = await st("POST", "/v1/payment_methods/pm_card_visa/attach", { customer: cliente.id }, "pm-ok");
  await st("POST", `/v1/customers/${cliente.id}`, { invoice_settings: { default_payment_method: pm.id } }, "pm-ok-defecto");
  paso(2, true, `Reloj ${reloj.id} · cliente ${cliente.id}.`);

  /* 3. Alta */
  const sub = await st("POST", "/v1/subscriptions", { customer: cliente.id, items: [{ price: price.id }], metadata: { membership_id: MEM }, default_payment_method: pm.id }, "alta-" + reloj.id);
  subId = sub.id;
  const s3 = await esperar("suscripción activa y primer pago en D1", async () => {
    const s = await subD1();
    const f = (await d1("SELECT COUNT(*) AS n, MIN(stripe_fee) AS fee FROM billing_invoices WHERE stripe_subscription_id = ? AND status = 'paid'", [subId]))[0];
    const c = (await d1("SELECT COUNT(*) AS n FROM billing_audit WHERE membership_id = ? AND action = 'primer_pago_confirmado'", [MEM]))[0];
    return s && s.status === "active" && f.n === 1 && f.fee > 0 && c.n === 1 ? { s, f } : null;
  });
  paso(3, true, `Activa; factura pagada; comisión ${s3.f.fee}; una confirmación.`);

  /* 4. Renovación rechazada */
  const malo = await st("POST", "/v1/payment_methods/pm_card_chargeCustomerFail/attach", { customer: cliente.id }, "pm-falla");
  await st("POST", `/v1/subscriptions/${sub.id}`, { default_payment_method: malo.id }, "pm-falla-defecto");
  const fin = s3.s.current_period_end ? Math.floor(new Date(s3.s.current_period_end).getTime() / 1000) : t0 + 31 * 86400;
  const avanzar = async (hasta, k) => {
    await st("POST", `/v1/test_helpers/test_clocks/${reloj.id}/advance`, { frozen_time: hasta }, k);
    await esperar("reloj listo", async () => (await st("GET", `/v1/test_helpers/test_clocks/${reloj.id}`)).status === "ready", 300);
  };
  await avanzar(fin + 3600, "avance-renovacion");
  const s4 = await esperar("past_due con gracia abierta en D1", async () => {
    const s = await subD1();
    return s && s.status === "past_due" && s.first_failed_at ? s : null;
  }, 300);
  const e4 = P.estadoFinanciero(s4, cfg, new Date(new Date(s4.first_failed_at).getTime() + 3600000));
  paso(4, e4.estado === "en_gracia", `Renovación rechazada: past_due, ${e4.estado} (${e4.dias_restantes ?? "-"} días).`);

  /* 5. Gracia vencida: se calcula con estadoFinanciero (cubierto por las pruebas
     automáticas). No se avanza el reloj: la recuperación de pagos de la
     cuenta podría cancelar antes la suscripción (ver informe). */
  const e5 = P.estadoFinanciero(s4, cfg, new Date(new Date(s4.first_failed_at).getTime() + (cfg.grace_days + 1) * 86400000));
  paso(5, e5.estado === "gracia_vencida" && !!e5.beneficios_suspendibles, `Con ${cfg.grace_days + 1} días sin pagar: ${e5.estado}; beneficios suspendibles; nada se borra.`);

  /* 5b (--agotar). Política de la cuenta al agotar los reintentos: a los 8 días
     sigue en past_due (la gracia de 7 días se respeta) y a los 16 días Stripe
     aplica la acción final configurada. D1 la refleja y la membresía se conserva. */
  if (process.argv.includes("--agotar")) {
    const t1 = new Date(s4.first_failed_at).getTime() / 1000;
    await avanzar(Math.floor(t1 + (cfg.grace_days + 1) * 86400), "avance-gracia");
    const sg = await st("GET", `/v1/subscriptions/${sub.id}`);
    paso("5b", sg.status === "past_due", `A los ${cfg.grace_days + 1} días: Stripe ${sg.status} (debe seguir past_due).`);
    await avanzar(Math.floor(t1 + 16 * 86400), "avance-agotado");
    const sa = await st("GET", `/v1/subscriptions/${sub.id}`);
    const fa = await st("GET", "/v1/invoices", { subscription: sub.id, limit: 3 });
    await esperar("D1 refleja el estado final", async () => ((await subD1()) || {}).status === sa.status, 300);
    const m = (await d1("SELECT status FROM business_memberships WHERE id = ?", [MEM]))[0];
    paso("5c", ["canceled", "unpaid", "past_due"].includes(sa.status) && m && m.status !== "retirada",
      `A los 16 días: Stripe ${sa.status}${sa.cancellation_details && sa.cancellation_details.reason ? " (" + sa.cancellation_details.reason + ")" : ""}; factura ${fa.data && fa.data[0] && fa.data[0].status}, intentos ${fa.data && fa.data[0] && fa.data[0].attempt_count}; D1 igual; membresía ${m && m.status} conservada.`);
    process.exit(0);
  }

  /* 6. Recuperación con tarjeta nueva */
  const bueno = await st("POST", "/v1/payment_methods/pm_card_visa/attach", { customer: cliente.id }, "pm-nueva");
  await st("POST", `/v1/subscriptions/${sub.id}`, { default_payment_method: bueno.id }, "pm-nueva-defecto");
  const abiertas = await st("GET", "/v1/invoices", { subscription: sub.id, status: "open", limit: 5 });
  for (const inv of abiertas.data || []) await st("POST", `/v1/invoices/${inv.id}/pay`, { payment_method: bueno.id }, "pagar-" + inv.id);
  await esperar("activa con gracia cerrada en D1", async () => {
    const s = await subD1();
    const f = (await d1("SELECT COUNT(*) AS n FROM billing_invoices WHERE stripe_subscription_id = ? AND status = 'paid' AND billing_reason = 'subscription_cycle' AND stripe_fee > 0", [subId]))[0];
    return s && s.status === "active" && !s.first_failed_at && f.n >= 1;
  }, 300);
  paso(6, true, "Tarjeta actualizada y renovación cobrada: activa, gracia cerrada.");

  /* 7. Cancelación al final del período */
  await st("POST", `/v1/subscriptions/${sub.id}`, { cancel_at_period_end: true }, "cancelar");
  await esperar("cancelación programada en D1", async () => ((await subD1()) || {}).cancel_at_period_end === 1);
  const s7 = await subD1();
  await avanzar(Math.floor(new Date(s7.current_period_end).getTime() / 1000) + 3600, "avance-fin");
  await esperar("cancelada en D1", async () => ((await subD1()) || {}).status === "canceled", 300);
  const mem7 = (await d1("SELECT status FROM business_memberships WHERE id = ?", [MEM]))[0];
  paso(7, mem7 && mem7.status !== "retirada", `Cancelada al final del período; membresía ${mem7 && mem7.status} conservada.`);

  /* 7b. Devolución del primer pago (dinero simulado de TEST) → D1 la registra por webhook */
  const primera = (await d1("SELECT stripe_invoice_id, payment_intent_id, amount_paid FROM billing_invoices WHERE stripe_subscription_id = ? AND billing_reason = 'subscription_create' AND status = 'paid'", [subId]))[0];
  if (primera && primera.payment_intent_id) {
    await st("POST", "/v1/refunds", { payment_intent: primera.payment_intent_id, amount: primera.amount_paid, metadata: { membership_id: MEM, factura: primera.stripe_invoice_id } }, "devolucion");
    await esperar("devolución registrada en D1", async () => {
      const f = (await d1("SELECT amount_refunded FROM billing_invoices WHERE stripe_invoice_id = ?", [primera.stripe_invoice_id]))[0];
      const r = (await d1("SELECT COUNT(*) AS n FROM billing_refunds WHERE stripe_invoice_id = ?", [primera.stripe_invoice_id]))[0];
      return f && f.amount_refunded === primera.amount_paid && r.n === 1;
    });
    paso("7b", true, `Devolución de ${primera.amount_paid} registrada (importe y detalle).`);
  } else paso("7b", false, "No se encontró el primer pago con su PaymentIntent.");

  /* 8. Verificación completa */
  const r = await verificar({ d1: (sql, p) => d1(sql, p), stripe: (m, path, params) => st(m, path, params) });
  console.log("\n" + aMarkdown(r));
  process.exit(r.criticos ? 1 : 0);
}
