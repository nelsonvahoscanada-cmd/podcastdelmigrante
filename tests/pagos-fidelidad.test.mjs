/*
  Beneficio de fidelidad «mes 13 gratuito» (decisión de la dirección,
  05-12-2026) y contratación del Perfil Empresarial Premium a $24.99 CAD:
  cobro inicial inmediato (sin prueba gratuita ni factura de $0 inicial),
  renovaciones, tarjeta rechazada y reintento, 12 mensualidades elegibles,
  concesión idempotente del mes 13, factura de $0 sin cobro, conciliación,
  devoluciones, disputas, cancelación y recontratación, perfiles protegidos,
  panel financiero y seguridad del webhook. Sin red: SQLite real y Stripe
  simulado (modo de prueba).
  node --test tests/pagos-fidelidad.test.mjs
*/
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fakeD1 } from "./helpers/fake-cloudflare.mjs";
import { fakeStripe, installStripeFetch, event } from "./helpers/fake-stripe.mjs";
import * as P from "../functions/_lib/pagos.js";
import * as F from "../functions/_lib/fidelidad.js";
import { signPayload } from "../functions/_lib/stripe.js";
import { onRequestPost as webhook } from "../functions/pagos/webhook.js";
import { onRequestPost as checkout } from "../functions/pagos/checkout.js";
import { resumen, suscripciones, detalle, netosFactura } from "../admin-worker/src/facturacion.js";

const fakeKey = (kind, mode) => [kind, mode, "PRUEBAfalsa" + "0".repeat(16)].join("_");
const WHSEC = ["whsec", "pruebaDeFirmaLocal123456"].join("_");
const ORIGIN = "https://claude-pagos-panel.podcastdelmigrante.pages.dev";
const PRECIO = 2499;
let S, restore, env;

const db = () => env.PAGOS_DB;
const row = (sql, ...a) => db()._db.prepare(sql).get(...a);
const rows = (sql, ...a) => db()._db.prepare(sql).all(...a);
const n = (sql, ...a) => row(sql, ...a).n;
const run = (sql, ...a) => db()._db.prepare(sql).run(...a);

beforeEach(() => {
  S = fakeStripe();
  restore = installStripeFetch(S);
  env = {
    PAGOS_DB: fakeD1(), STRIPE_SECRET_KEY: fakeKey("rk", "test"), STRIPE_WEBHOOK_SECRET: WHSEC, STRIPE_PRICE_ID: "price_TEST2499CAD", STRIPE_API_BASE: "https://stripe.test",
    PAGOS_ABIERTOS: "1", PAGOS_MODO: "test",
    /* Estas pruebas recorren el camino en que el webhook también escribe en
       Stripe; la prueba «permisos mínimos» cubre el modo por defecto. */
    FIDELIDAD_STRIPE_DESDE_WEBHOOK: "1",
  };
});
afterEach(() => restore());

function addApplication(id, { businessId = null } = {}) {
  const now = new Date().toISOString();
  run(
    `INSERT INTO business_applications (id, idempotency_key, created_at, updated_at, status, name, category, city, province, representative, summary, email, image_kind, image_key, image_type, image_bytes, consent_version, consent_at, notes, business_id)
     VALUES (?, ?, ?, ?, 'en_revision', 'Negocio de Prueba', 'vivienda', 'Calgary', 'Alberta', 'Ana', 'Reseña', 'cliente@example.com', 'logo', 'k', 'image/png', 10, 'v', ?, 'Plan solicitado: Plan Premium ($24.99).', ?)`,
    id, "idem-" + id, now, now, now, businessId
  );
}
async function sendEvent(ev, { secret = WHSEC } = {}) {
  const raw = JSON.stringify(ev);
  const sig = await signPayload(raw, secret);
  return webhook({ request: new Request(ORIGIN + "/pagos/webhook", { method: "POST", headers: { "Stripe-Signature": sig, "Content-Type": "application/json" }, body: raw }), env });
}
const pagada = (inv, subId) => sendEvent(event("invoice.paid", { id: inv.id, object: "invoice", subscription: subId, billing_reason: inv.billing_reason }));
/* Sin impuestos: por decisión administrativa no se recauda GST/HST por ahora */
const SIN_IMPUESTOS = { tax: 0, total: PRECIO, amount_paid: PRECIO, total_tax_amounts: [] };

/* Contratación completa: enlace → Checkout → primer cobro de $24.99 */
async function contratar(appId = "SOL-20261205-AAAAAA", opts = {}) {
  addApplication(appId, opts);
  const link = await P.crearEnlacePago(db(), { applicationId: appId, actor: "admin@example.com" });
  const r = await checkout({ request: new Request(ORIGIN + "/pagos/checkout", { method: "POST", headers: { "Content-Type": "application/json", Origin: ORIGIN }, body: JSON.stringify({ token: link.token, aceptaCondiciones: true, condiciones: P.TERMS_VERSION }) }), env });
  assert.equal(r.status, 200);
  const session = [...S.sessions.values()].at(-1);
  const start = Math.floor(Date.now() / 1000) - 400 * 86400; /* 13 meses atrás: el simulador avanza mes a mes */
  const sub = S.addSubscription({ metadata: { membership_id: link.membershipId }, customer: "cus_TESTFIDELIDAD", current_period_start: start, current_period_end: start + 30 * 86400 });
  const inv = S.addInvoice({ subscription: sub.id, customer: sub.customer, ...SIN_IMPUESTOS, created: start, status_transitions: { paid_at: start }, lines: { data: [{ period: { start, end: start + 30 * 86400 } }] } });
  await sendEvent(event("checkout.session.completed", { id: session.id, object: "checkout.session", mode: "subscription", payment_status: "paid", client_reference_id: link.membershipId, customer: sub.customer, subscription: sub.id, metadata: { membership_id: link.membershipId, payment_link_id: link.linkId }, livemode: false }));
  await pagada(inv, sub.id);
  return { link, session, sub, inv, mid: link.membershipId };
}
/* N renovaciones pagadas */
async function renovar(subId, veces = 1) {
  const out = [];
  for (let i = 0; i < veces; i++) {
    const inv = S.renovar(subId);
    await pagada(inv, subId);
    out.push(inv);
  }
  return out;
}
const loyalty = (subId) => row("SELECT * FROM billing_loyalty WHERE stripe_subscription_id = ?", subId);
const descuentosPuestos = () => S.calls.filter((c) => c.method === "POST" && /^\/v1\/subscriptions\//.test(c.path) && c.idem && /^fidelidad-mes13-/.test(c.idem)).length;

/* ------------------------------------------------------------ Contratación */
test("contratación: cobro inicial inmediato de $24.99 CAD, sin prueba gratuita, sin cupón ni factura inicial de $0", async () => {
  const { sub, session, mid } = await contratar();
  const p = session.params;
  assert.equal(p.mode, "subscription");
  assert.equal(p["line_items[0][price]"], "price_TEST2499CAD");
  assert.equal(p["line_items[0][quantity]"], "1");
  assert.equal(p.allow_promotion_codes, "false");
  for (const k of Object.keys(p)) assert.doesNotMatch(k, /trial|discount|coupon/, `sin ${k} en Checkout`);
  const f = rows("SELECT * FROM billing_invoices WHERE membership_id = ?", mid);
  assert.equal(f.length, 1);
  assert.equal(f[0].billing_reason, "subscription_create");
  assert.equal(f[0].amount_paid, 2499, "primer cobro: $24.99");
  assert.equal(f[0].currency, "cad");
  assert.equal(n("SELECT COUNT(*) n FROM billing_invoices WHERE COALESCE(total, 0) = 0"), 0, "ninguna factura de $0 al contratar");
  assert.deepEqual(await F.evaluarFidelidad(env, db(), sub.id), { estado: "en_curso", pagadas: 1, requeridas: 12, faltan: 11 });
  assert.equal(P.PRICE_CENTS, 2499);
  assert.equal(P.CURRENCY, "cad");
});

/* -------------------------------------------------- 12 pagadas → mes 13 */
test("doce mensualidades pagadas: el mes 13 se concede una sola vez, la factura sale por $0 sin cobro y la membresía sigue activa", async () => {
  const { sub, mid } = await contratar();
  await renovar(sub.id, 10); /* 11 pagadas */
  assert.equal(loyalty(sub.id), undefined, "con 11 todavía no hay beneficio");
  assert.equal(S.coupons.size, 0);
  const [doce] = await renovar(sub.id, 1);
  const l = loyalty(sub.id);
  assert.equal(l.status, "aplicado");
  assert.equal(l.eligible_count, 12);
  assert.equal(JSON.parse(l.eligible_invoices).at(-1), doce.id);
  const cupon = S.coupons.get(F.LOYALTY_COUPON_DEFAULT);
  assert.equal(cupon.percent_off, 100);
  assert.equal(cupon.duration, "once");
  assert.equal(S.subscriptions.get(sub.id).discounts[0].coupon.id, F.LOYALTY_COUPON_DEFAULT, "cupón puesto en la suscripción");
  assert.equal(descuentosPuestos(), 1);

  /* Mes 13: Stripe emite la factura por $0, pagada sin cargo */
  const [trece] = await renovar(sub.id, 1);
  assert.equal(trece.total, 0);
  assert.equal(trece.charge, null, "sin cargo a la tarjeta");
  assert.equal(trece.payment_intent, null, "sin intento de pago");
  const l2 = loyalty(sub.id);
  assert.equal(l2.status, "consumido");
  assert.equal(l2.free_invoice_id, trece.id, "comprobante del mes gratuito");
  const f13 = row("SELECT * FROM billing_invoices WHERE stripe_invoice_id = ?", trece.id);
  assert.equal(f13.status, "paid");
  assert.equal(f13.amount_paid, 0);
  assert.equal(f13.stripe_fee, null, "sin comisión");
  assert.deepEqual(netosFactura(f13), [0, 0, 0]);
  assert.equal(row("SELECT status FROM billing_subscriptions WHERE stripe_subscription_id = ?", sub.id).status, "active", "la membresía sigue activa");
  assert.equal(P.estadoFinanciero(row("SELECT * FROM billing_subscriptions WHERE stripe_subscription_id = ?", sub.id), await P.settings(db())).estado, "al_dia");
  assert.deepEqual((S.subscriptions.get(sub.id).discounts || []).length, 0, "el cupón «once» desaparece después de usarse");

  /* Mes 14 en adelante: se cobra; nunca un segundo mes gratuito en la misma contratación */
  const siguientes = await renovar(sub.id, 12);
  assert.ok(siguientes.every((i) => i.amount_paid === 2499), "meses 14 a 25 cobrados");
  assert.equal(loyalty(sub.id).status, "consumido");
  assert.equal(descuentosPuestos(), 1, "un solo beneficio por contratación");
  assert.equal(n("SELECT COUNT(*) n FROM billing_audit WHERE action = 'fidelidad_concedida'"), 1);
  assert.equal(n("SELECT COUNT(*) n FROM billing_audit WHERE action = 'fidelidad_mes_gratuito'"), 1);
  assert.equal(n("SELECT COUNT(*) n FROM membership_events WHERE membership_id = ? AND action IN ('fidelidad_concedida','fidelidad_mes_gratuito')", mid), 2, "en el historial de la membresía");

  /* Total de los primeros 13 meses: $299.88 */
  const primeros13 = rows("SELECT amount_paid FROM billing_invoices WHERE stripe_subscription_id = ? ORDER BY period_start LIMIT 13", sub.id);
  assert.equal(primeros13.reduce((t, f) => t + f.amount_paid, 0), 29988);
});

/* ------------------------------------------------------------ Idempotencia */
test("idempotencia: eventos repetidos, entregas simultáneas y la conciliación no conceden ni aplican el beneficio dos veces", async () => {
  const { sub } = await contratar();
  const renov = await renovar(sub.id, 11);
  const ultima = renov.at(-1);
  const ev = event("invoice.paid", { id: ultima.id, object: "invoice", subscription: sub.id, billing_reason: "subscription_cycle" });
  await Promise.all([sendEvent(ev), sendEvent(ev), pagada(ultima, sub.id), pagada(ultima, sub.id)]);
  await Promise.all([P.conciliar(env, db()), P.conciliar(env, db()), F.evaluarFidelidad(env, db(), sub.id)]);
  assert.equal(n("SELECT COUNT(*) n FROM billing_loyalty"), 1);
  assert.equal(loyalty(sub.id).status, "aplicado");
  assert.equal(n("SELECT COUNT(*) n FROM billing_audit WHERE action = 'fidelidad_concedida'"), 1);
  assert.equal(n("SELECT COUNT(*) n FROM billing_audit WHERE action = 'fidelidad_aplicada'"), 1);
  assert.ok(descuentosPuestos() >= 1);
  assert.equal(new Set(S.calls.filter((c) => c.idem && /^fidelidad-mes13-/.test(c.idem)).map((c) => c.idem)).size, 1, "misma clave idempotente en Stripe");
  assert.equal(S.coupons.size, 1, "un solo cupón");
  assert.throws(() => run("INSERT INTO billing_loyalty (stripe_subscription_id, membership_id, status, eligible_count, granted_at, created_at, updated_at) VALUES (?, ?, 'pendiente', 12, 'x', 'x', 'x')", sub.id, loyalty(sub.id).membership_id), /UNIQUE|PRIMARY/, "la base impide un segundo beneficio para la misma contratación");
});

/* ------------------------------------------- Rechazo, reintento, recuperación */
test("tarjeta rechazada: la mensualidad impaga no cuenta; al recuperarse el cobro sí, y el mes 13 llega en su momento", async () => {
  const { sub } = await contratar();
  await renovar(sub.id, 4); /* 5 pagadas */
  const fallida = S.renovar(sub.id, { falla: true });
  await sendEvent(event("invoice.payment_failed", { id: fallida.id, object: "invoice", subscription: sub.id, billing_reason: "subscription_cycle", attempt_count: 1 }));
  assert.equal(row("SELECT status FROM billing_subscriptions WHERE stripe_subscription_id = ?", sub.id).status, "past_due");
  assert.ok(row("SELECT first_failed_at FROM billing_subscriptions WHERE stripe_subscription_id = ?", sub.id).first_failed_at, "período de gracia abierto");
  assert.equal((await F.mensualidadesElegibles(db(), sub.id)).length, 5, "la factura abierta no cuenta");
  /* Reintento de Stripe con éxito */
  S.cobrar(fallida.id);
  await pagada(fallida, sub.id);
  await sendEvent(event("customer.subscription.updated", { id: sub.id, object: "subscription" }));
  assert.equal((await F.mensualidadesElegibles(db(), sub.id)).length, 6, "cobro recuperado: cuenta");
  assert.equal(row("SELECT first_failed_at FROM billing_subscriptions WHERE stripe_subscription_id = ?", sub.id).first_failed_at, null, "gracia cerrada");
  /* Una factura anulada o incobrable nunca cuenta */
  const anulada = S.renovar(sub.id, { falla: true });
  S.invoices.get(anulada.id).status = "void";
  S.subscriptions.get(sub.id).status = "active";
  await sendEvent(event("invoice.voided", { id: anulada.id, object: "invoice", subscription: sub.id, billing_reason: "subscription_cycle" }));
  assert.equal((await F.mensualidadesElegibles(db(), sub.id)).length, 6);
  await renovar(sub.id, 5);
  assert.equal(loyalty(sub.id), undefined, "11 elegibles (una anulada): sin beneficio");
  await renovar(sub.id, 1);
  assert.equal(loyalty(sub.id).status, "aplicado", "12 elegibles: beneficio");
});

/* ------------------------------------------------ $0 y duplicados no cuentan */
test("facturas de $0 ajenas al beneficio y facturas duplicadas del mismo período no cuentan; la de $0 queda como alerta", async () => {
  const { sub } = await contratar();
  const [r] = await renovar(sub.id, 1);
  const dup = S.addInvoice({ subscription: sub.id, customer: sub.customer, billing_reason: "subscription_cycle", ...SIN_IMPUESTOS, lines: r.lines, created: r.created, status_transitions: { paid_at: r.created } });
  await pagada(dup, sub.id);
  const cero = S.addInvoice({ subscription: sub.id, customer: sub.customer, billing_reason: "subscription_cycle", subtotal: 2499, tax: 0, total: 0, amount_paid: 0, charge: null, payment_intent: null, total_tax_amounts: [], lines: { data: [{ period: { start: r.created + 1, end: r.created + 2 } }] } });
  await pagada(cero, sub.id);
  const manual = S.addInvoice({ subscription: sub.id, customer: sub.customer, billing_reason: "manual", ...SIN_IMPUESTOS });
  await pagada(manual, sub.id);
  assert.equal((await F.mensualidadesElegibles(db(), sub.id)).length, 2, "solo la inicial y la renovación");
  assert.equal(n("SELECT COUNT(*) n FROM billing_audit WHERE action = 'alerta_factura_cero_inesperada'"), 1);
});

/* ------------------------------------------------------------ Devoluciones */
test("devolución antes del mes 13: el beneficio se retira de Stripe; al completar otra vez 12 elegibles se concede de nuevo, una sola vez", async () => {
  const { sub } = await contratar();
  const renov = await renovar(sub.id, 11);
  assert.equal(loyalty(sub.id).status, "aplicado");
  const septima = renov[5];
  S.refunds.push({ id: "re_FIDELIDAD01", object: "refund", amount: 2499, currency: "cad", status: "succeeded", charge: septima.charge, payment_intent: septima.payment_intent, created: S.ahora() });
  await sendEvent(event("charge.refunded", { id: septima.charge, payment_intent: septima.payment_intent, amount_refunded: 2499 }));
  assert.equal(loyalty(sub.id).status, "anulado");
  assert.equal((S.subscriptions.get(sub.id).discounts || []).length, 0, "cupón retirado de la suscripción");
  /* El mes siguiente se cobra (11 elegibles + esta = 12) y el beneficio vuelve */
  const [cobrada] = await renovar(sub.id, 1);
  assert.equal(cobrada.amount_paid, 2499);
  assert.equal(loyalty(sub.id).status, "aplicado");
  const [gratis] = await renovar(sub.id, 1);
  assert.equal(gratis.total, 0);
  assert.equal(loyalty(sub.id).status, "consumido");
  assert.equal(n("SELECT COUNT(*) n FROM billing_audit WHERE action = 'fidelidad_anulada'"), 1);
  assert.equal(n("SELECT COUNT(*) n FROM billing_audit WHERE action = 'fidelidad_mes_gratuito'"), 1);
  /* Devolución DESPUÉS del mes gratuito: nunca se revierte solo; revisión humana */
  const otra = renov[2];
  S.refunds.push({ id: "re_FIDELIDAD02", object: "refund", amount: 2499, currency: "cad", status: "succeeded", charge: otra.charge, payment_intent: otra.payment_intent, created: S.ahora() });
  await sendEvent(event("charge.refunded", { id: otra.charge, payment_intent: otra.payment_intent, amount_refunded: 2499 }));
  assert.equal(loyalty(sub.id).status, "consumido");
  assert.equal(n("SELECT COUNT(*) n FROM billing_audit WHERE action = 'alerta_fidelidad_revision'"), 1);
});

/* ---------------------------------------------------------------- Disputas */
test("disputas: abierta o perdida no cuenta; ganada vuelve a contar; la conciliación recupera una disputa sin aviso", async () => {
  const { sub, inv } = await contratar();
  await renovar(sub.id, 10); /* 11 pagadas */
  const d = S.disputar(inv.id, "needs_response");
  await sendEvent(event("charge.dispute.created", { id: d.id, object: "dispute", charge: d.charge, status: d.status }));
  assert.equal(row("SELECT status FROM billing_disputes WHERE stripe_dispute_id = ?", d.id).status, "needs_response");
  await renovar(sub.id, 1);
  assert.equal((await F.mensualidadesElegibles(db(), sub.id)).length, 11, "la mensualidad disputada no cuenta");
  assert.equal(loyalty(sub.id), undefined);
  /* Stripe resuelve a favor; el aviso de cierre se pierde: la conciliación lo recupera */
  S.disputes.get(d.id).status = "won";
  const r = await P.conciliar(env, db());
  assert.equal(r.disputas, 1);
  assert.equal(row("SELECT status FROM billing_disputes WHERE stripe_dispute_id = ?", d.id).status, "won");
  assert.equal(loyalty(sub.id).status, "aplicado", "ganada: vuelve a contar y se concede");
  /* Un aviso ANTIGUO («needs_response») no pisa el estado actual: se lee de la API */
  await sendEvent(event("charge.dispute.updated", { id: d.id, object: "dispute", charge: d.charge, status: "needs_response" }));
  assert.equal(row("SELECT status FROM billing_disputes WHERE stripe_dispute_id = ?", d.id).status, "won");
  /* Una disputa perdida antes de la factura gratuita retira el beneficio */
  const otra = row("SELECT stripe_invoice_id FROM billing_invoices WHERE stripe_subscription_id = ? AND billing_reason = 'subscription_cycle' ORDER BY period_start LIMIT 1", sub.id).stripe_invoice_id;
  const d2 = S.disputar(otra, "lost");
  await sendEvent(event("charge.dispute.closed", { id: d2.id, object: "dispute", charge: d2.charge, status: "lost" }));
  assert.equal(loyalty(sub.id).status, "anulado");
});

/* -------------------------------------------- Cancelación y recontratación */
test("cancelación: con cancelación programada no se concede; al reactivarse sí; al terminar la contratación se anula y una recontratación empieza de cero", async () => {
  const { sub, mid } = await contratar();
  await renovar(sub.id, 10); /* 11 */
  S.subscriptions.get(sub.id).cancel_at_period_end = true;
  await sendEvent(event("customer.subscription.updated", { id: sub.id, object: "subscription" }));
  await renovar(sub.id, 1); /* 12, pero cancela al final */
  assert.equal(loyalty(sub.id), undefined, "en espera: no habrá mes 13");
  assert.equal((await F.evaluarFidelidad(env, db(), sub.id)).motivo, "cancelacion_programada");
  S.subscriptions.get(sub.id).cancel_at_period_end = false;
  await sendEvent(event("customer.subscription.updated", { id: sub.id, object: "subscription" }));
  assert.equal(loyalty(sub.id).status, "aplicado", "reactivada: se concede");
  /* Termina antes del mes 13 */
  Object.assign(S.subscriptions.get(sub.id), { status: "canceled", canceled_at: S.ahora(), ended_at: S.ahora() });
  await sendEvent(event("customer.subscription.deleted", { id: sub.id, object: "subscription" }));
  assert.equal(loyalty(sub.id).status, "anulado");
  /* Recontratación de la misma membresía: otra suscripción, cuenta desde 1 */
  const start = S.ahora();
  const nueva = S.addSubscription({ metadata: { membership_id: mid }, customer: sub.customer, current_period_start: start, current_period_end: start + 30 * 86400 });
  const primera = S.addInvoice({ subscription: nueva.id, customer: nueva.customer, ...SIN_IMPUESTOS, lines: { data: [{ period: { start, end: start + 30 * 86400 } }] } });
  await sendEvent(event("customer.subscription.created", { id: nueva.id, object: "subscription" }));
  await pagada(primera, nueva.id);
  assert.deepEqual(await F.evaluarFidelidad(env, db(), nueva.id), { estado: "en_curso", pagadas: 1, requeridas: 12, faltan: 11 });
});

/* ------------------------------------------------------- Protección y cupón */
test("protección: el beneficio nunca existe para cortesías, fundadores ni perfiles institucionales; un cupón alterado no se usa", async () => {
  const now = new Date().toISOString();
  for (const [id, plan, biz] of [["MEM-20261205-GIFT01", "PREMIUM_GIFT", null], ["MEM-20261205-FUND01", "PREMIUM_PAID", "BIZ-001"], ["MEM-20261205-INST01", "PREMIUM_PAID", "BIZ-005"], ["MEM-20261205-CORT01", "PREMIUM_PAID", "BIZ-003"]]) {
    run("INSERT INTO business_memberships (id, plan, status, business_name, business_id, created_at, updated_at) VALUES (?, ?, 'activa', 'X', ?, ?, ?)", id, plan, biz, now, now);
    assert.throws(() => run("INSERT INTO billing_loyalty (stripe_subscription_id, membership_id, status, eligible_count, granted_at, created_at, updated_at) VALUES (?, ?, 'pendiente', 12, ?, ?, ?)", "sub_" + id, id, now, now, now), /beneficio no permitido/, id);
  }
  /* Cupón con otras condiciones (p. ej. 50 %): nunca se aplica */
  S.coupons.set(F.LOYALTY_COUPON_DEFAULT, { id: F.LOYALTY_COUPON_DEFAULT, object: "coupon", percent_off: 50, duration: "once", valid: true });
  const { sub } = await contratar();
  await renovar(sub.id, 10);
  const ultima = S.renovar(sub.id);
  const r = await pagada(ultima, sub.id);
  assert.equal(r.status, 500, "error: Stripe reintentará");
  assert.equal(loyalty(sub.id).status, "pendiente");
  assert.equal((S.subscriptions.get(sub.id).discounts || []).length, 0, "sin descuento");
  assert.equal(n("SELECT COUNT(*) n FROM billing_audit WHERE action = 'alerta_critica_cupon_fidelidad'"), 1);
  /* Corregido el cupón, el reintento lo aplica */
  S.coupons.get(F.LOYALTY_COUPON_DEFAULT).percent_off = 100;
  assert.equal((await pagada(ultima, sub.id)).status, 200);
  assert.equal(loyalty(sub.id).status, "aplicado");
});

test("otro descuento ya puesto en la suscripción: el mes 13 no lo reemplaza y queda una alerta", async () => {
  const { sub } = await contratar();
  await renovar(sub.id, 10);
  S.subscriptions.get(sub.id).discounts = [{ id: "di_OTRO", object: "discount", coupon: { id: "otro", percent_off: 10 } }];
  await renovar(sub.id, 1);
  assert.equal(loyalty(sub.id).status, "pendiente");
  assert.equal(S.subscriptions.get(sub.id).discounts[0].id, "di_OTRO");
  assert.equal(n("SELECT COUNT(*) n FROM billing_audit WHERE action = 'alerta_fidelidad_otro_descuento'"), 1);
});

/* ------------------------------------------------------------- Conciliación */
test("conciliación: un aviso perdido de la 12.ª mensualidad se recupera y el beneficio se aplica; la factura de $0 no suma ingresos", async () => {
  const { sub } = await contratar();
  await renovar(sub.id, 10);
  S.renovar(sub.id); /* 12.ª pagada en Stripe, sin aviso */
  assert.equal(loyalty(sub.id), undefined);
  const r = await P.conciliar(env, db());
  assert.equal(r.facturas_recuperadas, 1);
  assert.equal(loyalty(sub.id).status, "aplicado");
  S.renovar(sub.id); /* mes 13 por $0, también sin aviso */
  await P.conciliar(env, db());
  assert.equal(loyalty(sub.id).status, "consumido");
  const res = await resumen(db(), { desde: "2000-01-01" });
  assert.equal(res.ingresos, 12 * 2499, "la factura de $0 no incrementa los ingresos");
  assert.equal(res.cobrado, 12 * 2499);
  assert.equal(res.facturas_cero, 1);
  assert.equal(res.descuentos_fidelidad, 2499);
  assert.equal(res.facturas_sin_comision, 0, "la factura de $0 no espera comisión");
  assert.equal(res.neto, res.ingresos - res.comisiones);
});

/* ---------------------------------------------------------- Panel financiero */
test("panel: mensualidades completadas, próximos al mes gratuito, beneficios concedidos, facturas de $0 y detalle", async () => {
  const a = await contratar("SOL-20261205-AAAAAA");
  await renovar(a.sub.id, 10); /* 11: próximo */
  const subsA = await suscripciones(db());
  const filaA = subsA.find((s) => s.membership_id === a.mid);
  assert.equal(filaA.mensualidades, 11);
  assert.equal(filaA.requeridas, 12);
  let res = await resumen(db(), { desde: "2000-01-01" });
  assert.deepEqual(res.fidelidad.proximos.map((p) => [p.membership_id, p.mensualidades]), [[a.mid, 11]]);
  assert.equal(res.fidelidad.concedidos, 0);
  await renovar(a.sub.id, 2); /* 12 → aplicado; 13 → consumido */
  res = await resumen(db(), { desde: "2000-01-01" });
  assert.equal(res.fidelidad.consumidos, 1);
  assert.equal(res.fidelidad.concedidos, 1);
  assert.equal(res.fidelidad.proximos.length, 0);
  assert.equal(res.facturas_cero, 1);
  assert.equal(res.conteos.activas, 1);
  assert.ok(res.proximas_renovaciones.length >= 0);
  const det = await detalle(db(), a.mid);
  assert.equal(det.fidelidad[0].status, "consumido");
  assert.ok(det.eventos.some((e) => e.action === "fidelidad_mes_gratuito"));
  /* Perfiles protegidos fuera de los cobros y del beneficio */
  assert.ok(res.clasificacion.fundadores.every((f) => !subsA.some((s) => s.business_id === f.business_id)));
});

/* ---------------------------------------------------------- Webhook seguro */
test("seguridad: un aviso sin firma válida, de modo real o con el pago cerrado no concede nada", async () => {
  const { sub } = await contratar();
  await renovar(sub.id, 10);
  const ultima = S.renovar(sub.id);
  const ev = event("invoice.paid", { id: ultima.id, object: "invoice", subscription: sub.id, billing_reason: "subscription_cycle" });
  assert.equal((await sendEvent(ev, { secret: ["whsec", "otroSecreto"].join("_") })).status, 400);
  assert.equal((await sendEvent({ ...ev, id: ev.id + "L", livemode: true })).status, 400);
  env.PAGOS_MODO = undefined; /* configuración incompleta → 503 (cerrar las ventas no basta: el webhook sigue) */
  assert.equal((await sendEvent(ev)).status, 503);
  env.PAGOS_MODO = "test";
  assert.equal(loyalty(sub.id), undefined);
  assert.equal(S.coupons.size, 0);
  assert.equal((await sendEvent(ev)).status, 200);
  assert.equal(loyalty(sub.id).status, "aplicado");
});

/* --------------------------------------------- Portal bilingüe y migración */
test("migración 0008 no destructiva y repetible; las páginas de pago no alteran el portal bilingüe", () => {
  const sql = readFileSync(new URL("../db/directorio/0008_fidelidad_mes13.sql", import.meta.url), "utf8");
  const ejecutable = sql.replace(/--[^\n]*/g, "");
  assert.doesNotMatch(ejecutable, /\b(DROP|DELETE|ALTER|UPDATE)\b/i);
  db()._db.exec(sql);
  db()._db.exec(sql);
  assert.equal(n("SELECT COUNT(*) n FROM billing_settings WHERE key = 'loyalty_required_payments' AND value = '12'"), 1);
  for (const f of ["pago.html", "pago-confirmado.html"]) {
    const html = readFileSync(new URL("../" + f, import.meta.url), "utf8");
    assert.match(html, /<meta name="robots" content="noindex/, `${f}: fuera de los buscadores`);
    assert.doesNotMatch(html, /hreflang/, `${f}: sin alternativas de idioma`);
  }
  const sitemap = readFileSync(new URL("../sitemap.xml", import.meta.url), "utf8");
  assert.doesNotMatch(sitemap, /\/pago/, "las páginas de pago no están en el sitemap");
  assert.match(sitemap, /\/en\/business-directory/, "el directorio en inglés sigue en el sitemap");
});

test("reintento tras un guardado fallido: si el cupón ya está en Stripe (descuentos como identificadores en acacia) no se vuelve a poner", async () => {
  const { sub } = await contratar();
  await renovar(sub.id, 11);
  assert.equal(loyalty(sub.id).status, "aplicado");
  const antes = descuentosPuestos();
  /* Simula que Stripe aplicó el cupón pero D1 no llegó a guardarlo */
  run("UPDATE billing_loyalty SET status = 'pendiente', applied_at = NULL WHERE stripe_subscription_id = ?", sub.id);
  assert.deepEqual((await F.evaluarFidelidad(env, db(), sub.id, { puedeCobrar: P.puedeCobrar })).estado, "aplicado");
  assert.equal(descuentosPuestos(), antes, "ninguna escritura nueva en Stripe");
  assert.equal(S.subscriptions.get(sub.id).discounts.length, 1);
  assert.equal(n("SELECT COUNT(*) n FROM billing_audit WHERE action = 'alerta_fidelidad_otro_descuento'"), 0, "el cupón propio no se confunde con otro descuento");
});

test("panel: la próxima renovación con el mes 13 aplicado figura por $0", async () => {
  const { sub, mid } = await contratar();
  /* períodos recientes para que la renovación caiga en los próximos 30 días */
  const s = S.subscriptions.get(sub.id);
  s.current_period_end = S.ahora() - 11 * 30 * 86400;
  await renovar(sub.id, 11);
  assert.equal(loyalty(sub.id).status, "aplicado");
  const res = await resumen(db(), { desde: "2000-01-01" });
  const r = res.proximas_renovaciones.find((x) => x.membership_id === mid);
  assert.ok(r, "renovación próxima listada");
  assert.equal(r.importe, 0);
  assert.equal(r.mes_gratuito, true);
});

test("condiciones antes del pago: mes 13, precio final (opción A) y devolución; el Checkout exige la versión v4", async () => {
  const c = P.condiciones(await P.settings(db()));
  assert.equal(c.version, "pagos-premium-2026-12-v4");
  assert.equal(c.impuestos, "Precio final: $24.99 CAD al mes. Hoy no se cobran impuestos adicionales. Si en el futuro la ley nos obliga a cobrarlos, se añadirán al precio: te avisaremos antes y el total se mostrará en la página de pago antes de confirmar.");
  assert.doesNotMatch(JSON.stringify(c), /impuestos aplicables|exent/i);
  assert.match(c.devolucion, /no puede aprobarse para el Directorio o no podemos prestarte el servicio/);
  assert.match(c.fidelidad, /factura de \$0, que puedes consultar en el portal seguro de Stripe/);
  assert.match(c.fidelidad, /12 mensualidades pagadas.*número 13 es gratuita.*\$0.*una sola vez por suscripción/);
  assert.match(c.precio, /\$24\.99 CAD al mes/);
  assert.doesNotMatch(JSON.stringify(c), /prueba gratuita|primer mes gratis|trial/i, "sin prueba gratuita inicial");
  assert.match(readFileSync(new URL("../js/directorio/pago.js", import.meta.url), "utf8"), /\["fidelidad", "Beneficio de fidelidad: mes 13 gratis"\]/);
});

/* ------------------------------------------------- Permisos mínimos (defecto) */
test("permisos mínimos: sin habilitarlo, el webhook del sitio no escribe en Stripe; la conciliación del panel aplica y retira el cupón", async () => {
  delete env.FIDELIDAD_STRIPE_DESDE_WEBHOOK;
  const { sub } = await contratar();
  const renov = await renovar(sub.id, 11); /* 12 pagadas */
  assert.equal(loyalty(sub.id).status, "pendiente", "decidido en D1, sin tocar Stripe");
  assert.equal(S.coupons.size, 0, "el sitio no crea cupones");
  assert.equal(descuentosPuestos(), 0, "el sitio no modifica la suscripción");
  assert.equal(S.calls.filter((c) => c.method === "POST" && /^\/v1\/(coupons|subscriptions)/.test(c.path)).length, 0);
  /* Cron diario del panel (clave con Subscriptions/Coupons Write) */
  await P.conciliar(env, db());
  assert.equal(loyalty(sub.id).status, "aplicado");
  assert.equal(descuentosPuestos(), 1);
  /* Devolución antes del mes 13: el sitio solo deja constancia; el panel retira el cupón */
  const septima = renov[5];
  S.refunds.push({ id: "re_FIDMIN01", object: "refund", amount: 2499, currency: "cad", status: "succeeded", charge: septima.charge, payment_intent: septima.payment_intent, created: S.ahora() });
  await sendEvent(event("charge.refunded", { id: septima.charge, payment_intent: septima.payment_intent, amount_refunded: 2499 }));
  assert.equal(loyalty(sub.id).status, "aplicado", "el cupón sigue hasta la conciliación");
  assert.equal(n("SELECT COUNT(*) n FROM billing_audit WHERE action = 'fidelidad_retiro_pendiente'"), 1);
  assert.equal((S.subscriptions.get(sub.id).discounts || []).length, 1);
  await P.conciliar(env, db());
  assert.equal(loyalty(sub.id).status, "anulado");
  assert.equal((S.subscriptions.get(sub.id).discounts || []).length, 0, "retirado por el panel");
});

/* ------------------------------------------- Revisión horaria (cron del panel) */
test("revisión horaria: aplica el pendiente, retira tras una devolución, repone un cupón quitado a mano y registra un mes gratuito sin aviso", async () => {
  delete env.FIDELIDAD_STRIPE_DESDE_WEBHOOK;
  const { sub } = await contratar();
  const renov = await renovar(sub.id, 11);
  assert.equal(loyalty(sub.id).status, "pendiente");
  let r = await F.revisionFidelidad(env, db(), { puedeCobrar: P.puedeCobrar });
  assert.equal(r.aplicadas, 1);
  assert.equal(loyalty(sub.id).status, "aplicado");
  assert.ok(row("SELECT value FROM billing_settings WHERE key = ?", F.LATIDO_CLAVE).value, "latido registrado");
  /* Repetirla no hace nada más (idempotente) */
  r = await F.revisionFidelidad(env, db());
  assert.equal(r.aplicadas, 0);
  assert.equal(descuentosPuestos(), 1);

  /* Alguien quita el cupón en el Dashboard: se repone y queda alerta */
  S.subscriptions.get(sub.id).discounts = [];
  r = await F.revisionFidelidad(env, db());
  assert.equal(r.reaplicadas, 1);
  assert.equal((S.subscriptions.get(sub.id).discounts || []).length, 1);
  assert.equal(n("SELECT COUNT(*) n FROM billing_audit WHERE action = 'alerta_fidelidad_cupon_ausente'"), 1);

  /* Devolución: el sitio solo deja constancia; la revisión horaria retira el cupón */
  const septima = renov[5];
  S.refunds.push({ id: "re_FIDHORA01", object: "refund", amount: 2499, currency: "cad", status: "succeeded", charge: septima.charge, payment_intent: septima.payment_intent, created: S.ahora() });
  await sendEvent(event("charge.refunded", { id: septima.charge, payment_intent: septima.payment_intent, amount_refunded: 2499 }));
  assert.equal(loyalty(sub.id).status, "aplicado");
  r = await F.revisionFidelidad(env, db());
  assert.equal(r.retiradas, 1);
  assert.equal(loyalty(sub.id).status, "anulado");
  assert.equal((S.subscriptions.get(sub.id).discounts || []).length, 0);

  /* Se completa de nuevo; el mes gratuito llega y su aviso se pierde: la revisión registra el comprobante */
  await renovar(sub.id, 1);
  await F.revisionFidelidad(env, db());
  assert.equal(loyalty(sub.id).status, "aplicado");
  const gratis = S.renovar(sub.id); /* sin enviar el webhook */
  assert.equal(gratis.total, 0);
  r = await F.revisionFidelidad(env, db());
  assert.equal(r.comprobantes, 1);
  assert.equal(loyalty(sub.id).status, "consumido");
  assert.equal(loyalty(sub.id).free_invoice_id, gratis.id);
  assert.equal(descuentosPuestos(), 3, "aplicación, reposición y nueva concesión: cada una con su propia clave idempotente");
  assert.equal(new Set(S.calls.filter((c) => c.idem && /^fidelidad-mes13-/.test(c.idem)).map((c) => c.idem)).size, 3);
  assert.equal(n("SELECT COUNT(*) n FROM billing_audit WHERE action = 'fidelidad_mes_gratuito'"), 1, "un solo mes gratuito");
});

test("cobro indebido en el mes 13 (cron detenido): alerta crítica, sin devolución automática; el mes gratuito pasa a la mensualidad siguiente", async () => {
  delete env.FIDELIDAD_STRIPE_DESDE_WEBHOOK;
  const { sub, mid } = await contratar();
  await renovar(sub.id, 11);
  assert.equal(loyalty(sub.id).status, "pendiente");
  /* El cron no corrió: el beneficio lleva más de 2 h pendiente */
  run("UPDATE billing_loyalty SET updated_at = '2001-01-01T00:00:00.000Z' WHERE stripe_subscription_id = ?", sub.id);
  const [trece] = await renovar(sub.id, 1);
  assert.equal(trece.amount_paid, 2499, "Stripe cobró el mes 13 porque el cupón no estaba");
  assert.equal(n("SELECT COUNT(*) n FROM billing_audit WHERE action = 'alerta_critica_cobro_mes_gratuito' AND object_id = ?", trece.id), 1);
  assert.equal(n("SELECT COUNT(*) n FROM billing_audit WHERE action = 'alerta_fidelidad_sin_aplicar'"), 1, "aviso de cron detenido desde el webhook del sitio");
  assert.equal(n("SELECT COUNT(*) n FROM membership_events WHERE membership_id = ? AND action = 'alerta_cobro_mes_gratuito'", mid), 1);
  assert.equal(S.refunds.length, 0, "nunca hay devoluciones automáticas");
  assert.equal(loyalty(sub.id).status, "pendiente", "el beneficio se conserva");
  /* Repetir el aviso no duplica la alerta */
  await pagada(trece, sub.id);
  assert.equal(n("SELECT COUNT(*) n FROM billing_audit WHERE action = 'alerta_critica_cobro_mes_gratuito'"), 1);
  /* El panel lo muestra */
  const salud = await F.saludFidelidad(db());
  assert.equal(salud.cobros_mes_gratuito, 1);
  assert.equal(salud.pendientes_atascados, 1);
  /* El cron vuelve: aplica el cupón y el mes 14 sale gratis */
  await F.revisionFidelidad(env, db());
  const [catorce] = await renovar(sub.id, 1);
  assert.equal(catorce.total, 0);
  assert.equal(loyalty(sub.id).status, "consumido");
  const cobradas = rows("SELECT amount_paid FROM billing_invoices WHERE stripe_subscription_id = ? ORDER BY period_start", sub.id);
  assert.equal(cobradas.length, 14);
  assert.equal(cobradas.reduce((t, f) => t + f.amount_paid, 0), 13 * 2499, "13 cobradas en 14 meses: el cliente no pierde el beneficio");
  /* Un mes gratuito correcto nunca dispara la alerta */
  assert.equal(n("SELECT COUNT(*) n FROM billing_audit WHERE action = 'alerta_critica_cobro_mes_gratuito'"), 1);
});

test("salud del mes 13: latido reciente, cron atrasado y renovación próxima evaluada aunque se perdiera el aviso", async () => {
  delete env.FIDELIDAD_STRIPE_DESDE_WEBHOOK;
  let salud = await F.saludFidelidad(db());
  assert.equal(salud.ultima_revision, null);
  const { sub } = await contratar();
  await renovar(sub.id, 10);
  /* La 12.ª se cobra pero su aviso se pierde */
  const doce = S.renovar(sub.id);
  assert.equal(doce.amount_paid, 2499);
  /* La conciliación diaria la recupera; la horaria aplica el cupón (renovación dentro de 72 h) */
  await P.conciliar(env, db());
  const ahora = Date.now();
  run("UPDATE billing_subscriptions SET current_period_end = ? WHERE stripe_subscription_id = ?", new Date(ahora + 3600 * 1000).toISOString(), sub.id);
  await F.revisionFidelidad(env, db(), { ahora });
  assert.equal(loyalty(sub.id).status, "aplicado");
  salud = await F.saludFidelidad(db(), { ahora });
  assert.equal(salud.revision_atrasada, false);
  salud = await F.saludFidelidad(db(), { ahora: ahora + 4 * 3600 * 1000 });
  assert.equal(salud.revision_atrasada, true, "más de 3 h sin revisión: alerta en el panel");
  const panel = await resumen(db(), {});
  assert.ok(panel.fidelidad.salud && panel.fidelidad.salud.lista);
});
