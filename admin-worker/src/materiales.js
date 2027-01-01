/*
  materiales.js — Materiales de las contrataciones directas (CD-03 simplificado)
  ======================================================================
  La contratación directa crea la solicitud sin reseña ni imagen (CD-02). El
  equipo pide los materiales al cliente (como en la venta asistida) y los
  registra aquí hasta que exista la carga por el propio cliente (CD-04).

    POST /api/solicitudes/SOL-…/materiales              textos (JSON)
    POST /api/solicitudes/SOL-…/materiales/imagen       imagen (cuerpo binario)
         ?slot=principal&kind=logo|foto   o   ?slot=1|2|3   (fotografías adicionales)
    POST /api/solicitudes/SOL-…/materiales/quitar       quitar una fotografía adicional (JSON)
    POST /api/solicitudes/SOL-…/materiales/confirmar    materiales completos (JSON)

  Reglas:
    · Solo solicitudes con canal = 'directo' y en estado pendiente o en_revision.
    · Mismas reglas que el formulario actual (solicitud-core.js, sin
      modificarlo): longitudes, enlaces, redes sociales, teléfono, WhatsApp, y
      el tipo REAL de la imagen por su contenido (JPG, PNG o WebP, ≤ 5 MB,
      300–8000 px). Las imágenes van al mismo bucket privado (R2).
    · «Materiales completos» exige reseña, servicios, imagen principal y un
      contacto comercial publicable, más la constancia de cómo los envió el
      cliente y de que declaró tener derecho a usar las imágenes y autorizó
      publicar la información comercial. C-2: a una persona natural se le
      piden reseña, imagen y un contacto público; los servicios son opcionales.
    · C-4: si se cambia algo después de confirmar, la confirmación queda sin
      efecto y hay que confirmar de nuevo antes de aprobar.
    · NADA de esto aprueba ni publica: la solicitud sigue en su estado. Para
      aprobar hacen falta además el pago confirmado, la aprobación de la vista
      previa por el cliente y el cambio de estado manual; para publicar, el
      Pull Request y el BIZ-id (flujo habitual, sin cambios).
    · Lee el sistema de pagos solo para MOSTRAR si el pago está confirmado
      (consultas SELECT); no escribe en ninguna tabla billing_*.
    · Cada cambio queda en el historial de la solicitud (application_events).
*/
import { LIMITS, IMAGE_KINDS, REQUEST_ID_RE, normalizeUrl, socialUrl, validateImage } from "../../js/directorio/solicitud-core.js";
import { SUSCRIPCION_CONTRATADA } from "../../functions/_lib/pagos.js";

export const CAMPOS = ["title", "summary", "services", "phone", "whatsapp", "website", "address", "instagram", "facebook", "tiktok", "linkedin"];
const CONTACTO = ["phone", "whatsapp", "website", "instagram", "facebook", "tiktok", "linkedin"];
const EDITABLE = ["pendiente", "en_revision"];
const REDES = { instagram: "Instagram", facebook: "Facebook", tiktok: "TikTok", linkedin: "LinkedIn" };

const one = (v) => (v == null ? "" : String(v)).replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
const multi = (v) => (v == null ? "" : String(v)).replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, " ").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
const digits = (v) => one(v).replace(/\D/g, "");
const fail = (status, error, errors) => ({ ok: false, status, error, ...(errors ? { errors } : {}) });

function extras(row) {
  try {
    const l = JSON.parse(row.extra_images || "[]");
    return Array.isArray(l) ? l.slice(0, LIMITS.extraImagesMax) : [];
  } catch {
    return [];
  }
}

/* ---------- Estado de una contratación directa (para el panel) ---------- */
export async function pagoConfirmado(db, appId) {
  const r = await db
    .prepare(
      `SELECT 1 AS x FROM business_memberships m
       WHERE m.application_id = ? AND m.status <> 'retirada' AND (
         EXISTS (SELECT 1 FROM billing_subscriptions s WHERE s.membership_id = m.id AND s.status IN (${SUSCRIPCION_CONTRATADA.map(() => "?").join(",")}))
         OR EXISTS (SELECT 1 FROM billing_audit a WHERE a.membership_id = m.id AND a.action = 'primer_pago_confirmado'))
       LIMIT 1`
    )
    .bind(appId, ...SUSCRIPCION_CONTRATADA)
    .first();
  return !!r;
}

/* Qué falta para «materiales completos».
   C-2: a una persona natural no se le exigen productos o servicios (es
   opcional), y el contacto es «público», no «comercial» (una red social basta). */
export const esPersona = (row) => !!row && row.contratante_tipo === "persona";
export function faltantes(row) {
  const f = [];
  const persona = esPersona(row);
  if (!String(row.summary || "").trim()) f.push("reseña");
  if (!persona && !String(row.services || "").trim()) f.push("servicios");
  if (!(Number(row.image_bytes) > 0) || !row.image_type) f.push("imagen principal");
  if (!CONTACTO.some((k) => String(row[k] || "").trim())) f.push(persona ? "contacto público" : "contacto comercial");
  return f;
}

/* C-4: cualquier cambio en materiales ya confirmados deja sin efecto la
   confirmación; hay que volver a marcarlos como completos antes de aprobar. */
const RECONFIRMAR = " · La confirmación anterior de materiales queda sin efecto: hay que volver a marcarlos como completos";
const anulaConfirmacion = (row) => (row.materials_received_at ? ", materials_received_at = NULL" : "");
const notaReconfirmar = (row) => (row.materials_received_at ? RECONFIRMAR : "");

export async function estadoDirecta(db, row) {
  if (!row || row.canal !== "directo") return null;
  const m = await db.prepare("SELECT id FROM business_memberships WHERE application_id = ? AND status <> 'retirada' ORDER BY created_at DESC LIMIT 1").bind(row.id).first();
  const l = m ? await db.prepare("SELECT status, expires_at FROM billing_payment_links WHERE membership_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1").bind(m.id).first() : null;
  const pagado = await pagoConfirmado(db, row.id);
  const now = new Date().toISOString();
  const enlace = !l ? "sin_enlace" : l.status === "pendiente" ? (l.expires_at > now ? "pendiente" : "vencido") : l.status;
  const falta = faltantes(row);
  return {
    pago: pagado ? "confirmado" : "pendiente",
    enlace,
    editable: EDITABLE.includes(row.status),
    materialesCompletos: !!row.materials_received_at && !falta.length,
    materialesConfirmados: row.materials_received_at || null,
    faltan: falta,
    etapa: !pagado ? "iniciada" : row.materials_received_at && !falta.length ? "materiales_completos" : "pagada_materiales_pendientes",
  };
}

async function fila(db, id) {
  if (!REQUEST_ID_RE.test(id || "")) return null;
  return db.prepare("SELECT * FROM business_applications WHERE id = ?").bind(id).first();
}

function puedeEditar(row) {
  if (!row) return fail(404, "Solicitud no encontrada");
  if (row.canal !== "directo") return fail(409, "Solo las contrataciones directas se completan aquí. Las demás solicitudes traen sus materiales en el formulario.");
  if (!EDITABLE.includes(row.status)) return fail(409, `La solicitud está «${row.status}»: sus materiales ya no se pueden cambiar aquí.`);
  return null;
}

/* El historial solo admite recibida|correos|estado|revision (CHECK de la migración 0002, que no se cambia):
   los materiales quedan como «revision» con el detalle «Materiales …». */
const evento = (db, id, at, actor, _tipo, status, detail) =>
  db.prepare("INSERT INTO application_events (application_id, at, actor, action, from_status, to_status, detail) VALUES (?, ?, ?, 'revision', ?, ?, ?)").bind(id, at, actor, status, status, String(detail || "").slice(0, 1000) || null);

/* ---------- Textos ---------- */
export function validarTextos(input) {
  const d = {};
  const e = {};
  d.title = one(input.title);
  d.summary = multi(input.summary);
  d.services = multi(input.services);
  d.address = one(input.address);
  d.phone = one(input.phone);
  d.whatsapp = one(input.whatsapp);
  d.website = one(input.website);
  for (const k of Object.keys(REDES)) d[k] = one(input[k]);
  if (d.title.length > LIMITS.text) e.title = `Máximo ${LIMITS.text} caracteres.`;
  if (d.summary.length > LIMITS.summary) e.summary = `Máximo ${LIMITS.summary} caracteres.`;
  if (d.services.length > LIMITS.services) e.services = `Máximo ${LIMITS.services} caracteres.`;
  if (d.address.length > LIMITS.address) e.address = `Máximo ${LIMITS.address} caracteres.`;
  if (d.phone) {
    const n = digits(d.phone).length;
    if (n < 10 || n > 15) e.phone = "Escribe un teléfono válido, ej. +1 403 555 1234.";
  }
  if (d.whatsapp) {
    const w = digits(d.whatsapp);
    if (w.length < 11 || w.length > 15) e.whatsapp = "Incluye el código de país (1 para Canadá), ej. 1 403 555 1234.";
    else d.whatsapp = w;
  }
  if (d.website) {
    const u = normalizeUrl(d.website);
    if (!u || u.length > LIMITS.url) e.website = "Escribe un enlace válido, ej. https://minegocio.ca";
    else d.website = u;
  }
  for (const [k, nombre] of Object.entries(REDES)) {
    if (!d[k]) continue;
    const u = socialUrl(k, d[k]);
    if (!u || u.length > LIMITS.url) e[k] = `Escribe el @usuario o el enlace de ${nombre}.`;
    else d[k] = u;
  }
  return { data: d, errors: e };
}

export async function guardarTextos(db, id, input, identity) {
  const row = await fila(db, id);
  const no = puedeEditar(row);
  if (no) return no;
  const { data, errors } = validarTextos(input || {});
  if (Object.keys(errors).length) return fail(400, "Revisa los campos marcados.", errors);
  const cambios = CAMPOS.filter((k) => (data[k] || "") !== (row[k] || ""));
  if (!cambios.length) return { ok: true, cambios: [] };
  const now = new Date().toISOString();
  await db.batch([
    db
      .prepare(`UPDATE business_applications SET ${CAMPOS.map((k) => `${k} = ?`).join(", ")}${anulaConfirmacion(row)}, updated_at = ? WHERE id = ? AND canal = 'directo' AND status IN ('pendiente','en_revision')`)
      .bind(...CAMPOS.map((k) => data[k] || null), now, id),
    evento(db, id, now, identity.email, "materiales", row.status, `Materiales actualizados: ${cambios.join(", ")}${notaReconfirmar(row)}`),
  ]);
  return { ok: true, cambios, reconfirmar: !!row.materials_received_at };
}

/* ---------- Imágenes ---------- */
export async function subirImagen(env, id, { slot, kind, bytes }, identity) {
  const db = env.DIRECTORIO_DB;
  const row = await fila(db, id);
  const no = puedeEditar(row);
  if (no) return no;
  const v = validateImage(bytes);
  if (!v.ok) return fail(400, v.error);
  const info = v.info;
  const now = new Date().toISOString();
  if (slot === "principal") {
    if (!IMAGE_KINDS[kind]) return fail(400, "Indica si la imagen es una fotografía o un logotipo.");
    const key = `solicitudes/${id}/imagen.${info.ext}`;
    await env.SOLICITUDES.put(key, bytes, { httpMetadata: { contentType: info.type } });
    await db.batch([
      db
        .prepare(`UPDATE business_applications SET image_kind = ?, image_key = ?, image_type = ?, image_bytes = ?, image_width = ?, image_height = ?${anulaConfirmacion(row)}, updated_at = ? WHERE id = ? AND canal = 'directo'`)
        .bind(kind, key, info.type, info.size, info.width, info.height, now, id),
      evento(db, id, now, identity.email, "materiales", row.status, `Imagen principal (${IMAGE_KINDS[kind]}): ${info.type}, ${info.width}×${info.height} px, ${info.size} bytes${notaReconfirmar(row)}`),
    ]);
    if (row.image_key && row.image_key !== key && row.image_key.startsWith(`solicitudes/${id}/`)) await env.SOLICITUDES.delete(row.image_key);
    return { ok: true, reconfirmar: !!row.materials_received_at };
  }
  const n = Number(slot);
  const lista = extras(row);
  if (!Number.isInteger(n) || n < 1 || n > LIMITS.extraImagesMax || n > lista.length + 1) return fail(400, "Posición de la fotografía adicional no válida.");
  const key = `solicitudes/${id}/adicional-${n}.${info.ext}`;
  await env.SOLICITUDES.put(key, bytes, { httpMetadata: { contentType: info.type } });
  const anterior = lista[n - 1];
  lista[n - 1] = { key, type: info.type, bytes: info.size, width: info.width, height: info.height };
  await db.batch([
    db.prepare(`UPDATE business_applications SET extra_images = ?${anulaConfirmacion(row)}, updated_at = ? WHERE id = ? AND canal = 'directo'`).bind(JSON.stringify(lista), now, id),
    evento(db, id, now, identity.email, "materiales", row.status, `Fotografía adicional ${n}: ${info.type}, ${info.width}×${info.height} px${notaReconfirmar(row)}`),
  ]);
  if (anterior && anterior.key !== key && String(anterior.key).startsWith(`solicitudes/${id}/`)) await env.SOLICITUDES.delete(anterior.key);
  return { ok: true, reconfirmar: !!row.materials_received_at };
}

export async function quitarAdicional(env, id, input, identity) {
  const db = env.DIRECTORIO_DB;
  const row = await fila(db, id);
  const no = puedeEditar(row);
  if (no) return no;
  const lista = extras(row);
  const n = Number(input && input.n);
  if (!Number.isInteger(n) || n < 1 || n > lista.length) return fail(400, "Fotografía adicional no válida.");
  const [quitada] = lista.splice(n - 1, 1);
  const now = new Date().toISOString();
  await db.batch([
    db.prepare(`UPDATE business_applications SET extra_images = ?${anulaConfirmacion(row)}, updated_at = ? WHERE id = ? AND canal = 'directo'`).bind(lista.length ? JSON.stringify(lista) : null, now, id),
    evento(db, id, now, identity.email, "materiales", row.status, `Fotografía adicional ${n} quitada${notaReconfirmar(row)}`),
  ]);
  if (quitada && String(quitada.key).startsWith(`solicitudes/${id}/`)) await env.SOLICITUDES.delete(quitada.key);
  return { ok: true, reconfirmar: !!row.materials_received_at };
}

/* ---------- Materiales completos ---------- */
export async function confirmarMateriales(db, id, input, identity) {
  const row = await fila(db, id);
  const no = puedeEditar(row);
  if (no) return no;
  const falta = faltantes(row);
  if (falta.length) return fail(409, `Faltan materiales: ${falta.join(", ")}.`);
  const origen = one(input && input.origen).slice(0, 200);
  if (origen.length < 5) return fail(400, "Indica cómo envió el cliente los materiales (por ejemplo: «correo del cliente del 05-01-2027»).");
  if (input.derechos !== true) return fail(400, "Confirma que el cliente declaró tener derecho a usar las imágenes.");
  if (input.publicacion !== true) return fail(400, "Confirma que el cliente autorizó publicar la información comercial.");
  const now = new Date().toISOString();
  const primera = !row.materials_received_at;
  await db.batch([
    db.prepare("UPDATE business_applications SET materials_received_at = ?, updated_at = ? WHERE id = ? AND canal = 'directo' AND status IN ('pendiente','en_revision')").bind(primera ? now : row.materials_received_at, now, id),
    evento(db, id, now, identity.email, "materiales_completos", row.status, `${primera ? "Materiales completos" : "Materiales completos (nueva confirmación)"} · Origen: ${origen} · El cliente declaró tener derecho a usar las imágenes y autorizó publicar la información comercial · No aprueba ni publica`),
  ]);
  return { ok: true, materialesConfirmados: primera ? now : row.materials_received_at };
}

/* ---------- Constancias de aceptación (solo lectura) ----------
   Registros de una sola escritura que guarda el alta (functions/_lib/
   contratacion-alta.js) en constancias/SOL-…/<enlace>.json. Se comprueba:
     · la huella del registro completo frente a la anotada en el historial;
     · la huella de cada texto aceptado frente al texto guardado. */
async function sha256Hex(bytes) {
  const d = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

export async function constancias(env, id) {
  if (!REQUEST_ID_RE.test(id || "")) return null;
  const { objects = [] } = (await env.SOLICITUDES.list({ prefix: `constancias/${id}/` })) || {};
  const { results: eventos = [] } = await env.DIRECTORIO_DB.prepare("SELECT detail FROM application_events WHERE application_id = ? AND action = 'revision' AND detail LIKE 'Constancia %'").bind(id).all();
  const out = [];
  for (const { key } of objects.slice(0, 50)) {
    const obj = await env.SOLICITUDES.get(key);
    if (!obj) continue;
    const bytes = new Uint8Array(await obj.arrayBuffer());
    const huella = await sha256Hex(bytes);
    let r = null;
    try {
      r = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      r = null;
    }
    const textos = [];
    for (const t of (r && r.textos) || []) {
      textos.push({ kind: t.kind, version: t.version, sha256: t.sha256, texto: t.texto, coincide: (await sha256Hex(new TextEncoder().encode(String(t.texto || "")))) === t.sha256 });
    }
    out.push({
      key,
      huella,
      enHistorial: eventos.some((e) => String(e.detail || "").includes(`${key} · sha256 ${huella}`)),
      integra: !!r && textos.length > 0 && textos.every((t) => t.coincide),
      accepted_at: r && r.accepted_at,
      lang: r && r.lang,
      membership_id: r && r.membership_id,
      payment_link_id: r && r.payment_link_id,
      identidad: r && r.identidad ? { nombre: r.identidad.nombre, responsable: r.identidad.responsable, contratante_tipo: r.identidad.contratante_tipo } : null,
      textos,
    });
  }
  /* Sesión de Stripe del enlace (solo lectura, la guarda el sistema de pagos al abrir el pago). */
  for (const c of out) {
    if (!c.payment_link_id) continue;
    const l = await env.DIRECTORIO_DB.prepare("SELECT status, checkout_session_id, terms_version, accepted_at FROM billing_payment_links WHERE id = ?").bind(c.payment_link_id).first();
    c.enlace = l ? { estado: l.status, sesion: l.checkout_session_id || null, condiciones: l.terms_version || null, condicionesAceptadas: l.accepted_at || null } : null;
  }
  return out.sort((a, b) => String(b.accepted_at).localeCompare(String(a.accepted_at)));
}
