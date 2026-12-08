/*
  Regresión del incidente DEMTS3 (28-11-2026, 21:33:14 → 21:37:51 UTC):
  Stripe creó una sesión de Checkout, el sitio no llegó a guardarla y el
  reintento reutilizó la MISMA clave de idempotencia con otro expires_at →
  Stripe respondió 400 (idempotency_error) y el sitio 502.
  Ahora: misma clave ⇔ mismos parámetros (firma de los parámetros exactos y
  expires_at estable por tramos), la repetición recupera la sesión huérfana y
  cada error de Stripe queda registrado con su Request-Id. Simulador de
  Stripe con idempotencia estricta. Sin red.
  node --test tests/pagos-idempotencia.test.mjs
*/
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { fakeD1 } from "./helpers/fake-cloudflare.mjs";
import { fakeStripe, installStripeFetch, event } from "./helpers/fake-stripe.mjs";
import * as P from "../functions/_lib/pagos.js";
import { stripeRequest, signPayload } from "../functions/_lib/stripe.js";
import { onRequestPost as checkout } from "../functions/pagos/checkout.js";
import { onRequestPost as webhook } from "../functions/pagos/webhook.js";

const fakeKey = (kind, mode) => [kind, mode, "PRUEBAfalsa" + "0".repeat(16)].join("_");
const WHSEC = ["whsec", "pruebaDeFirmaLocal123456"].join("_");
const SITE = "https://claude-pagos-panel.podcastdelmigrante.pages.dev";
let S, restore, env, logs, origErr;

const db = () => env.PAGOS_DB;
const row = (sql, ...a) => db()._db.prepare(sql).get(...a);
const n = (sql, ...a) => row(sql, ...a).n;

beforeEach(() => {
  S = fakeStripe();
  restore = installStripeFetch(S);
  env = { PAGOS_DB: fakeD1(), STRIPE_SECRET_KEY: fakeKey("rk", "test"), STRIPE_WEBHOOK_SECRET: WHSEC, STRIPE_PRICE_ID: "price_TEST2499CAD", STRIPE_API_BASE: "https://stripe.test", PAGOS_ABIERTOS: "1", PAGOS_MODO: "test" };
  logs = [];
  origErr = console.error;
  console.error = (...a) => logs.push(a.join(" "));
});
afterEach(() => {
  console.error = origErr;
  restore();
});

async function enlace(id = "SOL-20261128-DEMTS3") {
  const now = new Date().toISOString();
  db()._db.prepare(`INSERT INTO business_applications (id, idempotency_key, created_at, updated_at, status, name, category, city, province, representative, summary, email, image_kind, image_key, image_type, image_bytes, consent_version, consent_at, notes) VALUES (?, ?, ?, ?, 'aprobada', 'Empresa Demo 3', 'c', 'c', 'p', 'r', 's', 'empresa-demo3@example.com', 'logo', 'k', 't', 1, 'v', ?, 'Plan solicitado: Plan Premium')`).run(id, "i" + id, now, now, now);
  return P.crearEnlacePago(db(), { applicationId: id, actor: "a" });
}
const crear = (l, now) => P.crearCheckout(env, db(), { token: l.token, termsVersion: P.TERMS_VERSION, siteOrigin: SITE, now });
/* El guardado de la sesión en D1 falla UNA vez (como si la petición se cortara) */
function fallaGuardadoUnaVez() {
  const real = env.PAGOS_DB;
  let pendiente = 1;
  env.PAGOS_DB = Object.assign(Object.create(real), {
    batch: async (stmts) => {
      if (pendiente-- > 0) throw new Error("D1_ERROR: conexión interrumpida");
      return real.batch(stmts);
    },
    prepare: (sql) => real.prepare(sql),
    _db: real._db,
  });
  return () => (env.PAGOS_DB = real);
}
/* Fecha alineada con el inicio de un tramo, más un desfase en segundos */
const enTramo = (desfase) => new Date((Math.floor(Date.now() / 1000 / P.TRAMO_CHECKOUT_S) * P.TRAMO_CHECKOUT_S + desfase) * 1000);

test("simulador estricto: la misma clave con otros parámetros es 400 idempotency_error (como Stripe); con los mismos, se repite", async () => {
  const k = { idempotencyKey: "clave-prueba" };
  const exp = S.ahora() + 3600;
  const a = await stripeRequest(env, "POST", "/v1/checkout/sessions", { mode: "subscription", expires_at: exp }, k);
  const b = await stripeRequest(env, "POST", "/v1/checkout/sessions", { mode: "subscription", expires_at: exp }, k);
  assert.equal(a.id, b.id);
  await assert.rejects(stripeRequest(env, "POST", "/v1/checkout/sessions", { mode: "subscription", expires_at: exp + 300 }, k), (e) => e.status === 400 && e.type === "idempotency_error" && /^req_/.test(e.requestId));
  await assert.rejects(stripeRequest(env, "POST", "/v1/checkout/sessions", { mode: "subscription", expires_at: S.ahora() + 60 }), (e) => e.status === 400, "expires_at < 30 min");
  await assert.rejects(stripeRequest(env, "POST", "/v1/checkout/sessions", { mode: "subscription", customer: "cus_1", customer_email: "a@example.com" }), (e) => e.status === 400);
});

test("INCIDENTE DEMTS3: sesión creada pero no guardada → se CIERRA en Stripe al instante; el reintento 4 min 37 s después entrega UNA sesión nueva (sin 400 ni 502)", async () => {
  const l = await enlace();
  const volver = fallaGuardadoUnaVez();
  await assert.rejects(crear(l, enTramo(194)));
  volver();
  const huerfana = [...S.sessions.values()][0];
  assert.equal(huerfana.status, "expired", "la sesión no guardada se cierra: nunca queda utilizable");
  assert.ok(row("SELECT detail FROM billing_audit WHERE action = 'error_checkout'").detail.includes(huerfana.id), "el fallo queda registrado con la sesión");
  const r = await crear(l, enTramo(471));
  assert.deepEqual(S.rejected, [], "Stripe no rechaza nada");
  const abiertas = [...S.sessions.values()].filter((x) => x.status === "open");
  assert.equal(abiertas.length, 1, "una sola sesión utilizable");
  assert.equal(r.url, abiertas[0].url);
  assert.equal(row("SELECT checkout_session_id AS s FROM billing_payment_links").s, abiertas[0].id);
});

test("la repetición devuelve una sesión ya cerrada: nunca se entrega; se entrega UNA nueva, también con peticiones simultáneas", async () => {
  const l = await enlace();
  const volver = fallaGuardadoUnaVez();
  await assert.rejects(crear(l, enTramo(20)));
  volver();
  const urls = await Promise.all([1, 2, 3].map(() => crear(l, enTramo(40)).then((x) => x.url)));
  assert.equal(new Set(urls).size, 1, "la misma sesión nueva para todas");
  assert.equal([...S.sessions.values()].filter((x) => x.status === "open").length, 1);
  assert.ok(!urls.includes([...S.sessions.values()][0].url), "la cerrada no se entrega");
});

test("dos peticiones en tramos DISTINTOS de 10 minutos: la segunda reutiliza la sesión guardada; nunca dos sesiones utilizables", async () => {
  const l = await enlace();
  const a = await crear(l, enTramo(590));
  const b = await crear(l, enTramo(610));
  assert.equal(b.url, a.url);
  assert.equal(b.reused, true);
  assert.equal(S.sessions.size, 1);
});

test("reintento en OTRO tramo tras un guardado fallido: sesión nueva guardada; la huérfana nunca se entrega y vence sola", async () => {
  const l = await enlace();
  const volver = fallaGuardadoUnaVez();
  await assert.rejects(crear(l, enTramo(100)));
  volver();
  const huerfana = [...S.sessions.values()][0];
  const r = await crear(l, enTramo(100 + P.TRAMO_CHECKOUT_S));
  assert.deepEqual(S.rejected, []);
  assert.notEqual(r.url, huerfana.url, "la huérfana no se entrega");
  assert.equal(row("SELECT checkout_session_id AS s FROM billing_payment_links").s, [...S.sessions.values()][1].id);
  assert.equal(huerfana.status, "expired", "la huérfana se cerró en Stripe al fallar el guardado");
});

test("parámetros que cambian entre intentos (aparece el cliente en Stripe): otra clave, nunca un 400 de idempotencia", async () => {
  const l = await enlace();
  const volver = fallaGuardadoUnaVez();
  await assert.rejects(crear(l, enTramo(50)));
  volver();
  /* Entretanto Stripe registró un cliente para la membresía (intento rechazado) */
  db()._db.prepare("INSERT INTO billing_customers (membership_id, stripe_customer_id, livemode, created_at) VALUES (?, 'cus_DEMTS3', 0, ?)").run(l.membershipId, new Date().toISOString());
  const r = await crear(l, enTramo(60));
  assert.deepEqual(S.rejected, []);
  const ultima = [...S.sessions.values()].at(-1);
  assert.equal(r.url, ultima.url);
  assert.equal(ultima.params.customer, "cus_DEMTS3");
  assert.equal(ultima.params.customer_email, undefined);
});

test("vencimiento por tramos: en cualquier segundo del tramo, expires_at queda entre 60 y 70 min (Stripe exige 30 min–24 h) y es igual para todo el tramo", () => {
  const base = Math.floor(Date.now() / 1000 / P.TRAMO_CHECKOUT_S) * P.TRAMO_CHECKOUT_S;
  const valores = new Set();
  for (let d = 0; d < P.TRAMO_CHECKOUT_S; d++) {
    const now = new Date((base + d) * 1000);
    const exp = P.vencimientoCheckout(now);
    const resto = exp - (base + d);
    assert.ok(resto > 3600 && resto <= 4200, `desfase ${d}: ${resto}`);
    valores.add(exp);
  }
  assert.equal(valores.size, 1);
});

test("error de permisos de Stripe (403): 503 con referencia; auditoría con HTTP, tipo, Request-Id y mensaje limpio; nada sensible al cliente ni a los registros", async () => {
  const l = await enlace();
  const orig = S.handle;
  S.handle = async (url, init = {}) => {
    if ((init.method || "GET") === "POST" && new URL(url).pathname === "/v1/checkout/sessions") {
      return new Response(JSON.stringify({ error: { type: "invalid_request_error", message: `The provided key '${fakeKey("rk", "test")}' does not have the required permissions. Cliente empresa-demo3@example.com.` } }), { status: 403, headers: { "Content-Type": "application/json", "Request-Id": "req_PERMISOS01" } });
    }
    return orig(url, init);
  };
  const r = await checkout({ request: new Request(SITE + "/pagos/checkout", { method: "POST", headers: { "Content-Type": "application/json", Origin: SITE }, body: JSON.stringify({ token: l.token, aceptaCondiciones: true, condiciones: P.TERMS_VERSION }) }), env });
  const d = await r.json();
  assert.equal(r.status, 503);
  assert.match(d.referencia, /^ERR-/);
  assert.ok(!JSON.stringify(d).includes("permissions") && !JSON.stringify(d).includes("rk_test"), "el cliente no ve el mensaje de Stripe");
  const a = row("SELECT detail, object_id FROM billing_audit WHERE action = 'error_checkout'");
  assert.equal(a.object_id, l.linkId);
  assert.ok(a.detail.startsWith(d.referencia));
  assert.match(a.detail, /HTTP 403 invalid_request_error/);
  assert.match(a.detail, /req_PERMISOS01/);
  assert.match(a.detail, /does not have the required permissions/);
  const todo = a.detail + logs.join(" ");
  assert.ok(!todo.includes("empresa-demo3@example.com") && !/rk_test_/.test(todo), "sin correos ni claves en auditoría ni registros");
  assert.equal(row("SELECT checkout_session_id AS s FROM billing_payment_links").s, null);
});

test("otro error de Stripe (400): 502 con referencia y registro; el reintento posterior con datos correctos funciona", async () => {
  const l = await enlace();
  env.STRIPE_PRICE_ID = "price_NOEXISTE";
  const orig = S.handle;
  S.handle = async (url, init = {}) => {
    if (new URLSearchParams(init.body || "").get("line_items[0][price]") === "price_NOEXISTE") return new Response(JSON.stringify({ error: { type: "invalid_request_error", code: "resource_missing", message: "No such price: 'price_NOEXISTE'" } }), { status: 400, headers: { "Content-Type": "application/json", "Request-Id": "req_PRECIO01" } });
    return orig(url, init);
  };
  const r = await checkout({ request: new Request(SITE + "/pagos/checkout", { method: "POST", headers: { "Content-Type": "application/json", Origin: SITE }, body: JSON.stringify({ token: l.token, aceptaCondiciones: true, condiciones: P.TERMS_VERSION }) }), env });
  const d = await r.json();
  assert.equal(r.status, 502);
  assert.match(d.referencia, /^ERR-/);
  assert.match(row("SELECT detail FROM billing_audit WHERE action = 'error_checkout'").detail, /HTTP 400 invalid_request_error\/resource_missing .*req_PRECIO01/);
  env.STRIPE_PRICE_ID = "price_TEST2499CAD";
  const ok = await crear(l);
  assert.match(ok.url, /^https:\/\/checkout\.stripe\.com\//);
});

test("flujo completo DEMTS3 tras el incidente: rechazo, sesión vencida, guardado fallido, recuperación y pago: un solo registro de todo", async () => {
  const l = await enlace();
  await crear(l, enTramo(30));
  const s1 = [...S.sessions.values()][0];
  const sub1 = S.addSubscription({ status: "incomplete", customer: "cus_DEMTS3", metadata: { membership_id: l.membershipId } });
  const send = async (ev) => { const raw = JSON.stringify(ev); return (await webhook({ request: new Request(SITE + "/pagos/webhook", { method: "POST", headers: { "Stripe-Signature": await signPayload(raw, WHSEC) }, body: raw }), env })).status; };
  await send(event("customer.subscription.created", { id: sub1.id }));
  s1.status = "expired";
  Object.assign(sub1, { status: "incomplete_expired" });
  await send(event("checkout.session.expired", { id: s1.id, object: "checkout.session" }));
  await send(event("customer.subscription.updated", { id: sub1.id }));
  const volver = fallaGuardadoUnaVez();
  await assert.rejects(crear(l, enTramo(4000)));
  volver();
  const r = await crear(l, enTramo(4200));
  assert.deepEqual(S.rejected, []);
  const s2 = [...S.sessions.values()].find((x) => x.url === r.url);
  assert.equal(s2.params.customer, "cus_DEMTS3");
  const sub2 = S.addSubscription({ status: "active", customer: "cus_DEMTS3", metadata: { membership_id: l.membershipId } });
  const inv2 = S.addInvoice({ subscription: sub2.id, tax: 0, total: 2499, amount_paid: 2499, total_tax_amounts: [] });
  const st = await Promise.all([event("checkout.session.completed", { id: s2.id, object: "checkout.session", mode: "subscription", payment_status: "paid", client_reference_id: l.membershipId, customer: "cus_DEMTS3", subscription: sub2.id, metadata: { membership_id: l.membershipId, payment_link_id: l.linkId } }), event("invoice.paid", { id: inv2.id, subscription: sub2.id }), event("customer.subscription.created", { id: sub2.id })].map(send));
  assert.deepEqual(st, [200, 200, 200]);
  assert.equal(n("SELECT COUNT(*) n FROM billing_subscriptions WHERE status = 'active'"), 1);
  assert.equal(n("SELECT COUNT(*) n FROM billing_invoices WHERE status = 'paid'"), 1);
  assert.equal(n("SELECT COUNT(*) n FROM billing_audit WHERE action = 'primer_pago_confirmado'"), 1);
  assert.equal(n("SELECT COUNT(*) n FROM billing_audit WHERE action LIKE 'alerta%'"), 0);
  assert.equal(row("SELECT status FROM billing_payment_links").status, "usado");
});

test("devolución: un reintento con OTRO motivo (tras fallar el registro en D1) repite la misma petición: misma devolución, sin 400 ni doble reembolso", async () => {
  const l = await enlace();
  await crear(l);
  const ses = [...S.sessions.values()][0];
  const sub = S.addSubscription({ status: "active", metadata: { membership_id: l.membershipId } });
  const inv = S.addInvoice({ subscription: sub.id, tax: 0, total: 2499, amount_paid: 2499, total_tax_amounts: [] });
  const send = async (ev) => { const raw = JSON.stringify(ev); return (await webhook({ request: new Request(SITE + "/pagos/webhook", { method: "POST", headers: { "Stripe-Signature": await signPayload(raw, WHSEC) }, body: raw }), env })).status; };
  for (const ev of [event("checkout.session.completed", { id: ses.id, object: "checkout.session", mode: "subscription", payment_status: "paid", client_reference_id: l.membershipId, customer: sub.customer, subscription: sub.id, metadata: { membership_id: l.membershipId, payment_link_id: l.linkId } }), event("invoice.paid", { id: inv.id, subscription: sub.id })]) await send(ev);
  /* El registro de la devolución en D1 falla una vez, después de que Stripe la hizo */
  const real = env.PAGOS_DB;
  let pendiente = 1;
  env.PAGOS_DB = Object.assign(Object.create(real), { prepare: (sql) => { if (/INSERT OR IGNORE INTO billing_refunds/.test(sql) && pendiente-- > 0) throw new Error("D1_ERROR: interrumpido"); return real.prepare(sql); }, batch: (x) => real.batch(x), _db: real._db });
  await assert.rejects(P.devolverPrimerPago(env, env.PAGOS_DB, { membershipId: l.membershipId, actor: "admin@example.com", motivo: "No se pudo aprobar" }));
  env.PAGOS_DB = real;
  const r = await P.devolverPrimerPago(env, db(), { membershipId: l.membershipId, actor: "admin@example.com", motivo: "Otro texto del motivo" });
  assert.deepEqual(S.rejected, []);
  assert.equal(S.refunds.length, 1, "una sola devolución en Stripe");
  assert.equal(r.refundId, S.refunds[0].id);
  assert.equal(n("SELECT COUNT(*) n FROM billing_refunds"), 1);
  assert.equal(S.refunds[0].amount, 2499);
});

test("cancelar → reactivar → cancelar en el MISMO minuto: tres peticiones reales; Stripe termina con la cancelación programada", async () => {
  const l = await enlace();
  await crear(l);
  const ses = [...S.sessions.values()][0];
  const sub = S.addSubscription({ status: "active", metadata: { membership_id: l.membershipId } });
  const inv = S.addInvoice({ subscription: sub.id, tax: 0, total: 2499, amount_paid: 2499, total_tax_amounts: [] });
  const send = async (ev) => { const raw = JSON.stringify(ev); return (await webhook({ request: new Request(SITE + "/pagos/webhook", { method: "POST", headers: { "Stripe-Signature": await signPayload(raw, WHSEC) }, body: raw }), env })).status; };
  for (const ev of [event("checkout.session.completed", { id: ses.id, object: "checkout.session", mode: "subscription", payment_status: "paid", client_reference_id: l.membershipId, customer: sub.customer, subscription: sub.id, metadata: { membership_id: l.membershipId, payment_link_id: l.linkId } }), event("invoice.paid", { id: inv.id, subscription: sub.id })]) await send(ev);
  const now = new Date();
  for (const cancelar of [true, false, true]) await P.cancelarAlFinal(env, db(), { membershipId: l.membershipId, actor: "admin@example.com", cancelar, now });
  assert.equal(S.subscriptions.get(sub.id).cancel_at_period_end, true);
  assert.equal(row("SELECT cancel_at_period_end AS c FROM billing_subscriptions").c, 1);
  assert.equal(S.calls.filter((c) => c.method === "POST" && c.path === `/v1/subscriptions/${sub.id}`).length, 3);
  assert.deepEqual(S.rejected, []);
});

test("conciliación: una factura PAGADA en Stripe cuyo aviso se perdió se registra (primer pago una sola vez); repetirla no duplica nada", async () => {
  const l = await enlace();
  await crear(l);
  const ses = [...S.sessions.values()][0];
  const sub = S.addSubscription({ status: "active", metadata: { membership_id: l.membershipId } });
  const inv = S.addInvoice({ subscription: sub.id, tax: 0, total: 2499, amount_paid: 2499, total_tax_amounts: [] });
  const send = async (ev) => { const raw = JSON.stringify(ev); return (await webhook({ request: new Request(SITE + "/pagos/webhook", { method: "POST", headers: { "Stripe-Signature": await signPayload(raw, WHSEC) }, body: raw }), env })).status; };
  /* Solo llega checkout.session.completed; invoice.paid se perdió */
  await send(event("checkout.session.completed", { id: ses.id, object: "checkout.session", mode: "subscription", payment_status: "paid", client_reference_id: l.membershipId, customer: sub.customer, subscription: sub.id, metadata: { membership_id: l.membershipId, payment_link_id: l.linkId } }));
  assert.equal(n("SELECT COUNT(*) n FROM billing_invoices WHERE status = 'paid'"), 0);
  /* Y una renovación cuyo aviso también se perdió */
  const ren = S.addInvoice({ subscription: sub.id, tax: 0, total: 2499, amount_paid: 2499, total_tax_amounts: [], billing_reason: "subscription_cycle" });
  /* Factura pagada de una suscripción AJENA (sin metadata): se ignora */
  const ajena = S.addSubscription({ status: "active", metadata: {} });
  S.addInvoice({ subscription: ajena.id, amount_paid: 999 });
  const r1 = await P.conciliar(env, db());
  assert.equal(r1.facturas_recuperadas, 2);
  assert.equal(n("SELECT COUNT(*) n FROM billing_invoices WHERE status = 'paid'"), 2);
  assert.equal(n("SELECT COUNT(*) n FROM billing_audit WHERE action = 'primer_pago_confirmado'"), 1);
  assert.ok(row("SELECT stripe_fee FROM billing_invoices WHERE stripe_invoice_id = ?", ren.id).stripe_fee > 0);
  const r2 = await P.conciliar(env, db());
  assert.equal(r2.facturas_recuperadas, 0);
  assert.equal(n("SELECT COUNT(*) n FROM billing_invoices"), 2);
  assert.equal(n("SELECT COUNT(*) n FROM billing_audit WHERE action = 'primer_pago_confirmado'"), 1);
  assert.deepEqual(S.rejected, []);
});

test("sesión huérfana: aunque llegara a completarse (imposible: su URL nunca se entregó y se cierra), el cobro no se oculta: queda registrado y alertado si duplica", async () => {
  const l = await enlace();
  const a = await crear(l);
  const s1 = [...S.sessions.values()][0];
  const send = async (ev) => { const raw = JSON.stringify(ev); return (await webhook({ request: new Request(SITE + "/pagos/webhook", { method: "POST", headers: { "Stripe-Signature": await signPayload(raw, WHSEC) }, body: raw }), env })).status; };
  const pagar = async (ses) => {
    const sub = S.addSubscription({ status: "active", metadata: { membership_id: l.membershipId } });
    const inv = S.addInvoice({ subscription: sub.id, tax: 0, total: 2499, amount_paid: 2499, total_tax_amounts: [] });
    for (const ev of [event("checkout.session.completed", { id: ses.id, object: "checkout.session", mode: "subscription", payment_status: "paid", client_reference_id: l.membershipId, customer: sub.customer, subscription: sub.id, metadata: { membership_id: l.membershipId, payment_link_id: l.linkId } }), event("invoice.paid", { id: inv.id, subscription: sub.id })]) assert.equal(await send(ev), 200);
    return inv;
  };
  await pagar(s1);
  /* Supuesto extremo: una segunda sesión del mismo enlace también se cobra */
  const huerfana = { id: "cs_test_HUERFANA", object: "checkout.session", status: "complete", metadata: { payment_link_id: l.linkId } };
  const inv2 = await pagar(huerfana);
  assert.equal(n("SELECT COUNT(*) n FROM billing_invoices WHERE status = 'paid'"), 2, "ambos cobros registrados");
  assert.equal(n("SELECT COUNT(*) n FROM billing_audit WHERE action = 'alerta_critica_cobro_duplicado' AND object_id = ?", inv2.id), 1, "el segundo, con alerta crítica");
  assert.equal(n("SELECT COUNT(*) n FROM billing_audit WHERE action = 'primer_pago_confirmado'"), 1);
  assert.ok(a.url);
});

test("conciliación: una devolución hecha en Stripe cuyo aviso se perdió se registra (importe y detalle); repetirla no duplica nada", async () => {
  const l = await enlace();
  await crear(l);
  const ses = [...S.sessions.values()][0];
  const sub = S.addSubscription({ status: "active", metadata: { membership_id: l.membershipId } });
  const inv = S.addInvoice({ subscription: sub.id, tax: 0, total: 2499, amount_paid: 2499, total_tax_amounts: [] });
  const send = async (ev) => { const raw = JSON.stringify(ev); return (await webhook({ request: new Request(SITE + "/pagos/webhook", { method: "POST", headers: { "Stripe-Signature": await signPayload(raw, WHSEC) }, body: raw }), env })).status; };
  for (const ev of [event("checkout.session.completed", { id: ses.id, object: "checkout.session", mode: "subscription", payment_status: "paid", client_reference_id: l.membershipId, customer: sub.customer, subscription: sub.id, metadata: { membership_id: l.membershipId, payment_link_id: l.linkId } }), event("invoice.paid", { id: inv.id, subscription: sub.id })]) await send(ev);
  /* Devolución hecha desde el Dashboard de Stripe; charge.refunded no llega */
  S.refunds.push({ id: "re_PERDIDA", object: "refund", amount: 2499, currency: "cad", status: "succeeded", charge: inv.charge, payment_intent: inv.payment_intent, created: S.ahora() });
  const r1 = await P.conciliar(env, db());
  assert.equal(r1.devoluciones_recuperadas, 1);
  assert.equal(row("SELECT amount_refunded FROM billing_invoices").amount_refunded, 2499);
  assert.deepEqual([row("SELECT stripe_refund_id AS id, amount FROM billing_refunds").id, row("SELECT amount FROM billing_refunds").amount], ["re_PERDIDA", 2499]);
  const r2 = await P.conciliar(env, db());
  assert.equal(r2.devoluciones_recuperadas, 0);
  assert.equal(n("SELECT COUNT(*) n FROM billing_refunds"), 1);
  assert.equal(n("SELECT COUNT(*) n FROM billing_invoices"), 1, "nada se borra ni se duplica");
});

test("petición interrumpida (el Worker se cancela entre Stripe y D1): la sesión abierta y no guardada se CIERRA al crear la siguiente; nunca dos utilizables", async () => {
  const l = await enlace();
  /* Lo que dejó la petición de las 21:33: sesión abierta en Stripe, enlace sin ella, nada en la auditoría */
  const exp = S.ahora() + 3600;
  S.sessions.set("cs_test_INTERRUMPIDA", { id: "cs_test_INTERRUMPIDA", object: "checkout.session", status: "open", created: S.ahora(), expires_at: exp, url: "https://checkout.stripe.com/c/pay/interrumpida", metadata: { payment_link_id: l.linkId } });
  const r = await crear(l, enTramo(5 * P.TRAMO_CHECKOUT_S));
  assert.notEqual(r.url, "https://checkout.stripe.com/c/pay/interrumpida");
  assert.equal(S.sessions.get("cs_test_INTERRUMPIDA").status, "expired", "la huérfana queda cerrada");
  assert.equal([...S.sessions.values()].filter((x) => x.status === "open").length, 1);
  assert.equal(n("SELECT COUNT(*) n FROM billing_audit WHERE action = 'sesion_sobrante_cerrada' AND object_id = 'cs_test_INTERRUMPIDA'"), 1);
  /* Una sesión abierta de OTRO enlace nunca se toca */
  const otro = await enlace("SOL-20261128-OTRA01");
  S.sessions.set("cs_test_AJENA", { id: "cs_test_AJENA", object: "checkout.session", status: "open", created: S.ahora(), expires_at: exp, url: "https://x/ajena", metadata: { payment_link_id: "PAY-OTRO" } });
  await crear(otro);
  assert.equal(S.sessions.get("cs_test_AJENA").status, "open");
});

test("/pagos/checkout encarga el trabajo a waitUntil: continúa aunque el navegador se desconecte", async () => {
  const l = await enlace();
  const encargadas = [];
  const r = await checkout({ request: new Request(SITE + "/pagos/checkout", { method: "POST", headers: { "Content-Type": "application/json", Origin: SITE }, body: JSON.stringify({ token: l.token, aceptaCondiciones: true, condiciones: P.TERMS_VERSION }) }), env, waitUntil: (p) => encargadas.push(p) });
  assert.equal(r.status, 200);
  assert.equal(encargadas.length, 1);
  await Promise.all(encargadas);
  assert.ok(row("SELECT checkout_session_id AS s FROM billing_payment_links").s);
});
