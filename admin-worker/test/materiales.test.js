/*
  Panel · CD-03 simplificado: materiales de las contrataciones directas y
  verificación de las constancias de aceptación. Nada de esto aprueba ni
  publica, y no escribe en ninguna tabla billing_*.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import worker from "../src/index.js";
import { validarTextos, faltantes } from "../src/materiales.js";
import { fakeD1, fakeR2 } from "../../tests/helpers/fake-cloudflare.mjs";

const ORIGIN = "https://admin.podcastdelmigrante.com";
const ID = "SOL-20261231-DIRECT";
const ASIST = "SOL-20261231-ASISTI";
function env() {
  const e = { DIRECTORIO_DB: fakeD1(), SOLICITUDES: fakeR2(), ALLOW_LOCAL_DEV: "1", ASSETS: { fetch: async () => new Response("asset") } };
  const ins = e.DIRECTORIO_DB._db.prepare(
    `INSERT INTO business_applications (id, idempotency_key, created_at, updated_at, status, name, category, city, province, representative, summary, email,
      image_kind, image_key, image_type, image_bytes, consent_version, consent_at, canal, lang, contratante_tipo, admission_version)
     VALUES (?, ?, 'x', 'x', 'en_revision', 'Sabores', 'eventos-celebraciones', 'Calgary', 'Alberta', 'Ana', ?, 'ana@example.com',
      'logo', ?, ?, ?, 'directorio-2026-11-v4', 'x', ?, 'es', 'empresa', 'admision-2026-12-v1')`
  );
  ins.run(ID, "k-directa-000000000", "", "", "", 0, "directo");
  ins.run(ASIST, "k-asistida-00000000", "Reseña", "solicitudes/a/imagen.png", "image/png", 10, null);
  return e;
}
const req = (path, init = {}) => new Request(ORIGIN + path, Object.assign({}, init, { headers: Object.assign({ "CF-Connecting-IP": "127.0.0.1" }, init.headers || {}) }));
const post = (e, path, data) => worker.fetch(req(path, { method: "POST", body: JSON.stringify(data), headers: { "Content-Type": "application/json", Origin: ORIGIN } }), e);
const subir = (e, id, qs, body, headers = {}) => worker.fetch(req(`/api/solicitudes/${id}/materiales/imagen?${qs}`, { method: "POST", body, headers: Object.assign({ "Content-Type": "image/png", Origin: ORIGIN }, headers) }), e);
const fila = (e, id = ID) => e.DIRECTORIO_DB._db.prepare("SELECT * FROM business_applications WHERE id = ?").get(id);
function png(w = 800, h = 600) {
  const b = new Uint8Array(1024);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(b.buffer).setUint32(16, w);
  new DataView(b.buffer).setUint32(20, h);
  return b;
}

test("textos: mismas reglas que el formulario actual (longitudes, teléfono, WhatsApp, enlaces y redes)", () => {
  const { errors, data } = validarTextos({ summary: "x".repeat(301), phone: "123", whatsapp: "4035551234", website: "javascript:alert(1)", instagram: "https://evil.example/x", services: "a" });
  assert.deepEqual(Object.keys(errors).sort(), ["instagram", "phone", "summary", "website", "whatsapp"]);
  const ok = validarTextos({ summary: "Reseña", phone: "+1 403 555 1234", whatsapp: "1 403 555 1234", website: "minegocio.ca", instagram: "@sabores", tiktok: "sabores" });
  assert.deepEqual(ok.errors, {});
  assert.equal(ok.data.website, "https://minegocio.ca/");
  assert.equal(ok.data.instagram, "https://www.instagram.com/sabores/");
  assert.equal(ok.data.whatsapp, "14035551234");
  assert.equal(data.services, "a");
});

test("materiales: se guardan en la solicitud directa, quedan en el historial y NO cambian el estado ni tocan billing_*", async () => {
  const e = env();
  const antes = e.DIRECTORIO_DB._db.prepare("SELECT (SELECT COUNT(*) FROM billing_payment_links) + (SELECT COUNT(*) FROM billing_subscriptions) + (SELECT COUNT(*) FROM billing_audit) AS n").get().n;
  let r = await post(e, `/api/solicitudes/${ID}/materiales`, { summary: "Comida casera", services: "Catering", phone: "+1 403 555 1234" });
  assert.equal(r.status, 200);
  const out = await r.json();
  assert.equal(out.application.status, "en_revision");
  assert.deepEqual(out.directa.faltan, ["imagen principal"]);
  assert.equal(fila(e).summary, "Comida casera");
  r = await subir(e, ID, "slot=principal&kind=logo", png());
  assert.equal(r.status, 200);
  const f = fila(e);
  assert.equal(f.image_key, `solicitudes/${ID}/imagen.png`);
  assert.equal(f.image_width, 800);
  assert.ok(e.SOLICITUDES.store.has(`solicitudes/${ID}/imagen.png`));
  r = await subir(e, ID, "slot=1", png(1200, 900));
  assert.equal(r.status, 200);
  assert.equal(JSON.parse(fila(e).extra_images).length, 1);
  assert.equal((await subir(e, ID, "slot=3", png())).status, 400, "las adicionales van en orden");
  r = await post(e, `/api/solicitudes/${ID}/materiales/quitar`, { n: 1 });
  assert.equal(r.status, 200);
  assert.equal(fila(e).extra_images, null);
  assert.ok(!e.SOLICITUDES.store.has(`solicitudes/${ID}/adicional-1.png`));
  const hist = e.DIRECTORIO_DB._db.prepare("SELECT detail FROM application_events WHERE application_id = ? ORDER BY id").all(ID).map((x) => x.detail);
  assert.ok(hist.some((d) => /^Materiales actualizados: summary, services, phone/.test(d)));
  assert.ok(hist.some((d) => /^Imagen principal/.test(d)));
  assert.equal(fila(e).status, "en_revision");
  const despues = e.DIRECTORIO_DB._db.prepare("SELECT (SELECT COUNT(*) FROM billing_payment_links) + (SELECT COUNT(*) FROM billing_subscriptions) + (SELECT COUNT(*) FROM billing_audit) AS n").get().n;
  assert.equal(despues, antes);
});

test("imágenes: tipo real por su contenido, tamaño y dimensiones; Origin obligatorio", async () => {
  const e = env();
  assert.equal((await subir(e, ID, "slot=principal&kind=logo", png(100, 100))).status, 400, "mínimo 300 px");
  assert.equal((await subir(e, ID, "slot=principal&kind=logo", new TextEncoder().encode("<svg onload=alert(1)>" + " ".repeat(40)))).status, 400, "no es una imagen");
  assert.equal((await subir(e, ID, "slot=principal&kind=logo", png(), { "Content-Type": "image/svg+xml" })).status, 415);
  assert.equal((await subir(e, ID, "slot=principal&kind=xx", png())).status, 400);
  assert.equal((await subir(e, ID, "slot=principal&kind=logo", png(), { Origin: "https://evil.example" })).status, 403);
  assert.equal((await subir(e, ID, "slot=principal&kind=logo", png(), { Origin: "" })).status, 403, "sin Origin no se acepta un cuerpo binario");
  assert.equal((await post(e, `/api/solicitudes/${ID}/materiales`, { summary: "x" }).then(async (r) => r.status)), 200);
  assert.equal((await worker.fetch(req(`/api/solicitudes/${ID}/materiales`, { method: "POST", body: "{}", headers: { "Content-Type": "application/json", Origin: "https://evil.example" } }), e)).status, 403);
  assert.equal(fila(e).image_bytes, 0);
});

test("solo contrataciones directas y solo en pendiente / en revisión", async () => {
  const e = env();
  let r = await post(e, `/api/solicitudes/${ASIST}/materiales`, { summary: "Cambio" });
  assert.equal(r.status, 409);
  assert.equal(fila(e, ASIST).summary, "Reseña");
  assert.equal((await subir(e, ASIST, "slot=principal&kind=logo", png())).status, 409);
  e.DIRECTORIO_DB._db.prepare("UPDATE business_applications SET status = 'rechazada' WHERE id = ?").run(ID);
  assert.equal((await post(e, `/api/solicitudes/${ID}/materiales`, { summary: "x" })).status, 409);
  assert.equal((await post(e, `/api/solicitudes/SOL-XXXX/materiales`, { summary: "x" })).status, 404);
});

test("materiales completos: exige reseña, servicios, imagen y un contacto, más el origen y las dos declaraciones; no aprueba ni publica", async () => {
  const e = env();
  let r = await post(e, `/api/solicitudes/${ID}/materiales/confirmar`, { origen: "Correo del cliente", derechos: true, publicacion: true });
  assert.equal(r.status, 409);
  assert.match((await r.json()).error, /reseña, servicios, imagen principal, contacto comercial/);
  await post(e, `/api/solicitudes/${ID}/materiales`, { summary: "Reseña", services: "Catering", website: "sabores.ca" });
  await subir(e, ID, "slot=principal&kind=foto", png());
  assert.equal((await post(e, `/api/solicitudes/${ID}/materiales/confirmar`, { origen: "", derechos: true, publicacion: true })).status, 400);
  assert.equal((await post(e, `/api/solicitudes/${ID}/materiales/confirmar`, { origen: "Correo del 02-01", derechos: false, publicacion: true })).status, 400);
  assert.equal((await post(e, `/api/solicitudes/${ID}/materiales/confirmar`, { origen: "Correo del 02-01", derechos: true, publicacion: "true" })).status, 400);
  r = await post(e, `/api/solicitudes/${ID}/materiales/confirmar`, { origen: "Correo del 02-01", derechos: true, publicacion: true });
  assert.equal(r.status, 200);
  const f = fila(e);
  assert.ok(f.materials_received_at);
  assert.equal(f.status, "en_revision");
  assert.equal(f.owner_approved, 0);
  assert.equal(f.business_id, null);
  const d = e.DIRECTORIO_DB._db.prepare("SELECT detail FROM application_events WHERE application_id = ? ORDER BY id DESC LIMIT 1").get(ID).detail;
  assert.match(d, /Materiales completos · Origen: Correo del 02-01 .* No aprueba ni publica/);
  /* Sin pago confirmado, aprobar sigue bloqueado */
  r = await post(e, `/api/solicitudes/${ID}/estado`, { status: "aprobada", ownerApproved: true });
  assert.equal(r.status, 409);
  assert.match((await r.json()).error, /sin pago confirmado/);
  assert.deepEqual(faltantes(fila(e)), []);
});

test("constancias: el panel las muestra y detecta cualquier alteración del registro o de su texto", async () => {
  const e = env();
  const texto = "Autorizo a eRadio Global Corp. a realizar cobros recurrentes…";
  const sha = (t) => createHash("sha256").update(t).digest("hex");
  const reg = { tipo: "constancia-contratacion-directa", formato: 1, accepted_at: "2027-01-01T10:00:00.000Z", lang: "es", application_id: ID, membership_id: "MEM-1", payment_link_id: "LNK-1", identidad: { contratante_tipo: "empresa", nombre: "Sabores", responsable: "Ana", email: "ana@example.com" }, textos: [{ kind: "autorizacion_cobros", version: "autorizacion-cobros-2026-12-v1", sha256: sha(texto), texto }] };
  const cuerpo = JSON.stringify(reg, null, 2);
  const key = `constancias/${ID}/LNK-1.json`;
  await e.SOLICITUDES.put(key, new TextEncoder().encode(cuerpo));
  e.DIRECTORIO_DB._db.prepare("INSERT INTO application_events (application_id, at, actor, action, detail) VALUES (?, 'x', 'sistema:contratacion-directa', 'revision', ?)").run(ID, `Constancia ${key} · sha256 ${sha(cuerpo)} · es`);
  let r = await worker.fetch(req(`/api/solicitudes/${ID}/constancias`), e);
  let [c] = (await r.json()).constancias;
  assert.equal(c.integra, true);
  assert.equal(c.enHistorial, true);
  assert.equal(c.textos[0].coincide, true);
  assert.equal(c.identidad.email, undefined, "el correo no se repite en la vista");
  /* Alterar el texto guardado (misma huella anotada) */
  const alterado = JSON.stringify({ ...reg, textos: [{ ...reg.textos[0], texto: texto + " (modificado)" }] }, null, 2);
  await e.SOLICITUDES.put(key, new TextEncoder().encode(alterado));
  [c] = (await (await worker.fetch(req(`/api/solicitudes/${ID}/constancias`), e)).json()).constancias;
  assert.equal(c.integra, false);
  assert.equal(c.enHistorial, false);
});

/* ---------- Correcciones C-2, C-3 y C-4 (revisión de Dirección) ---------- */
function completa(e, over = {}) {
  e.DIRECTORIO_DB._db
    .prepare("UPDATE business_applications SET summary = 'Reseña', services = 'Tortas', instagram = 'https://www.instagram.com/sabores/', image_key = 'solicitudes/x/imagen.png', image_type = 'image/png', image_bytes = 10, materials_received_at = '2027-01-02T10:00:00.000Z' WHERE id = ?")
    .run(ID);
  for (const [k, v] of Object.entries(over)) e.DIRECTORIO_DB._db.prepare(`UPDATE business_applications SET ${k} = ? WHERE id = ?`).run(v, ID);
}
const pagado = (e) => {
  e.DIRECTORIO_DB._db.prepare("INSERT INTO business_memberships (id, application_id, plan, status, business_name, created_at, updated_at) VALUES ('MEM-C', ?, 'PREMIUM_PAID', 'en_revision', 'Sabores', 'x', 'x')").run(ID);
  e.DIRECTORIO_DB._db.prepare("INSERT INTO billing_audit (at, actor, action, membership_id) VALUES ('x', 'stripe', 'primer_pago_confirmado', 'MEM-C')").run();
};
const eventos = (e) => e.DIRECTORIO_DB._db.prepare("SELECT action, detail FROM application_events WHERE application_id = ? ORDER BY id").all(ID);

test("C-2: persona natural: servicios opcionales y contacto público; a las empresas se les sigue exigiendo todo", () => {
  const base = { summary: "Reseña", image_bytes: 10, image_type: "image/png", services: "", instagram: "https://www.instagram.com/ana/" };
  assert.deepEqual(faltantes({ ...base, contratante_tipo: "persona" }), []);
  assert.deepEqual(faltantes({ ...base, contratante_tipo: "empresa" }), ["servicios"]);
  assert.deepEqual(faltantes({ ...base, contratante_tipo: "persona", instagram: "" }), ["contacto público"]);
  assert.deepEqual(faltantes({ ...base, contratante_tipo: "profesional", instagram: "" }), ["servicios", "contacto comercial"]);
});

test("C-2: una persona natural sin servicios puede marcar sus materiales como completos", async () => {
  const e = env();
  completa(e, { contratante_tipo: "persona", services: null, materials_received_at: null });
  const r = await post(e, `/api/solicitudes/${ID}/materiales/confirmar`, { origen: "Correo de la clienta del 02-01-2027", derechos: true, publicacion: true });
  assert.equal(r.status, 200);
  assert.ok(fila(e).materials_received_at);
});

test("C-4: cambiar textos, imagen o fotografías después de confirmar deja sin efecto la confirmación y bloquea la aprobación", async () => {
  const e = env();
  completa(e);
  pagado(e);
  let r = await post(e, `/api/solicitudes/${ID}/materiales`, { summary: "Reseña corregida", services: "Tortas", instagram: "@sabores" });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).reconfirmar, true);
  assert.equal(fila(e).materials_received_at, null);
  assert.match(eventos(e).at(-1).detail, /Materiales actualizados: summary · La confirmación anterior de materiales queda sin efecto/);
  r = await post(e, `/api/solicitudes/${ID}/estado`, { status: "aprobada", ownerApproved: true, aprobacion: { medio: "correo", fecha: "2026-12-31", referencia: "Respuesta al correo" } });
  assert.equal(r.status, 409);
  assert.match((await r.json()).error, /materiales/i);
  /* Nueva confirmación → ya se puede aprobar */
  r = await post(e, `/api/solicitudes/${ID}/materiales/confirmar`, { origen: "Correo del cliente del 03-01-2027", derechos: true, publicacion: true });
  assert.equal(r.status, 200);
  /* La imagen principal también anula la confirmación */
  r = await subir(e, ID, "slot=principal&kind=logo", png());
  assert.equal(r.status, 200);
  assert.equal(fila(e).materials_received_at, null);
  assert.match(eventos(e).at(-1).detail, /Imagen principal .* queda sin efecto/);
  /* Sin confirmación previa no se añade nada */
  r = await post(e, `/api/solicitudes/${ID}/materiales`, { summary: "Otra reseña", services: "Tortas", instagram: "@sabores" });
  assert.equal((await r.json()).reconfirmar, false);
  assert.doesNotMatch(eventos(e).at(-1).detail, /sin efecto/);
});

test("C-3: aprobar una contratación directa exige medio, fecha y referencia de la aprobación del cliente, y queda en el historial", async () => {
  const e = env();
  completa(e);
  pagado(e);
  const intento = async (aprobacion) => post(e, `/api/solicitudes/${ID}/estado`, { status: "aprobada", ownerApproved: true, ...(aprobacion ? { aprobacion } : {}) });
  assert.equal((await intento()).status, 400);
  assert.equal((await intento({ medio: "paloma", fecha: "2026-12-31", referencia: "abc" })).status, 400);
  assert.equal((await intento({ medio: "correo", fecha: "2099-01-01", referencia: "abc" })).status, 400, "no se acepta una fecha futura");
  assert.equal((await intento({ medio: "correo", fecha: "2026-12-31", referencia: "" })).status, 400);
  assert.equal(fila(e).status, "en_revision");
  const r = await intento({ medio: "whatsapp", fecha: "2026-12-31", referencia: "Mensaje «Aprobado, adelante»" });
  assert.equal(r.status, 200);
  const ev = eventos(e).at(-1);
  assert.equal(ev.action, "estado");
  assert.match(ev.detail, /Aprobación de la vista previa por el cliente: WhatsApp · 2026-12-31 · Ref\.: Mensaje «Aprobado, adelante»/);
  assert.equal(fila(e).status, "aprobada", "aprueba, pero NO publica");
});

test("C-3: las solicitudes del formulario actual siguen con la regla de siempre (sin registro adicional)", async () => {
  const e = env();
  const r = await post(e, `/api/solicitudes/${ASIST}/estado`, { status: "aprobada", ownerApproved: true });
  assert.equal(r.status, 200);
});
