/*
  Regresión de la fase 3 (DEMTS3, 28-11-2026): el primer cobro rechazado deja
  en Stripe una suscripción «incomplete». Intento de pago ≠ suscripción
  contratada: el enlace se puede reutilizar, se reutiliza la sesión abierta,
  se crea otra si venció, nunca hay dos contratadas, un cobro duplicado no se
  oculta, el rechazo inicial no abre la gracia y cada estado tiene su mensaje.
  También la migración 0007 (índice) y su reversión. Sin red.
  node --test tests/pagos-intentos.test.mjs
*/
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fakeD1 } from "./helpers/fake-cloudflare.mjs";
import { fakeStripe, installStripeFetch, event } from "./helpers/fake-stripe.mjs";
import * as P from "../functions/_lib/pagos.js";
import { signPayload } from "../functions/_lib/stripe.js";
import { MENSAJES, AVISO_INTENTO } from "../functions/_lib/pagos-mensajes.js";
import { onRequestPost as webhook } from "../functions/pagos/webhook.js";
import { onRequestPost as enlace } from "../functions/pagos/enlace.js";
import { onRequestPost as checkout } from "../functions/pagos/checkout.js";

const fakeKey = (kind, mode) => [kind, mode, "PRUEBAfalsa" + "0".repeat(16)].join("_");
const WHSEC = ["whsec", "pruebaDeFirmaLocal123456"].join("_");
const SITE = "https://claude-pagos-panel.podcastdelmigrante.pages.dev";
const PORTAL = "https://billing.stripe.com/p/login/test_portalDemo";
const M0007 = readFileSync(new URL("../db/directorio/0007_suscripcion_contratada.sql", import.meta.url), "utf8");
let S, restore, env;

const db = () => env.PAGOS_DB;
const row = (sql, ...a) => db()._db.prepare(sql).get(...a);
const rows = (sql, ...a) => db()._db.prepare(sql).all(...a);
const n = (sql, ...a) => row(sql, ...a).n;
const d1 = (o = {}) => fakeD1({ latencia: () => Math.floor(Math.random() * 4), ...o });

function nuevoEntorno(dbOpts) {
  S = Object.assign(fakeStripe(), { latencia: () => 1 + Math.floor(Math.random() * 6) });
  restore = installStripeFetch(S);
  env = {
    PAGOS_DB: d1(dbOpts), STRIPE_SECRET_KEY: fakeKey("rk", "test"), STRIPE_WEBHOOK_SECRET: WHSEC, STRIPE_PRICE_ID: "price_TEST2499CAD", STRIPE_API_BASE: "https://stripe.test",
    PAGOS_ABIERTOS: "1", PAGOS_MODO: "test", STRIPE_PORTAL_LOGIN_URL: PORTAL,
    RESEND_API_KEY: "re_test", RESEND_API_URL: "https://resend.test/emails", MAIL_FROM: "Pagos <pagos@podcastdelmigrante.com>",
  };
}
beforeEach(() => nuevoEntorno());
afterEach(() => restore());

async function send(ev) {
  const raw = JSON.stringify(ev);
  return (await webhook({ request: new Request(SITE + "/pagos/webhook", { method: "POST", headers: { "Stripe-Signature": await signPayload(raw, WHSEC), "Content-Type": "application/json" }, body: raw }), env })).status;
}
const post = (fn, path, body) => fn({ request: new Request(SITE + path, { method: "POST", headers: { "Content-Type": "application/json", Origin: SITE }, body: JSON.stringify(body) }), env });

function addApplication(id) {
  const now = new Date().toISOString();
  db()._db.prepare(
    `INSERT INTO business_applications (id, idempotency_key, created_at, updated_at, status, name, category, city, province, representative, summary, email, image_kind, image_key, image_type, image_bytes, consent_version, consent_at, notes)
     VALUES (?, ?, ?, ?, 'aprobada', 'Empresa Demo 3', 'c', 'Calgary', 'Alberta', 'Ana', 'R', 'empresa-demo3@example.com', 'logo', 'k', 'image/png', 1, 'v', ?, 'Plan solicitado: Plan Premium')`
  ).run(id, "i-" + id, now, now, now);
}
/* Enlace + primera sesión de Checkout */
async function enlaceYSesion(appId = "SOL-20261128-DEMTS3") {
  addApplication(appId);
  const l = await P.crearEnlacePago(db(), { applicationId: appId, actor: "admin@example.com" });
  const c = await P.crearCheckout(env, db(), { token: l.token, termsVersion: P.TERMS_VERSION, siteOrigin: SITE });
  return { l, c, ses: [...S.sessions.values()].at(-1) };
}
/* Lo que hace Stripe al rechazar el primer cobro en Checkout (visto en DEMTS3) */
async function rechazo(l) {
  const sub = S.addSubscription({ status: "incomplete", metadata: { membership_id: l.membershipId } });
  const inv = S.addInvoice({ subscription: sub.id, customer: sub.customer, status: "open", billing_reason: "subscription_create", amount_paid: 0, tax: 0, total: 2499, total_tax_amounts: [], status_transitions: { paid_at: null } });
  const st = [];
  for (const ev of [event("customer.subscription.created", { id: sub.id }), event("invoice.finalized", { id: inv.id, subscription: sub.id }), event("invoice.payment_failed", { id: inv.id, subscription: sub.id, attempt_count: 1, billing_reason: "subscription_create" })]) st.push(await send(ev));
  return { sub, inv, st };
}
/* La misma suscripción se cobra (reintento dentro de la misma sesión) */
function cobrarMisma(sub, inv) {
  Object.assign(S.subscriptions.get(sub.id), { status: "active" });
  Object.assign(S.invoices.get(inv.id), { status: "paid", amount_paid: 2499, status_transitions: { paid_at: Math.floor(Date.now() / 1000) } });
}
const completado = (l, ses, sub) => event("checkout.session.completed", { id: ses.id, object: "checkout.session", mode: "subscription", payment_status: "paid", client_reference_id: l.membershipId, customer: sub.customer, subscription: sub.id, metadata: { membership_id: l.membershipId, payment_link_id: l.linkId } });
/* La sesión vence en Stripe y llega su aviso */
async function vencerSesion(ses) {
  S.sessions.get(ses.id).status = "expired";
  return send(event("checkout.session.expired", { id: ses.id, object: "checkout.session" }));
}
/* Sesión nueva desde el MISMO enlace, pagada: Stripe crea OTRA suscripción */
async function sesionNuevaPagada(l) {
  const c2 = await P.crearCheckout(env, db(), { token: l.token, termsVersion: P.TERMS_VERSION, siteOrigin: SITE });
  const ses2 = [...S.sessions.values()].at(-1);
  const sub2 = S.addSubscription({ status: "active", customer: row("SELECT stripe_customer_id AS c FROM billing_customers").c, metadata: { membership_id: l.membershipId } });
  const inv2 = S.addInvoice({ subscription: sub2.id, customer: sub2.customer, tax: 0, total: 2499, amount_paid: 2499, total_tax_amounts: [] });
  const ev = { finalized: event("invoice.finalized", { id: inv2.id, subscription: sub2.id }), created: event("customer.subscription.created", { id: sub2.id }), checkout: completado(l, ses2, sub2), paid: event("invoice.paid", { id: inv2.id, subscription: sub2.id }) };
  return { c2, ses2, sub2, inv2, ev };
}
const contratadas = () => n(`SELECT COUNT(*) n FROM billing_subscriptions WHERE status IN ('trialing','active','past_due','unpaid','paused')`);
function permutaciones(a) {
  if (a.length <= 1) return [a];
  return a.flatMap((x, i) => permutaciones([...a.slice(0, i), ...a.slice(i + 1)]).map((p) => [x, ...p]));
}

test("1. rechazo del primer pago: intento «incomplete» registrado; el enlace sigue válido con aviso; se reutiliza la MISMA sesión; sin gracia ni confirmación", async () => {
  const { l, c, ses } = await enlaceYSesion();
  const { st } = await rechazo(l);
  assert.deepEqual(st, [200, 200, 200]);
  const s = row("SELECT status, first_failed_at FROM billing_subscriptions");
  assert.equal(s.status, "incomplete");
  assert.equal(s.first_failed_at, null, "el rechazo del primer pago no abre la gracia");
  assert.equal(P.estadoFinanciero(s, await P.settings(db())).estado, "pendiente_pago");
  assert.equal(n("SELECT COUNT(*) n FROM billing_audit WHERE action = 'primer_pago_confirmado'"), 0);
  const r = await post(enlace, "/pagos/enlace", { token: l.token });
  const d = await r.json();
  assert.equal(r.status, 200);
  assert.equal(d.ok, true);
  assert.equal(d.aviso, "Tu intento de pago anterior no se completó. Puedes intentarlo de nuevo con otra tarjeta.");
  const sesiones = S.sessions.size;
  const c2 = await P.crearCheckout(env, db(), { token: l.token, termsVersion: P.TERMS_VERSION, siteOrigin: SITE });
  assert.equal(c2.url, c.url, "misma sesión de Checkout");
  assert.equal(c2.reused, true);
  assert.equal(S.sessions.size, sesiones, "no se creó otra sesión");
  assert.equal(ses.status, "open");
});

test("1b. cada protección contra la gracia por sí sola: rechazo sin motivo informado sobre un intento, y primer cobro de una suscripción ya en past_due", async () => {
  const { l } = await enlaceYSesion();
  const sub = S.addSubscription({ status: "incomplete", metadata: { membership_id: l.membershipId } });
  await send(event("customer.subscription.created", { id: sub.id }));
  const inv = S.addInvoice({ subscription: sub.id, status: "open", billing_reason: null, amount_paid: 0, status_transitions: { paid_at: null } });
  await send(event("invoice.payment_failed", { id: inv.id, subscription: sub.id }));
  assert.equal(row("SELECT first_failed_at FROM billing_subscriptions").first_failed_at, null, "un intento nunca abre la gracia");
  Object.assign(S.subscriptions.get(sub.id), { status: "past_due" });
  const inv2 = S.addInvoice({ subscription: sub.id, status: "open", billing_reason: "subscription_create", amount_paid: 0, status_transitions: { paid_at: null } });
  await send(event("invoice.payment_failed", { id: inv2.id, subscription: sub.id }));
  assert.equal(row("SELECT first_failed_at FROM billing_subscriptions").first_failed_at, null, "el primer cobro nunca abre la gracia");
  const inv3 = S.addInvoice({ subscription: sub.id, status: "open", billing_reason: "subscription_cycle", amount_paid: 0, status_transitions: { paid_at: null } });
  await send(event("invoice.payment_failed", { id: inv3.id, subscription: sub.id }));
  assert.notEqual(row("SELECT first_failed_at FROM billing_subscriptions").first_failed_at, null, "una renovación rechazada sí la abre");
});

test("2. reintento en la misma sesión: la misma suscripción pasa a «active»; una confirmación; sin gracia", async () => {
  const { l, ses } = await enlaceYSesion();
  const { sub, inv } = await rechazo(l);
  cobrarMisma(sub, inv);
  for (const ev of [completado(l, ses, sub), event("invoice.paid", { id: inv.id, subscription: sub.id }), event("customer.subscription.updated", { id: sub.id })]) assert.equal(await send(ev), 200);
  assert.deepEqual(rows("SELECT status, first_failed_at FROM billing_subscriptions").map((x) => [x.status, x.first_failed_at]), [["active", null]]);
  assert.equal(n("SELECT COUNT(*) n FROM billing_audit WHERE action = 'primer_pago_confirmado'"), 1);
  assert.equal(row("SELECT status FROM billing_payment_links").status, "usado");
});

test("3. sesión vencida: nueva sesión desde el MISMO enlace; la contratación pagada queda registrada; el intento se conserva; sin alertas", async () => {
  const { l, c } = await enlaceYSesion();
  const { sub, inv } = await rechazo(l);
  assert.equal(await vencerSesion([...S.sessions.values()][0]), 200);
  const { c2, sub2, inv2, ev } = await sesionNuevaPagada(l);
  assert.notEqual(c2.url, c.url, "la sesión vencida nunca se vuelve a entregar");
  for (const k of ["finalized", "created", "checkout", "paid"]) assert.equal(await send(ev[k]), 200, k);
  assert.deepEqual(rows("SELECT stripe_subscription_id AS id, status FROM billing_subscriptions ORDER BY created_at").map((x) => [x.id, x.status]), [[sub.id, "incomplete"], [sub2.id, "active"]]);
  assert.equal(contratadas(), 1);
  assert.equal(row("SELECT status FROM billing_invoices WHERE stripe_invoice_id = ?", inv2.id).status, "paid");
  assert.equal(row("SELECT membership_id FROM billing_invoices WHERE stripe_invoice_id = ?", inv2.id).membership_id, l.membershipId);
  assert.ok(row("SELECT 1 x FROM billing_invoices WHERE stripe_invoice_id = ?", inv.id), "la factura del intento se conserva");
  assert.equal(n("SELECT COUNT(*) n FROM billing_audit WHERE action = 'primer_pago_confirmado'"), 1);
  assert.equal(n("SELECT COUNT(*) n FROM billing_audit WHERE action LIKE 'alerta%'"), 0);
  assert.equal(n("SELECT COUNT(*) n FROM billing_audit WHERE action = 'checkout_creado'"), 2, "dos sesiones, una por intento");
  assert.equal(row("SELECT status FROM billing_payment_links").status, "usado");
});

test("4. el intento vence (incomplete_expired): se actualiza sin efectos financieros; el aviso lo explica", async () => {
  const { l } = await enlaceYSesion();
  const { sub } = await rechazo(l);
  Object.assign(S.subscriptions.get(sub.id), { status: "incomplete_expired" });
  assert.equal(await send(event("customer.subscription.updated", { id: sub.id })), 200);
  const s = row("SELECT status, first_failed_at FROM billing_subscriptions");
  assert.deepEqual([s.status, s.first_failed_at], ["incomplete_expired", null]);
  assert.equal(P.estadoFinanciero(s, await P.settings(db())).estado, "sin_suscripcion");
  const d = await (await post(enlace, "/pagos/enlace", { token: l.token })).json();
  assert.equal(d.aviso, AVISO_INTENTO.incomplete_expired);
  assert.equal(n("SELECT COUNT(*) n FROM billing_audit WHERE action LIKE 'alerta%'"), 0);
});

test("5. cobro DUPLICADO real (dos suscripciones contratadas): la segunda no sobrescribe; su factura queda registrada; alerta crítica; sin devolución automática", async () => {
  const { l, ses } = await enlaceYSesion();
  const sub1 = S.addSubscription({ status: "active", metadata: { membership_id: l.membershipId } });
  const inv1 = S.addInvoice({ subscription: sub1.id, tax: 0, total: 2499, amount_paid: 2499, total_tax_amounts: [] });
  for (const ev of [completado(l, ses, sub1), event("invoice.paid", { id: inv1.id, subscription: sub1.id })]) await send(ev);
  const sub2 = S.addSubscription({ status: "active", metadata: { membership_id: l.membershipId } });
  const inv2 = S.addInvoice({ subscription: sub2.id, tax: 0, total: 2499, amount_paid: 2499, total_tax_amounts: [] });
  for (const ev of [event("customer.subscription.created", { id: sub2.id }), event("invoice.paid", { id: inv2.id, subscription: sub2.id })]) assert.equal(await send(ev), 200);
  assert.deepEqual(rows("SELECT stripe_subscription_id AS id, status FROM billing_subscriptions").map((x) => [x.id, x.status]), [[sub1.id, "active"]], "la contratada original intacta");
  const f2 = row("SELECT status, membership_id, amount_paid, charge_id FROM billing_invoices WHERE stripe_invoice_id = ?", inv2.id);
  assert.deepEqual([f2.status, f2.membership_id, f2.amount_paid, f2.charge_id], ["paid", l.membershipId, 2499, inv2.charge], "el segundo cobro no se oculta");
  assert.equal(n("SELECT COUNT(*) n FROM billing_audit WHERE action = 'alerta_critica_suscripcion_duplicada' AND object_id = ?", sub2.id), 1);
  assert.equal(n("SELECT COUNT(*) n FROM billing_audit WHERE action = 'alerta_critica_cobro_duplicado' AND object_id = ?", inv2.id), 1);
  assert.equal(n("SELECT COUNT(*) n FROM billing_audit WHERE action = 'primer_pago_confirmado'"), 1);
  assert.equal(S.refunds.length, 0, "ninguna devolución automática");
});

test("6. mensajes exactos por estado (enlace y checkout), con el portal como recuperación; nunca un nuevo cobro", async () => {
  const esperados = {
    active: ["suscripcion_activa", "Tu suscripción ya está activa: no necesitas pagar otra vez. Puedes gestionarla en el portal seguro de Stripe."],
    trialing: ["suscripcion_en_prueba", "Tu suscripción está en período de prueba: no necesitas pagar ahora. Puedes gestionarla en el portal seguro de Stripe."],
    past_due: ["suscripcion_pago_pendiente", "Tu suscripción tiene un pago pendiente. Actualiza tu tarjeta en el portal seguro de Stripe para ponerte al día; no necesitas contratar de nuevo."],
    unpaid: ["suscripcion_impagada", "Tu suscripción tiene pagos sin cobrar. Actualiza tu tarjeta en el portal seguro de Stripe o escríbenos para regularizarla; no necesitas contratar de nuevo."],
    paused: ["suscripcion_pausada", "Tu suscripción está en pausa. Escríbenos para reactivarla; no necesitas contratar de nuevo."],
  };
  for (const [status, [estado, texto]] of Object.entries(esperados)) {
    restore();
    nuevoEntorno();
    const { l } = await enlaceYSesion();
    const sub = S.addSubscription({ status, metadata: { membership_id: l.membershipId } });
    await send(event("customer.subscription.created", { id: sub.id }));
    for (const [fn, path, body] of [[enlace, "/pagos/enlace", { token: l.token }], [checkout, "/pagos/checkout", { token: l.token, aceptaCondiciones: true, condiciones: P.TERMS_VERSION }]]) {
      const r = await post(fn, path, body);
      const d = await r.json();
      assert.equal(r.status, 409, status + " " + path);
      assert.deepEqual([d.estado, d.error, d.portal], [estado, texto, PORTAL], status + " " + path);
    }
  }
  /* Sin ninguna suscripción: válido y sin aviso; mensaje del enlace usado con portal */
  restore();
  nuevoEntorno();
  const { l } = await enlaceYSesion();
  const d = await (await post(enlace, "/pagos/enlace", { token: l.token })).json();
  assert.equal(d.ok, true);
  assert.equal(d.aviso, undefined);
  assert.ok(!Object.values(MENSAJES).join(" ").includes("Stripe te envió"), "ningún mensaje afirma que se envió un correo");
});

test("7. dos (o tres) peticiones simultáneas de Checkout → una sola sesión; también tras el vencimiento", async () => {
  addApplication("SOL-20261128-DEMTS3");
  const l = await P.crearEnlacePago(db(), { applicationId: "SOL-20261128-DEMTS3", actor: "a" });
  const urls = await Promise.all([1, 2, 3].map(() => P.crearCheckout(env, db(), { token: l.token, termsVersion: P.TERMS_VERSION, siteOrigin: SITE }).then((x) => x.url)));
  assert.equal(new Set(urls).size, 1);
  assert.equal(S.sessions.size, 1);
  assert.equal(n("SELECT COUNT(*) n FROM billing_audit WHERE action = 'checkout_creado'"), 1);
  await vencerSesion([...S.sessions.values()][0]);
  const urls2 = await Promise.all([1, 2, 3].map(() => P.crearCheckout(env, db(), { token: l.token, termsVersion: P.TERMS_VERSION, siteOrigin: SITE }).then((x) => x.url)));
  assert.equal(new Set(urls2).size, 1);
  assert.notEqual(urls2[0], urls[0]);
  assert.equal([...S.sessions.values()].filter((x) => x.status === "open").length, 1, "una sola sesión utilizable");
});

test("7b. carrera forzada: si otra petición guardó su sesión primero, la propia se cierra en Stripe y nunca se entrega", async () => {
  addApplication("SOL-20261128-DEMTS3");
  const l = await P.crearEnlacePago(db(), { applicationId: "SOL-20261128-DEMTS3", actor: "a" });
  const liberar = S.retenerRespuesta("POST", "/v1/checkout/sessions");
  const lenta = P.crearCheckout(env, db(), { token: l.token, termsVersion: P.TERMS_VERSION, siteOrigin: SITE });
  await new Promise((r) => setTimeout(r, 15));
  const fut = Math.floor(Date.now() / 1000) + 3000;
  S.sessions.set("cs_test_OTRA", { id: "cs_test_OTRA", object: "checkout.session", status: "open", url: "https://checkout.stripe.com/c/pay/otra", expires_at: fut });
  db()._db.prepare("UPDATE billing_payment_links SET checkout_session_id = 'cs_test_OTRA', checkout_url = 'https://checkout.stripe.com/c/pay/otra', checkout_expires_at = ? WHERE id = ?").run(new Date(fut * 1000).toISOString(), l.linkId);
  liberar();
  const r = await lenta;
  assert.equal(r.url, "https://checkout.stripe.com/c/pay/otra");
  const propias = [...S.sessions.values()].filter((x) => x.id !== "cs_test_OTRA");
  assert.equal(propias.length, 1);
  assert.equal(propias[0].status, "expired", "la sesión no guardada se cierra en Stripe");
});

test("8. sesión ya pagada (aviso aún no recibido) o realmente vencida: nunca un segundo cobro ni una URL vencida", async () => {
  const { l, c } = await enlaceYSesion();
  const ses = [...S.sessions.values()][0];
  /* Pagada en Stripe, nuestro dato de vencimiento pasó y el webhook no llegó */
  ses.status = "complete";
  db()._db.prepare("UPDATE billing_payment_links SET checkout_expires_at = '2000-01-01T00:00:00.000Z'").run();
  const r = await post(checkout, "/pagos/checkout", { token: l.token, aceptaCondiciones: true, condiciones: P.TERMS_VERSION });
  const d = await r.json();
  assert.equal(r.status, 409);
  assert.deepEqual([d.estado, d.error], ["pago_en_proceso", MENSAJES.pago_en_proceso]);
  assert.equal(S.sessions.size, 1, "no se creó otra sesión");
  /* Realmente vencida: se crea otra y la anterior jamás se entrega */
  ses.status = "expired";
  const c2 = await P.crearCheckout(env, db(), { token: l.token, termsVersion: P.TERMS_VERSION, siteOrigin: SITE });
  assert.notEqual(c2.url, c.url);
});

test("9. eventos TARDÍOS del intento anterior: no tocan la contratación nueva; sin gracia ni alertas; historial conservado", async () => {
  const { l } = await enlaceYSesion();
  const { sub, inv } = await rechazo(l);
  await vencerSesion([...S.sessions.values()][0]);
  const { sub2, ev } = await sesionNuevaPagada(l);
  for (const k of ["checkout", "paid"]) await send(ev[k]);
  /* Llegan tarde: otro rechazo y el vencimiento del intento */
  await send(event("invoice.payment_failed", { id: inv.id, subscription: sub.id, attempt_count: 2, billing_reason: "subscription_create" }));
  Object.assign(S.subscriptions.get(sub.id), { status: "incomplete_expired" });
  Object.assign(S.invoices.get(inv.id), { status: "void" });
  await send(event("customer.subscription.updated", { id: sub.id }));
  await send(event("invoice.finalized", { id: inv.id, subscription: sub.id }));
  const nueva = row("SELECT status, first_failed_at, cancel_at_period_end FROM billing_subscriptions WHERE stripe_subscription_id = ?", sub2.id);
  assert.deepEqual([nueva.status, nueva.first_failed_at, nueva.cancel_at_period_end], ["active", null, 0], "la contratación nueva intacta");
  assert.equal(row("SELECT status FROM billing_subscriptions WHERE stripe_subscription_id = ?", sub.id).status, "incomplete_expired");
  assert.equal(row("SELECT status FROM billing_invoices WHERE stripe_invoice_id = ?", inv.id).status, "void", "la factura del intento se conserva (anulada)");
  assert.ok(n("SELECT COUNT(*) n FROM billing_audit WHERE action = 'pago_rechazado'") >= 1, "auditoría histórica conservada");
  assert.equal(n("SELECT COUNT(*) n FROM billing_audit WHERE action LIKE 'alerta%' OR action = 'error_webhook'"), 0);
  assert.equal(contratadas(), 1);
});

test("10. 24 combinaciones simultáneas del pago en sesión nueva, tras un rechazo previo: todo 200 y un único estado correcto", async () => {
  for (const orden of permutaciones(["finalized", "created", "checkout", "paid"])) {
    restore();
    nuevoEntorno();
    const { l } = await enlaceYSesion();
    await rechazo(l);
    await vencerSesion([...S.sessions.values()][0]);
    const { sub2, ev } = await sesionNuevaPagada(l);
    const st = await Promise.all(orden.map((k) => send(ev[k])));
    assert.deepEqual(st, [200, 200, 200, 200], orden.join(","));
    assert.equal(contratadas(), 1);
    assert.equal(row("SELECT status FROM billing_subscriptions WHERE stripe_subscription_id = ?", sub2.id).status, "active");
    assert.equal(n("SELECT COUNT(*) n FROM billing_audit WHERE action = 'primer_pago_confirmado'"), 1);
    assert.equal(n("SELECT COUNT(*) n FROM billing_audit WHERE action LIKE 'alerta%' OR action = 'error_webhook'"), 0, orden.join(","));
    assert.equal(S.emails.length, 1);
  }
});

test("11. compatibilidad temporal con el índice ANTIGUO (antes de aplicar 0007): el pago nuevo no se pierde; queda registrado con alerta crítica", async () => {
  restore();
  nuevoEntorno({ skip: ["0007_suscripcion_contratada.sql"] });
  const { l } = await enlaceYSesion();
  await rechazo(l);
  await vencerSesion([...S.sessions.values()][0]);
  const { inv2, ev } = await sesionNuevaPagada(l);
  for (const k of ["checkout", "paid"]) assert.equal(await send(ev[k]), 200);
  const f = row("SELECT status, membership_id, amount_paid FROM billing_invoices WHERE stripe_invoice_id = ?", inv2.id);
  assert.deepEqual([f.status, f.membership_id, f.amount_paid], ["paid", l.membershipId, 2499], "el cobro queda registrado");
  assert.equal(n("SELECT COUNT(*) n FROM billing_audit WHERE action = 'alerta_critica_cobro_duplicado'"), 1, "y señalado para revisión humana");
});

test("12. migración 0007: repetible, sin tocar datos ni triggers; contratada única; intento + contratada permitidos", () => {
  const base = fakeD1({ skip: ["0007_suscripcion_contratada.sql", "0008_fidelidad_mes13.sql", "0009_suspension_impago.sql"] });
  const now = new Date().toISOString();
  base._db.prepare("INSERT INTO business_memberships (id, plan, status, business_name, created_at, updated_at) VALUES ('MEM-20261128-DEMTS3', 'PREMIUM_PAID', 'en_revision', 'X', ?, ?)").run(now, now);
  base._db.prepare("INSERT INTO billing_subscriptions (stripe_subscription_id, membership_id, stripe_customer_id, status, cancel_at_period_end, livemode, created_at, updated_at) VALUES ('sub_A', 'MEM-20261128-DEMTS3', 'cus_A', 'incomplete', 0, 0, ?, ?)").run(now, now);
  const datos = () => base._db.prepare("SELECT (SELECT COUNT(*) FROM billing_subscriptions) s, (SELECT COUNT(*) FROM business_memberships) m, (SELECT COUNT(*) FROM billing_protected) p").get();
  const indices = () => base._db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE 'idx_billing_subs_one%' ORDER BY name").all().map((x) => x.name);
  const antes = datos();
  const totalIdx = base._db.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE type = 'index' AND name NOT LIKE 'sqlite_%'").get().n;
  assert.deepEqual(indices(), ["idx_billing_subs_one_live"]);
  assert.throws(() => base._db.prepare("INSERT INTO billing_subscriptions (stripe_subscription_id, membership_id, stripe_customer_id, status, cancel_at_period_end, livemode, created_at, updated_at) VALUES ('sub_B', 'MEM-20261128-DEMTS3', 'cus_A', 'active', 0, 0, ?, ?)").run(now, now), /UNIQUE/, "el índice antiguo bloquea (el defecto)");
  base._db.exec(M0007);
  base._db.exec(M0007);
  assert.deepEqual(indices(), ["idx_billing_subs_one_contracted"]);
  assert.equal(base._db.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE type = 'index' AND name NOT LIKE 'sqlite_%'").get().n, totalIdx, "mismo número de índices");
  assert.equal(base._db.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE type = 'trigger'").get().n, 3);
  assert.deepEqual(datos(), antes, "ningún dato cambia");
  assert.ok(!/incomplete/.test(base._db.prepare("SELECT sql FROM sqlite_master WHERE name = 'idx_billing_subs_one_contracted'").get().sql));
  base._db.prepare("INSERT INTO billing_subscriptions (stripe_subscription_id, membership_id, stripe_customer_id, status, cancel_at_period_end, livemode, created_at, updated_at) VALUES ('sub_B', 'MEM-20261128-DEMTS3', 'cus_A', 'active', 0, 0, ?, ?)").run(now, now);
  assert.throws(() => base._db.prepare("INSERT INTO billing_subscriptions (stripe_subscription_id, membership_id, stripe_customer_id, status, cancel_at_period_end, livemode, created_at, updated_at) VALUES ('sub_C', 'MEM-20261128-DEMTS3', 'cus_A', 'past_due', 0, 0, ?, ?)").run(now, now), /UNIQUE/, "nunca dos contratadas");
  /* Paso intermedio (interrupción entre CREATE y DROP): conviven ambos y protege igual */
  const mitad = fakeD1({ skip: ["0007_suscripcion_contratada.sql"] });
  const sentencias = M0007.split("\n").filter((x) => !x.startsWith("--")).join("\n").split(/;\s*\n/).map((x) => x.trim()).filter(Boolean);
  assert.equal(sentencias.length, 2);
  assert.match(sentencias[0], /^CREATE UNIQUE INDEX/, "primero se crea el nuevo");
  assert.match(sentencias[1], /^DROP INDEX/, "después se elimina el antiguo");
  mitad._db.exec(sentencias[0] + ";");
  assert.equal(mitad._db.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE name IN ('idx_billing_subs_one_live','idx_billing_subs_one_contracted')").get().n, 2);
});

test("13. reversión de 0007: funciona sin conflicto; con un intento + contratada falla sin cambiar nada (queda el índice nuevo)", () => {
  const reversion = M0007.split("\n").filter((x) => /^--\s{3,}(CREATE|WHERE|DROP)\b/.test(x)).map((x) => x.replace(/^--\s+/, "")).join("\n");
  assert.match(reversion, /CREATE UNIQUE INDEX IF NOT EXISTS idx_billing_subs_one_live/);
  const nombres = (b) => b._db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE 'idx_billing_subs_one%' ORDER BY name").all().map((x) => x.name);
  const sinConflicto = fakeD1();
  sinConflicto._db.exec(reversion);
  assert.deepEqual(nombres(sinConflicto), ["idx_billing_subs_one_live"]);
  const conConflicto = fakeD1();
  const now = new Date().toISOString();
  conConflicto._db.prepare("INSERT INTO business_memberships (id, plan, status, business_name, created_at, updated_at) VALUES ('MEM-X', 'PREMIUM_PAID', 'en_revision', 'X', ?, ?)").run(now, now);
  for (const [id, st] of [["sub_A", "incomplete"], ["sub_B", "active"]]) conConflicto._db.prepare("INSERT INTO billing_subscriptions (stripe_subscription_id, membership_id, stripe_customer_id, status, cancel_at_period_end, livemode, created_at, updated_at) VALUES (?, 'MEM-X', 'cus', ?, 0, 0, ?, ?)").run(id, st, now, now);
  assert.throws(() => conConflicto._db.exec(reversion), /UNIQUE/);
  assert.deepEqual(nombres(conConflicto), ["idx_billing_subs_one_contracted"], "la protección sigue activa");
  assert.equal(conConflicto._db.prepare("SELECT COUNT(*) n FROM billing_subscriptions").get().n, 2);
});

test("14. protección y separación editorial: una cortesía o un perfil protegido con intentos nunca se registran; el pago no publica", async () => {
  const now = new Date().toISOString();
  db()._db.prepare("INSERT INTO business_memberships (id, plan, status, business_name, business_id, created_at, updated_at) VALUES ('MEM-20261128-PROT01', 'PREMIUM_PAID', 'activa', 'X', 'BIZ-002', ?, ?)").run(now, now);
  db()._db.prepare("INSERT INTO business_memberships (id, plan, status, business_name, created_at, updated_at) VALUES ('MEM-20261128-GIFT01', 'PREMIUM_GIFT', 'activa', 'Y', ?, ?)").run(now, now);
  for (const mid of ["MEM-20261128-PROT01", "MEM-20261128-GIFT01"]) {
    const sub = S.addSubscription({ status: "incomplete", metadata: { membership_id: mid } });
    const inv = S.addInvoice({ subscription: sub.id, status: "open", amount_paid: 0 });
    for (const ev of [event("customer.subscription.created", { id: sub.id }), event("invoice.payment_failed", { id: inv.id, subscription: sub.id })]) assert.equal(await send(ev), 200);
    Object.assign(S.subscriptions.get(sub.id), { status: "active" });
    assert.equal(await send(event("customer.subscription.updated", { id: sub.id })), 200);
  }
  assert.equal(n("SELECT COUNT(*) n FROM billing_subscriptions"), 0);
  assert.equal(n("SELECT COUNT(*) n FROM billing_customers"), 0);
  assert.equal(n("SELECT COUNT(*) n FROM billing_invoices"), 0);
  /* Separación editorial tras una contratación recuperada */
  const { l } = await enlaceYSesion();
  await rechazo(l);
  await vencerSesion([...S.sessions.values()][0]);
  const { ev } = await sesionNuevaPagada(l);
  for (const k of ["checkout", "paid"]) await send(ev[k]);
  const a = row("SELECT status, business_id, business_slug, owner_approved FROM business_applications WHERE id = 'SOL-20261128-DEMTS3'");
  assert.deepEqual([a.status, a.business_id, a.business_slug, a.owner_approved], ["aprobada", null, null, 0]);
  assert.equal(row("SELECT status FROM business_memberships WHERE id = ?", l.membershipId).status, "en_revision");
});
