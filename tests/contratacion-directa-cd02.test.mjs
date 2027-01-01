/*
  CD-02 · Contratación directa: formulario /contratar, alta, duplicados,
  recuperación, portal, interruptor, vista previa y garantías públicas.
  Sin red: D1 en memoria (node:sqlite, migraciones 0001–0009) y Turnstile y
  Resend simulados. Stripe no interviene: CD-02 no crea objetos en Stripe.
  node --no-warnings --test tests/contratacion-directa-cd02.test.mjs
*/
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { fakeD1, fakeEnv, installFetch } from "./helpers/fake-cloudflare.mjs";
import * as A from "../functions/_lib/contratacion-alta.js";
import { onRequestPost as enviar } from "../functions/contratar/enviar.js";
import { onRequestGet as config } from "../functions/contratar/config.js";
import * as C from "../js/directorio/contratar-core.js";
import * as P from "../functions/_lib/pagos.js";
import { enlacePorToken, condiciones, settings } from "../functions/_lib/pagos.js";
import { contratacionStatus, landingDirecta, destinoPruebas, DESTINO_DISPONIBLE } from "../functions/_lib/contratacion-env.js";
import { transformar, TEXTOS as TL } from "../functions/_lib/contratacion-landing.js";

const fakeKey = (kind, mode) => [kind, mode, "PRUEBAfalsa" + "0".repeat(16)].join("_");
const SITE = "https://podcastdelmigrante.com";
let F, env, db;
const row = (sql, ...a) => db._db.prepare(sql).get(...a);
const n = (sql, ...a) => row(sql, ...a).n;

function entorno(over = {}) {
  const d = fakeD1();
  return fakeEnv({
    DIRECTORIO_DB: d, PAGOS_DB: d,
    STRIPE_SECRET_KEY: fakeKey("rk", "test"), STRIPE_WEBHOOK_SECRET: ["whsec", "pruebaLocal123"].join("_"), STRIPE_PRICE_ID: "price_TEST2499CAD",
    PAGOS_ABIERTOS: "1", PAGOS_MODO: "test", CONTRATACION_DIRECTA: "1", CONTRATACION_DIRECTA_EN: "1", CONTRATACION_DIRECTA_PRUEBAS: "1",
    STRIPE_PORTAL_LOGIN_URL: "https://billing.stripe.com/p/login/test_PORTAL",
    ...over,
  });
}
let clave = 0;
const datos = (over = {}) => ({
  lang: "es", tipo: "empresa", name: "Sabores de Mi Tierra", representative: "Ana Pérez", email: "ana@example.com",
  province: "Alberta", city: "Calgary", category: "eventos-celebraciones", declaracion: true, consentData: true, autorizaCobros: true,
  "cf-turnstile-response": "token-ok", idempotencyKey: "clave-prueba-" + String(++clave).padStart(8, "0"), ...over,
});
function peticion(body, { ip = "203.0.113.7", origin = SITE, url = SITE + "/contratar/enviar", headers = {} } = {}) {
  return new Request(url, { method: "POST", headers: { "Content-Type": "application/json", Origin: origin, "CF-Connecting-IP": ip, ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) });
}
async function post(body, opts) {
  const r = await enviar({ request: peticion(body, opts), env: opts && opts.env ? opts.env : env });
  return { status: r.status, body: await r.json(), headers: r.headers };
}
const token = (siguiente) => /^\/pago#t=([A-Za-z0-9_-]{32})$/.exec(siguiente)[1];

beforeEach(() => {
  F = installFetch();
  env = entorno();
  db = env.PAGOS_DB;
});
afterEach(() => F.restore());

/* ---------- Interruptor ---------- */
test("interruptor: apagado por defecto, en producción (PAGOS_MODO=live) el destino de pruebas no existe y DESTINO_DISPONIBLE sigue en false", async () => {
  assert.equal(DESTINO_DISPONIBLE, false);
  assert.equal(destinoPruebas({ CONTRATACION_DIRECTA_PRUEBAS: "1", PAGOS_MODO: "live" }), false);
  assert.equal(destinoPruebas({ CONTRATACION_DIRECTA_PRUEBAS: "1", PAGOS_MODO: "test" }), true);
  /* Producción con todas las variables encendidas por error: sigue cerrado */
  const prod = entorno({ PAGOS_MODO: "live", STRIPE_SECRET_KEY: fakeKey("rk", "live") });
  assert.equal(A.contratacionAbierta(prod, "es").abierta, false);
  assert.equal(landingDirecta(prod, "es"), false);
  /* Cerrada, ni siquiera valida: 503 con cualquier cuerpo */
  assert.equal((await post({ lang: "es" }, { env: entorno({ CONTRATACION_DIRECTA: undefined }) })).status, 503);
  for (const v of [{}, { CONTRATACION_DIRECTA: "0" }, { CONTRATACION_DIRECTA: "si" }]) {
    const e = entorno({ CONTRATACION_DIRECTA: undefined, ...v });
    const r = await post(datos(), { env: e });
    assert.equal(r.status, 503);
    assert.equal(r.body.code, "no_disponible");
    assert.equal(n("SELECT COUNT(*) AS n FROM business_applications"), 0);
  }
});

test("interruptor: sin ventas abiertas, sin la versión inglesa habilitada o sin configuración → 503 sin escribir nada", async () => {
  for (const [over, lang] of [[{ PAGOS_ABIERTOS: "piloto" }, "es"], [{ PAGOS_ABIERTOS: undefined }, "es"], [{ CONTRATACION_DIRECTA_EN: undefined }, "en"], [{ TURNSTILE_SECRET_KEY: undefined }, "es"], [{ CONTRATACION_DIRECTA_PRUEBAS: undefined }, "es"]]) {
    const e = entorno(over);
    const r = await post(datos({ lang }), { env: e });
    assert.equal(r.status, 503, JSON.stringify(over));
    assert.equal(e.PAGOS_DB._db.prepare("SELECT COUNT(*) AS n FROM business_applications").get().n, 0);
  }
});

test("migración 0009 ausente (base de producción actual): 503 sin escribir nada; con 0009 el esquema está listo", async () => {
  const sin = fakeD1({ skip: ["0009_contratacion_directa.sql"] });
  const e = entorno({ PAGOS_DB: sin, DIRECTORIO_DB: sin });
  assert.equal(await A.esquemaListo(sin), false);
  const r = await post(datos(), { env: e });
  assert.equal(r.status, 503);
  assert.equal(sin._db.prepare("SELECT COUNT(*) AS n FROM business_applications").get().n, 0);
  assert.equal(await A.esquemaListo(db), true);
});

test("migración 0009: solo ADD COLUMN e índices; sin UPDATE, DELETE, DROP ni tablas billing_*", () => {
  const sql = readFileSync(new URL("../db/directorio/0009_contratacion_directa.sql", import.meta.url), "utf8").replace(/--.*$/gm, "");
  assert.doesNotMatch(sql, /\b(UPDATE|DELETE|DROP|INSERT|REPLACE)\b/i);
  assert.doesNotMatch(sql, /billing_/i);
  const sentencias = sql.split(";").map((s) => s.trim()).filter(Boolean);
  for (const s of sentencias) assert.match(s, /^(ALTER TABLE business_applications ADD COLUMN \w+ TEXT|CREATE (UNIQUE )?INDEX IF NOT EXISTS)/, s);
  /* Las filas históricas no cambian: la migración se aplica sobre una base con datos */
  const d = fakeD1({ skip: ["0009_contratacion_directa.sql"] });
  d._db.prepare(`INSERT INTO business_applications (id, idempotency_key, created_at, updated_at, name, category, city, province, representative, summary, email, image_kind, image_key, image_type, image_bytes, consent_version, consent_at) VALUES ('SOL-20261201-AAAAAA','k','2026-12-01','2026-12-01','N','c','Calgary','Alberta','R','S','a@b.co','logo','x','image/png',1,'v','2026-12-01')`).run();
  const antes = JSON.stringify(d._db.prepare("SELECT * FROM business_applications").all());
  d._db.exec(readFileSync(new URL("../db/directorio/0009_contratacion_directa.sql", import.meta.url), "utf8"));
  const despues = d._db.prepare("SELECT * FROM business_applications").all()[0];
  for (const [k, v] of Object.entries(JSON.parse(antes)[0])) assert.equal(despues[k], v);
  assert.equal(despues.canal, null);
});

/* ---------- Alta correcta ---------- */
test("alta: crea UNA solicitud en_revision (canal directo), UNA membresía PREMIUM_PAID y UN enlace válido; el token solo va en el fragmento", async () => {
  const r = await post(datos());
  assert.equal(r.status, 201);
  assert.match(r.body.siguiente, /^\/pago#t=[A-Za-z0-9_-]{32}$/);
  const app = row("SELECT * FROM business_applications");
  assert.equal(app.status, "en_revision");
  assert.equal(app.canal, "directo");
  assert.equal(app.lang, "es");
  assert.equal(app.contratante_tipo, "empresa");
  assert.equal(app.admission_version, C.ADMISSION_VERSION);
  assert.equal(app.consent_version, "directorio-2026-11-v4");
  assert.equal(app.materials_received_at, null);
  assert.equal(app.ref_code, null);
  assert.deepEqual([app.summary, app.image_key, app.image_bytes], ["", "", 0]);
  assert.equal(n("SELECT COUNT(*) AS n FROM business_memberships WHERE plan = 'PREMIUM_PAID' AND status = 'en_revision'"), 1);
  assert.equal(n("SELECT COUNT(*) AS n FROM billing_payment_links WHERE status = 'pendiente'"), 1);
  /* El enlace funciona en /pago (lectura de las condiciones vigentes, sin Stripe) */
  const l = await enlacePorToken(db, token(r.body.siguiente));
  assert.equal(l.estado, "valido");
  assert.equal(l.link.business_name, "Sabores de Mi Tierra");
  /* El token nunca se guarda en claro */
  assert.equal(n("SELECT COUNT(*) AS n FROM billing_payment_links WHERE token_sha256 = ?", token(r.body.siguiente)), 0);
  /* CD-03: dos correos en el alta: la copia del MISMO enlace al cliente y el aviso interno «INICIADA · pago pendiente» */
  assert.equal(F.sent.length, 2);
  const copia = F.sent.find((m) => m.body.to[0] === "ana@example.com");
  assert.match(copia.body.subject, /Tu enlace de pago/);
  assert.equal(/\/pago#t=([A-Za-z0-9_-]{32})/.exec(copia.body.text)[1], token(r.body.siguiente), "la copia lleva el mismo enlace de la pantalla");
  const interno = F.sent.find((m) => m.body.to[0] === "podcastdelmigrante@gmail.com");
  assert.match(interno.body.subject, /INICIADA · pago PENDIENTE/);
  assert.match(interno.body.text, /NO es un pago confirmado/);
  assert.equal(r.headers.get("Cache-Control"), "no-store");
});

test("contratantes: empresa, profesional, independiente y persona natural (sin actividad comercial) completan el alta; cada uno con su declaración", async () => {
  const tipos = ["empresa", "profesional", "independiente", "persona"];
  for (const [i, tipo] of tipos.entries()) {
    const r = await post(datos({ tipo, name: `Nombre ${tipo}`, email: `c${i}@example.com`, category: "otra", categoryOther: tipo === "persona" ? "Presencia personal" : "Servicios" }), { ip: `198.51.100.${i + 1}` });
    assert.equal(r.status, 201, tipo);
  }
  assert.deepEqual(db._db.prepare("SELECT contratante_tipo AS t FROM business_applications ORDER BY t").all().map((x) => x.t), [...tipos].sort());
  for (const lang of ["es", "en"]) {
    const T = C.TEXTOS[lang];
    for (const t of tipos) {
      assert.ok(T.declaracion[t] && T.nombre[t] && T.tipos[t], `${lang} ${t}`);
      assert.doesNotMatch(T.declaracion[t] + T.nombre[t][0] + T.tipos[t].ayuda, /debe estar constituida|must be incorporated|GST|HST|número de empresa|business number|razón social/i);
    }
    assert.match(T.declaracion.persona, lang === "es" ? /a título personal/ : /personal capacity/);
    assert.doesNotMatch(T.declaracion.persona, /negocio|business operates/);
  }
});

test("validación: los 6 datos, tipo, declaración y autorización son obligatorios, en el idioma del formulario; campos desconocidos (ref, utm) se descartan", async () => {
  const r = await post(datos({ name: "", email: "no-es-correo", province: "Texas", category: "x", declaracion: false, consentData: false, autorizaCobros: false, tipo: "", representative: "", city: "" }));
  assert.equal(r.status, 400);
  assert.deepEqual(Object.keys(r.body.errors).sort(), ["autorizaCobros", "category", "city", "consentData", "declaracion", "email", "name", "province", "representative", "tipo"]);
  const en = await post(datos({ lang: "en", city: "" }));
  assert.equal(en.body.errors.city, "Enter the city.");
  assert.equal((await post(datos({ category: "otra", categoryOther: "" }))).body.errors.categoryOther, "Indica a qué te dedicas.");
  assert.equal((await post(datos({ name: "x".repeat(121) }))).status, 400);
  assert.equal((await post(datos({ idempotencyKey: "corta" }))).status, 400);
  const ok = await post(datos({ ref: "REP-007", ref_code: "REP-007", utm_source: "x" }));
  assert.equal(ok.status, 201);
  assert.equal(row("SELECT ref_code FROM business_applications").ref_code, null);
});

test("formato: solo POST JSON ≤ 16 KB desde el sitio (Origin); otro origen → 403", async () => {
  assert.equal((await post(datos(), { origin: "https://evil.example" })).status, 403);
  assert.equal((await post(datos(), { origin: "" })).status, 403);
  assert.equal((await post("{malo")).status, 400);
  assert.equal((await post(JSON.stringify({ ...datos(), relleno: "x".repeat(17000) }))).status, 413);
  const r = await enviar({ request: new Request(SITE + "/contratar/enviar", { method: "POST", headers: { "Content-Type": "text/plain", Origin: SITE }, body: "a" }), env });
  assert.equal(r.status, 415);
  assert.equal(n("SELECT COUNT(*) AS n FROM business_applications"), 0);
});

test("antirrobots: Turnstile obligatorio (sin token, inválido o caído) y campo trampa sin efectos", async () => {
  assert.equal((await post(datos({ "cf-turnstile-response": "" }))).status, 403);
  assert.equal((await post(datos({ "cf-turnstile-response": "token-malo" }))).status, 403);
  const trampa = await post(datos({ company_website: "http://spam.example" }));
  assert.equal(trampa.status, 202);
  assert.equal(trampa.body.estado, "revisa_correo");
  F.restore();
  F = installFetch({ turnstileDown: true });
  assert.equal((await post(datos())).status, 503);
  assert.equal(n("SELECT COUNT(*) AS n FROM business_applications"), 0);
  assert.equal(F.sent.length, 0);
});

test("límites: 5 solicitudes nuevas por IP y hora, 3 por correo y día → 429", async () => {
  for (let i = 0; i < 5; i++) assert.equal((await post(datos({ name: `Negocio ${i}`, email: `ip${i}@example.com` }))).status, 201);
  assert.equal((await post(datos({ name: "Negocio 6", email: "ip6@example.com" }))).status, 429);
  for (let i = 0; i < 3; i++) assert.equal((await post(datos({ name: `Otro ${i}`, email: "mismo@example.com" }), { ip: `192.0.2.${i + 1}` })).status, 201);
  assert.equal((await post(datos({ name: "Otro 4", email: "mismo@example.com" }), { ip: "192.0.2.9" })).status, 429);
});

/* ---------- Duplicados y simultaneidad ---------- */
test("doble clic / dos pestañas (misma clave, peticiones SIMULTÁNEAS): 1 solicitud, 1 membresía y 1 enlace válido", async () => {
  const d = fakeD1({ latencia: () => Math.random() * 6 });
  env = entorno({ PAGOS_DB: d, DIRECTORIO_DB: d });
  db = d;
  const body = datos();
  const rs = await Promise.all(Array.from({ length: 6 }, () => post(body)));
  const ok = rs.filter((r) => r.status === 201);
  assert.ok(ok.length >= 1);
  for (const r of rs) assert.ok([201, 409].includes(r.status), String(r.status));
  assert.equal(n("SELECT COUNT(*) AS n FROM business_applications"), 1);
  assert.equal(n("SELECT COUNT(*) AS n FROM business_memberships"), 1);
  assert.equal(n("SELECT COUNT(*) AS n FROM billing_payment_links WHERE status = 'pendiente'"), 1);
});

test("envíos SIMULTÁNEOS con claves distintas y el mismo correo y negocio: el índice único deja una sola solicitud y un solo enlace", async () => {
  const d = fakeD1({ latencia: () => Math.random() * 6 });
  env = entorno({ PAGOS_DB: d, DIRECTORIO_DB: d });
  db = d;
  const rs = await Promise.all(Array.from({ length: 6 }, (_, i) => post(datos(), { ip: `203.0.113.${20 + i}` })));
  for (const r of rs) assert.ok([201, 202, 409].includes(r.status), String(r.status));
  assert.equal(n("SELECT COUNT(*) AS n FROM business_applications"), 1);
  assert.equal(n("SELECT COUNT(*) AS n FROM business_memberships"), 1);
  assert.ok(n("SELECT COUNT(*) AS n FROM billing_payment_links WHERE status = 'pendiente'") <= 1);
  /* Directamente en la base: una segunda solicitud directa abierta con el mismo correo y negocio es imposible */
  assert.throws(() => d._db.prepare(`INSERT INTO business_applications (id, idempotency_key, created_at, updated_at, status, name, category, city, province, representative, summary, email, image_kind, image_key, image_type, image_bytes, consent_version, consent_at, canal) VALUES ('SOL-20261230-ZZZZZZ','otra-clave-123456','x','x','en_revision','SABORES DE MI TIERRA','c','Calgary','Alberta','R','','ana@example.com','logo','','',0,'v','x','directo')`).run(), /UNIQUE/);
});

test("reintento del mismo navegador (misma clave y conexión) pasados 20 s: el MISMO enlace regenerado; el anterior queda revocado (nunca dos válidos)", async () => {
  const body = datos();
  const r1 = await post(body);
  db._db.prepare("UPDATE billing_payment_links SET created_at = ?").run(new Date(Date.now() - 60e3).toISOString());
  db._db.prepare("UPDATE business_applications SET created_at = ?").run(new Date(Date.now() - 60e3).toISOString());
  const r2 = await post(body);
  assert.equal(r2.status, 201);
  assert.equal(r2.body.requestId, r1.body.requestId);
  assert.notEqual(token(r2.body.siguiente), token(r1.body.siguiente));
  assert.equal((await enlacePorToken(db, token(r1.body.siguiente))).estado !== "valido", true);
  assert.equal((await enlacePorToken(db, token(r2.body.siguiente))).estado, "valido");
  assert.equal(n("SELECT COUNT(*) AS n FROM business_memberships"), 1);
  assert.equal(n("SELECT COUNT(*) AS n FROM billing_payment_links WHERE status = 'pendiente'"), 1);
});

test("la misma clave desde OTRA conexión no recibe el enlace en pantalla (solo por correo a la dirección de la solicitud)", async () => {
  const body = datos();
  await post(body);
  F.sent.length = 0;
  db._db.prepare("UPDATE billing_payment_links SET created_at = ?").run(new Date(Date.now() - 11 * 60e3).toISOString());
  const r = await post(body, { ip: "198.51.100.99" });
  assert.equal(r.status, 202);
  assert.equal(r.body.estado, "revisa_correo");
  assert.equal(r.body.siguiente, undefined);
  assert.equal(F.sent.length, 1);
  assert.deepEqual(F.sent[0].body.to, ["ana@example.com"]);
});

/* ---------- Recuperación de contrataciones abandonadas ---------- */
test("recuperación: contratación abandonada (mismo correo y negocio, otro navegador) → correo con el enlace regenerado en la MISMA solicitud y membresía; pantalla neutral", async () => {
  const r1 = await post(datos());
  const appId = r1.body.requestId;
  F.sent.length = 0;
  db._db.prepare("UPDATE billing_payment_links SET created_at = ?").run(new Date(Date.now() - 2 * 3600e3).toISOString());
  const r2 = await post(datos({ name: "sabores de mi tierra" }), { ip: "198.51.100.5" });
  assert.equal(r2.status, 202);
  assert.equal(r2.body.siguiente, undefined);
  assert.equal(n("SELECT COUNT(*) AS n FROM business_applications"), 1);
  assert.equal(n("SELECT COUNT(*) AS n FROM business_memberships"), 1);
  assert.equal(n("SELECT COUNT(*) AS n FROM billing_payment_links WHERE status = 'pendiente'"), 1);
  assert.equal(n("SELECT COUNT(*) AS n FROM billing_payment_links WHERE status = 'revocado'"), 1);
  assert.equal((await enlacePorToken(db, token(r1.body.siguiente))).estado !== "valido", true);
  assert.equal(F.sent.length, 1);
  const m = F.sent[0].body;
  assert.deepEqual(m.to, ["ana@example.com"]);
  assert.match(m.subject, /Continúa tu contratación/);
  const t = /\/pago#t=([A-Za-z0-9_-]{32})/.exec(m.text)[1];
  const l = await enlacePorToken(db, t);
  assert.equal(l.estado, "valido");
  assert.equal(l.link.application_id, appId);
});

test("recuperación con límites: no más de un enlace nuevo cada 10 minutos ni 3 al día por membresía (evita revocar una y otra vez el enlace de otro)", async () => {
  await post(datos());
  F.sent.length = 0;
  /* Menos de 10 minutos: no se regenera ni se envía nada */
  const r = await post(datos(), { ip: "198.51.100.5" });
  assert.equal(r.status, 202);
  assert.equal(F.sent.length, 0);
  assert.equal(n("SELECT COUNT(*) AS n FROM billing_payment_links"), 1);
  /* 3 enlaces en el día: no más */
  for (let i = 0; i < 4; i++) {
    db._db.prepare("UPDATE billing_payment_links SET created_at = ?").run(new Date(Date.now() - 11 * 60e3).toISOString());
    await post(datos(), { ip: `198.51.100.${10 + i}` });
  }
  assert.equal(n("SELECT COUNT(*) AS n FROM billing_payment_links"), 3);
  assert.equal(n("SELECT COUNT(*) AS n FROM billing_payment_links WHERE status = 'pendiente'"), 1);
});

/* ---------- Portal de Stripe: nunca por escribir un correo ---------- */
function solicitudPublicada(id, email, name) {
  db._db.prepare(`INSERT INTO business_applications (id, idempotency_key, created_at, updated_at, status, name, category, city, province, representative, summary, email, image_kind, image_key, image_type, image_bytes, consent_version, consent_at) VALUES (?, ?, 'x', 'x', 'publicada', ?, 'c', 'Calgary', 'Alberta', 'R', 'Reseña', ?, 'logo', 'k', 'image/png', 1, 'v', 'x')`).run(id, "k-" + id, name, email);
}
async function conSuscripcion(email = "ana@example.com") {
  const r = await post(datos({ email }));
  const m = row("SELECT id FROM business_memberships");
  db._db.prepare("UPDATE billing_payment_links SET status = 'usado', used_at = ?").run(new Date().toISOString());
  db._db.prepare(`INSERT INTO billing_subscriptions (stripe_subscription_id, membership_id, stripe_customer_id, status, livemode, created_at, updated_at) VALUES ('sub_1', ?, 'cus_1', 'active', 0, ?, ?)`).run(m.id, new Date().toISOString(), new Date().toISOString());
  return r;
}

test("portal: con una suscripción vigente, la pantalla NO muestra el portal ni datos de la cuenta; el acceso va solo por correo y Stripe exige un código", async () => {
  await conSuscripcion();
  F.sent.length = 0;
  const otro = await post(datos({ name: "Otro negocio" }), { ip: "198.51.100.77" });
  assert.equal(otro.status, 202);
  const crudo = JSON.stringify(otro.body);
  assert.doesNotMatch(crudo, /stripe|portal|billing|sub_|cus_|SOL-/i);
  assert.equal(F.sent.length, 1);
  assert.deepEqual(F.sent[0].body.to, ["ana@example.com"]);
  assert.match(F.sent[0].body.text, /billing\.stripe\.com\/p\/login/);
  assert.match(F.sent[0].body.text, /código/);
  assert.equal(n("SELECT COUNT(*) AS n FROM business_applications"), 1);
  assert.equal(n("SELECT COUNT(*) AS n FROM billing_payment_links WHERE status = 'pendiente'"), 0);
});

test("anti-enumeración: un correo con suscripción, uno con contratación abandonada y uno protegido reciben la MISMA respuesta en pantalla", async () => {
  await conSuscripcion("sub@example.com");
  await post(datos({ email: "aband@example.com", name: "Abandonado" }), { ip: "192.0.2.50" });
  db._db.prepare("UPDATE billing_payment_links SET created_at = ? WHERE status = 'pendiente'").run(new Date(Date.now() - 3600e3).toISOString());
  solicitudPublicada("SOL-20261101-GIFTAA", "gift@example.com", "Cortesía previa");
  db._db.prepare(`INSERT INTO business_memberships (id, plan, status, business_name, application_id, business_id, created_at, updated_at) VALUES ('MEM-GIFT', 'PREMIUM_GIFT', 'activa', 'Cortesía', 'SOL-20261101-GIFTAA', 'BIZ-003', 'x', 'x')`).run();
  const rs = [];
  for (const [email, name] of [["sub@example.com", "Uno"], ["aband@example.com", "Abandonado"], ["gift@example.com", "Cortesía"]]) rs.push(await post(datos({ email, name }), { ip: "198.51.100.200" }));
  for (const r of rs) {
    assert.equal(r.status, 202);
    assert.deepEqual(Object.keys(r.body).sort(), ["estado", "mensaje", "ok"]);
  }
  assert.equal(new Set(rs.map((r) => JSON.stringify(r.body))).size, 1);
});

test("perfiles protegidos y cortesías (BIZ-001…005, PREMIUM_GIFT): nunca reciben un enlace; aviso interno para la venta asistida", async () => {
  solicitudPublicada("SOL-20261101-FUNDAA", "fundador@example.com", "Fundador previo");
  db._db.prepare(`INSERT INTO business_memberships (id, plan, status, business_name, application_id, business_id, created_at, updated_at) VALUES ('MEM-F1', 'PREMIUM_PAID', 'activa', 'Fundador', 'SOL-20261101-FUNDAA', 'BIZ-001', 'x', 'x')`).run();
  const r = await post(datos({ email: "fundador@example.com", name: "Fundador" }));
  assert.equal(r.status, 202);
  assert.equal(n("SELECT COUNT(*) AS n FROM business_applications WHERE canal = 'directo'"), 0);
  assert.equal(n("SELECT COUNT(*) AS n FROM billing_payment_links WHERE status = 'pendiente'"), 0);
  assert.ok(F.sent.some((m) => m.body.to[0] === "podcastdelmigrante@gmail.com" && /revisión manual/.test(m.body.subject)));
});

test("venta asistida intacta: una solicitud abierta del formulario actual con el mismo correo y negocio no se duplica ni recibe enlace automático", async () => {
  db._db.prepare(`INSERT INTO business_applications (id, idempotency_key, created_at, updated_at, status, name, category, city, province, representative, summary, email, image_kind, image_key, image_type, image_bytes, consent_version, consent_at, notes) VALUES ('SOL-20261229-ASISTI','k-asistida','x','x','pendiente','Sabores de Mi Tierra','c','Calgary','Alberta','R','Reseña','ana@example.com','logo','solicitudes/x.png','image/png',10,'v','x','Plan solicitado: Plan Premium')`).run();
  const r = await post(datos());
  assert.equal(r.status, 202);
  assert.equal(n("SELECT COUNT(*) AS n FROM business_applications"), 1);
  assert.equal(n("SELECT COUNT(*) AS n FROM business_memberships"), 0);
  assert.equal(row("SELECT status FROM business_applications").status, "pendiente");
  /* El enlace asistido (panel → crearEnlacePago) sigue funcionando para esa solicitud */
  db._db.prepare("UPDATE business_applications SET status = 'en_revision'").run();
  const l = await P.crearEnlacePago(db, { applicationId: "SOL-20261229-ASISTI", actor: "admin@example.com" });
  assert.equal((await enlacePorToken(db, l.token)).estado, "valido");
});

/* ---------- Vista previa privada ---------- */
test("vista previa de revisión (solo *.podcastdelmigrante.pages.dev + ?vista): valida y responde «simulado» sin base de datos, Turnstile, correo ni enlace", async () => {
  const host = "https://claude-cd02-contratacion-directa.podcastdelmigrante.pages.dev";
  const apagado = entorno({ CONTRATACION_DIRECTA: undefined, CONTRATACION_DIRECTA_PRUEBAS: undefined });
  const r = await post(datos({ "cf-turnstile-response": "" }), { env: apagado, origin: host, url: host + "/contratar/enviar?vista=contratacion-directa" });
  assert.equal(r.status, 200);
  assert.equal(r.body.simulado, true);
  assert.equal(apagado.PAGOS_DB._db.prepare("SELECT COUNT(*) AS n FROM business_applications").get().n, 0);
  assert.equal(F.sent.length, 0);
  const malo = await post(datos({ email: "x" }), { env: apagado, origin: host, url: host + "/contratar/enviar?vista=contratacion-directa" });
  assert.equal(malo.status, 400);
  /* En el dominio de producción, ?vista no hace nada: sigue cerrado */
  const prod = await post(datos(), { env: apagado, url: SITE + "/contratar/enviar?vista=contratacion-directa" });
  assert.equal(prod.status, 503);
  for (const h of ["https://podcastdelmigrante.pages.dev", "https://evil.pages.dev"]) {
    const x = await post(datos(), { env: apagado, origin: h, url: h + "/contratar/enviar?vista=contratacion-directa" });
    assert.notEqual(x.status, 200, h);
  }
});

test("/contratar/config: cerrado por defecto y en producción; abierto en pruebas; la vista previa no expone la clave de Turnstile", async () => {
  const get = async (e, u) => (await config({ request: new Request(u), env: e })).json();
  assert.equal((await get(entorno({ CONTRATACION_DIRECTA: undefined }), SITE + "/contratar/config?lang=es")).abierta, false);
  assert.equal((await get(entorno({ PAGOS_MODO: "live", STRIPE_SECRET_KEY: fakeKey("rk", "live") }), SITE + "/contratar/config?lang=es")).abierta, false);
  const ok = await get(env, SITE + "/contratar/config?lang=en");
  assert.equal(ok.abierta, true);
  assert.equal(ok.turnstileSiteKey, env.TURNSTILE_SITE_KEY);
  const vista = await get(entorno({ CONTRATACION_DIRECTA: undefined }), "https://claude-x.podcastdelmigrante.pages.dev/contratar/config?lang=es&vista=contratacion-directa");
  assert.deepEqual([vista.abierta, vista.vista, vista.turnstileSiteKey], [true, true, ""]);
});

test("modo piloto: solo con un código de invitación cuyo SHA-256 esté en CONTRATACION_PILOTO", async () => {
  const codigo = "invitacion-piloto-0001";
  const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(codigo)))].map((x) => x.toString(16).padStart(2, "0")).join("");
  env = entorno({ CONTRATACION_DIRECTA: "piloto", CONTRATACION_PILOTO: hash });
  db = env.PAGOS_DB;
  assert.equal((await post(datos())).status, 503);
  assert.equal((await post(datos({ invitacion: "otro-codigo-cualquiera" }))).status, 503);
  assert.equal((await post(datos({ invitacion: codigo }))).status, 201);
  assert.equal(landingDirecta(env, "es"), false, "el piloto no cambia la landing pública");
});

/* ---------- Separación de etapas y datos provisionales ---------- */
test("separación: el alta no cobra, no aprueba y no publica; no toca billing_subscriptions, invoices ni Stripe", async () => {
  await post(datos());
  assert.equal(row("SELECT status FROM business_applications").status, "en_revision");
  assert.equal(row("SELECT owner_approved FROM business_applications").owner_approved, 0);
  for (const t of ["billing_subscriptions", "billing_invoices", "billing_customers", "billing_events", "billing_refunds"]) assert.equal(n(`SELECT COUNT(*) AS n FROM ${t}`), 0, t);
  assert.equal(row("SELECT business_id FROM business_applications").business_id, null);
  const src = readFileSync(new URL("../functions/_lib/contratacion-alta.js", import.meta.url), "utf8");
  assert.doesNotMatch(src, /stripeRequest|crearCheckout|STRIPE_SECRET_KEY|api\.stripe\.com/);
});

test("datos provisionales nunca públicos: ninguna página, script de construcción ni el Worker de estadísticas lee las solicitudes; /contratar no está en el sitemap", () => {
  const publicos = ["scripts/build-profile-pages.mjs", "scripts/build-public.mjs", "js/businesses.js", "js/business-directory.js", "js/business-profile.js"];
  for (const f of publicos) assert.doesNotMatch(readFileSync(new URL("../" + f, import.meta.url), "utf8"), /business_applications|DIRECTORIO_DB|PAGOS_DB/, f);
  const aw = readdirSync(new URL("../analytics-worker/src/", import.meta.url)).map((f) => readFileSync(new URL("../analytics-worker/src/" + f, import.meta.url), "utf8")).join("\n");
  assert.doesNotMatch(aw, /business_applications/);
  const sitemap = readFileSync(new URL("../sitemap.xml", import.meta.url), "utf8");
  assert.doesNotMatch(sitemap, /contratar/);
  for (const f of ["contratar.html", "en/contratar.html"]) {
    const h = readFileSync(new URL("../" + f, import.meta.url), "utf8");
    assert.match(h, /<meta name="robots" content="noindex, nofollow">/, f);
  }
});

/* ---------- Landing: 13 botones y precisiones ---------- */
test("13 botones: con el sistema habilitado en pruebas, los 5 + 5 + 3 llevan a /contratar o /en/contratar (ninguno a un ancla ni al formulario actual)", () => {
  const casos = [["miniweb.html", "es", "/contratar", 5], ["en/miniweb.html", "en", "/en/contratar", 5], ["planes-directorio.html", "es", "/contratar", 3]];
  let total = 0;
  for (const [f, lang, destino, esperado] of casos) {
    const out = transformar(readFileSync(new URL("../" + f, import.meta.url), "utf8"), lang);
    const hrefs = [...out.matchAll(/data-cd="cta(?:-barra)?"[^>]*\shref="([^"]*)"/g)].map((m) => m[1]);
    assert.equal(hrefs.length, esperado, f);
    for (const h of hrefs) assert.equal(h, destino, f);
    total += hrefs.length;
  }
  assert.equal(total, 13);
  assert.equal(landingDirecta(env, "es"), true);
  assert.equal(landingDirecta(env, "en"), true);
});

test("precisiones de la tabla 1 (P-5): renovación sin «misma fecha», devolución con supuestos y 30 días, 10 días hábiles desde la confirmación del primer pago; coinciden con condiciones()", async () => {
  const cfg = await settings(db);
  const v4 = condiciones(cfg);
  assert.equal(cfg.refund_window_days, 30);
  assert.equal(cfg.delivery_business_days, 10);
  for (const lang of ["es", "en"]) {
    const T = TL[lang];
    const todo = JSON.stringify(T);
    assert.doesNotMatch(todo, /misma fecha|same date/i);
    assert.doesNotMatch(todo, /precio final|final price/i);
    assert.match(T.aviso, lang === "es" ? /no podemos prestarte el servicio/ : /cannot provide the service/);
    assert.match(T.aviso, lang === "es" ? /cancelamos la suscripción/ : /cancel the subscription/);
    assert.match(T.aviso, new RegExp(`${cfg.refund_window_days} (días|days)`));
    assert.match(T.pasos[2][1], new RegExp(`${cfg.delivery_business_days} (días hábiles|business days)`));
    assert.match(T.pasos[2][1], lang === "es" ? /confirmación del primer pago/ : /confirmation of the first payment/);
    assert.match(T.faqPago, lang === "es" ? /conforme a las condiciones de renovación/ : /in accordance with the renewal terms/);
  }
  assert.match(v4.devolucion, /no podemos prestarte el servicio/);
  assert.match(v4.devolucion, /30 días siguientes a la confirmación del primer pago/);
  assert.match(v4.entrega, /confirmación del primer pago y de la recepción completa de todos los materiales necesarios/);
});

test("vista previa de la landing (CD-02): los botones abren el formulario en modo de revisión", () => {
  const out = transformar(readFileSync(new URL("../miniweb.html", import.meta.url), "utf8"), "es", { previa: true });
  const hrefs = [...out.matchAll(/data-cd="cta(?:-barra)?"[^>]*\shref="([^"]*)"/g)].map((m) => m[1]);
  assert.equal(hrefs.length, 5);
  for (const h of hrefs) assert.equal(h, "/contratar?vista=contratacion-directa");
});

/* ---------- Componentes protegidos ---------- */
test("el código nuevo no modifica ni duplica la lógica financiera: solo LLAMA a crearEnlacePago", () => {
  const src = readFileSync(new URL("../functions/_lib/contratacion-alta.js", import.meta.url), "utf8");
  assert.match(src, /crearEnlacePago\(db, \{ applicationId: appId, actor: ACTOR/);
  assert.doesNotMatch(src, /INSERT INTO (billing_|business_memberships)|UPDATE (billing_|business_memberships)/);
  assert.ok(existsSync(new URL("../functions/contratar/enviar.js", import.meta.url)));
});
