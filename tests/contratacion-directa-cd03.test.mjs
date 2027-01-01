/*
  CD-03 simplificado · Contratación directa reutilizando ÍNTEGRAMENTE el
  sistema de pagos actual (pagos.js, /pago, /pagos/*, webhook), sin modificarlo.

  Cubre:
    · autorización expresa de cobros recurrentes (P-4) y su constancia
      verificable (registro de una sola escritura + huella en el historial);
    · copia del MISMO enlace al correo y aviso interno «INICIADA · pago pendiente»;
    · modo «solo correo» (sin enumeración de correos);
    · el enlace automático es el MISMO procedimiento financiero que el manual
      del panel (misma función, misma membresía, misma /pago, mismo Checkout);
    · recorrido completo simulado (Stripe, webhook y Resend simulados) con los
      escenarios: pago exitoso, rechazado, pendiente, abandonado, pérdida de
      conexión / cierre del navegador después de pagar, doble clic,
      reutilización del enlace, notificaciones duplicadas o fuera de orden,
      recuperación de una contratación iniciada y desactivación del
      interruptor con pagos en curso;
    · panel: materiales, pago confirmado, aprobación manual, nunca publica solo.
  Sin red: todo pasa por los simuladores de tests/helpers.
*/
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { fakeD1, fakeR2, fakeEnv } from "./helpers/fake-cloudflare.mjs";
import { fakeStripe, event } from "./helpers/fake-stripe.mjs";
import { onRequestPost as enviar } from "../functions/contratar/enviar.js";
import { onRequestPost as pEnlace } from "../functions/pagos/enlace.js";
import { onRequestPost as pCheckout } from "../functions/pagos/checkout.js";
import { onRequestGet as pEstado } from "../functions/pagos/estado.js";
import { onRequestPost as webhook } from "../functions/pagos/webhook.js";
import { signPayload } from "../functions/_lib/stripe.js";
import * as P from "../functions/_lib/pagos.js";
import { TEXTOS, AUTORIZACION_VERSION, ADMISSION_VERSION, CONSENT_VERSION } from "../js/directorio/contratar-core.js";
import { TEXTOS as LANDING } from "../functions/_lib/contratacion-landing.js";
import { accion as accionFacturacion } from "../admin-worker/src/facturacion.js";
import worker from "../admin-worker/src/index.js";
import { fechaVencimiento } from "../functions/_lib/contratacion-correos.js";
import { PERFILES_ESPECIALES, perfilEspecial } from "../functions/_lib/contratacion-alta.js";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const fakeKey = (kind, mode) => [kind, mode, "PRUEBAfalsa" + "0".repeat(16)].join("_");
const WHSEC = ["whsec", "pruebaLocalCD03"].join("_");
const SITE = "https://podcastdelmigrante.com";
const PANEL = "https://admin.podcastdelmigrante.com";
let S, env, db, sent, original;
const row = (sql, ...a) => db._db.prepare(sql).get(...a);
const rows = (sql, ...a) => db._db.prepare(sql).all(...a);
const n = (sql, ...a) => row(sql, ...a).n;
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

function entorno(over = {}) {
  const d = fakeD1();
  return fakeEnv({
    DIRECTORIO_DB: d, PAGOS_DB: d, SOLICITUDES: fakeR2(),
    STRIPE_SECRET_KEY: fakeKey("rk", "test"), STRIPE_WEBHOOK_SECRET: WHSEC, STRIPE_PRICE_ID: "price_TEST2499CAD", STRIPE_API_BASE: "https://stripe.test",
    PAGOS_ABIERTOS: "1", PAGOS_MODO: "test", CONTRATACION_DIRECTA: "1", CONTRATACION_DIRECTA_EN: "1", CONTRATACION_DIRECTA_PRUEBAS: "1",
    STRIPE_PORTAL_LOGIN_URL: "https://billing.stripe.com/p/login/test_PORTAL", PAGOS_SITE_ORIGIN: SITE,
    ALLOW_LOCAL_DEV: "1", ASSETS: { fetch: async () => new Response("asset") },
    ...over,
  });
}
/* Red simulada: Stripe, Resend y Turnstile. Cualquier otra dirección falla. */
function instalarRed() {
  original = globalThis.fetch;
  sent = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (u.startsWith("https://stripe.test/")) return S.handle(u, init);
    if (u.startsWith("https://resend.test/")) {
      sent.push({ headers: init.headers, body: JSON.parse(init.body) });
      return new Response(JSON.stringify({ id: "email_" + sent.length }), { status: 200 });
    }
    if (u.startsWith("https://turnstile.test/")) {
      const p = new URLSearchParams(String(init.body));
      return new Response(JSON.stringify(p.get("response") === "token-ok" ? { success: true, hostname: "podcastdelmigrante.com" } : { success: false }), { status: 200 });
    }
    throw new Error("Red no permitida en pruebas: " + u);
  };
}
let clave = 0;
const datos = (over = {}) => ({
  lang: "es", tipo: "empresa", name: "Sabores de Mi Tierra", representative: "Ana Pérez", email: "ana@example.com",
  province: "Alberta", city: "Calgary", category: "eventos-celebraciones", declaracion: true, consentData: true, autorizaCobros: true,
  "cf-turnstile-response": "token-ok", idempotencyKey: "clave-cd03-" + String(++clave).padStart(8, "0"), ...over,
});
async function alta(body = datos(), { ip = "203.0.113.7", e = env } = {}) {
  const r = await enviar({ request: new Request(SITE + "/contratar/enviar", { method: "POST", headers: { "Content-Type": "application/json", Origin: SITE, "CF-Connecting-IP": ip, "User-Agent": "Prueba/1.0" }, body: JSON.stringify(body) }), env: e });
  return { status: r.status, body: await r.json() };
}
const tokenDe = (s) => /#t=([A-Za-z0-9_-]{32})/.exec(s)[1];
const postJson = (fn, path, body) => fn({ request: new Request(SITE + path, { method: "POST", headers: { "Content-Type": "application/json", Origin: SITE }, body: JSON.stringify(body) }), env });
async function abrirPago(token) {
  const r = await postJson(pEnlace, "/pagos/enlace", { token });
  return { status: r.status, body: await r.json() };
}
async function irAlPago(token) {
  const r = await postJson(pCheckout, "/pagos/checkout", { token, aceptaCondiciones: true, condiciones: P.TERMS_VERSION });
  return { status: r.status, body: await r.json() };
}
async function estadoPago(sessionId) {
  const r = await pEstado({ request: new Request(`${SITE}/pagos/estado?session_id=${encodeURIComponent(sessionId)}`), env });
  return (await r.json()).estado;
}
async function enviarEvento(ev) {
  const raw = JSON.stringify(ev);
  const sig = await signPayload(raw, WHSEC);
  return webhook({ request: new Request(SITE + "/pagos/webhook", { method: "POST", headers: { "Stripe-Signature": sig, "Content-Type": "application/json" }, body: raw }), env });
}
/* Lo que Stripe enviaría al completar el pago de una sesión. */
function eventosDePago(ses, membershipId, linkId) {
  const sub = S.addSubscription({ metadata: { membership_id: membershipId } });
  const inv = S.addInvoice({ subscription: sub.id, customer: sub.customer, tax: 0, total: 2499, amount_paid: 2499, total_tax_amounts: [] });
  ses.status = "complete";
  ses.payment_status = "paid";
  ses.subscription = sub.id;
  ses.customer = sub.customer;
  return {
    sub, inv,
    ev: {
      finalized: event("invoice.finalized", { id: inv.id, object: "invoice", subscription: sub.id }),
      created: event("customer.subscription.created", { id: sub.id, object: "subscription" }),
      checkout: event("checkout.session.completed", { id: ses.id, object: "checkout.session", mode: "subscription", payment_status: "paid", status: "complete", client_reference_id: membershipId, customer: sub.customer, subscription: sub.id, metadata: { membership_id: membershipId, payment_link_id: linkId } }),
      paid: event("invoice.paid", { id: inv.id, object: "invoice", subscription: sub.id }),
    },
  };
}
const panel = (path, init = {}) => worker.fetch(new Request(PANEL + path, Object.assign({}, init, { headers: Object.assign({ "CF-Connecting-IP": "127.0.0.1" }, init.headers || {}) })), env);
const panelJson = (path, body) => panel(path, { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json", Origin: PANEL } });
/* Imagen PNG válida para las reglas del formulario (cabecera IHDR 800×600). */
function png(w = 800, h = 600) {
  const b = new Uint8Array(2048);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(b.buffer).setUint32(16, w);
  new DataView(b.buffer).setUint32(20, h);
  return b;
}

beforeEach(() => {
  S = fakeStripe();
  instalarRed();
  env = entorno();
  db = env.PAGOS_DB;
});
afterEach(() => { globalThis.fetch = original; });

/* ---------- P-4: autorización expresa de cobros recurrentes ---------- */
test("P-4: casilla obligatoria, sin marcar por defecto, con el texto aprobado y las cifras del sistema de pagos", async () => {
  const r = await alta(datos({ autorizaCobros: false }));
  assert.equal(r.status, 400);
  assert.equal(r.body.errors.autorizaCobros, "Para contratar, autoriza los cobros mensuales recurrentes.");
  assert.equal(n("SELECT COUNT(*) AS n FROM business_applications"), 0);
  assert.equal((await alta(datos({ lang: "en", autorizaCobros: "" }))).body.errors.autorizaCobros, "To subscribe, authorize the recurring monthly charges.");
  /* Textos aprobados (S-3), sin condiciones nuevas, con el precio de pagos.js */
  assert.equal(TEXTOS.es.autorizacion, "Autorizo a eRadio Global Corp. a realizar cobros recurrentes de $24.99 CAD mensuales a través de Stripe, utilizando la tarjeta que registre, hasta que cancele mi suscripción conforme a estas condiciones y a los Términos y condiciones.");
  assert.equal(TEXTOS.en.autorizacion, "I authorize eRadio Global Corp. to process recurring monthly charges of $24.99 CAD through Stripe, using the card I register, until I cancel my subscription in accordance with these terms and the Terms and Conditions.");
  for (const t of [TEXTOS.es.autorizacion, TEXTOS.en.autorizacion]) {
    assert.ok(t.includes(`$${(P.PRICE_CENTS / 100).toFixed(2)} CAD`), "misma cifra que PRICE_CENTS");
    assert.doesNotMatch(t, /precio final|final price|crédito|prorrat|credit|prorat/i);
  }
  /* En las páginas: casilla obligatoria y sin marcar */
  const { readFileSync } = await import("node:fs");
  for (const f of ["contratar.html", "en/contratar.html"]) {
    const h = readFileSync(new URL("../" + f, import.meta.url), "utf8");
    const m = /<input type="checkbox" name="autorizaCobros"[^>]*>/.exec(h);
    assert.ok(m, f);
    assert.match(m[0], /required/);
    assert.doesNotMatch(m[0], /checked/);
  }
});

/* ---------- Constancia verificable ---------- */
test("constancia: texto exacto, versión, idioma, fecha e identidad; vinculada a solicitud, membresía y enlace; huella en el historial", async () => {
  const r = await alta(datos({ tipo: "persona", lang: "en", category: "otra", categoryOther: "Artist" }));
  assert.equal(r.status, 201);
  const appId = r.body.requestId;
  const l = (await P.enlacePorToken(db, tokenDe(r.body.siguiente))).link;
  const claves = [...env.SOLICITUDES.store.keys()].filter((k) => k.startsWith("constancias/"));
  assert.deepEqual(claves, [`constancias/${appId}/${l.id}.json`]);
  const obj = env.SOLICITUDES.store.get(claves[0]);
  const c = JSON.parse(new TextDecoder().decode(obj.bytes));
  assert.equal(c.application_id, appId);
  assert.equal(c.membership_id, l.membership_id);
  assert.equal(c.payment_link_id, l.id);
  assert.equal(c.lang, "en");
  assert.ok(Math.abs(Date.parse(c.accepted_at) - Date.now()) < 5000);
  assert.deepEqual(c.identidad, { contratante_tipo: "persona", nombre: "Sabores de Mi Tierra", responsable: "Ana Pérez", email: "ana@example.com", email_sha256: c.identidad.email_sha256 });
  assert.match(c.ip_hash, /^[0-9a-f]{64}$/);
  assert.match(c.ua_sha256, /^[0-9a-f]{64}$/);
  assert.doesNotMatch(JSON.stringify(c), /203\.0\.113\.7|Prueba\/1\.0/, "ni la IP ni el navegador en claro");
  assert.deepEqual(c.textos.map((t) => [t.kind, t.version, t.texto]), [
    ["declaracion:persona", ADMISSION_VERSION, TEXTOS.en.declaracion.persona],
    ["datos", CONSENT_VERSION, TEXTOS.en.consentimiento],
    ["autorizacion_cobros", AUTORIZACION_VERSION, TEXTOS.en.autorizacion],
  ]);
  const { createHash } = await import("node:crypto");
  for (const t of c.textos) assert.equal(t.sha256, createHash("sha256").update(t.texto).digest("hex"));
  const huella = createHash("sha256").update(obj.bytes).digest("hex");
  assert.equal(obj.customMetadata.sha256, huella);
  const ev = row("SELECT * FROM application_events WHERE application_id = ? AND action = 'revision' AND detail LIKE 'Constancia %'", appId);
  assert.ok(ev.detail.includes(`${claves[0]} · sha256 ${huella}`));
  /* La sesión de pago queda enlazada por el enlace (el sistema de pagos la guarda al abrir el pago) */
  const ch = await irAlPago(tokenDe(r.body.siguiente));
  assert.equal(ch.status, 200);
  assert.match(row("SELECT checkout_session_id AS s FROM billing_payment_links WHERE id = ?", l.id).s, /^cs_test_/);
});

test("constancia: cada enlace nuevo tiene la suya (nunca se sobrescribe); si no se puede guardar, el enlace se revoca y no se entrega", async () => {
  const body = datos();
  const r1 = await alta(body);
  db._db.prepare("UPDATE billing_payment_links SET created_at = ?").run(new Date(Date.now() - 60e3).toISOString());
  db._db.prepare("UPDATE business_applications SET created_at = ?").run(new Date(Date.now() - 60e3).toISOString());
  const r2 = await alta(body);
  assert.equal(r2.status, 201);
  assert.notEqual(tokenDe(r1.body.siguiente), tokenDe(r2.body.siguiente));
  assert.equal([...env.SOLICITUDES.store.keys()].filter((k) => k.startsWith("constancias/")).length, 2);
  /* Fallo del almacenamiento: 500, enlace revocado, sin correo de copia */
  const roto = entorno();
  roto.SOLICITUDES.put = async () => { throw new Error("R2 caído"); };
  const err = console.error;
  console.error = () => {};
  sent.length = 0;
  const r3 = await alta(datos({ email: "otra@example.com", name: "Otro" }), { e: roto });
  console.error = err;
  assert.equal(r3.status, 500);
  assert.equal(r3.body.siguiente, undefined);
  assert.equal(roto.PAGOS_DB._db.prepare("SELECT COUNT(*) AS n FROM billing_payment_links WHERE status = 'pendiente'").get().n, 0);
  assert.equal(roto.PAGOS_DB._db.prepare("SELECT COUNT(*) AS n FROM billing_payment_links WHERE status = 'revocado'").get().n, 1);
  assert.equal(sent.length, 0);
  /* Sin el bucket privado, la contratación directa está cerrada */
  const sinBucket = entorno({ SOLICITUDES: undefined });
  assert.equal((await alta(datos({ email: "x@example.com" }), { e: sinBucket })).status, 503);
});

/* ---------- Copia del enlace y aviso interno ---------- */
test("copia al cliente: el MISMO enlace de la pantalla, sin membresía ni enlace nuevos; aviso interno «INICIADA · pago PENDIENTE» solo al crearse", async () => {
  const body = datos();
  const r = await alta(body);
  assert.equal(r.status, 201);
  assert.equal(r.body.copia, true);
  assert.equal(n("SELECT COUNT(*) AS n FROM business_memberships"), 1);
  assert.equal(n("SELECT COUNT(*) AS n FROM billing_payment_links"), 1);
  const copia = sent.find((m) => m.body.to[0] === "ana@example.com");
  assert.equal(tokenDe(copia.body.text), tokenDe(r.body.siguiente));
  assert.ok(copia.body.html.includes(`${SITE}/pago#t=${tokenDe(r.body.siguiente)}`));
  assert.match(copia.body.text, /Todavía no se ha realizado ningún cobro/);
  assert.match(copia.body.text, /Si no fuiste tú/);
  const l = row("SELECT id FROM billing_payment_links");
  assert.equal(copia.headers["Idempotency-Key"], `cd03-copia-${l.id}`, "una copia por enlace");
  const interno = sent.find((m) => m.body.to[0] === "podcastdelmigrante@gmail.com");
  assert.match(interno.body.subject, /^Contratación directa INICIADA · pago PENDIENTE · SOL-/);
  assert.match(interno.body.text, /Esto NO es un pago confirmado/);
  assert.match(interno.body.text, /Facturación → «Pagado»/);
  assert.doesNotMatch(interno.body.text, /#t=/, "el aviso interno nunca lleva el enlace de pago");
  /* Regenerar el enlace (mismo navegador, pasados 20 s) envía otra copia, pero no otro aviso interno */
  db._db.prepare("UPDATE billing_payment_links SET created_at = ?").run(new Date(Date.now() - 60e3).toISOString());
  db._db.prepare("UPDATE business_applications SET created_at = ?").run(new Date(Date.now() - 60e3).toISOString());
  sent.length = 0;
  const r2 = await alta(body);
  assert.equal(r2.status, 201);
  assert.equal(sent.filter((m) => m.body.to[0] === "podcastdelmigrante@gmail.com").length, 0);
  assert.equal(sent.filter((m) => /Tu enlace de pago/.test(m.body.subject)).length, 1);
});

test("copias con límite: como mucho 3 enlaces por membresía en 24 horas reciben copia", async () => {
  const body = datos();
  await alta(body);
  let copias = 1;
  for (let i = 0; i < 5; i++) {
    db._db.prepare("UPDATE billing_payment_links SET created_at = ?").run(new Date(Date.now() - 60e3 * (i + 2)).toISOString());
    sent.length = 0;
    await alta(body);
    copias += sent.filter((m) => /Tu enlace de pago/.test(m.body.subject)).length;
  }
  assert.equal(copias, 3);
  assert.equal(n("SELECT COUNT(*) AS n FROM billing_payment_links WHERE status = 'pendiente'"), 1, "siempre un solo enlace válido");
});

test("modo «solo correo» (CONTRATACION_SOLO_CORREO=1): todas las respuestas son iguales y el enlace va solo por correo (sin enumeración)", async () => {
  env = entorno({ CONTRATACION_SOLO_CORREO: "1" });
  db = env.PAGOS_DB;
  const nuevo = await alta();
  assert.equal(nuevo.status, 202);
  assert.equal(nuevo.body.siguiente, undefined);
  const m = sent.find((x) => x.body.to[0] === "ana@example.com");
  assert.match(m.body.subject, /Tu enlace de pago/);
  assert.equal((await P.enlacePorToken(db, tokenDe(m.body.text))).estado, "valido");
  /* Con historial (misma contratación desde otra conexión) la respuesta es idéntica */
  db._db.prepare("UPDATE billing_payment_links SET created_at = ?").run(new Date(Date.now() - 2 * 3600e3).toISOString());
  const repetido = await alta(datos(), { ip: "198.51.100.4" });
  assert.deepEqual([repetido.status, repetido.body], [nuevo.status, nuevo.body]);
});

/* ---------- Mismo procedimiento financiero que el enlace manual ---------- */
test("el enlace automático usa EXACTAMENTE el mismo procedimiento financiero que el enlace manual del panel", async () => {
  /* Manual: solicitud de la venta asistida + «Generar enlace de pago» del panel */
  const iso = new Date().toISOString();
  db._db.prepare(`INSERT INTO business_applications (id, idempotency_key, created_at, updated_at, status, name, category, city, province, representative, summary, email, image_kind, image_key, image_type, image_bytes, consent_version, consent_at, notes)
    VALUES ('SOL-20261231-MANUAL', 'k-manual', ?, ?, 'en_revision', 'Negocio Manual', 'salud', 'Calgary', 'Alberta', 'Luis', 'Reseña', 'luis@example.com', 'logo', 'k', 'image/png', 1, 'v', ?, 'Plan solicitado: Plan Premium ($24.99 CAD al mes).')`).run(iso, iso, iso);
  const manual = await accionFacturacion(env, { email: "admin@example.com", role: "admin" }, { tipo: "enlace" }, { applicationId: "SOL-20261231-MANUAL", confirm: true }, SITE);
  assert.equal(manual.ok, true);
  /* Automático: contratación directa */
  const auto = await alta();
  const tM = tokenDe(manual.url);
  const tA = tokenDe(auto.body.siguiente);
  /* Misma página de pago */
  assert.equal(manual.url.replace(/#t=.*/, ""), SITE + "/pago");
  assert.equal(SITE + auto.body.siguiente.replace(/#t=.*/, ""), SITE + "/pago");
  /* Misma forma de membresía y de enlace (salvo identificadores, fechas, negocio y autor) */
  const mem = (id) => { const m = row("SELECT * FROM business_memberships WHERE id = ?", id); for (const k of ["id", "application_id", "business_name", "created_at", "updated_at", "email", "notes", "created_by", "updated_by"]) delete m[k]; return m; };
  const lM = (await P.enlacePorToken(db, tM)).link;
  const lA = (await P.enlacePorToken(db, tA)).link;
  assert.deepEqual(mem(lA.membership_id), mem(lM.membership_id));
  const enl = (id) => { const l = row("SELECT * FROM billing_payment_links WHERE id = ?", id); for (const k of ["id", "membership_id", "application_id", "business_name", "email", "token_sha256", "created_at", "created_by", "expires_at"]) delete l[k]; return l; };
  assert.deepEqual(enl(lA.id), enl(lM.id));
  assert.equal(row("SELECT created_by FROM billing_payment_links WHERE id = ?", lA.id).created_by, "sistema:contratacion-directa");
  /* Misma auditoría financiera */
  const aud = (m) => rows("SELECT action FROM billing_audit WHERE membership_id = ? ORDER BY id", m).map((x) => x.action);
  assert.deepEqual(aud(lA.membership_id), aud(lM.membership_id));
  /* Misma página de condiciones (/pagos/enlace) */
  const eM = (await abrirPago(tM)).body;
  const eA = (await abrirPago(tA)).body;
  assert.deepEqual({ ...eA, negocio: "", vence: "" }, { ...eM, negocio: "", vence: "" });
  /* Mismo Checkout de Stripe (mismos parámetros salvo identificadores y correo) */
  await irAlPago(tM);
  await irAlPago(tA);
  const [sM, sA] = [...S.sessions.values()];
  const norm = (p) => Object.fromEntries(Object.entries(p).filter(([k]) => !/metadata\]\[?(membership_id|payment_link_id|application_id)|^metadata\[(membership_id|payment_link_id|application_id)\]|client_reference_id|customer_email|expires_at/.test(k)));
  assert.deepEqual(norm(sA.params), norm(sM.params));
  assert.equal(sA.params.mode, "subscription");
  assert.equal(sA.params["line_items[0][price]"], "price_TEST2499CAD");
});

/* ---------- Recorrido completo simulado ---------- */
test("recorrido completo: formulario → /pago (sin cambios) → Stripe simulado → webhook firmado → pago confirmado → materiales en el panel → aprobación manual (nunca publica solo)", async () => {
  /* 1-4. Formulario y enlace automático */
  const r = await alta();
  const appId = r.body.requestId;
  const token = tokenDe(r.body.siguiente);
  /* 5. Proceso de pago existente */
  const enl = await abrirPago(token);
  assert.equal(enl.body.ok, true);
  assert.equal(enl.body.condiciones.version, P.TERMS_VERSION);
  const ch = await irAlPago(token);
  assert.match(ch.body.url, /^https:\/\/checkout\.stripe\.com\//);
  const ses = [...S.sessions.values()].at(-1);
  assert.equal(ses.params.success_url, `${SITE}/pago-confirmado?session_id={CHECKOUT_SESSION_ID}`);
  const l = (await P.enlacePorToken(db, token)).link;
  /* Antes del webhook: nada confirmado; el panel no deja aprobar */
  assert.equal(await estadoPago(ses.id), "pendiente");
  let d = await (await panel(`/api/solicitudes/${appId}`)).json();
  assert.equal(d.directa.etapa, "iniciada");
  assert.equal(d.directa.pago, "pendiente");
  /* 6. Stripe confirma (webhook firmado) */
  const { ev } = eventosDePago(ses, l.membership_id, l.id);
  for (const k of ["checkout", "created", "finalized", "paid"]) assert.equal((await enviarEvento(ev[k])).status, 200);
  assert.equal(await estadoPago(ses.id), "confirmado");
  assert.equal(n("SELECT COUNT(*) AS n FROM billing_audit WHERE action = 'primer_pago_confirmado'"), 1);
  assert.equal(row("SELECT status FROM billing_payment_links WHERE id = ?", l.id).status, "usado");
  d = await (await panel(`/api/solicitudes/${appId}`)).json();
  assert.equal(d.directa.etapa, "pagada_materiales_pendientes");
  assert.equal(d.directa.pago, "confirmado");
  assert.equal(d.application.status, "en_revision", "el pago no cambia el estado editorial");
  /* Materiales en el panel */
  let x = await panelJson(`/api/solicitudes/${appId}/materiales`, { summary: "Comida casera para eventos.", services: "Catering\nBandejas", phone: "+1 403 555 1234", instagram: "@sabores" });
  assert.equal(x.status, 200);
  x = await panel(`/api/solicitudes/${appId}/materiales/imagen?slot=principal&kind=logo`, { method: "POST", body: png(), headers: { "Content-Type": "image/png", Origin: PANEL } });
  assert.equal(x.status, 200);
  x = await panelJson(`/api/solicitudes/${appId}/materiales/confirmar`, { origen: "Correo del cliente del 02-01-2027", derechos: true, publicacion: true });
  assert.equal(x.status, 200);
  d = await x.json();
  assert.equal(d.directa.etapa, "materiales_completos");
  assert.equal(d.application.status, "en_revision", "los materiales no aprueban ni publican");
  assert.equal(d.application.business_id, null);
  /* Aprobación: sigue exigiendo la aprobación de la vista previa por el cliente */
  assert.equal((await panelJson(`/api/solicitudes/${appId}/estado`, { status: "aprobada" })).status, 409);
  /* C-3: además, cómo aprobó el cliente (medio, fecha y referencia), que queda en el historial */
  const sinRegistro = await panelJson(`/api/solicitudes/${appId}/estado`, { status: "aprobada", ownerApproved: true });
  assert.equal(sinRegistro.status, 400);
  assert.match((await sinRegistro.json()).error, /por qué medio/);
  assert.equal((await panelJson(`/api/solicitudes/${appId}/estado`, { status: "aprobada", ownerApproved: true, aprobacion: { medio: "correo", fecha: "2026-12-31", referencia: "Respuesta al correo de la vista previa" } })).status, 200);
  assert.ok(rows("SELECT detail FROM application_events WHERE application_id = ? AND action = 'estado'", appId).some((e) => /Aprobación de la vista previa por el cliente: Correo electrónico · 2026-12-31 · Ref\.: Respuesta al correo de la vista previa/.test(e.detail || "")));
  assert.equal((await panel(`/api/solicitudes/${appId}/paquete`)).status, 200);
  assert.equal(row("SELECT status FROM business_applications WHERE id = ?", appId).status, "aprobada", "publicar sigue siendo el Pull Request y el BIZ-id");
  /* Un solo cobro, una sola suscripción, un solo correo de confirmación del sistema de pagos */
  assert.equal(n("SELECT COUNT(*) AS n FROM billing_subscriptions"), 1);
  assert.equal(S.sessions.size, 1);
  assert.equal(sent.filter((m) => /Confirmamos tu pago/.test(m.body.subject)).length, 1);
});

test("escenarios: rechazado / pendiente / abandonado → sin pago ni suscripción; el mismo enlace permite reintentar con UNA sesión abierta", async () => {
  const r = await alta();
  const token = tokenDe(r.body.siguiente);
  await irAlPago(token);
  const s1 = [...S.sessions.values()].at(-1);
  /* Tarjeta rechazada o pago sin terminar: Stripe no completa la sesión ni envía eventos */
  assert.equal(await estadoPago(s1.id), "pendiente");
  assert.equal(n("SELECT COUNT(*) AS n FROM billing_subscriptions"), 0);
  /* Reintento inmediato: reutiliza la misma sesión abierta */
  const again = await irAlPago(token);
  assert.equal(again.body.url, s1.url);
  /* Abandono: la sesión vence; al volver, el MISMO enlace abre una sesión nueva y cierra la anterior */
  s1.status = "expired";
  await enviarEvento(event("checkout.session.expired", { id: s1.id, object: "checkout.session", status: "expired", metadata: s1.metadata }));
  assert.equal((await abrirPago(token)).body.ok, true, "el enlace sigue vigente");
  const otra = await irAlPago(token);
  assert.equal(otra.status, 200);
  assert.equal([...S.sessions.values()].filter((s) => s.status === "open").length, 1);
  assert.equal(n("SELECT COUNT(*) AS n FROM billing_payment_links WHERE status = 'pendiente'"), 1);
});

test("escenarios: pérdida de conexión o cierre del navegador DESPUÉS de pagar → el webhook confirma igual; el enlace ya no cobra otra vez", async () => {
  const r = await alta();
  const token = tokenDe(r.body.siguiente);
  await irAlPago(token);
  const ses = [...S.sessions.values()].at(-1);
  const l = (await P.enlacePorToken(db, token)).link;
  /* El cliente paga y cierra: nunca ve /pago-confirmado. Stripe envía los eventos igual. */
  const { ev } = eventosDePago(ses, l.membership_id, l.id);
  for (const k of ["paid", "checkout", "finalized", "created"]) await enviarEvento(ev[k]);
  assert.equal(n("SELECT COUNT(*) AS n FROM billing_audit WHERE action = 'primer_pago_confirmado'"), 1);
  /* Si vuelve a abrir el enlace o pulsa otra vez «Ir al pago»: no hay segundo cobro */
  const e = await abrirPago(token);
  assert.equal(e.body.ok, false);
  const c = await irAlPago(token);
  assert.equal(c.body.ok, false);
  assert.equal(S.sessions.size, 1);
  /* Y si vuelve a enviar el formulario: correo con el portal, sin enlace ni membresía nuevos */
  sent.length = 0;
  const f = await alta(datos(), { ip: "198.51.100.8" });
  assert.equal(f.status, 202);
  assert.equal(f.body.siguiente, undefined);
  assert.match(sent[0].body.text, /billing\.stripe\.com/);
  assert.equal(n("SELECT COUNT(*) AS n FROM business_memberships"), 1);
});

test("escenarios: doble clic y solicitudes simultáneas en «Ir al pago» → una sola sesión guardada; notificaciones duplicadas y fuera de orden → un solo estado", async () => {
  const r = await alta();
  const token = tokenDe(r.body.siguiente);
  const res = await Promise.all(Array.from({ length: 6 }, () => irAlPago(token)));
  const urls = new Set(res.filter((x) => x.body.ok).map((x) => x.body.url));
  assert.equal(urls.size, 1, "todas las pulsaciones llevan a la misma sesión");
  const guardada = row("SELECT checkout_session_id AS s FROM billing_payment_links WHERE status = 'pendiente'").s;
  const ses = S.sessions.get(guardada);
  const l = (await P.enlacePorToken(db, token)).link;
  const { sub, ev } = eventosDePago(ses, l.membership_id, l.id);
  /* Cada evento dos veces, en desorden, parte a la vez */
  await Promise.all([enviarEvento(ev.paid), enviarEvento(ev.checkout)]);
  for (const k of ["created", "paid", "finalized", "checkout", "created"]) assert.equal((await enviarEvento(ev[k])).status, 200);
  assert.equal(n("SELECT COUNT(*) AS n FROM billing_subscriptions"), 1);
  assert.equal(row("SELECT membership_id FROM billing_subscriptions WHERE stripe_subscription_id = ?", sub.id).membership_id, l.membership_id);
  assert.equal(n("SELECT COUNT(*) AS n FROM billing_audit WHERE action = 'primer_pago_confirmado'"), 1);
  assert.equal(sent.filter((m) => /Confirmamos tu pago/.test(m.body.subject)).length, 1);
});

test("escenarios: reutilización y recuperación → un enlace revocado o usado no sirve; recuperar una contratación iniciada reutiliza la MISMA solicitud y membresía", async () => {
  const r1 = await alta();
  const t1 = tokenDe(r1.body.siguiente);
  db._db.prepare("UPDATE billing_payment_links SET created_at = ?").run(new Date(Date.now() - 2 * 3600e3).toISOString());
  sent.length = 0;
  const r2 = await alta(datos(), { ip: "198.51.100.20" });
  assert.equal(r2.status, 202);
  const t2 = tokenDe(sent.find((m) => /Continúa tu contratación/.test(m.body.subject)).body.text);
  assert.equal((await abrirPago(t1)).body.ok, false, "el enlace anterior ya no funciona");
  assert.equal((await abrirPago(t2)).body.ok, true);
  assert.equal(n("SELECT COUNT(*) AS n FROM business_applications"), 1);
  assert.equal(n("SELECT COUNT(*) AS n FROM business_memberships"), 1);
  assert.equal(n("SELECT COUNT(*) AS n FROM billing_payment_links WHERE status = 'pendiente'"), 1);
});

test("desactivar la contratación directa impide contrataciones nuevas, pero no interrumpe los pagos iniciados ni la atención de quien ya pagó", async () => {
  const r = await alta();
  const token = tokenDe(r.body.siguiente);
  await irAlPago(token);
  const ses = [...S.sessions.values()].at(-1);
  const l = (await P.enlacePorToken(db, token)).link;
  /* Se apaga el interruptor */
  delete env.CONTRATACION_DIRECTA;
  assert.equal((await alta(datos({ email: "nuevo@example.com", name: "Nuevo" }))).status, 503);
  /* El pago iniciado sigue: /pago, Checkout, webhook y confirmación */
  assert.equal((await abrirPago(token)).body.ok, true);
  assert.equal((await irAlPago(token)).body.ok, true);
  const { ev } = eventosDePago(ses, l.membership_id, l.id);
  for (const k of ["checkout", "created", "finalized", "paid"]) assert.equal((await enviarEvento(ev[k])).status, 200);
  assert.equal(await estadoPago(ses.id), "confirmado");
  /* Y el panel sigue atendiendo a quien pagó (materiales) */
  const x = await panelJson(`/api/solicitudes/${r.body.requestId}/materiales`, { summary: "Reseña" });
  assert.equal(x.status, 200);
});

/* ---------- Observaciones de CD-02 ---------- */
test("persona natural: se propone «Otra categoría» con su propia pregunta; la lista de categorías del directorio no cambia", async () => {
  assert.deepEqual(TEXTOS.es.otraPersona[0], "¿Cómo quieres presentarte?");
  assert.deepEqual(TEXTOS.en.otraPersona[0], "How do you want to present yourself?");
  const r = await alta(datos({ tipo: "persona", category: "otra", categoryOther: "Cantautora" }));
  assert.equal(r.status, 201);
  assert.equal(row("SELECT category_other AS c FROM business_applications").c, "Cantautora");
  const { CATEGORIES } = await import("../js/directorio/solicitud-core.js");
  assert.equal(CATEGORIES.length, 9);
});

test("landing (con la contratación activa): incluye a las personas naturales y no usa «precio final»", () => {
  assert.match(LANDING.es.pasos[0][1], /persona natural/);
  assert.match(LANDING.en.pasos[0][1], /individual/);
  assert.match(LANDING.es.aviso, /Si tu solicitud no puede aprobarse/);
  assert.match(LANDING.en.aviso, /If your request cannot be approved/);
  for (const T of [LANDING.es, LANDING.en]) assert.doesNotMatch(JSON.stringify(T), /precio final|final price/i);
});

/* ---------- Correcciones C-1, C-5 y C-6 (revisión de Dirección) ---------- */
const INTERNO = "podcastdelmigrante@gmail.com";
const paraCliente = (correo) => sent.filter((m) => (m.body.to || []).includes(correo));
const internos = () => sent.filter((m) => (m.body.to || []).includes(INTERNO));

test("C-1: el cliente y el equipo reciben la MISMA fecha y hora de vencimiento (hora de Alberta)", async () => {
  const r = await alta();
  assert.equal(r.status, 201);
  const l = row("SELECT expires_at FROM billing_payment_links ORDER BY rowid DESC LIMIT 1");
  const fecha = fechaVencimiento(l.expires_at, "es");
  assert.match(fecha, /^\d{1,2} de [a-z]+ de \d{4}.*\d{1,2}:\d{2}.*\(hora de Alberta\)$/);
  const copia = paraCliente("ana@example.com").find((m) => /enlace de pago/i.test(m.body.subject));
  const aviso = internos().find((m) => /INICIADA/.test(m.body.subject));
  assert.ok(copia && aviso);
  assert.ok(copia.body.text.includes(`El enlace vence el ${fecha}.`), copia.body.text);
  assert.ok(aviso.body.text.includes(`Vence el ${fecha},`), aviso.body.text);
  assert.doesNotMatch(aviso.body.text, /vence \d{4}-\d{2}-\d{2}/, "ya no usa la fecha UTC");
  /* Un vencimiento a las 03:30 UTC del día 9 es el día 8 en Alberta, para ambos. */
  assert.match(fechaVencimiento("2027-01-09T03:30:00Z", "es"), /^8 de enero de 2027/);
  assert.match(fechaVencimiento("2027-01-09T03:30:00Z", "en"), /^January 8, 2027.*\(Alberta time\)$/);
});

test("C-5: la lista de perfiles especiales coincide con los datos públicos de BIZ-001 a BIZ-005 y con la migración 0006", () => {
  const c = {};
  vm.createContext(c);
  vm.runInContext(readFileSync(new URL("../js/businesses.js", import.meta.url), "utf8") + ";globalThis.__B = BUSINESSES;", c);
  const mig = readFileSync(new URL("../db/directorio/0006_facturacion.sql", import.meta.url), "utf8");
  const protegidos = [...mig.matchAll(/\('(BIZ-\d{3})', '(fundador|cortesia|institucional)'/g)].map((m) => m[1]);
  assert.deepEqual(PERFILES_ESPECIALES.map((p) => p.id), protegidos);
  for (const p of PERFILES_ESPECIALES) {
    const b = c.__B.find((x) => x.id === p.id);
    assert.ok(b, p.id);
    assert.ok(p.nombres.includes(b.name), `${p.id}: nombre`);
    if (b.representative) assert.ok(p.nombres.includes(b.representative), `${p.id}: representante`);
    if (b.email) assert.ok(p.correos.includes(b.email.toLowerCase()), `${p.id}: correo`);
  }
});

test("C-5: una coincidencia con un perfil especial (correo, nombre o responsable) va a revisión humana: sin solicitud, sin enlace, con aviso interno", async () => {
  const casos = [
    [{ name: "Tomas Velasquez", email: "tomas.otro@example.com" }, "BIZ-001", "nombre"],
    [{ name: "Latino Eventos", representative: "hector rivero", email: "h.otro@example.com" }, "BIZ-003", "responsable"],
    [{ name: "Otro Negocio", email: "SantaLatinoON@gmail.com" }, "BIZ-003", "correo"],
    [{ name: "1JuanRomero1", email: "jr.otro@example.com" }, "BIZ-004", "nombre"],
  ];
  let ip = 10;
  for (const [over, id, por] of casos) {
    sent.length = 0;
    const r = await alta(datos(over), { ip: `198.51.100.${ip++}` });
    assert.equal(r.status, 202, JSON.stringify(over));
    assert.equal(r.body.estado, "revisa_correo");
    assert.equal(r.body.siguiente, undefined, "sin enlace de pago");
    const aviso = internos().find((m) => /revisión manual/.test(m.body.subject));
    assert.ok(aviso, "aviso interno");
    assert.match(aviso.body.text, new RegExp(`posible perfil especial ${id} \\(coincidencia por ${por}\\); revisión humana`));
    assert.match(aviso.body.text, /Contacto: .* · .*@/);
    assert.match(aviso.body.text, /No se generó ningún enlace de pago nuevo/);
  }
  assert.equal(n("SELECT COUNT(*) AS n FROM business_applications"), 0);
  assert.equal(n("SELECT COUNT(*) AS n FROM billing_payment_links"), 0);
  assert.equal(n("SELECT COUNT(*) AS n FROM business_memberships"), 0);
  /* Nombres parecidos pero distintos siguen el camino normal. */
  assert.equal(perfilEspecial({ name: "Santa Latina Bakery", representative: "Ana Pérez", email: "x@example.com" }), null);
  assert.equal((await alta(datos({ name: "Santa Latina Bakery" }), { ip: "198.51.100.50" })).status, 201);
});

test("C-6: el límite por conexión vale también para correos que ya son clientes (D1: solicitudes nuevas)", async () => {
  /* Un cliente con suscripción vigente. */
  assert.equal((await alta(datos({ email: "cliente@example.com", name: "Cliente SA" }), { ip: "192.0.2.1" })).status, 201);
  const m = row("SELECT id FROM business_memberships LIMIT 1");
  db._db.prepare("INSERT INTO billing_subscriptions (stripe_subscription_id, membership_id, stripe_customer_id, status, livemode, created_at, updated_at) VALUES ('sub_c6', ?, 'cus_c6', 'active', 0, 'x', 'x')").run(m.id);
  /* Otra conexión agota su cupo con solicitudes nuevas... */
  for (let i = 0; i < 5; i++) assert.equal((await alta(datos({ email: `n${i}@example.com`, name: `Negocio ${i}` }), { ip: "192.0.2.99" })).status, 201);
  /* ...y ya no puede consultar el correo del cliente: la misma respuesta 429 que cualquiera. */
  const r = await alta(datos({ email: "cliente@example.com", name: "Cliente SA" }), { ip: "192.0.2.99" });
  assert.equal(r.status, 429);
  assert.equal(r.body.code, "limite");
});

test("C-6: cada respuesta gasta el cupo de la conexión (contador por hora) y a un titular le llega como máximo un correo de cada tipo al día", async () => {
  const guardado = globalThis.caches;
  const mem = new Map();
  globalThis.caches = { default: { match: async (k) => (mem.has(k.url) ? new Response(mem.get(k.url)) : undefined), put: async (k, r) => { mem.set(k.url, await r.text()); } } };
  try {
    assert.equal((await alta(datos({ email: "cliente@example.com", name: "Cliente SA" }), { ip: "192.0.2.1" })).status, 201);
    const m = row("SELECT id FROM business_memberships LIMIT 1");
    db._db.prepare("INSERT INTO billing_subscriptions (stripe_subscription_id, membership_id, stripe_customer_id, status, livemode, created_at, updated_at) VALUES ('sub_c6b', ?, 'cus_c6b', 'active', 0, 'x', 'x')").run(m.id);
    sent.length = 0;
    /* Cinco consultas del correo del cliente con nombres distintos: 202, pero a él le llega UN solo correo (misma clave de idempotencia). */
    for (let i = 0; i < 5; i++) assert.equal((await alta(datos({ email: "cliente@example.com", name: `Nombre ${i}` }), { ip: "192.0.2.77" })).status, 202);
    const claves = new Set(paraCliente("cliente@example.com").map((x) => x.headers["Idempotency-Key"]));
    assert.equal(claves.size, 1, "un solo correo «portal» al día por dirección");
    /* La sexta consulta desde esa conexión, sea o no de un cliente: 429. */
    assert.equal((await alta(datos({ email: "cliente@example.com", name: "Nombre 6" }), { ip: "192.0.2.77" })).status, 429);
    assert.equal((await alta(datos({ email: "nuevo@example.com", name: "Nuevo" }), { ip: "192.0.2.77" })).status, 429);
    /* Otra conexión no se ve afectada. */
    assert.equal((await alta(datos({ email: "nuevo@example.com", name: "Nuevo" }), { ip: "192.0.2.78" })).status, 201);
  } finally {
    if (guardado === undefined) delete globalThis.caches;
    else globalThis.caches = guardado;
  }
});
