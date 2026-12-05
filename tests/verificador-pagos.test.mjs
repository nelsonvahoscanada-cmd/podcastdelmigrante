/*
  Verificador automático del circuito financiero (scripts/pagos-test):
  con datos coherentes da TODO OK; detecta cada tipo de inconsistencia.
  Usa la base D1 simulada y el Stripe simulado (sin red).
*/
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { fakeD1 } from "./helpers/fake-cloudflare.mjs";
import { fakeStripe, installStripeFetch, event } from "./helpers/fake-stripe.mjs";
import * as P from "../functions/_lib/pagos.js";
import { stripeRequest, signPayload } from "../functions/_lib/stripe.js";
import { onRequestPost as webhook } from "../functions/pagos/webhook.js";
import { verificar, aMarkdown } from "../scripts/pagos-test/verificador.mjs";

const fakeKey = (k, m) => [k, m, "PRUEBAfalsa" + "0".repeat(16)].join("_");
const WHSEC = ["whsec", "pruebaDeFirmaLocal123456"].join("_");
const SITE = "https://claude-pagos-panel.podcastdelmigrante.pages.dev";
let S, restore, env;
const db = () => env.PAGOS_DB;
const d1 = async (sql, p = []) => db()._db.prepare(sql).all(...p);
const stripe = (m, path, params) => stripeRequest(env, m, path, params);
const run = () => verificar({ d1, stripe });
const send = async (ev) => { const raw = JSON.stringify(ev); return (await webhook({ request: new Request(SITE + "/pagos/webhook", { method: "POST", headers: { "Stripe-Signature": await signPayload(raw, WHSEC) }, body: raw }), env })).status; };

async function empresaPagada(sufijo) {
  const id = "SOL-20261128-DEMTS" + sufijo, now = new Date().toISOString();
  db()._db.prepare(`INSERT INTO business_applications (id, idempotency_key, created_at, updated_at, status, name, category, city, province, representative, summary, email, image_kind, image_key, image_type, image_bytes, consent_version, consent_at, notes) VALUES (?, ?, ?, ?, 'aprobada', 'Demo', 'c', 'c', 'p', 'r', 's', 'e@example.com', 'logo', 'k', 't', 1, 'v', ?, 'Plan solicitado: Plan Premium')`).run(id, "i" + id, now, now, now);
  const l = await P.crearEnlacePago(db(), { applicationId: id, actor: "a" });
  db()._db.prepare("UPDATE business_memberships SET id = ? WHERE id = ?").run("MEM-20261128-DEMTS" + sufijo, l.membershipId);
  db()._db.prepare("UPDATE billing_payment_links SET membership_id = ? WHERE membership_id = ?").run("MEM-20261128-DEMTS" + sufijo, l.membershipId);
  l.membershipId = "MEM-20261128-DEMTS" + sufijo;
  await P.crearCheckout(env, db(), { token: l.token, termsVersion: P.TERMS_VERSION, siteOrigin: SITE });
  const ses = [...S.sessions.values()].at(-1);
  const sub = S.addSubscription({ metadata: { membership_id: l.membershipId } });
  const inv = S.addInvoice({ subscription: sub.id, customer: sub.customer, tax: 0, total: 2499, amount_paid: 2499, total_tax_amounts: [] });
  ses.status = "complete";
  for (const ev of [event("checkout.session.completed", { id: ses.id, object: "checkout.session", mode: "subscription", payment_status: "paid", client_reference_id: l.membershipId, customer: sub.customer, subscription: sub.id, metadata: { membership_id: l.membershipId, payment_link_id: l.linkId } }), event("invoice.paid", { id: inv.id, subscription: sub.id })]) assert.equal(await send(ev), 200);
  return { l, ses, sub, inv };
}

beforeEach(() => {
  S = fakeStripe();
  restore = installStripeFetch(S);
  env = { PAGOS_DB: fakeD1(), STRIPE_SECRET_KEY: fakeKey("rk", "test"), STRIPE_WEBHOOK_SECRET: WHSEC, STRIPE_PRICE_ID: "price_TEST2499CAD", STRIPE_API_BASE: "https://stripe.test", PAGOS_ABIERTOS: "1", PAGOS_MODO: "test" };
});
afterEach(() => restore());

test("datos coherentes: TODO OK, con la conciliación (ingresos, comisiones, neto) y sin diferencias", async () => {
  await empresaPagada("T1");
  await empresaPagada("T2");
  const r = await run();
  assert.equal(r.resultado, "TODO OK", aMarkdown(r));
  const c = r.hallazgos.find((h) => h.area === "conciliacion").detalle;
  assert.match(c, /2 factura\(s\) pagada\(s\) · ingresos 49\.98 CAD .* comisiones 2\.04 CAD .* neto antes de devoluciones 47\.94 CAD · neto después de devoluciones 47\.94 CAD · diferencia con Stripe 0\.00 CAD/);
});

test("detecta: comisión distinta de Stripe, factura pagada sin registro, sesión completada sin pago registrado, evento atascado", async () => {
  const a = await empresaPagada("T1");
  db()._db.prepare("UPDATE billing_invoices SET stripe_fee = 999").run();
  /* Cobro en Stripe que D1 no conoce (suscripción conocida, factura nueva) */
  S.addInvoice({ subscription: a.sub.id, tax: 0, total: 2499, amount_paid: 2499, billing_reason: "subscription_cycle" });
  /* Sesión completada para un enlace cuya membresía no tiene pago */
  addLinkSinPago();
  db()._db.prepare("INSERT INTO billing_events (stripe_event_id, type, livemode, stripe_created, received_at, processed_at, result) VALUES ('evt_X', 'invoice.paid', 0, 1, '2000-01-01T00:00:00Z', '2000-01-01T00:00:00Z', 'error')").run();
  const r = await run();
  assert.equal(r.resultado, "CRITICO");
  const crit = r.hallazgos.filter((h) => h.nivel === "CRITICO").map((h) => h.area + ": " + h.detalle).join("\n");
  assert.match(crit, /comisiones: .*comisión D1 999 ≠ Stripe/);
  assert.match(crit, /facturas: Factura pagada .* SIN registro interno/);
  assert.match(crit, /checkout: .*COMPLETADA en Stripe sin factura pagada/);
  assert.match(crit, /webhooks: 1 evento\(s\) sin aplicar/);
  assert.match(crit, /conciliacion/);
});
function addLinkSinPago() {
  const now = new Date().toISOString();
  db()._db.prepare("INSERT INTO business_memberships (id, plan, status, business_name, created_at, updated_at) VALUES ('MEM-20261128-DEMTSX', 'PREMIUM_PAID', 'en_revision', 'X', ?, ?)").run(now, now);
  db()._db.prepare("INSERT INTO billing_payment_links (id, membership_id, business_name, token_sha256, created_at, created_by, expires_at) VALUES ('PAY-20261128-DEMTSX', 'MEM-20261128-DEMTSX', 'X', 'h', ?, 'a', '2099-01-01T00:00:00Z')").run(now);
  S.sessions.set("cs_test_COMPLETA", { id: "cs_test_COMPLETA", object: "checkout.session", status: "complete", created: S.ahora(), metadata: { payment_link_id: "PAY-20261128-DEMTSX" } });
}

test("detecta: suscripción contratada en Stripe sin registro interno ni alerta; estado distinto; sesión huérfana abierta (aviso)", async () => {
  const a = await empresaPagada("T1");
  S.addSubscription({ metadata: { membership_id: a.l.membershipId } });
  S.subscriptions.get(a.sub.id).cancel_at_period_end = true;
  S.sessions.set("cs_test_HUERFANA", { id: "cs_test_HUERFANA", object: "checkout.session", status: "open", created: S.ahora(), expires_at: S.ahora() + 3600, metadata: { payment_link_id: a.l.linkId } });
  const r = await run();
  const txt = r.hallazgos.map((h) => `${h.nivel} ${h.area}: ${h.detalle}`).join("\n");
  assert.match(txt, /CRITICO suscripciones: .* en Stripe SIN registro interno ni alerta/);
  assert.match(txt, /CRITICO suscripciones: .*cancelación al final distinta/);
  assert.match(txt, /AVISO checkout: .*cs_test_HUERFANA abierta en Stripe que el enlace no tiene guardada/);
});

test("detecta: cobros sobre perfiles protegidos y Stripe en modo real (se detiene)", async () => {
  const now = new Date().toISOString();
  db()._db.prepare("INSERT INTO business_memberships (id, plan, status, business_name, business_id, created_at, updated_at) VALUES ('MEM-P', 'PREMIUM_PAID', 'activa', 'X', 'BIZ-001', ?, ?)").run(now, now);
  db()._db.exec("DROP TRIGGER trg_billing_customer_guard");
  db()._db.prepare("INSERT INTO billing_customers (membership_id, stripe_customer_id, livemode, created_at) VALUES ('MEM-P', 'cus_P', 0, ?)").run(now);
  let r = await run();
  assert.ok(r.hallazgos.some((h) => h.nivel === "CRITICO" && h.area === "proteccion" && /1 registro/.test(h.detalle)));
  assert.ok(r.hallazgos.some((h) => h.nivel === "CRITICO" && h.area === "estructura"), "un trigger menos se detecta");
  restore();
  S = fakeStripe({ livemode: true });
  restore = installStripeFetch(S);
  r = await run();
  assert.equal(r.resultado, "CRITICO");
  assert.equal(r.hallazgos.length, 1);
  assert.match(r.hallazgos[0].detalle, /MODO REAL/);
});

test("el comando solo admite SQL de lectura", async () => {
  const { sqlSoloLectura } = await import("../scripts/pagos-test/verificar-sql.mjs");
  assert.equal(sqlSoloLectura("SELECT 1"), true);
  assert.equal(sqlSoloLectura("WITH a AS (SELECT 1) SELECT * FROM a"), true);
  for (const q of ["DELETE FROM billing_audit", "UPDATE x SET y = 1", "SELECT 1; DROP TABLE x", "INSERT INTO x VALUES (1)", "PRAGMA table_info(x)"]) assert.equal(sqlSoloLectura(q), false, q);
});
