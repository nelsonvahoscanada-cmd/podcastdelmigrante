/*
  Cierre del plan Gratuito a nuevas inscripciones (decisión de Dirección del
  14-12-2026). Comprueba que:
    - el servidor rechaza (410) toda solicitud del plan gratuito, con o sin
      invitación FREE, sin consultar Turnstile, sin guardar nada en D1 ni en
      R2 y sin enviar correos;
    - las invitaciones FREE pendientes quedan bloqueadas (no se canjean ni
      cambian de estado) y las Premium (pagada y cortesía) siguen funcionando;
    - Premium se acepta igual que antes;
    - solo REGISTRO_GRATUITO_ABIERTO="1" (valor exacto) reabre el plan;
    - las páginas públicas ES/EN no ofrecen el plan gratuito;
    - las fichas gratuitas ya publicadas siguen en el directorio;
    - el sistema de pagos no depende de este cambio.
  node --test tests/cierre-plan-gratuito.test.mjs
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import * as m from "../js/directorio/membresias-core.js";
import { onRequestPost as enviar } from "../functions/registro/enviar.js";
import { onRequestPost as checkInvitation } from "../functions/registro/invitacion.js";
import { onRequestGet as configGet } from "../functions/registro/config.js";
import { planGratuitoAbierto } from "../functions/_lib/registro-env.js";
import { fakeEnv, installFetch } from "./helpers/fake-cloudflare.mjs";

const ROOT = new URL("../", import.meta.url);
const read = (p) => readFileSync(new URL(p, ROOT), "utf8");
const PHOTO = new Uint8Array(readFileSync(new URL("assets/tomas-velazquez.jpg", ROOT)));

const FREE = {
  plan: "gratuito", name: "Ficha Libre", category: "vivienda", city: "Regina", province: "Saskatchewan",
  summary: "Descripción corta.", phone: "306 555 0101", email: "libre@example.com", imageKind: "logo",
  consentData: "on", consentRights: "on", consentPublish: "on", "cf-turnstile-response": "token-ok",
};
const PREMIUM = {
  plan: "premium", name: "Santa Latino", category: "vivienda", city: "Calgary", province: "Alberta",
  representative: "Héctor", summary: "Reseña de prueba.", services: "Servicios de prueba.",
  email: "prueba@example.com", whatsapp: "1 403 555 0000", imageKind: "logo",
  consentData: "on", consentRights: "on", consentPublish: "on", "cf-turnstile-response": "token-ok",
};

function form(fields, ip = "203.0.113.80") {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  fd.set("image", new Blob([PHOTO], { type: "image/jpeg" }), "logo.jpg");
  return new Request("https://podcastdelmigrante.com/registro/enviar", { method: "POST", body: fd, headers: { "CF-Connecting-IP": ip } });
}
async function send(env, fields, ip) {
  const pending = [];
  const res = await enviar({ request: form(fields, ip), env, waitUntil: (p) => pending.push(p) });
  await Promise.all(pending);
  return { res, body: await res.json() };
}
const all = (env, sql, ...a) => env.DIRECTORIO_DB._db.prepare(sql).all(...a);
async function addInvitation(env, kind, name = "Negocio") {
  const code = m.newCode();
  const id = m.newInvitationId();
  env.DIRECTORIO_DB._db
    .prepare("INSERT INTO business_invitations (id, kind, business_name, contact_name, code_hash, status, created_at, created_by) VALUES (?, ?, ?, 'Contacto', ?, 'pendiente', ?, 'admin@example.com')")
    .run(id, kind, name, await m.hashCode(code), new Date().toISOString());
  return { id, code };
}
const check = (env, code) =>
  checkInvitation({ request: new Request("https://podcastdelmigrante.com/registro/invitacion", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }) }), env });
async function quiet(fn) {
  const w = console.warn;
  console.warn = () => {};
  try { return await fn(); } finally { console.warn = w; }
}
function nothingStored(env, net, msg) {
  assert.equal(all(env, "SELECT * FROM business_applications").length, 0, `${msg}: sin solicitudes en D1`);
  assert.equal(all(env, "SELECT * FROM application_events").length, 0, `${msg}: sin historial`);
  assert.equal(all(env, "SELECT * FROM business_memberships").length, 0, `${msg}: sin membresías`);
  assert.equal(env.SOLICITUDES.store.size, 0, `${msg}: sin imágenes en R2`);
  assert.equal(net.sent.length, 0, `${msg}: sin correos`);
}

/* ---------- Interruptor ---------- */
test("REGISTRO_GRATUITO_ABIERTO: cerrado salvo que valga exactamente \"1\"", () => {
  for (const v of [undefined, "", "0", "true", "si", " 1", "1 ", "01", 1]) assert.equal(planGratuitoAbierto({ REGISTRO_GRATUITO_ABIERTO: v }), false, JSON.stringify(v));
  assert.equal(planGratuitoAbierto({ REGISTRO_GRATUITO_ABIERTO: "1" }), true);
  assert.equal(planGratuitoAbierto(undefined), false);
});

test("GET /registro/config: anuncia solo Premium; con el registro cerrado no revela nada", async () => {
  assert.deepEqual((await (await configGet({ env: fakeEnv() })).json()).planes, ["premium"]);
  assert.deepEqual((await (await configGet({ env: fakeEnv({ REGISTRO_GRATUITO_ABIERTO: "1" }) })).json()).planes, ["gratuito", "premium"]);
  const closed = await quiet(async () => (await configGet({ env: fakeEnv({ REGISTRO_ABIERTO: "0" }) })).json());
  assert.deepEqual(closed, { ready: false, turnstileSiteKey: "" });
});

/* ---------- Envío del plan gratuito ---------- */
test("enviar: el plan gratuito se rechaza con 410, sin Turnstile, sin D1, sin R2 y sin correos", async () => {
  let turnstile = 0;
  const net = installFetch();
  const inner = globalThis.fetch;
  globalThis.fetch = (u, i) => { if (String(u).includes("turnstile")) turnstile++; return inner(u, i); };
  try {
    for (const v of [undefined, "", "0", "true"]) {
      const env = fakeEnv({ REGISTRO_GRATUITO_ABIERTO: v });
      const { res, body } = await quiet(() => send(env, FREE));
      assert.equal(res.status, 410, `valor ${JSON.stringify(v)}`);
      assert.deepEqual([body.ok, body.code], [false, "plan_gratuito_cerrado"]);
      assert.match(body.error, /El plan gratuito ya no está disponible para nuevas inscripciones\. Puedes solicitar el Perfil Empresarial Premium\./);
      nothingStored(env, net, `valor ${JSON.stringify(v)}`);
    }
    assert.equal(turnstile, 0, "no se consulta Turnstile");
  } finally {
    globalThis.fetch = inner;
    net.restore();
  }
});

test("enviar: el rechazo ocurre antes de procesar imágenes (también con imágenes adicionales o no válidas)", async () => {
  const net = installFetch();
  try {
    const env = fakeEnv();
    const fd = new FormData();
    for (const [k, v] of Object.entries(FREE)) fd.set(k, v);
    fd.set("image", new Blob([new Uint8Array([1, 2, 3])], { type: "image/jpeg" }), "x.jpg");
    fd.append("extraImages", new Blob([PHOTO], { type: "image/jpeg" }), "extra.jpg");
    const res = await quiet(() => enviar({ request: new Request("https://podcastdelmigrante.com/registro/enviar", { method: "POST", body: fd }), env, waitUntil() {} }));
    assert.equal(res.status, 410);
    nothingStored(env, net, "imágenes");
  } finally { net.restore(); }
});

test("enviar: una invitación FREE pendiente queda bloqueada (con formulario gratuito o Premium) y no se canjea", async () => {
  const net = installFetch();
  try {
    const env = fakeEnv();
    const free = await addInvitation(env, "FREE", "Ficha Libre");
    for (const fields of [{ ...FREE, invitationCode: free.code }, { ...PREMIUM, name: "Ficha Libre", invitationCode: free.code }]) {
      const { res, body } = await quiet(() => send(env, fields));
      assert.deepEqual([res.status, body.code], [410, "plan_gratuito_cerrado"], fields.plan);
    }
    const [inv] = all(env, "SELECT status, used_at FROM business_invitations WHERE id = ?", free.id);
    assert.deepEqual({ ...inv }, { status: "pendiente", used_at: null }, "la invitación no cambia: se conserva como registro");
    nothingStored(env, net, "invitación FREE");
  } finally { net.restore(); }
});

test("invitación: la página /invitacion informa que una FREE ya no se puede usar (410 plan_retirado)", async () => {
  const env = fakeEnv();
  const free = await addInvitation(env, "FREE");
  const res = await check(env, free.code);
  assert.equal(res.status, 410);
  assert.equal(res.headers.get("Cache-Control"), "no-store");
  const body = await res.json();
  assert.deepEqual([body.ok, body.code], [false, "plan_retirado"]);
  assert.match(body.error, /plan gratuito ya no está disponible/);
  assert.doesNotMatch(JSON.stringify(body), new RegExp(free.code));
  /* Reapertura explícita: vuelve a funcionar como antes */
  const open = await (await check(fakeEnv({ REGISTRO_GRATUITO_ABIERTO: "1", DIRECTORIO_DB: env.DIRECTORIO_DB }), free.code)).json();
  assert.deepEqual([open.ok, open.kind], [true, "FREE"]);
});

/* ---------- Premium intacto ---------- */
test("Premium sin invitación: se acepta (201) y guarda solicitud, imagen y correos como siempre", async () => {
  const net = installFetch();
  try {
    const env = fakeEnv();
    const { res, body } = await send(env, PREMIUM);
    assert.equal(res.status, 201);
    assert.match(body.requestId, /^SOL-/);
    assert.equal(all(env, "SELECT * FROM business_applications").length, 1);
    assert.ok(env.SOLICITUDES.store.size >= 1);
    assert.equal(net.sent.length, 2, "aviso interno + confirmación");
  } finally { net.restore(); }
});

test("invitaciones Premium pagada y de cortesía: se comprueban y se canjean igual que antes", async () => {
  const net = installFetch();
  try {
    const env = fakeEnv();
    const paid = await addInvitation(env, "PREMIUM_PAID", "Pagada");
    const gift = await addInvitation(env, "PREMIUM_GIFT", "Cortesía");
    for (const [inv, kind] of [[paid, "PREMIUM_PAID"], [gift, "PREMIUM_GIFT"]]) {
      const r = await (await check(env, inv.code)).json();
      assert.deepEqual([r.ok, r.kind, r.plan], [true, kind, "premium"]);
    }
    assert.equal((await send(env, { ...PREMIUM, name: "Pagada", email: "p@example.com", invitationCode: paid.code }, "203.0.113.81")).res.status, 201);
    assert.equal((await send(env, { ...PREMIUM, name: "Cortesía", email: "c@example.com", invitationCode: gift.code }, "203.0.113.82")).res.status, 201);
    assert.deepEqual(all(env, "SELECT plan FROM business_memberships ORDER BY plan").map((x) => x.plan), ["PREMIUM_GIFT", "PREMIUM_PAID"]);
    assert.deepEqual(all(env, "SELECT status FROM business_invitations ORDER BY kind").map((x) => x.status), ["usada", "usada"]);
  } finally { net.restore(); }
});

test("reversión: con REGISTRO_GRATUITO_ABIERTO=\"1\" una ficha gratuita vuelve a aceptarse (201)", async () => {
  const net = installFetch();
  try {
    const env = fakeEnv({ REGISTRO_GRATUITO_ABIERTO: "1" });
    const { res } = await send(env, FREE);
    assert.equal(res.status, 201);
    assert.equal(all(env, "SELECT * FROM business_applications").length, 1);
  } finally { net.restore(); }
});

test("REGISTRO_ABIERTO sigue teniendo prioridad: con el registro cerrado, 503 para cualquier plan", async () => {
  const net = installFetch();
  try {
    for (const f of [FREE, PREMIUM]) {
      const env = fakeEnv({ REGISTRO_ABIERTO: "0" });
      assert.equal((await quiet(() => send(env, f))).res.status, 503, f.plan);
      nothingStored(env, net, f.plan);
    }
  } finally { net.restore(); }
});

/* ---------- Páginas públicas ---------- */
const PUBLICAS = ["index.html", "en/index.html", "miniweb.html", "en/miniweb.html", "planes-directorio.html", "registra-tu-empresa.html", "quien-puede-ayudarte.html", "en/business-directory.html", "invitacion.html"];

test("páginas públicas ES/EN: ningún enlace ni botón para inscribirse en el plan gratuito", () => {
  for (const f of PUBLICAS) {
    const h = read(f);
    assert.doesNotMatch(h, /plan=gratuito|miniweb_cta_gratis|lp-freebox|dir-promo__free/, f);
    assert.doesNotMatch(h, /Registrar mi empresa GRATIS|Registra tu empresa gratis|Register your business for free|Empezar gratis|Start for free|Comienza gratis/i, f);
    assert.doesNotMatch(h, /<input type="radio" name="plan" value="gratuito"/, f);
  }
  const ld = JSON.parse(read("planes-directorio.html").match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  assert.ok(ld.offers.every((o) => o.price !== "0"), "sin oferta de $0 en datos estructurados");
});

test("formulario: ?plan=gratuito o una invitación gratuita guardada muestran el aviso y dejan Premium", () => {
  const js = read("js/directorio/solicitud-form.js");
  assert.match(js, /planRetiredNote/);
  assert.match(read("registra-tu-empresa.html"), /<input type="radio" name="plan" value="premium" checked>/);
  assert.match(read("js/directorio/invitacion.js"), /plan_retirado/);
});

test("URLs conservadas (SEO y códigos QR): las páginas siguen en el sitemap", () => {
  const sm = read("sitemap.xml");
  for (const u of ["planes-directorio", "miniweb", "en/miniweb"]) assert.match(sm, new RegExp(`<loc>https://podcastdelmigrante\\.com/${u}</loc>`), u);
});

/* ---------- Fichas gratuitas ya publicadas ---------- */
test("las fichas gratuitas ya publicadas siguen en los datos y el directorio las muestra", () => {
  const ctx = {};
  vm.runInNewContext(read("js/businesses.js") + ";globalThis.B = BUSINESSES;", ctx);
  const libres = ctx.B.filter((b) => b.published && b.plan === "gratuito");
  const dir = read("js/business-directory.js");
  assert.match(dir, /biz-card--free/, "plantilla de ficha gratuita intacta");
  if (libres.length) for (const b of libres) assert.ok(b.directory !== false, b.slug);
});

/* ---------- Pagos fuera del cambio ---------- */
test("pagos: las rutas de cobro no dependen del plan gratuito ni de REGISTRO_GRATUITO_ABIERTO", () => {
  for (const f of ["functions/pagos/enlace.js", "functions/pagos/checkout.js", "functions/_lib/pagos.js", "js/directorio/pago.js"]) {
    let src = "";
    try { src = read(f); } catch { continue; }
    assert.doesNotMatch(src, /REGISTRO_GRATUITO_ABIERTO|planGratuitoAbierto|plan_gratuito_cerrado/, f);
  }
});
