/*
  Conversión individual de un fundador protegido a Premium de pago (panel).
  Worker completo, SQLite real con todas las migraciones y Stripe simulado
  (https://stripe.test; sin red ni dinero real).
  node --test admin-worker/test/fundadores.test.js
*/
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import worker from "../src/index.js";
import * as P from "../../functions/_lib/pagos.js";
import { fakeD1 } from "../../tests/helpers/fake-cloudflare.mjs";
import { fakeStripe, installStripeFetch, event } from "../../tests/helpers/fake-stripe.mjs";

const ORIGIN = "https://admin-pruebas.podcastdelmigrante.com";
const SITE = "https://claude-pagos.podcastdelmigrante.pages.dev";
const KEY = ["rk", "test", "PRUEBAfalsa" + "0".repeat(16)].join("_");
const ADMIN = "local-dev@localhost";
let S, restore, env;

function baseEnv(over = {}, dbOpts = {}) {
  const db = fakeD1(dbOpts);
  return Object.assign({
    PAGOS_DB: db,
    DIRECTORIO_DB: db,
    ALLOW_LOCAL_DEV: "1",
    BILLING_ADMIN_EMAILS: ADMIN,
    PAGOS_MODO: "test",
    PAGOS_SITE_ORIGIN: SITE,
    STRIPE_SECRET_KEY: KEY,
    STRIPE_PRICE_ID: "price_TEST2499CAD",
    STRIPE_API_BASE: "https://stripe.test",
    ASSETS: { fetch: async () => new Response("asset") },
  }, over);
}
const db = () => env.PAGOS_DB;
const run = (sql, ...a) => db()._db.prepare(sql).run(...a);
const rows = (sql, ...a) => db()._db.prepare(sql).all(...a);
const row = (sql, ...a) => db()._db.prepare(sql).get(...a);
const req = (path, init = {}) => new Request(ORIGIN + path, Object.assign({}, init, { headers: Object.assign({ "CF-Connecting-IP": "127.0.0.1" }, init.headers || {}) }));
const post = (path, body) => req(path, { method: "POST", headers: { "Content-Type": "application/json", Origin: ORIGIN }, body: JSON.stringify(body) });
const call = async (r, e = env) => {
  const res = await worker.fetch(r, e);
  const text = await res.text();
  let body = {};
  try { body = JSON.parse(text); } catch { body = text; }
  return { res, body };
};
const get = (path) => call(req(path));

const DATOS = { confirm: true, businessName: "Tomás Velázquez", email: "Empresario@Example.com", consentimiento: "correo del empresario 12-12-2026", autorizacion: "Autorización Dirección n.º 11" };
const convertir = (biz = "BIZ-001", over = {}, e = env) => call(post(`/api/facturacion/fundadores/${biz}/convertir`, { ...DATOS, confirmText: biz, ...over }), e);
const anular = (biz = "BIZ-001", over = {}) => call(post(`/api/facturacion/fundadores/${biz}/anular`, { confirm: true, confirmText: biz, motivo: "El empresario no pagó", ...over }));
const protegidos = () => rows("SELECT business_id, reason, added_at, added_by FROM billing_protected ORDER BY business_id");
const ORIGINALES = [
  { business_id: "BIZ-001", reason: "fundador", added_at: "2026-11-27T00:00:00Z", added_by: "migracion-0006" },
  { business_id: "BIZ-002", reason: "fundador", added_at: "2026-11-27T00:00:00Z", added_by: "migracion-0006" },
  { business_id: "BIZ-003", reason: "cortesia", added_at: "2026-11-27T00:00:00Z", added_by: "migracion-0006" },
  { business_id: "BIZ-004", reason: "cortesia", added_at: "2026-11-27T00:00:00Z", added_by: "migracion-0006" },
  { business_id: "BIZ-005", reason: "institucional", added_at: "2026-11-27T00:00:00Z", added_by: "migracion-0006" },
];
const plano = (x) => JSON.parse(JSON.stringify(x));

/* Pago completo con Stripe simulado: Checkout → webhooks */
async function pagar(out) {
  const token = out.url.split("#t=")[1];
  await P.crearCheckout(env, db(), { token, termsVersion: P.TERMS_VERSION, siteOrigin: SITE });
  const session = [...S.sessions.values()].at(-1);
  const sub = S.addSubscription({ metadata: { membership_id: out.membershipId } });
  const inv = S.addInvoice({ subscription: sub.id, customer: sub.customer, tax: 0, total: 2499, amount_paid: 2499, customer_address: { state: "AB", country: "CA" } });
  await P.procesarEvento(env, db(), event("checkout.session.completed", { id: session.id, object: "checkout.session", mode: "subscription", payment_status: "paid", client_reference_id: out.membershipId, customer: sub.customer, subscription: sub.id, metadata: { membership_id: out.membershipId, payment_link_id: out.linkId } }));
  await P.procesarEvento(env, db(), event("invoice.paid", { id: inv.id, object: "invoice", subscription: sub.id }));
  return { sub, inv, session };
}

beforeEach(() => {
  S = fakeStripe();
  restore = installStripeFetch(S);
  env = baseEnv();
});
afterEach(() => restore());

test("permisos: sin BILLING_ADMIN_EMAILS → 403 y nada cambia; ruta con BIZ-id mal formado o acción desconocida → 405 (como el resto de rutas)", async () => {
  const lectura = baseEnv({ BILLING_ADMIN_EMAILS: "" });
  assert.equal((await convertir("BIZ-001", {}, lectura)).res.status, 403);
  assert.deepEqual(plano(lectura.PAGOS_DB._db.prepare("SELECT business_id FROM billing_protected ORDER BY business_id").all()).map((p) => p.business_id), ["BIZ-001", "BIZ-002", "BIZ-003", "BIZ-004", "BIZ-005"]);
  assert.equal((await call(post("/api/facturacion/fundadores/BIZ-1/convertir", { ...DATOS, confirmText: "BIZ-1" }))).res.status, 405);
  assert.equal((await call(post("/api/facturacion/fundadores/BIZ-001/borrar", { confirm: true }))).res.status, 405);
  assert.equal((await call(req("/api/facturacion/fundadores/BIZ-001/convertir", { method: "POST", headers: { Origin: "https://evil.example", "Content-Type": "application/json" }, body: JSON.stringify({ ...DATOS, confirmText: "BIZ-001" }) }))).res.status, 403);
});

test("rechazos: cortesías e institucional siguen protegidos; confirmación, correo y referencias obligatorios", async () => {
  for (const biz of ["BIZ-003", "BIZ-004", "BIZ-005"]) {
    const r = await convertir(biz);
    assert.equal(r.res.status, 409, biz);
    assert.match(r.body.error, /Solo un perfil fundador/);
  }
  assert.equal((await convertir("BIZ-099")).res.status, 409, "BIZ-id sin protección");
  assert.equal((await convertir("BIZ-001", { confirmText: "BIZ-002" })).res.status, 400);
  assert.equal((await convertir("BIZ-001", { confirm: false })).res.status, 400);
  assert.match((await convertir("BIZ-001", { email: "no-es-correo" })).body.error, /Correo/);
  assert.match((await convertir("BIZ-001", { consentimiento: "" })).body.error, /consentimiento/);
  assert.match((await convertir("BIZ-001", { autorizacion: " " })).body.error, /autorización/);
  assert.match((await convertir("BIZ-001", { businessName: "" })).body.error, /nombre del negocio/);
  assert.deepEqual(plano(protegidos()), ORIGINALES, "ningún perfil protegido cambia");
  assert.equal(row("SELECT COUNT(*) AS n FROM business_memberships").n, 0);
  assert.equal(row("SELECT COUNT(*) AS n FROM billing_payment_links").n, 0);
});

test("conversión: mientras espera el pago, la protección de fundador sigue intacta; membresía sin BIZ-id, enlace de 7 días e historial", async () => {
  const r = await convertir("BIZ-001");
  assert.equal(r.res.status, 200, JSON.stringify(r.body));
  assert.match(r.body.url, new RegExp(`^${SITE}/pago#t=[A-Za-z0-9_-]{32}$`));
  const m = row("SELECT * FROM business_memberships WHERE id = ?", r.body.membershipId);
  assert.equal(m.plan, "PREMIUM_PAID");
  assert.equal(m.status, "en_revision");
  assert.equal(m.business_id, null, "se vincula al BIZ-id solo con el primer pago");
  assert.equal(m.application_id, null, "sin solicitud nueva");
  assert.deepEqual(plano(protegidos()), ORIGINALES, "los cinco perfiles siguen protegidos: el fundador conserva todo mientras espera");
  const l = row("SELECT * FROM billing_payment_links WHERE id = ?", r.body.linkId);
  assert.equal(l.status, "pendiente");
  assert.equal(l.email, "empresario@example.com");
  assert.equal(l.business_name, "Tomás Velázquez");
  assert.notEqual(l.token_sha256, r.body.url.split("#t=")[1], "el token no se guarda en claro");
  assert.equal(Math.round((new Date(l.expires_at) - new Date(l.created_at)) / 86400000), 7);
  const ini = row("SELECT * FROM billing_audit WHERE action = 'fundador_conversion_iniciada'");
  assert.equal(ini.actor, ADMIN);
  assert.equal(ini.object_id, "BIZ-001");
  assert.deepEqual(JSON.parse(ini.detail), { motivo: "fundador", desde: "2026-11-27T00:00:00Z", por: "migracion-0006", correo: "empresario@example.com", consentimiento: DATOS.consentimiento, autorizacion: DATOS.autorizacion });
  assert.match(row("SELECT detail FROM membership_events WHERE membership_id = ?", m.id).detail, /Conversión del fundador BIZ-001.*protección de fundador siguen igual hasta el primer pago/);
  assert.equal((await P.enlacePorToken(db(), r.body.url.split("#t=")[1])).estado, "valido");
  const cls = (await get("/api/facturacion/resumen")).body.clasificacion;
  assert.deepEqual(cls.fundadores.map((f) => f.business_id), ["BIZ-001", "BIZ-002"], "sigue entre los fundadores");
  assert.equal(cls.conversiones.length, 1);
  assert.equal(cls.conversiones[0].business_id, "BIZ-001");
  assert.equal(cls.conversiones[0].confirmada, null);
  assert.equal(cls.conversiones[0].enlace, "pendiente");
  assert.equal(cls.pago, 0, "sin pago no cuenta como Premium de pago");
});

test("página de pago: a un fundador con miniweb publicada no se le promete elaborarla en 10 días; a un cliente nuevo sí", async () => {
  const { onRequestPost } = await import("../../functions/pagos/enlace.js");
  const envSitio = { ...env, PAGOS_ABIERTOS: "1", STRIPE_WEBHOOK_SECRET: "whsec_prueba_simulada" };
  const pedir = async (token) => (await onRequestPost({ request: new Request(SITE + "/pagos/enlace", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }) }), env: envSitio })).json();
  const r = (await convertir("BIZ-001")).body;
  const d = await pedir(r.url.split("#t=")[1]);
  assert.equal(d.ok, true, JSON.stringify(d));
  assert.match(d.condiciones.entrega, /Tu miniweb ya está publicada: sigue activa, con la misma dirección y contenidos, y no hay que elaborarla de nuevo/);
  assert.doesNotMatch(d.condiciones.entrega, /10 días hábiles/);
  assert.equal(d.condiciones.version, P.TERMS_VERSION, "mismas condiciones aprobadas; solo cambia la entrega");
  assert.deepEqual({ ...d.condiciones, entrega: "" }, { ...P.condiciones(await P.settings(db())), entrega: "" });
  /* Cliente nuevo (solicitud): texto de entrega habitual */
  const now = new Date().toISOString();
  run(`INSERT INTO business_applications (id, idempotency_key, created_at, updated_at, status, name, category, city, province, representative, summary, email, image_kind, image_key, image_type, image_bytes, consent_version, consent_at, notes)
       VALUES ('SOL-20261211-NUEVO1', 'idem-n1', ?, ?, 'aprobada', 'Nuevo', 'vivienda', 'Calgary', 'Alberta', 'Ana', 'Reseña', 'n@example.com', 'logo', 'k', 'image/png', 10, 'v', ?, 'Plan solicitado: Plan Premium ($…).')`, now, now, now);
  const e = (await call(post("/api/facturacion/enlaces", { applicationId: "SOL-20261211-NUEVO1", confirm: true }))).body;
  assert.match((await pedir(e.url.split("#t=")[1])).condiciones.entrega, /10 días hábiles/);
});

test("duplicados: segunda conversión, otra solicitud con el mismo BIZ-id y dos conversiones simultáneas → una sola membresía y un solo enlace", async () => {
  env = baseEnv({}, { latencia: () => Math.random() * 4 });
  const [a, b] = await Promise.all([convertir("BIZ-002", { businessName: "Carlos D. Castillo" }), convertir("BIZ-002", { businessName: "Carlos D. Castillo" })]);
  assert.deepEqual([a.res.status, b.res.status].sort(), [200, 409]);
  assert.equal(row("SELECT COUNT(*) AS n FROM business_memberships").n, 1);
  assert.equal(row("SELECT COUNT(*) AS n FROM billing_payment_links").n, 1);
  assert.equal(row("SELECT COUNT(*) AS n FROM billing_audit WHERE action = 'fundador_conversion_iniciada'").n, 1);
  const c = await convertir("BIZ-002", { businessName: "Carlos D. Castillo" });
  assert.equal(c.res.status, 409);
  assert.match(c.body.error, /ya tiene una membresía o una conversión vigente/);
  const now = new Date().toISOString();
  run(`INSERT INTO business_applications (id, idempotency_key, created_at, updated_at, status, name, category, city, province, representative, summary, email, image_kind, image_key, image_type, image_bytes, consent_version, consent_at, notes, business_id)
       VALUES ('SOL-20261211-DUPL01', 'idem-dupl', ?, ?, 'aprobada', 'Carlos', 'seguros-finanzas', 'Calgary', 'Alberta', 'Carlos', 'Reseña', 'c@example.com', 'logo', 'k', 'image/png', 10, 'v', ?, 'Plan solicitado: Plan Premium ($…).', 'BIZ-002')`, now, now, now);
  assert.equal((await call(post("/api/facturacion/enlaces", { applicationId: "SOL-20261211-DUPL01", confirm: true }))).res.status, 409);
  assert.equal(row("SELECT COUNT(*) AS n FROM business_memberships").n, 1);
  assert.equal(row("SELECT COUNT(*) AS n FROM billing_payment_links").n, 1);
  assert.deepEqual(plano(protegidos()), ORIGINALES);
});

test("primer pago: vincula el BIZ-id, retira SOLO su protección, activa la membresía y la fidelización empieza en 1/12; ya no se puede anular", async () => {
  const r = (await convertir("BIZ-001")).body;
  await pagar(r);
  const m = row("SELECT status, business_id FROM business_memberships WHERE id = ?", r.membershipId);
  assert.deepEqual(plano(m), { status: "activa", business_id: "BIZ-001" });
  assert.deepEqual(plano(protegidos()), ORIGINALES.filter((p) => p.business_id !== "BIZ-001"), "los otros cuatro intactos");
  assert.equal(row("SELECT COUNT(*) AS n FROM billing_audit WHERE membership_id = ? AND action = 'fundador_conversion_confirmada'", r.membershipId).n, 1);
  assert.equal(row("SELECT status FROM billing_payment_links WHERE id = ?", r.linkId).status, "usado");
  assert.match(row("SELECT detail FROM membership_events WHERE membership_id = ? AND action = 'pago_confirmado'", r.membershipId).detail, /Conversión del fundador BIZ-001 confirmada: la miniweb publicada sigue igual/);
  const inv = [...S.invoices.values()].at(-1);
  await P.procesarEvento(env, db(), event("invoice.paid", { id: inv.id, object: "invoice", subscription: inv.subscription }));
  assert.equal(row("SELECT COUNT(*) AS n FROM billing_audit WHERE membership_id = ? AND action = 'fundador_conversion_confirmada'", r.membershipId).n, 1, "webhook repetido: una sola confirmación");
  const res = (await get("/api/facturacion/resumen")).body;
  assert.equal(res.clasificacion.pago, 1);
  assert.deepEqual(res.clasificacion.fundadores.map((f) => f.business_id), ["BIZ-002"]);
  assert.ok(res.clasificacion.conversiones[0].confirmada, "historial: convertido desde fundador");
  assert.equal(res.mrr.centavos, 2499);
  const fila = (await get("/api/facturacion/suscripciones")).body.suscripciones.find((s) => s.membership_id === r.membershipId);
  assert.equal(fila.business_id, "BIZ-001");
  assert.equal(fila.financiero, "al_dia");
  assert.equal(fila.mensualidades, 1, "fidelización desde el primer pago elegible");
  const an = await anular("BIZ-001");
  assert.equal(an.res.status, 409);
  assert.match(an.body.error, /no se anula/);
  assert.equal((await call(post(`/api/facturacion/membresias/${r.membershipId}/cancelar`, { confirm: true }))).res.status, 200);
  assert.equal(S.subscriptions.get([...S.subscriptions.keys()].at(-1)).cancel_at_period_end, true);
});

test("registros históricos: devolución a un fundador convertido y protección restablecida después → cobro, comisión y devolución siguen en los informes", async () => {
  const r = (await convertir("BIZ-001")).body;
  await pagar(r);
  const dev = await call(post(`/api/facturacion/membresias/${r.membershipId}/devolver`, { confirm: true, confirmText: r.membershipId, motivo: "No podemos prestar el servicio" }));
  assert.equal(dev.res.status, 200, JSON.stringify(dev.body));
  assert.equal(S.refunds.length, 1);
  assert.equal(S.refunds[0].amount, 2499);
  assert.equal((await anular("BIZ-001")).res.status, 409, "con pagos no se anula");
  assert.equal(row("SELECT status FROM business_memberships WHERE id = ?", r.membershipId).status, "activa", "la miniweb no se suspende automáticamente");
  const antes = (await get("/api/facturacion/resumen")).body;
  /* La Dirección decide más adelante volver a protegerlo como fundador */
  run("INSERT INTO billing_protected (business_id, reason, added_at, added_by) VALUES ('BIZ-001', 'fundador', '2027-01-15T00:00:00Z', 'direccion')");
  const despues = (await get("/api/facturacion/resumen")).body;
  for (const k of ["ingresos", "cobrado", "comisiones", "neto", "neto_antes_devoluciones", "devoluciones_sin_impuestos", "facturas_pagadas"]) assert.deepEqual(despues[k], antes[k], k);
  assert.deepEqual(despues.devoluciones, antes.devoluciones);
  assert.equal(despues.ingresos, 2499);
  assert.equal(despues.devoluciones.total, 2499);
  assert.equal((await get("/api/facturacion/facturas")).body.facturas.length, 1, "la factura sigue listada");
  assert.ok((await get("/api/facturacion/suscripciones")).body.suscripciones.some((s) => s.membership_id === r.membershipId));
  assert.match(await (await worker.fetch(req("/api/facturacion/exportar?tipo=facturas"), env)).text(), /BIZ-001/);
});

test("anulación sin pago: vence la sesión abierta, revoca el enlace y retira la membresía; la protección nunca se tocó", async () => {
  const r = (await convertir("BIZ-001")).body;
  const token = r.url.split("#t=")[1];
  await P.crearCheckout(env, db(), { token, termsVersion: P.TERMS_VERSION, siteOrigin: SITE });
  const session = [...S.sessions.values()].at(-1);
  assert.equal(session.status, "open");
  assert.equal((await anular("BIZ-001", { motivo: "no" })).res.status, 400, "motivo obligatorio");
  assert.equal((await anular("BIZ-001", { confirmText: "BIZ-002" })).res.status, 400);
  const a = await anular("BIZ-001");
  assert.equal(a.res.status, 200, JSON.stringify(a.body));
  assert.equal(session.status, "expired", "la sesión de pago abierta se vence en Stripe");
  assert.deepEqual(plano(protegidos()), ORIGINALES);
  assert.equal(row("SELECT status FROM billing_payment_links WHERE id = ?", r.linkId).status, "revocado");
  assert.equal(row("SELECT status FROM business_memberships WHERE id = ?", r.membershipId).status, "retirada", "queda en el historial");
  assert.equal(row("SELECT COUNT(*) AS n FROM billing_audit WHERE action = 'fundador_conversion_anulada'").n, 1);
  assert.equal((await P.enlacePorToken(db(), token)).estado, "revocado");
  const cls = (await get("/api/facturacion/resumen")).body.clasificacion;
  assert.deepEqual(cls.fundadores.map((f) => f.business_id), ["BIZ-001", "BIZ-002"]);
  assert.equal(cls.conversiones.length, 0);
  const otra = await convertir("BIZ-001");
  assert.equal(otra.res.status, 200, "puede volver a convertirse más adelante");
  assert.notEqual(otra.body.membershipId, r.membershipId);
  assert.equal((await anular("BIZ-001")).res.status, 200);
  assert.equal((await anular("BIZ-001")).res.status, 409, "nada que anular");
  assert.deepEqual(plano(protegidos()), ORIGINALES);
});

test("pago tardío tras la anulación: Stripe lo cobró → queda registrado y conciliable, en alerta crítica para devolverlo; la conversión no se reactiva", async () => {
  const r = (await convertir("BIZ-001")).body;
  await P.crearCheckout(env, db(), { token: r.url.split("#t=")[1], termsVersion: P.TERMS_VERSION, siteOrigin: SITE });
  const session = [...S.sessions.values()].at(-1);
  /* Anulación con la sesión ya vencida (el cobro llegó por otra vía en el último instante) */
  session.status = "expired";
  assert.equal((await anular("BIZ-001")).res.status, 200);
  const sub = S.addSubscription({ metadata: { membership_id: r.membershipId } });
  const inv = S.addInvoice({ subscription: sub.id, customer: sub.customer, tax: 0, total: 2499, amount_paid: 2499, customer_address: { state: "AB", country: "CA" } });
  await P.procesarEvento(env, db(), event("checkout.session.completed", { id: session.id, object: "checkout.session", mode: "subscription", payment_status: "paid", client_reference_id: r.membershipId, customer: sub.customer, subscription: sub.id, metadata: { membership_id: r.membershipId, payment_link_id: r.linkId } }));
  await P.procesarEvento(env, db(), event("invoice.paid", { id: inv.id, object: "invoice", subscription: sub.id }));
  assert.equal(row("SELECT COUNT(*) AS n FROM billing_subscriptions WHERE membership_id = ?", r.membershipId).n, 1, "suscripción registrada");
  assert.equal(row("SELECT status FROM billing_invoices WHERE stripe_invoice_id = ?", inv.id).status, "paid", "factura registrada");
  assert.equal(row("SELECT COUNT(*) AS n FROM billing_customers WHERE membership_id = ?", r.membershipId).n, 1, "cliente de Stripe registrado desde el checkout");
  assert.equal(row("SELECT COUNT(*) AS n FROM billing_audit WHERE action = 'checkout_completado' AND membership_id = ?", r.membershipId).n, 1, "el checkout queda en la auditoría, no se rechaza");
  assert.equal(row("SELECT COUNT(*) AS n FROM billing_audit WHERE action = 'alerta_critica_pago_tras_anulacion'").n, 1);
  assert.equal(row("SELECT COUNT(*) AS n FROM billing_audit WHERE action = 'fundador_conversion_confirmada'").n, 0, "no se reactiva");
  assert.deepEqual(plano(protegidos()), ORIGINALES, "el fundador sigue protegido");
  assert.equal(row("SELECT business_id FROM business_memberships WHERE id = ?", r.membershipId).business_id, null);
  const res = (await get("/api/facturacion/resumen")).body;
  assert.equal(res.ingresos, 2499, "el cobro aparece en los informes");
  assert.ok(res.alertas_criticas >= 1 || JSON.stringify(res).includes("critic"), "alerta visible en el panel");
  /* Conciliación: Stripe y la base coinciden; la devolución se hace desde el panel */
  const conc = await call(post("/api/facturacion/conciliar", { confirm: true }));
  assert.equal(conc.res.status, 200, JSON.stringify(conc.body));
  const dev = await call(post(`/api/facturacion/membresias/${r.membershipId}/devolver`, { confirm: true, confirmText: r.membershipId, motivo: "Pago tras anular la conversión" }));
  assert.equal(dev.res.status, 200, JSON.stringify(dev.body));
  assert.equal(S.refunds.length, 1);
  assert.equal(S.subscriptions.get(sub.id).status, "canceled");
});

test("anulación mientras el empresario paga: si la sesión de Stripe se completó, no se anula", async () => {
  const r = (await convertir("BIZ-001")).body;
  await P.crearCheckout(env, db(), { token: r.url.split("#t=")[1], termsVersion: P.TERMS_VERSION, siteOrigin: SITE });
  [...S.sessions.values()].at(-1).status = "complete";
  const a = await anular("BIZ-001");
  assert.equal(a.res.status, 409);
  assert.match(a.body.error, /está pagando/);
  assert.equal(row("SELECT status FROM business_memberships WHERE id = ?", r.membershipId).status, "en_revision");
  assert.equal(row("SELECT status FROM billing_payment_links WHERE id = ?", r.linkId).status, "pendiente");
});

test("enlace vencido sin pago: el fundador nunca perdió la protección; se anula para poder emitir otro", async () => {
  const r = (await convertir("BIZ-001")).body;
  run("UPDATE billing_payment_links SET expires_at = '2026-01-01T00:00:00.000Z' WHERE id = ?", r.linkId);
  assert.equal((await P.enlacePorToken(db(), r.url.split("#t=")[1])).estado, "vencido");
  assert.deepEqual(plano(protegidos()), ORIGINALES);
  assert.equal((await anular("BIZ-001", { motivo: "El enlace venció sin pago" })).res.status, 200);
  assert.equal((await convertir("BIZ-001")).res.status, 200);
});

test("fallo parcial: si una escritura de la conversión falla, no queda nada a medias", async () => {
  const real = db().batch.bind(db());
  db().batch = async (stmts) => {
    db().batch = real;
    stmts.splice(2, 0, db().prepare("INSERT INTO tabla_inexistente VALUES (1)"));
    return real(stmts);
  };
  const r = await convertir("BIZ-001");
  assert.equal(r.res.status, 502);
  assert.deepEqual(plano(protegidos()), ORIGINALES);
  assert.equal(row("SELECT COUNT(*) AS n FROM business_memberships").n, 0);
  assert.equal(row("SELECT COUNT(*) AS n FROM billing_payment_links").n, 0);
  assert.equal(row("SELECT COUNT(*) AS n FROM billing_audit").n, 0);
});

test("panel y sitio: botón solo en Fundadores y con permiso; la conversión no escribe en solicitudes ni en el sitio", () => {
  const js = readFileSync(new URL("../public/js/facturacion.js", import.meta.url), "utf8");
  assert.match(js, /btn\(`data-act="convertir" data-biz="\$\{esc\(f\.business_id\)\}"`, "Convertir a Premium de pago"\)/);
  assert.match(js, /const btn = \(attrs, label, cls\) => `<button [^`]*data-manage/, "deshabilitado sin permiso de facturación");
  assert.doesNotMatch(js.split("function fundadores(k)")[1].split("function renderCats")[0], /cortesias|institucionales/);
  const src = readFileSync(new URL("../../functions/_lib/pagos.js", import.meta.url), "utf8");
  const bloque = src.split("export async function convertirFundador")[1].split("/* Estado de un enlace")[0];
  assert.doesNotMatch(bloque, /business_applications|INSERT (OR IGNORE )?INTO billing_protected/);
  assert.equal((bloque.match(/DELETE FROM billing_protected/g) || []).length, 1, "solo al confirmar el primer pago");
  assert.match(bloque, /DELETE FROM billing_protected WHERE business_id = \? AND reason = 'fundador' AND \$\{vinculada\}/);
  const sitio = readFileSync(new URL("../../js/businesses.js", import.meta.url), "utf8");
  assert.match(sitio, /id: "BIZ-001",\s*slug: "tomas-velazquez",\s*published: true,/);
  assert.match(sitio, /id: "BIZ-002",\s*slug: "carlos-d-castillo",\s*published: true,/);
});
