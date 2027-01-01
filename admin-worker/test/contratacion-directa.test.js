/*
  Panel · CD-02: una contratación directa nace con valores provisionales
  (sin reseña ni imagen). Hasta recibir los materiales (CD-04) no se puede
  aprobar, publicar, preparar la ficha ni pedir su imagen.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";
import { materialesPendientes } from "../src/solicitudes.js";
import { fakeD1, fakeR2 } from "../../tests/helpers/fake-cloudflare.mjs";

const ORIGIN = "https://admin.podcastdelmigrante.com";
const ID = "SOL-20261230-DIRECT";
function env() {
  const e = { DIRECTORIO_DB: fakeD1(), SOLICITUDES: fakeR2(), ALLOW_LOCAL_DEV: "1", ASSETS: { fetch: async () => new Response("asset") } };
  e.DIRECTORIO_DB._db.prepare(
    `INSERT INTO business_applications (id, idempotency_key, created_at, updated_at, status, name, category, city, province, representative, summary, email,
      image_kind, image_key, image_type, image_bytes, consent_version, consent_at, canal, lang, contratante_tipo, admission_version)
     VALUES (?, 'k-directa-000000000', 'x', 'x', 'en_revision', 'Sabores', 'eventos-celebraciones', 'Calgary', 'Alberta', 'Ana', '', 'ana@example.com',
      'logo', '', '', 0, 'directorio-2026-11-v4', 'x', 'directo', 'es', 'empresa', 'admision-2026-12-v1')`
  ).run(ID);
  return e;
}
const req = (path, init = {}) => new Request(ORIGIN + path, Object.assign({}, init, { headers: Object.assign({ "CF-Connecting-IP": "127.0.0.1" }, init.headers || {}) }));
const estado = (e, data) => worker.fetch(req(`/api/solicitudes/${ID}/estado`, { method: "POST", body: JSON.stringify(data), headers: { "Content-Type": "application/json", Origin: ORIGIN } }), e);

test("contratación directa sin materiales: no se aprueba, no se publica, no hay ficha ni imagen", async () => {
  const e = env();
  let r = await estado(e, { status: "aprobada", ownerApproved: true });
  assert.equal(r.status, 409);
  assert.match((await r.json()).error, /materiales pendientes/);
  assert.equal((await worker.fetch(req(`/api/solicitudes/${ID}/paquete`), e)).status, 409);
  assert.equal((await worker.fetch(req(`/api/solicitudes/${ID}/imagen`), e)).status, 404);
  assert.equal(e.DIRECTORIO_DB._db.prepare("SELECT status FROM business_applications WHERE id = ?").get(ID).status, "en_revision");
  /* Las notas y los demás datos se pueden seguir editando */
  r = await estado(e, { notes: "Esperando materiales" });
  assert.equal(r.status, 200);
});

test("con los materiales recibidos se aplican las reglas de siempre", async () => {
  const e = env();
  e.DIRECTORIO_DB._db.prepare("UPDATE business_applications SET summary = 'Reseña', image_key = 'solicitudes/x/imagen.png', image_type = 'image/png', image_bytes = 10, materials_received_at = 'x' WHERE id = ?").run(ID);
  assert.equal((await estado(e, { status: "aprobada" })).status, 409, "sigue exigiendo la aprobación del empresario");
  /* CD-03: sin pago confirmado por el sistema de pagos, una contratación directa no se aprueba */
  let r = await estado(e, { status: "aprobada", ownerApproved: true });
  assert.equal(r.status, 409);
  assert.match((await r.json()).error, /sin pago confirmado/);
  e.DIRECTORIO_DB._db.prepare("INSERT INTO business_memberships (id, application_id, plan, status, business_name, created_at, updated_at) VALUES ('MEM-DIRECTA', ?, 'PREMIUM_PAID', 'en_revision', 'Sabores', 'x', 'x')").run(ID);
  e.DIRECTORIO_DB._db.prepare("INSERT INTO billing_audit (at, actor, action, membership_id) VALUES ('x', 'stripe', 'primer_pago_confirmado', 'MEM-DIRECTA')").run();
  assert.equal((await estado(e, { status: "aprobada", ownerApproved: true, aprobacion: { medio: "correo", fecha: "2026-12-31", referencia: "Respuesta al correo de la vista previa" } })).status, 200);
});

test("las solicitudes del formulario actual (sin canal) no cambian", () => {
  assert.equal(materialesPendientes({ canal: null, summary: "", image_bytes: 0 }), false);
  assert.equal(materialesPendientes({ canal: "directo", summary: "x", image_bytes: 1, materials_received_at: "x" }), false);
  assert.equal(materialesPendientes({ canal: "directo", summary: "x", image_bytes: 1 }), true);
});
