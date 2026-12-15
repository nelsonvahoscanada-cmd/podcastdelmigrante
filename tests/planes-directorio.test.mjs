/*
  Planes del Directorio Empresarial: desde el 14-12-2026 solo Premium admite
  nuevas inscripciones (el plan Gratuito se cerró; las fichas gratuitas ya
  publicadas siguen visibles). Las pruebas del flujo gratuito anterior usan la
  reapertura explícita REGISTRO_GRATUITO_ABIERTO="1". Página comercial,
  formulario, reglas compartidas, Function /registro/enviar y ficha gratuita
  en el directorio. Precio Premium: $24.99 CAD al mes, precio final (opción A).
  Hoy NO hay cobro en línea: nada debe anunciar un pago habilitado.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import vm from "node:vm";
import * as core from "../js/directorio/solicitud-core.js";
import { internalEmail, confirmationEmail } from "../functions/_lib/correos.js";
import { onRequestPost } from "../functions/registro/enviar.js";
import { fakeEnv, installFetch } from "./helpers/fake-cloudflare.mjs";

const ROOT = new URL("../", import.meta.url);
const read = (p) => readFileSync(new URL(p, ROOT), "utf8");
const LOGO = new Uint8Array(readFileSync(new URL("assets/logo.png", ROOT)));
const PHOTO = new Uint8Array(readFileSync(new URL("assets/tomas-velazquez.jpg", ROOT)));
const planes = read("planes-directorio.html");
const registro = read("registra-tu-empresa.html");
const texto = (h) => h.replace(/<script[\s\S]*?<\/script>/g, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

const FREE = {
  plan: "gratuito", name: "Panadería La Esquina", category: "otra", categoryOther: "Panadería", city: "Edmonton", province: "Alberta",
  summary: "Pan artesanal latino en Edmonton.", email: "Ana@Example.com", phone: "+1 780 555 1234", imageKind: "logo",
  consentData: "on", consentRights: "on", consentPublish: "on", "cf-turnstile-response": "token-ok",
};

function request(fields, image = LOGO, extras = [], ip = "203.0.113.50") {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  fd.set("image", new Blob([image], { type: image === LOGO ? "image/png" : "image/jpeg" }), "imagen");
  for (const b of extras) fd.append("extraImages", new Blob([b], { type: "image/jpeg" }), "extra.jpg");
  return new Request("https://podcastdelmigrante.com/registro/enviar", { method: "POST", body: fd, headers: { "CF-Connecting-IP": ip } });
}
async function send(env, fields, image, extras, ip) {
  const pending = [];
  const res = await onRequestPost({ request: request(fields, image, extras, ip), env, waitUntil: (p) => pending.push(p) });
  await Promise.all(pending);
  return { res, body: await res.json() };
}
const rows = (env) => env.DIRECTORIO_DB._db.prepare("SELECT * FROM business_applications").all();

/* ---------- Página comercial ---------- */
test("página de planes: título, subtítulo, solo Premium, precio exacto y botones al formulario", () => {
  const t = texto(planes);
  assert.match(planes, /<h1 class="reg-hero__title">Haz crecer tu negocio en Canadá<\/h1>/);
  assert.ok(t.includes("Únete al Directorio Empresarial de El Podcast del Migrante y destaca tu negocio con un Perfil Empresarial Premium."));
  assert.match(t, /Premium .*\$24\.99 CAD\/mes Precio final · mes 13 gratis/);
  assert.doesNotMatch(planes, /\$25\b|"price": "25"/, "el precio anterior ($25) ya no aparece");
  assert.doesNotMatch(t, /\$0 CAD|Registrar mi empresa GRATIS|Comienza gratis/, "sin oferta gratuita");
  assert.doesNotMatch(planes, /plan=gratuito/);
  assert.ok((planes.match(/href="registra-tu-empresa\?plan=premium#solicitud"/g) || []).length >= 3);
});

test("página de planes: contenido del Premium sin prometer funciones inexistentes", () => {
  const t = texto(planes);
  for (const f of ["Miniweb empresarial personalizada", "Botones interactivos de contacto: llamada, correo y WhatsApp, según los datos del negocio", "Tarjeta digital vCard", "Dos códigos QR: tu miniweb y tu contacto", "Video integrado, cuando nos lo proporcionas", "Enlaces comerciales y redes sociales", "Estadísticas de visitas e interacciones", "Aparece antes que las fichas gratuitas"]) assert.ok(t.includes(f), f);
  /* Tabla de una sola columna de plan (Premium) */
  const tabla = planes.match(/<table[\s\S]*?<\/table>/)[0];
  assert.doesNotMatch(tabla, />Gratis<|\$0/);
  assert.match(texto(tabla), /Orden en el directorio Aparece antes de las fichas gratuitas/);
  /* Ejemplos reales de Perfil Premium publicados */
  for (const p of ["perfil-tomas-velazquez", "perfil-carlos-d-castillo"]) { assert.ok(planes.includes(`href="${p}"`)); assert.ok(existsSync(new URL(`${p}.html`, ROOT))); }
});

test("pagos: la solicitud no es un pago; se contrata con un enlace individual de Stripe; precio final sin presentarlo como exento", () => {
  const t = texto(planes) + " " + texto(registro);
  assert.match(t, /es una solicitud, no un pago/);
  assert.match(t, /enlace individual y seguro para contratar con tarjeta a través de Stripe/);
  assert.match(t, /hoy no se cobran impuestos adicionales/);
  assert.doesNotMatch(t, /impuestos aplicables|más impuestos|\+ impuestos/i, "opción A: sin «+ impuestos aplicables»");
  assert.doesNotMatch(t, /exent[oa]|libre de impuestos|nunca (se )?cobra(re)?mos impuestos/i, "nunca se presenta como exento de forma permanente");
  assert.doesNotMatch(t, /paga ahora|pagar ahora|suscríbete ya|checkout/i);
  assert.doesNotMatch(planes + registro, /paypal|<input[^>]+(card|cc-number)/i, "nunca se piden datos de tarjeta en el sitio");
  assert.doesNotMatch(t, /garantiza(mos)? (resultados|clientes)/i);
});

test("preguntas frecuentes: aviso del cierre del Gratuito, paso a Premium y canal oficial de ayuda", () => {
  for (const q of ["¿Sigue disponible el plan Gratuito?", "Ya tengo una ficha gratuita: ¿puedo pasar a Premium?", "¿Cuánto cuesta Premium?", "¿Cuándo aparece publicado mi negocio?", "¿Cómo solicito ayuda?"]) assert.ok(planes.includes(`<summary>${q}</summary>`), q);
  assert.doesNotMatch(planes, /<summary>¿Puedo registrar mi negocio gratis\?<\/summary>/);
  assert.match(texto(planes), /Desde el 14 de diciembre de 2026 no aceptamos nuevas inscripciones del plan Gratuito\. Las fichas gratuitas ya publicadas siguen activas en el directorio\./);
  assert.match(planes, /mailto:podcastdelmigrante@gmail\.com/);
});

test("SEO y accesibilidad básica de la página de planes", () => {
  assert.match(planes, /<html lang="es"/);
  assert.match(planes, /<title>Perfil Empresarial Premium del Directorio Empresarial \| El Podcast del Migrante<\/title>/);
  assert.match(planes, /<link id="canonicalLink" rel="canonical" href="https:\/\/podcastdelmigrante\.com\/planes-directorio">/);
  assert.match(planes, /<meta id="metaDescription" name="description" content="[^"]{80,200}">/);
  assert.match(planes, /property="og:title"/);
  assert.equal((planes.match(/<h1[\s>]/g) || []).length, 1);
  assert.match(planes, /<caption class="sr-only">/);
  const ld = JSON.parse(planes.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  assert.deepEqual(ld.offers.map((o) => [o.name, o.price, o.priceCurrency]), [["Plan Premium", "24.99", "CAD"]]);
  /* La URL se conserva (SEO y códigos QR existentes) */
  assert.match(read("sitemap.xml"), /<loc>https:\/\/podcastdelmigrante\.com\/planes-directorio<\/loc>/);
});

test("navegación: la portada lleva al formulario Premium (sin enlace gratuito) y el directorio, a la página de planes", () => {
  assert.match(read("index.html"), /<a class="dir-promo__cta" href="registra-tu-empresa\?plan=premium#solicitud">/);
  for (const f of ["index.html", "en/index.html"]) assert.doesNotMatch(read(f), /dir-promo__free|plan=gratuito/, f);
  const dir = read("quien-puede-ayudarte.html");
  assert.ok((dir.match(/href="planes-directorio"/g) || []).length >= 2);
  assert.match(registro, /href="planes-directorio"/);
});

test("formulario: solo el plan Premium (marcado); aviso de plan retirado; campos Premium intactos", () => {
  assert.doesNotMatch(registro, /<input type="radio" name="plan" value="gratuito"/);
  assert.match(registro, /<input type="radio" name="plan" value="premium" checked>/);
  assert.match(registro, /<p class="intake-hint intake-plan-retired" id="planRetiredNote" role="status" hidden>El plan gratuito ya no está disponible para nuevas inscripciones\./);
  for (const id of ["fRepresentative", "fTitle", "fServices", "fWhatsapp", "fWebsite", "fAddress", "fInstagram", "fFacebook", "fTiktok", "fLinkedin", "fExtraImages"]) {
    assert.match(registro, new RegExp(`data-plan-only="premium">\\s*<label for="${id}"`), id);
  }
  assert.match(registro, /<fieldset class="intake-fieldset" data-plan-only="premium">\s*<legend class="intake-legend"><span class="intake-step">04<\/span> Información adicional/);
  assert.match(registro, /\$24\.99 CAD al mes, precio final \(hoy no se cobran impuestos adicionales\)/);
  assert.doesNotMatch(registro, /se informa de forma personalizada/, "el precio ya no es «personalizado»");
  assert.doesNotMatch(texto(registro), /Plan Gratuito: \$0|¿Prefieres empezar sin costo\?/);
  const js = read("js/directorio/solicitud-form.js");
  assert.match(js, /new URLSearchParams\(location\.search\)\.get\("plan"\)/);
  assert.match(js, /errors\.plan = "Elige el plan Premium\."/);
  assert.match(js, /planRetiredNote/);
});

test("reglas: plan Gratuito con teléfono obligatorio, descripción ≤ 200 y sin campos de Premium", () => {
  const ok = core.validate(core.normalize({ ...FREE, website: "minegocio.ca", instagram: "@x", services: "algo", notes: "privado", representative: "" }));
  assert.deepEqual(ok.errors, {});
  for (const k of core.PREMIUM_ONLY) assert.equal(ok.data[k], "", k);
  const bad = core.validate(core.normalize({ ...FREE, phone: "", summary: "x".repeat(201) })).errors;
  assert.match(bad.phone, /teléfono/);
  assert.equal(bad.summary, "Máximo 200 caracteres.");
  assert.ok(!bad.contact, "el error de teléfono basta");
  assert.ok(!core.validate(core.normalize({ ...FREE, summary: "x".repeat(200) })).errors.summary);
  assert.equal(core.validate(core.normalize({ ...FREE, plan: "oro" })).errors.plan, "Elige el plan Gratuito o Premium.");
  /* Sin plan (formulario anterior en caché) = Premium, con sus reglas de siempre */
  const legacy = core.validate(core.normalize({ ...FREE, plan: "" }));
  assert.equal(legacy.data.plan, "premium");
  assert.ok(legacy.errors.services && legacy.errors.representative);
  assert.equal(core.PLANS.premium.price, "$24.99 CAD al mes, precio final");
});

/* ---------- Function /registro/enviar ---------- */
test("Function (plan reabierto): una ficha gratuita se guarda pendiente, con el plan en la información privada y en el historial", async () => {
  const net = installFetch();
  try {
    const env = fakeEnv({ REGISTRO_GRATUITO_ABIERTO: "1" });
    const { res, body } = await send(env, { ...FREE, website: "https://otro.ca", notes: "no debe guardarse" });
    assert.equal(res.status, 201);
    assert.match(body.requestId, core.REQUEST_ID_RE);
    const [row] = rows(env);
    assert.equal(row.status, "pendiente");
    assert.equal(row.notes, "Plan solicitado: Plan Gratuito ($0 CAD).");
    assert.equal(row.website, null);
    assert.equal(row.services, null);
    assert.equal(row.representative, "");
    assert.equal(row.phone, "+1 780 555 1234");
    assert.equal(row.consent_version, "directorio-2026-11-v4");
    const ev = env.DIRECTORIO_DB._db.prepare("SELECT detail FROM application_events WHERE action = 'recibida'").get();
    assert.match(ev.detail, /^Plan Gratuito · /);
    const [internal, confirm] = net.sent.map((s) => s.body);
    assert.match(internal.subject, /^Nueva solicitud empresarial \[GRATUITO\] — Panadería La Esquina — SOL-/);
    assert.match(internal.text, /Plan solicitado: Plan Gratuito \(\$0 CAD\)/);
    assert.match(confirm.text, /ficha gratuita/);
    assert.match(confirm.text, /La ficha gratuita no tiene costo\./);
    assert.doesNotMatch(confirm.text, /24\.99|aprobación final/);
  } finally { net.restore(); }
});

test("Function (plan reabierto): el plan Gratuito no acepta fotografías adicionales ni guarda nada en ese caso", async () => {
  const net = installFetch();
  try {
    const env = fakeEnv({ REGISTRO_GRATUITO_ABIERTO: "1" });
    const { res, body } = await send(env, FREE, LOGO, [PHOTO]);
    assert.equal(res.status, 400);
    assert.match(body.errors.extraImages, /una sola imagen/);
    assert.equal(rows(env).length, 0);
    assert.equal(env.SOLICITUDES.store.size, 0);
  } finally { net.restore(); }
});

test("Function: una solicitud Premium muestra el precio y deja claro que no hubo cobro", async () => {
  const net = installFetch();
  try {
    const env = fakeEnv();
    const premium = { ...FREE, plan: "premium", representative: "Ana Pérez", services: "Pan dulce y tortas.", imageKind: "foto" };
    const { res } = await send(env, premium, PHOTO, [], "203.0.113.51");
    assert.equal(res.status, 201);
    assert.match(rows(env)[0].notes, /^Plan solicitado: Plan Premium \(\$24\.99 CAD al mes, precio final\)\.$/);
    const [internal, confirm] = net.sent.map((s) => s.body);
    assert.match(internal.subject, /\[PREMIUM\]/);
    assert.match(confirm.text, /Enviar esta solicitud no implica contratar ni pagar ningún servicio\./);
    assert.match(confirm.text, /\$24\.99 CAD al mes, precio final \(hoy no se cobran impuestos adicionales\)\. Cuando revisemos tu solicitud, te enviaremos un enlace individual y seguro/);
    assert.match(confirm.text, /No se realiza ningún cobro antes\./);
  } finally { net.restore(); }
});

test("correos: el asunto y la confirmación distinguen el plan sin repetir datos privados", () => {
  const { data } = core.validate(core.normalize(FREE));
  const m = internalEmail(data, { id: "SOL-20261103-ABCDEF", receivedLabel: "3 nov 2026", panelUrl: "" });
  assert.equal(m.subject, "Nueva solicitud empresarial [GRATUITO] — Panadería La Esquina — SOL-20261103-ABCDEF");
  const c = confirmationEmail({ id: "SOL-20261103-ABCDEF", plan: "gratuito" });
  assert.equal(c.subject, "Recibimos tu solicitud — El Podcast del Migrante");
  assert.doesNotMatch(c.text + c.html, /780 555|example\.com/i);
});

/* ---------- Directorio: ficha gratuita ligera ---------- */
function directory(extra) {
  const html = `<select id="fCategory"></select><select id="fProvince"></select><select id="fCity"></select><div id="bizResults"></div>`;
  const doc = { listeners: {}, nodes: {}, getElementById(id) { return (this.nodes[id] ||= { id, value: "", innerHTML: "", addEventListener() {}, hasAttribute() { return false; } }); }, addEventListener(ev, fn) { this.listeners[ev] = fn; } };
  const ctx = { document: doc, window: { PDM: { initSiteChrome() {} } }, console };
  vm.createContext(ctx);
  vm.runInContext(read("js/businesses.js") + `;BUSINESSES.push(${JSON.stringify(extra)});`, ctx);
  vm.runInContext(read("js/business-directory.js"), ctx);
  doc.listeners.DOMContentLoaded();
  void html;
  return doc.getElementById("bizResults").innerHTML;
}

test("directorio: la ficha gratuita es una tarjeta sin miniweb, con teléfono, después de los Premium", () => {
  const free = { id: "BIZ-900", slug: "panaderia-prueba", published: true, plan: "gratuito", name: "Panadería Prueba", category: "vivienda", city: "Calgary", province: "Alberta", country: "Canadá", shortDescription: "Pan latino <b>fresco</b>.", phone: "+1 403 555 0000", profileImage: "assets/logo.png", profileImageKind: "logo" };
  const out = directory(free);
  const card = out.slice(out.indexOf('<article class="biz-card biz-card--free">'));
  assert.ok(card.startsWith('<article class="biz-card biz-card--free">'));
  assert.match(card, /<p class="biz-card__phone">Teléfono: <a href="tel:\+14035550000">\+1 403 555 0000<\/a><\/p>/);
  assert.match(card, /Pan latino &lt;b&gt;fresco&lt;\/b&gt;\./, "texto escapado");
  assert.match(card, /<a class="biz-card__upsell" href="planes-directorio">/);
  assert.doesNotMatch(card, /perfil-panaderia-prueba/, "sin enlace a una miniweb");
  assert.ok(out.indexOf("biz-card--free") > out.indexOf('href="perfil-tomas-velazquez"'), "los Premium van primero");
});

test("generador de perfiles y plantilla: una ficha gratuita nunca crea ni abre una miniweb", () => {
  const gen = read("scripts/build-profile-pages.mjs");
  assert.match(gen, /allPublished = loadBusinesses\(\)\.filter\(\(b\) => b\.published\)/);
  assert.match(gen, /const published = allPublished\.filter\(\(b\) => b\.plan !== "gratuito"\)/);
  assert.match(read("js/business-profile.js"), /b\.published && b\.plan !== "gratuito"/);
});

test("«Haz visible tu negocio en Canadá»: una sola opción pública (Premium), sin cortesía ni pago simulado", () => {
  const sec = planes.match(/<section class="reg-section" aria-labelledby="planesTitle">[\s\S]*?<\/section>/)[0];
  const t = texto(sec);
  assert.match(sec, /<h2 class="reg-h2" id="planesTitle">Haz visible tu negocio en Canadá<\/h2>/);
  assert.equal((sec.match(/<article class="pl-card/g) || []).length, 1);
  assert.match(sec, /<div class="pl-grid pl-grid--single">/);
  assert.match(t, /Premium .*\$24\.99 CAD\/mes Precio final · mes 13 gratis .*Solicitar mi Perfil Premium/);
  assert.match(sec, /href="registra-tu-empresa\?plan=premium#solicitud">Solicitar mi Perfil Premium<\/a>/);
  assert.doesNotMatch(sec, /plan=gratuito|GRATIS|\$0/);
  assert.match(planes, /<section class="reg-section" id="comparar"/);
  assert.doesNotMatch(sec, /Elegir Premium|Pagar|Suscribirme|checkout/i);
  assert.match(t, /Enviar el formulario es una solicitud, no un pago\./);
  /* La cortesía nunca aparece en público */
  for (const html of [planes, read("registra-tu-empresa.html"), read("quien-puede-ayudarte.html")]) assert.doesNotMatch(html, /cortes[íi]a|PREMIUM_GIFT|regalo/i);
});

test("ejemplos Premium: enlace HTML directo a cada Perfil Premium publicado, con su URL definitiva", () => {
  const ctxB = {};
  vm.runInNewContext(read("js/businesses.js") + ";globalThis.B = BUSINESSES;", ctxB);
  const premium = ctxB.B.filter((b) => b.published && b.plan !== "gratuito" && b.directory !== false).map((b) => b.slug);
  assert.deepEqual([...premium].sort(), ["1juanromero1", "carlos-d-castillo", "santa-latino", "tomas-velazquez"]);
  const linea = (planes.match(/<p class="pl-examples">[\s\S]*?<\/p>/) || [""])[0];
  assert.ok(linea, "línea de ejemplos Premium");
  const enlaces = [...linea.matchAll(/<a href="([^"]+)">([^<]+)<\/a>/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(enlaces, [
    ["perfil-tomas-velazquez", "Tomás Velázquez"],
    ["perfil-carlos-d-castillo", "Carlos D. Castillo"],
    ["perfil-santa-latino", "Santa Latino"],
    ["perfil-1juanromero1", "1JuanRomero1 Inc."],
  ]);
  for (const s of premium) {
    assert.ok(enlaces.some(([h]) => h === `perfil-${s}`), `falta el enlace a perfil-${s}`);
    assert.ok(existsSync(new URL(`perfil-${s}.html`, ROOT)), `perfil-${s}.html existe`);
  }
  /* Mismo estilo de siempre: sin clases ni CSS nuevos */
  assert.doesNotMatch(linea, /<a [^>]*class=|style=/);
});
