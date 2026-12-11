/*
  functions/_lib/pagos.js — Núcleo de suscripciones del Perfil Empresarial
  Premium (Stripe Checkout + Billing). Solo servidor (functions/ no se publica).
  ===========================================================================
  Flujo aprobado (27-11-2026):
    solicitud → revisión → aprobación → ENLACE INDIVIDUAL DE PAGO → Stripe
    Checkout → confirmación por WEBHOOK firmado → solicitud pagada →
    creación y publicación de la miniweb (manual, Pull Request).
  El pago nunca publica nada.

  Separación de estados: este módulo solo escribe en las tablas billing_*
  (migración 0006) y deja constancia en application_events / membership_events.
  No modifica business_applications ni business_memberships.

  Protección de cortesías (regla general, no solo identificadores):
    solo una membresía PREMIUM_PAID (en revisión o activa) puede tener enlace,
    cliente o suscripción; nunca si la solicitud o el BIZ-id tienen una
    cortesía PREMIUM_GIFT o figuran en billing_protected. La regla se aplica
    aquí (mensaje claro) y en la base (triggers de 0006).
*/
import { stripeRequest, StripeError, EXPANSIONES_VALIDAS, STRIPE_API_VERSION, modoConfigurado } from "./stripe.js";
import { evaluarFidelidad, registrarFacturaGratuita, registrarDisputa, tablasListas, fidelidadDesdeWebhook, detectarCobroMesGratuito, alertarPendientesAtascados } from "./fidelidad.js";

export const PRICE_CENTS = 2499;
export const CURRENCY = "cad";
export const PRICE_LABEL = "$24.99 CAD al mes";
/* Versión de las condiciones que se muestran y aceptan antes del pago.
   Cambiarla cada vez que cambie el texto de pago.html / condiciones(). */
export const TERMS_VERSION = "pagos-premium-2026-12-v4";
/* Historial de versiones (lo aceptado queda en billing_payment_links.terms_version):
   v1 — entrega «…en un plazo de hasta N días hábiles desde la confirmación del
        pago. Se publica solo cuando tú apruebas la vista previa.»
   v2 — el plazo se cuenta desde la confirmación del primer pago Y la recepción
        completa de los materiales (texto aprobado por la dirección).
   v3 — añade el beneficio de fidelidad del mes 13 (decisión comercial del
        05-12-2026; redacción pendiente de revisión legal). */
export const TERMS_V1_ENTREGA = (n) => `Preparamos tu miniweb y te enviamos la vista previa en un plazo de hasta ${n} días hábiles desde la confirmación del pago. Se publica solo cuando tú apruebas la vista previa.`;

/* Beneficio de fidelidad (mes 13). Redacción PENDIENTE DE REVISIÓN LEGAL. */
export const FIDELIDAD_TEXTO = "Al completar 12 mensualidades pagadas, tu mensualidad número 13 es gratuita: se emite una factura de $0, que puedes consultar en el portal seguro de Stripe, y tu Perfil Premium sigue activo. Se concede una sola vez por suscripción. No cuentan las mensualidades devueltas, impagas o en disputa.";

export const LINK_ID_RE = /^PAY-\d{8}-[A-Z2-9]{6}$/;
export const TOKEN_RE = /^[A-Za-z0-9_-]{32}$/;
const SESSION_RE = /^cs_(test|live)_[A-Za-z0-9]{10,}$/;
const DEFAULTS = { grace_days: 7, link_ttl_days: 7, delivery_business_days: 10, refund_window_days: 30 };
/* Suscripción CONTRATADA: el primer pago se hizo (o está en prueba). Solo
   estas impiden contratar otra vez y solo una puede existir por membresía
   (índice idx_billing_subs_one_contracted, migración 0007). */
export const SUSCRIPCION_CONTRATADA = ["trialing", "active", "past_due", "unpaid", "paused"];
/* INTENTO de contratación: Stripe Checkout crea la suscripción «incomplete»
   cuando el primer cobro falla; pasa a «incomplete_expired» si no se paga.
   Se conserva como historial y nunca bloquea un nuevo intento. */
export const INTENTO_DE_PAGO = ["incomplete", "incomplete_expired"];
const ESTADO_CONTRATADA = { active: "suscripcion_activa", trialing: "suscripcion_en_prueba", past_due: "suscripcion_pago_pendiente", unpaid: "suscripcion_impagada", paused: "suscripcion_pausada" };
const enLista = (lista) => lista.map(() => "?").join(",");
const INVOICE_RANK = { draft: 0, open: 1, uncollectible: 2, void: 3, paid: 3 };
/* El estado de una factura solo avanza; la comparación va dentro del UPSERT. */
const RANGO_SQL = (col) => `(CASE ${col} ${Object.entries(INVOICE_RANK).map(([k, v]) => `WHEN '${k}' THEN ${v}`).join(" ")} ELSE 0 END)`;

const ID_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const stamp = (d) => d.toISOString().slice(0, 10).replace(/-/g, "");
function randomSuffix(n = 6) {
  const bytes = crypto.getRandomValues(new Uint8Array(n));
  return [...bytes].map((b) => ID_ALPHABET[b % ID_ALPHABET.length]).join("");
}
export const newLinkId = (d = new Date()) => `PAY-${stamp(d)}-${randomSuffix()}`;
export const newMembershipId = (d = new Date()) => `MEM-${stamp(d)}-${randomSuffix()}`;

/* Token secreto del enlace: 24 bytes aleatorios (32 caracteres base64url).
   En D1 solo se guarda su huella SHA-256. */
export function newToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export async function hashToken(token) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("pdm-pago|" + token));
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

const diasHabiles = (n) => (Number(n) === 1 ? "1 día hábil" : `${n} días hábiles`);
const iso = (sec) => (sec ? new Date(sec * 1000).toISOString() : null);
const nowIso = () => new Date().toISOString();

/* ---------- Configuración ---------- */
export async function settings(db) {
  const out = { ...DEFAULTS };
  try {
    const { results } = await db.prepare("SELECT key, value FROM billing_settings").all();
    for (const r of results || []) if (r.key in out && Number.isFinite(Number(r.value))) out[r.key] = Number(r.value);
  } catch {
    /* sin tablas: valores por defecto */
  }
  return out;
}

export async function schemaReady(db) {
  try {
    const r = await db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name IN ('billing_payment_links','billing_subscriptions','billing_events','billing_protected')").first();
    return !!r && r.n === 4;
  } catch {
    return false;
  }
}

/* Condiciones que se muestran ANTES del pago (y se repiten en la confirmación). */
export function condiciones(cfg, { miniwebPublicada = false } = {}) {
  return {
    version: TERMS_VERSION,
    precio: PRICE_LABEL,
    precioCentavos: PRICE_CENTS,
    moneda: "CAD",
    /* Opción A (condición 9, 08-12-2026): eRadio Global Corp. no está registrada en GST/HST
       (por debajo del umbral). Nunca se presenta como exención permanente. */
    impuestos: "Precio final: $24.99 CAD al mes. Hoy no se cobran impuestos adicionales. Si en el futuro la ley nos obliga a cobrarlos, se añadirán al precio: te avisaremos antes y el total se mostrará en la página de pago antes de confirmar.",
    renovacion: "La suscripción se renueva automáticamente cada mes, en la misma fecha del primer pago, hasta que la canceles. Si ese día no existe en un mes (29, 30 o 31), se cobra el último día de ese mes y después vuelve a la fecha original.",
    permanencia: "Sin permanencia mínima.",
    fidelidad: FIDELIDAD_TEXTO,
    cancelacion: "Puedes cancelar cuando quieras desde el portal seguro de Stripe: la cancelación se aplica al final del período ya pagado y no se cobra la siguiente renovación.",
    inicio: "El período contratado empieza el día en que se confirma tu primer pago.",
    entrega: miniwebPublicada
      ? "Tu miniweb ya está publicada: sigue activa, con la misma dirección y contenidos, y no hay que elaborarla de nuevo. La membresía Premium de pago empieza con tu primer pago."
      : `Preparamos tu miniweb y te enviamos una vista previa en un plazo máximo de ${diasHabiles(cfg.delivery_business_days)}, contados a partir de la confirmación del primer pago y de la recepción completa de todos los materiales necesarios para su elaboración. Tu miniweb se publicará únicamente después de recibir tu aprobación de la vista previa.`,
    devolucion: `Si tu empresa no puede aprobarse para el Directorio o no podemos prestarte el servicio, te devolvemos el 100 % del primer pago y cancelamos la suscripción para que no haya renovaciones. Emitimos la devolución dentro de los ${cfg.refund_window_days} días siguientes a la confirmación del primer pago; tu banco suele reflejarla en 5 a 10 días hábiles.`,
    impago: `Si un cobro mensual es rechazado, Stripe vuelve a intentarlo y te avisa por correo. Tienes ${cfg.grace_days} días de gracia para actualizar tu tarjeta; un impago nunca borra tu perfil ni tus estadísticas.`,
  };
}

/* ---------- Protección de cortesías ---------- */
/* ¿Se puede cobrar a esta membresía? Devuelve { ok, motivo }. */
export async function puedeCobrar(db, membershipId) {
  const m = await db.prepare("SELECT id, plan, status, application_id, business_id FROM business_memberships WHERE id = ?").bind(membershipId).first();
  if (!m) return { ok: false, motivo: "membresia_inexistente" };
  if (m.plan !== "PREMIUM_PAID") return { ok: false, motivo: m.plan === "PREMIUM_GIFT" ? "cortesia" : "plan_no_pagado" };
  if (!["en_revision", "activa"].includes(m.status)) return { ok: false, motivo: "membresia_no_vigente" };
  if (m.business_id) {
    const p = await db.prepare("SELECT reason FROM billing_protected WHERE business_id = ?").bind(m.business_id).first();
    if (p) return { ok: false, motivo: "perfil_protegido" };
  }
  const gift = await db
    .prepare("SELECT 1 AS x FROM business_memberships WHERE plan = 'PREMIUM_GIFT' AND status <> 'retirada' AND ((? IS NOT NULL AND application_id = ?) OR (? IS NOT NULL AND business_id = ?)) LIMIT 1")
    .bind(m.application_id, m.application_id, m.business_id, m.business_id)
    .first();
  if (gift) return { ok: false, motivo: "cortesia" };
  return { ok: true, membership: m };
}

async function audit(db, actor, action, membershipId, objectId, detail) {
  await db.prepare("INSERT INTO billing_audit (at, actor, action, membership_id, object_id, detail) VALUES (?, ?, ?, ?, ?, ?)").bind(nowIso(), actor, action, membershipId || null, objectId || null, detail || null).run();
}
const cambios = (r) => Number((r && r.meta && r.meta.changes) || 0);

/* Mensaje técnico apto para registros: sin correos, claves ni secretos, corto. */
export function limpiarError(e) {
  let m = String((e && (e.message || e.code)) || e || "error");
  if (e && e.requestId) m += ` · ${e.requestId}`;
  if (e && e.stripeMessage) m += ` · ${e.stripeMessage}`;
  return m
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[correo]")
    .replace(/\b(sk|rk|pk)_(test|live)_[A-Za-z0-9*]+/g, "[clave]")
    .replace(/whsec_[A-Za-z0-9]+/g, "[secreto]")
    .replace(/Bearer\s+\S+/gi, "Bearer [oculto]")
    .slice(0, 200);
}

/* Error de Stripe en una operación del cliente (p. ej. crear el Checkout):
   queda en la auditoría con estado, tipo, código, Request-Id y mensaje
   limpio. Devuelve una referencia corta para que el cliente la cite. */
export async function registrarErrorStripe(db, { accion, membershipId = null, objectId = null, error }) {
  const referencia = "ERR-" + Date.now().toString(36).toUpperCase() + "-" + Math.floor(Math.random() * 1296).toString(36).toUpperCase().padStart(2, "0");
  const detalle = `${referencia} · ${error && error.status ? `HTTP ${error.status}` : "sin respuesta"}${error && error.type ? ` ${error.type}` : ""}${error && error.code ? `/${error.code}` : ""} · ${limpiarError(error)}`;
  try {
    await db.prepare("INSERT INTO billing_audit (at, actor, action, membership_id, object_id, detail) VALUES (?, 'sistema', ?, ?, ?, ?)").bind(nowIso(), accion, membershipId, objectId, detalle.slice(0, 400)).run();
  } catch (e) {
    console.error("Auditoría no registrada", limpiarError(e));
  }
  console.error("Stripe", accion, detalle);
  return referencia;
}

/* Firma estable de un objeto (claves ordenadas) para claves de idempotencia */
async function firma(obj) {
  const orden = (v) => (Array.isArray(v) ? v.map(orden) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, orden(v[k])])) : v);
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(orden(obj))));
  return [...new Uint8Array(d)].slice(0, 12).map((x) => x.toString(16).padStart(2, "0")).join("");
}

/* Vencimiento de la sesión de Checkout ESTABLE por tramos de 10 minutos:
   todas las peticiones del mismo tramo envían exactamente el mismo
   expires_at (entre 60 y 70 minutos por delante; Stripe exige 30 min–24 h). */
export const TRAMO_CHECKOUT_S = 600;
export function vencimientoCheckout(now = new Date()) {
  const s = Math.floor(now.getTime() / 1000);
  return Math.floor(s / TRAMO_CHECKOUT_S) * TRAMO_CHECKOUT_S + 4200;
}

async function applicationNote(db, applicationId, detail) {
  if (!applicationId) return;
  try {
    await db.prepare("INSERT INTO application_events (application_id, at, actor, action, detail) VALUES (?, ?, 'sistema', 'revision', ?)").bind(applicationId, nowIso(), detail).run();
  } catch (e) {
    console.error("Historial de solicitud no registrado", applicationId, e && e.message);
  }
}
async function membershipNote(db, membershipId, action, detail) {
  try {
    await db.prepare("INSERT INTO membership_events (membership_id, at, actor, action, detail) VALUES (?, ?, 'sistema', ?, ?)").bind(membershipId, nowIso(), action, detail).run();
  } catch (e) {
    console.error("Historial de membresía no registrado", membershipId, e && e.message);
  }
}

/* ---------- Enlace individual de pago (lo genera el panel) ---------- */
/* Para una solicitud Premium aprobada por el equipo. Usa su membresía
   PREMIUM_PAID o la crea («en_revision») si no existe. Devuelve el token UNA
   sola vez. Lanza Error con `code` si no se permite. */
export async function crearEnlacePago(db, { applicationId, actor, livemode = 0, now = new Date() }) {
  const fail = (code, msg) => Object.assign(new Error(msg), { code });
  const app = await db.prepare("SELECT id, status, name, email, notes, business_id FROM business_applications WHERE id = ?").bind(applicationId).first();
  if (!app) throw fail("no_existe", "La solicitud no existe.");
  if (!["en_revision", "aprobada"].includes(app.status)) throw fail("estado", "Solo se genera el enlace para una solicitud en revisión o aprobada.");
  if (/^Plan solicitado: Plan Gratuito/.test(app.notes || "")) throw fail("gratuito", "La solicitud es del plan Gratuito: no se cobra.");
  let m = await db.prepare("SELECT id, plan FROM business_memberships WHERE application_id = ? AND status <> 'retirada' ORDER BY created_at DESC LIMIT 1").bind(app.id).first();
  if (m && m.plan !== "PREMIUM_PAID") throw fail("cortesia", "La solicitud tiene una membresía que no es de pago (cortesía o gratuita): no se cobra.");
  /* Un mismo BIZ-id nunca tiene dos membresías vigentes (p. ej., un fundador
     convertido y además una solicitud con su BIZ-id): evita cobros duplicados. */
  if (app.business_id && ((await db.prepare("SELECT 1 AS x FROM business_memberships WHERE business_id = ? AND status <> 'retirada' AND plan IN ('PREMIUM_PAID','PREMIUM_GIFT') AND COALESCE(application_id, '') <> ? LIMIT 1").bind(app.business_id, app.id).first()) || (await conversionDe(db, app.business_id)))) {
    throw fail("duplicado", "Ese BIZ-id ya tiene otra membresía vigente.");
  }
  const stmts = [];
  if (!m) {
    m = { id: newMembershipId(now), plan: "PREMIUM_PAID" };
    /* Dentro de la transacción: solo si nadie creó otra membresía para la
       misma solicitud entre la lectura y la escritura (dos clics a la vez). */
    stmts.push(db.prepare("INSERT INTO business_memberships (id, plan, status, business_name, application_id, business_id, created_at, updated_at, updated_by) SELECT ?, 'PREMIUM_PAID', 'en_revision', ?, ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM business_memberships WHERE application_id = ? AND status <> 'retirada') AND NOT EXISTS (SELECT 1 FROM business_memberships WHERE ? IS NOT NULL AND business_id = ? AND status <> 'retirada' AND plan IN ('PREMIUM_PAID','PREMIUM_GIFT'))").bind(m.id, app.name, app.id, app.business_id || null, now.toISOString(), now.toISOString(), actor, app.id, app.business_id || null, app.business_id || null));
    stmts.push(db.prepare("INSERT INTO membership_events (membership_id, at, actor, action, to_status, detail) SELECT ?, ?, ?, 'crear', 'en_revision', ? WHERE EXISTS (SELECT 1 FROM business_memberships WHERE id = ?)").bind(m.id, now.toISOString(), actor, `Membresía Premium de pago creada para el enlace de pago de ${app.id}`, m.id));
  } else {
    const ok = await puedeCobrar(db, m.id);
    if (!ok.ok) throw fail(ok.motivo, "Esta membresía no admite cobros (" + ok.motivo + ").");
  }
  const live = await db.prepare(`SELECT 1 AS x FROM billing_subscriptions WHERE membership_id = ? AND status IN (${enLista(SUSCRIPCION_CONTRATADA)})`).bind(m.id, ...SUSCRIPCION_CONTRATADA).first();
  if (live) throw fail("ya_suscrita", "La membresía ya tiene una suscripción contratada.");
  const cfg = await settings(db);
  const token = newToken();
  const link = { id: newLinkId(now), expires_at: new Date(now.getTime() + cfg.link_ttl_days * 86400000).toISOString() };
  stmts.push(db.prepare("UPDATE billing_payment_links SET status = 'revocado', revoked_at = ?, revoked_by = ? WHERE membership_id = ? AND status = 'pendiente'").bind(now.toISOString(), actor, m.id));
  const linkIdx = stmts.length;
  stmts.push(db.prepare("INSERT INTO billing_payment_links (id, membership_id, application_id, business_name, email, token_sha256, livemode, created_at, created_by, expires_at) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM business_memberships WHERE id = ?)").bind(link.id, m.id, app.id, app.name, app.email || null, await hashToken(token), livemode ? 1 : 0, now.toISOString(), actor, link.expires_at, m.id));
  stmts.push(db.prepare("INSERT INTO billing_audit (at, actor, action, membership_id, object_id, detail) SELECT ?, ?, 'enlace_creado', ?, ?, ? WHERE EXISTS (SELECT 1 FROM billing_payment_links WHERE id = ?)").bind(now.toISOString(), actor, m.id, link.id, `Vence ${link.expires_at.slice(0, 10)}`, link.id));
  try {
    const out = await db.batch(stmts);
    const changes = out[linkIdx] && out[linkIdx].meta ? out[linkIdx].meta.changes : 1;
    if (!changes) throw fail("concurrente", "Otra persona generó el enlace al mismo tiempo.");
  } catch (e) {
    if (e && e.code) throw e;
    if (/cobro no permitido/.test(String(e && e.message))) throw fail("protegido", "Cobro no permitido para esta membresía.");
    throw e;
  }
  await applicationNote(db, app.id, `Enlace de pago ${link.id} generado (vence ${link.expires_at.slice(0, 10)}).`);
  return { linkId: link.id, membershipId: m.id, token, expiresAt: link.expires_at };
}

/* ---------- Conversión de un fundador a Premium de pago ---------- */
/* Autorización individual de la Dirección y consentimiento del empresario.
   - Solo perfiles con motivo «fundador»: cortesías e institucionales siguen
     protegidos (no hay ninguna vía para convertirlos).
   - La miniweb publicada (BIZ-id, slug, URL, fotos, videos, estadísticas,
     vCard, QR, SEO) no se toca.
   - La PROTECCIÓN DE FUNDADOR SIGUE INTACTA hasta el primer pago: mientras
     espera, el fundador conserva todo. La membresía se crea sin BIZ-id (el
     BIZ-id destino queda en el historial) y se vincula al pagar; solo entonces
     se retira la protección de ESE BIZ-id. Un enlace vencido o una anulación
     no tienen nada que restaurar.
   - Todo en UNA transacción (D1 batch); dos conversiones simultáneas → una. */
export const BIZ_RE = /^BIZ-\d{3}$/;
const CORREO_RE = /^[^\s@<>(),;:"\[\]\\]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;
const texto = (t, max = 200) => String(t == null ? "" : t).trim().slice(0, max);
/* Conversión vigente (no anulada) hacia un BIZ-id, por su historial */
const CONVERSION_VIGENTE = `EXISTS (SELECT 1 FROM billing_audit a JOIN business_memberships cm ON cm.id = a.membership_id
                                     WHERE a.action = 'fundador_conversion_iniciada' AND a.object_id = ? AND cm.status <> 'retirada')`;

/* ¿Es la membresía de una conversión de fundador? (página de pago, webhooks) */
export async function conversionDeMembresia(db, membershipId) {
  return db.prepare("SELECT object_id AS business_id, detail FROM billing_audit WHERE membership_id = ? AND action = 'fundador_conversion_iniciada' ORDER BY id DESC LIMIT 1").bind(membershipId).first();
}

/* Conversión vigente de un BIZ-id, con su estado. */
export async function conversionDe(db, businessId) {
  return db
    .prepare(
      `SELECT m.id AS membership_id, m.status, m.business_name, m.created_at,
              EXISTS (SELECT 1 FROM billing_audit c WHERE c.membership_id = m.id AND c.action = 'fundador_conversion_confirmada') AS confirmada
         FROM billing_audit a JOIN business_memberships m ON m.id = a.membership_id
        WHERE a.action = 'fundador_conversion_iniciada' AND a.object_id = ? AND m.status <> 'retirada'
        ORDER BY a.id DESC LIMIT 1`
    )
    .bind(businessId)
    .first();
}

export async function convertirFundador(db, { businessId, businessName, email, consentimiento, autorizacion, actor, livemode = 0, now = new Date() }) {
  const fail = (code) => Object.assign(new Error(code), { code });
  const biz = String(businessId || "");
  const nombre = texto(businessName, 120);
  const correo = String(email || "").trim().toLowerCase();
  const consent = texto(consentimiento);
  const autoriz = texto(autorizacion);
  if (!BIZ_RE.test(biz)) throw fail("biz_invalido");
  if (nombre.length < 2) throw fail("nombre_invalido");
  if (!CORREO_RE.test(correo) || correo.length > 254) throw fail("correo_invalido");
  if (consent.length < 3 || autoriz.length < 3) throw fail("referencias");
  const p = await db.prepare("SELECT reason, added_at, added_by FROM billing_protected WHERE business_id = ?").bind(biz).first();
  if (!p || p.reason !== "fundador") throw fail("no_fundador");
  if (await conversionDe(db, biz)) throw fail("duplicado");
  const cfg = await settings(db);
  const mid = newMembershipId(now);
  const token = newToken();
  const link = { id: newLinkId(now), expires_at: new Date(now.getTime() + cfg.link_ttl_days * 86400000).toISOString() };
  const at = now.toISOString();
  const previo = JSON.stringify({ motivo: p.reason, desde: p.added_at, por: p.added_by, correo, consentimiento: consent, autorizacion: autoriz });
  const iniciada = "EXISTS (SELECT 1 FROM billing_audit WHERE membership_id = ? AND action = 'fundador_conversion_iniciada')";
  const out = await db.batch([
    /* 1) Historial y cerrojo: solo si sigue siendo fundador, sin otra conversión
          vigente ni otra membresía vigente con ese BIZ-id */
    db.prepare(
      `INSERT INTO billing_audit (at, actor, action, membership_id, object_id, detail)
       SELECT ?, ?, 'fundador_conversion_iniciada', ?, ?, ?
        WHERE EXISTS (SELECT 1 FROM billing_protected WHERE business_id = ? AND reason = 'fundador')
          AND NOT ${CONVERSION_VIGENTE}
          AND NOT EXISTS (SELECT 1 FROM business_memberships WHERE business_id = ? AND status <> 'retirada' AND plan IN ('PREMIUM_PAID','PREMIUM_GIFT'))`
    ).bind(at, actor, mid, biz, previo, biz, biz, biz),
    /* 2) Membresía de pago SIN BIZ-id todavía: la protección sigue intacta */
    db.prepare(`INSERT INTO business_memberships (id, plan, status, business_name, application_id, business_id, created_at, updated_at, updated_by) SELECT ?, 'PREMIUM_PAID', 'en_revision', ?, NULL, NULL, ?, ?, ? WHERE ${iniciada}`).bind(mid, nombre, at, at, actor, mid),
    /* 3) Enlace individual (un solo uso, vence según el ajuste) */
    db.prepare(`INSERT INTO billing_payment_links (id, membership_id, application_id, business_name, email, token_sha256, livemode, created_at, created_by, expires_at) SELECT ?, ?, NULL, ?, ?, ?, ?, ?, ?, ? WHERE ${iniciada}`).bind(link.id, mid, nombre, correo, await hashToken(token), livemode ? 1 : 0, at, actor, link.expires_at, mid),
    db.prepare("INSERT INTO billing_audit (at, actor, action, membership_id, object_id, detail) SELECT ?, ?, 'enlace_creado', ?, ?, ? WHERE EXISTS (SELECT 1 FROM billing_payment_links WHERE id = ?)").bind(at, actor, mid, link.id, `Vence ${link.expires_at.slice(0, 10)}`, link.id),
    db.prepare(`INSERT INTO membership_events (membership_id, at, actor, action, to_status, detail) SELECT ?, ?, ?, 'crear', 'en_revision', ? WHERE ${iniciada}`).bind(mid, at, actor, `Conversión del fundador ${biz} a Premium de pago (consentimiento: ${consent}; autorización: ${autoriz}). La miniweb publicada y la protección de fundador siguen igual hasta el primer pago.`, mid),
  ]);
  if (!cambios(out[0])) throw fail("duplicado");
  return { membershipId: mid, linkId: link.id, token, expiresAt: link.expires_at };
}

/* Primer pago de una conversión: vincula el BIZ-id, retira su protección
   (sus datos ya están en el historial) y activa la membresía, en una
   transacción. Si la conversión se anuló antes, el pago queda registrado y
   en alerta crítica para devolverlo: nunca se reactiva la conversión. */
async function confirmarConversion(db, membershipId, inv) {
  const c = await conversionDeMembresia(db, membershipId);
  if (!c) return null;
  const m = await db.prepare("SELECT status FROM business_memberships WHERE id = ?").bind(membershipId).first();
  if (!m || m.status === "retirada") {
    await auditUnaVez(db, "alerta_critica_pago_tras_anulacion", membershipId, inv.id, `Pago ${inv.number || inv.id} recibido después de anular la conversión de ${c.business_id}: devolverlo desde el panel. La protección de fundador sigue intacta.`);
    return { anulada: true, businessId: c.business_id };
  }
  const at = nowIso();
  const vinculada = "EXISTS (SELECT 1 FROM business_memberships WHERE id = ? AND business_id = ?)";
  await db.batch([
    db.prepare("UPDATE business_memberships SET business_id = ?, status = 'activa', updated_at = ?, updated_by = 'stripe' WHERE id = ? AND status = 'en_revision' AND business_id IS NULL").bind(c.business_id, at, membershipId),
    db.prepare(`DELETE FROM billing_protected WHERE business_id = ? AND reason = 'fundador' AND ${vinculada}`).bind(c.business_id, membershipId, c.business_id),
    db.prepare(`INSERT INTO billing_audit (at, actor, action, membership_id, object_id, detail) SELECT ?, 'stripe', 'fundador_conversion_confirmada', ?, ?, ? WHERE ${vinculada} AND NOT EXISTS (SELECT 1 FROM billing_audit WHERE membership_id = ? AND action = 'fundador_conversion_confirmada')`).bind(at, membershipId, c.business_id, `Primer pago ${inv.number || inv.id}: Premium de pago desde ahora. Historial de fundador conservado.`, membershipId, c.business_id, membershipId),
  ]);
  return { anulada: false, businessId: c.business_id };
}

/* Pago que llega para una conversión ANULADA (p. ej., un cobro que Stripe
   procesó en el último instante): se registra igual —nunca se pierde un pago
   real— y queda en alerta crítica para devolverlo. */
async function pagoTrasAnulacion(db, membershipId, motivo) {
  if (motivo !== "membresia_no_vigente") return false;
  return !!(await conversionDeMembresia(db, membershipId));
}

/* Anula una conversión SIN pagos: vence la sesión de Stripe abierta (si el
   cliente estuviera pagando, se rechaza), revoca el enlace y retira la
   membresía (queda en el historial). La protección no se tocó nunca. */
export async function anularConversion(env, db, { businessId, actor, motivo, now = new Date() }) {
  const fail = (code) => Object.assign(new Error(code), { code });
  const biz = String(businessId || "");
  if (!BIZ_RE.test(biz)) throw fail("biz_invalido");
  const c = await conversionDe(db, biz);
  if (!c) throw fail("sin_conversion");
  const conPagos = () =>
    db.prepare("SELECT (EXISTS (SELECT 1 FROM billing_subscriptions WHERE membership_id = ?) OR EXISTS (SELECT 1 FROM billing_invoices WHERE membership_id = ? AND status = 'paid')) AS x").bind(c.membership_id, c.membership_id).first();
  if (c.confirmada || (await conPagos()).x) throw fail("con_pagos");
  /* Sesiones de pago: se vencen las abiertas; una completada impide anular */
  const sesiones = (await db.prepare("SELECT DISTINCT checkout_session_id AS id FROM billing_payment_links WHERE membership_id = ? AND checkout_session_id IS NOT NULL").bind(c.membership_id).all()).results || [];
  for (const { id } of sesiones) {
    let ses = await stripeRequest(env, "GET", `/v1/checkout/sessions/${id}`, {});
    if (ses.status === "open") {
      ses = await stripeRequest(env, "POST", `/v1/checkout/sessions/${id}/expire`, {}, { idempotencyKey: `anular-conversion-${id}` }).catch(async () => stripeRequest(env, "GET", `/v1/checkout/sessions/${id}`, {}));
    }
    if (ses.status !== "expired") throw fail("pago_en_proceso");
  }
  if ((await conPagos()).x) throw fail("con_pagos");
  const at = now.toISOString();
  const why = texto(motivo);
  const retirada = "EXISTS (SELECT 1 FROM business_memberships WHERE id = ? AND status = 'retirada')";
  const out = await db.batch([
    db.prepare(
      `UPDATE business_memberships SET status = 'retirada', updated_at = ?, updated_by = ?
        WHERE id = ? AND status <> 'retirada' AND business_id IS NULL
          AND NOT EXISTS (SELECT 1 FROM billing_subscriptions WHERE membership_id = ?)
          AND NOT EXISTS (SELECT 1 FROM billing_invoices WHERE membership_id = ? AND status = 'paid')`
    ).bind(at, actor, c.membership_id, c.membership_id, c.membership_id),
    db.prepare(`UPDATE billing_payment_links SET status = 'revocado', revoked_at = ?, revoked_by = ? WHERE membership_id = ? AND status = 'pendiente' AND ${retirada}`).bind(at, actor, c.membership_id, c.membership_id),
    db.prepare(`INSERT INTO billing_audit (at, actor, action, membership_id, object_id, detail) SELECT ?, ?, 'fundador_conversion_anulada', ?, ?, ? WHERE ${retirada}`).bind(at, actor, c.membership_id, biz, `Conversión anulada sin pagos; la protección de fundador nunca se retiró. Motivo: ${why}`, c.membership_id),
    db.prepare(`INSERT INTO membership_events (membership_id, at, actor, action, to_status, detail) SELECT ?, ?, ?, 'retirar', 'retirada', ? WHERE ${retirada}`).bind(c.membership_id, at, actor, `Conversión anulada sin pagos; ${biz} sigue protegido como fundador. Motivo: ${why}`, c.membership_id),
  ]);
  if (!cambios(out[0])) throw fail("concurrente");
  return { ok: true, membershipId: c.membership_id };
}

/* Estado de un enlace a partir de su token (página /pago). Nunca revela más
   que el nombre del negocio y las condiciones. */
export async function enlacePorToken(db, token, now = new Date()) {
  if (!TOKEN_RE.test(String(token || ""))) return { estado: "invalido" };
  const l = await db.prepare("SELECT * FROM billing_payment_links WHERE token_sha256 = ?").bind(await hashToken(token)).first();
  if (!l) return { estado: "invalido" };
  if (l.status === "usado") return { estado: "usado", link: l };
  if (l.status === "revocado") return { estado: "revocado", link: l };
  if (l.status === "vencido" || l.expires_at <= now.toISOString()) return { estado: "vencido", link: l };
  const ok = await puedeCobrar(db, l.membership_id);
  if (!ok.ok) return { estado: "no_permitido", link: l };
  /* Una suscripción contratada: cada estado tiene su propio mensaje y camino
     de recuperación (portal de Stripe), nunca un cobro nuevo. */
  const contratada = await db.prepare(`SELECT status FROM billing_subscriptions WHERE membership_id = ? AND status IN (${enLista(SUSCRIPCION_CONTRATADA)}) ORDER BY created_at DESC LIMIT 1`).bind(l.membership_id, ...SUSCRIPCION_CONTRATADA).first();
  if (contratada) return { estado: ESTADO_CONTRATADA[contratada.status], link: l };
  /* Un intento anterior sin pagar no bloquea: se informa y se puede reintentar. */
  const intento = await db.prepare(`SELECT status FROM billing_subscriptions WHERE membership_id = ? AND status IN (${enLista(INTENTO_DE_PAGO)}) ORDER BY created_at DESC LIMIT 1`).bind(l.membership_id, ...INTENTO_DE_PAGO).first();
  return { estado: "valido", link: l, intentoAnterior: intento ? intento.status : null };
}

/* ---------- Checkout ---------- */
/* Crea (o reutiliza) la sesión de Checkout del enlace. Una sola sesión abierta
   por enlace: si el cliente vuelve antes de que venza, recibe la misma URL.
   Idempotency-Key = id del enlace + número de intento: un doble clic nunca
   crea dos sesiones. */
export async function crearCheckout(env, db, { token, termsVersion, siteOrigin, now = new Date() }) {
  const fail = (code, status) => Object.assign(new Error(code), { code, status });
  if (termsVersion !== TERMS_VERSION) throw fail("condiciones", 409);
  const r = await enlacePorToken(db, token, now);
  if (r.estado !== "valido") throw fail(r.estado, r.estado === "invalido" ? 404 : 409);
  const l = r.link;
  const abierta = (x) => x.checkout_session_id && x.checkout_url && x.checkout_expires_at > new Date(now.getTime() + 60000).toISOString();
  if (abierta(l)) return { url: l.checkout_url, reused: true };
  /* Hay una sesión anterior (vencida según nuestros datos): se consulta en
     Stripe antes de crear otra. Si se pagó y el aviso aún no llegó, no se
     permite un segundo cobro; si sigue abierta, se reutiliza; si venció de
     verdad, nunca se vuelve a entregar. */
  if (l.checkout_session_id) {
    const prev = await stripeRequest(env, "GET", `/v1/checkout/sessions/${l.checkout_session_id}`, {}).catch(() => null);
    if (prev && prev.status === "complete") throw fail("pago_en_proceso", 409);
    if (prev && prev.status === "open" && prev.url && prev.expires_at * 1000 > now.getTime() + 60000) {
      await db.prepare("UPDATE billing_payment_links SET checkout_expires_at = ? WHERE id = ? AND checkout_session_id = ?").bind(iso(prev.expires_at), l.id, prev.id).run();
      return { url: prev.url, reused: true };
    }
  }
  const cust = await db.prepare("SELECT stripe_customer_id FROM billing_customers WHERE membership_id = ?").bind(l.membership_id).first();
  const expiresAt = vencimientoCheckout(now); /* estable dentro del tramo: misma clave ⇒ mismos parámetros */
  const meta = { membership_id: l.membership_id, payment_link_id: l.id, application_id: l.application_id || "", terms_version: TERMS_VERSION };
  const params = {
    mode: "subscription",
    line_items: [{ price: env.STRIPE_PRICE_ID, quantity: 1 }],
    client_reference_id: l.membership_id,
    metadata: meta,
    subscription_data: { metadata: meta },
    billing_address_collection: "required",
    locale: "es",
    expires_at: expiresAt,
    allow_promotion_codes: false,
    success_url: `${siteOrigin}/pago-confirmado?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${siteOrigin}/pago?cancelado=1`,
    custom_text: { submit: { message: "Suscripción mensual con renovación automática. Puedes cancelarla cuando quieras; la cancelación se aplica al final del período pagado." } },
  };
  if (cust) params.customer = cust.stripe_customer_id;
  else if (l.email) params.customer_email = l.email;
  /* Recaudación de impuestos: desactivada hasta confirmar las obligaciones fiscales. */
  if (env.STRIPE_AUTOMATIC_TAX === "1") {
    params.automatic_tax = { enabled: true };
    if (cust) params.customer_update = { address: "auto" };
  }
  /* Clave idempotente = enlace + sesión anterior + firma de los parámetros
     EXACTOS que se envían (incluido expires_at por tramos). Misma clave ⇒
     mismos parámetros, siempre: Stripe nunca rechaza la repetición, y dos
     peticiones simultáneas con el mismo estado reciben la MISMA sesión. Si
     una sesión se creó pero no llegó a guardarse, la repetición del mismo
     tramo la recupera (Stripe devuelve la misma). */
  const previa = l.checkout_session_id || "ninguna";
  const clave = `checkout-${l.id}-${previa}-${await firma(params)}`;
  const pedir = async (k) => {
    try {
      return await stripeRequest(env, "POST", "/v1/checkout/sessions", params, { idempotencyKey: k });
    } catch (e) {
      if (e instanceof StripeError) e.referencia = await registrarErrorStripe(db, { accion: "error_checkout", membershipId: l.membership_id, objectId: l.id, error: e });
      throw e;
    }
  };
  let session = await pedir(clave);
  /* La repetición devolvió una sesión ya cerrada (p. ej. cerrada por un
     guardado fallido): nunca se entrega; se pide UNA nueva con una clave
     derivada de la cerrada (determinista: dos peticiones simultáneas reciben
     la misma sesión nueva). */
  if (session.status && session.status !== "open") {
    session = await pedir(`${clave}-tras-${session.id}`);
    if (session.status && session.status !== "open") throw fail("en_curso", 409);
  }
  if (Boolean(session.livemode) !== (modoConfigurado(env) === "live")) throw fail("modo_real", 503);
  /* Solo se guarda si nadie guardó otra sesión entretanto (comparación atómica).
     Si el guardado falla, la sesión se CIERRA en Stripe en el acto: nunca
     queda una sesión utilizable que el enlace no conozca. */
  const out = await db.batch([
    db.prepare("UPDATE billing_payment_links SET checkout_session_id = ?, checkout_url = ?, checkout_expires_at = ?, terms_version = ?, accepted_at = ? WHERE id = ? AND status = 'pendiente' AND checkout_session_id IS ?").bind(session.id, session.url, iso(session.expires_at || expiresAt), TERMS_VERSION, now.toISOString(), l.id, l.checkout_session_id || null),
    /* Una fila por sesión realmente guardada en el enlace */
    db.prepare("INSERT INTO billing_audit (at, actor, action, membership_id, object_id, detail) SELECT ?, 'cliente', 'checkout_creado', ?, ?, ? WHERE EXISTS (SELECT 1 FROM billing_payment_links WHERE id = ? AND checkout_session_id = ?) AND NOT EXISTS (SELECT 1 FROM billing_audit WHERE object_id = ? AND action = 'checkout_creado' AND substr(detail, -length(?)) = ?)")
      /* Sin LIKE: D1 rechaza patrones de más de 50 bytes y un id de sesión real mide 66 */
      .bind(now.toISOString(), l.membership_id, l.id, `Condiciones ${TERMS_VERSION} aceptadas · ${session.id}`, l.id, session.id, l.id, session.id, session.id),
  ]).catch(async (e) => {
    await stripeRequest(env, "POST", `/v1/checkout/sessions/${session.id}/expire`, {}).catch(() => {});
    e.referencia = await registrarErrorStripe(db, { accion: "error_checkout", membershipId: l.membership_id, objectId: l.id, error: Object.assign(e, { requestId: session.id }) });
    throw e;
  });
  if (!cambios(out[0])) {
    const actual = await db.prepare("SELECT * FROM billing_payment_links WHERE id = ?").bind(l.id).first();
    if (actual && actual.checkout_session_id !== session.id) {
      /* Otra petición guardó su sesión primero: esta nunca se entrega y se
         cierra en Stripe para que no quede una segunda sesión utilizable. */
      await stripeRequest(env, "POST", `/v1/checkout/sessions/${session.id}/expire`, {}).catch(() => {});
      if (actual.status === "pendiente" && abierta(actual)) return { url: actual.checkout_url, reused: true };
      throw fail("en_curso", 409);
    }
  }
  await cerrarSesionesSobrantes(env, db, l, session.id);
  return { url: session.url, reused: false };
}

/* Cierra en Stripe cualquier otra sesión ABIERTA del mismo enlace (por
   ejemplo, una huérfana de una petición interrumpida): nunca quedan dos
   sesiones utilizables. Busca por cliente o por correo; mejor esfuerzo. */
async function cerrarSesionesSobrantes(env, db, l, actualId) {
  try {
    const filtro = l.email ? { "customer_details[email]": l.email } : {};
    const cust = l.membership_id ? await db.prepare("SELECT stripe_customer_id FROM billing_customers WHERE membership_id = ?").bind(l.membership_id).first() : null;
    const consultas = [cust ? { customer: cust.stripe_customer_id } : null, l.email ? filtro : null].filter(Boolean);
    const vistas = new Set();
    for (const params of consultas) {
      const lista = await stripeRequest(env, "GET", "/v1/checkout/sessions", { status: "open", limit: 20, ...params });
      for (const x of lista.data || []) {
        if (vistas.has(x.id) || x.id === actualId || x.status !== "open" || !x.metadata || x.metadata.payment_link_id !== l.id) continue;
        vistas.add(x.id);
        await stripeRequest(env, "POST", `/v1/checkout/sessions/${x.id}/expire`, {}).catch(() => {});
        await auditUnaVez(db, "sesion_sobrante_cerrada", l.membership_id, x.id, `Sesión abierta no guardada en ${l.id}: cerrada en Stripe`);
      }
    }
  } catch (e) {
    console.error("Limpieza de sesiones no completada", limpiarError(e));
  }
}

/* Estado mínimo para la página de confirmación (por id de sesión). */
export async function estadoSesion(db, sessionId) {
  if (!SESSION_RE.test(String(sessionId || ""))) return { estado: "desconocido" };
  const l = await db.prepare("SELECT membership_id, status FROM billing_payment_links WHERE checkout_session_id = ?").bind(sessionId).first();
  if (!l) return { estado: "desconocido" };
  const inv = await db.prepare("SELECT 1 AS x FROM billing_invoices WHERE membership_id = ? AND status = 'paid' LIMIT 1").bind(l.membership_id).first();
  return { estado: inv ? "confirmado" : "pendiente" };
}

/* ---------- Webhook ---------- */
export const EVENTOS = [
  "checkout.session.completed",
  "checkout.session.expired",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "invoice.finalized",
  "invoice.paid",
  "invoice.payment_failed",
  "invoice.payment_action_required",
  "invoice.voided",
  "invoice.marked_uncollectible",
  "charge.refunded",
  "charge.dispute.created",
  "charge.dispute.updated",
  "charge.dispute.closed",
];

/* Registra el evento (idempotencia) y lo aplica. Devuelve { resultado }. Un
   evento ya aplicado o ignorado no se vuelve a aplicar; uno con error sí
   (Stripe reintenta). */
/* Un evento en proceso «reserva» su fila; otra entrega simultánea del mismo
   evento no lo procesa dos veces (recibe 409 y Stripe la reintenta). Si un
   proceso se interrumpe, la reserva caduca y el reintento lo retoma. */
export const RESERVA_MS = 60000;

export async function procesarEvento(env, db, event) {
  const obj = (event.data && event.data.object) || {};
  /* El webhook debe estar registrado con la misma versión que la API. Si no,
     se procesa igual (el estado se relee de la API) pero queda el aviso. */
  if (event.api_version && event.api_version !== STRIPE_API_VERSION) console.warn("Webhook con otra versión de la API", event.api_version, "esperada", STRIPE_API_VERSION);
  const ahora = nowIso();
  const nuevo = await db
    .prepare("INSERT OR IGNORE INTO billing_events (stripe_event_id, type, livemode, stripe_created, object_id, received_at, processed_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .bind(event.id, event.type, event.livemode ? 1 : 0, event.created || 0, obj.id || null, ahora, ahora)
    .run();
  if (!cambios(nuevo)) {
    const prev = await db.prepare("SELECT result FROM billing_events WHERE stripe_event_id = ?").bind(event.id).first();
    if (prev && ["aplicado", "ignorado", "rechazado"].includes(prev.result)) return { resultado: "duplicado" };
    const caducada = new Date(Date.now() - RESERVA_MS).toISOString();
    const reserva = await db
      .prepare("UPDATE billing_events SET result = 'procesando', processed_at = ? WHERE stripe_event_id = ? AND (result = 'error' OR (result = 'procesando' AND (processed_at IS NULL OR processed_at < ?)))")
      .bind(ahora, event.id, caducada)
      .run();
    if (!cambios(reserva)) throw Object.assign(new Error("evento en proceso por otra entrega"), { code: "en_curso", status: 409 });
  }
  const done = (result, detail) =>
    db.prepare("UPDATE billing_events SET result = ?, processed_at = ?, detail = ? WHERE stripe_event_id = ?").bind(result, nowIso(), detail || null, event.id).run();
  try {
    const out = await aplicar(env, db, event, obj);
    await done(out.result, out.detail);
    return { resultado: out.result };
  } catch (e) {
    const msg = limpiarError(e);
    /* El historial del error se conserva aunque Stripe recupere luego la entrega. */
    await audit(db, "sistema", "error_webhook", null, event.id, `${event.type}: ${msg}`).catch(() => {});
    await done("error", msg.slice(0, 120)).catch(() => {});
    throw e;
  }
}

const subscriptionIdOf = (inv) =>
  inv.subscription && typeof inv.subscription === "object" ? inv.subscription.id
    : inv.subscription || (inv.parent && inv.parent.subscription_details && inv.parent.subscription_details.subscription) || null;

/* Mes 13: vuelve a evaluar la suscripción de una factura (devolución, disputa). */
async function reevaluarPorFactura(env, db, invoiceId) {
  if (!(await tablasListas(db))) return;
  const f = await db.prepare("SELECT stripe_subscription_id FROM billing_invoices WHERE stripe_invoice_id = ?").bind(invoiceId).first();
  if (f && f.stripe_subscription_id) await evaluarFidelidad(env, db, f.stripe_subscription_id, { puedeCobrar, escribirEnStripe: fidelidadDesdeWebhook(env) });
}

async function aplicar(env, db, event, obj) {
  switch (event.type) {
    case "checkout.session.completed": {
      if (obj.mode !== "subscription") return { result: "ignorado", detail: "no es suscripción" };
      const membershipId = obj.client_reference_id || (obj.metadata && obj.metadata.membership_id);
      const linkId = obj.metadata && obj.metadata.payment_link_id;
      if (!membershipId) return { result: "rechazado", detail: "sin membresía" };
      const ok = await puedeCobrar(db, membershipId);
      if (!ok.ok && !(await pagoTrasAnulacion(db, membershipId, ok.motivo))) {
        await audit(db, "sistema", "alerta_cobro_no_permitido", membershipId, obj.subscription, ok.motivo);
        return { result: "rechazado", detail: "cobro no permitido: " + ok.motivo };
      }
      if (obj.customer) await db.prepare("INSERT OR IGNORE INTO billing_customers (membership_id, stripe_customer_id, livemode, created_at) VALUES (?, ?, ?, ?)").bind(membershipId, obj.customer, obj.livemode ? 1 : 0, nowIso()).run();
      if (linkId) await db.prepare("UPDATE billing_payment_links SET status = 'usado', used_at = ? WHERE id = ? AND status = 'pendiente'").bind(nowIso(), linkId).run();
      if (obj.subscription) await sincronizarSuscripcion(env, db, typeof obj.subscription === "object" ? obj.subscription.id : obj.subscription, event.created);
      await audit(db, "stripe", "checkout_completado", membershipId, obj.id, `pago: ${obj.payment_status || "-"}`);
      return { result: "aplicado" };
    }
    case "checkout.session.expired": {
      /* Se conserva el identificador (para consultarlo en Stripe) y se marca
         vencida: su URL ya no se entrega nunca. */
      await db.prepare("UPDATE billing_payment_links SET checkout_expires_at = ? WHERE checkout_session_id = ? AND status = 'pendiente'").bind(iso(event.created) || nowIso(), obj.id).run();
      return { result: "aplicado", detail: "sesión vencida: el enlace puede usarse otra vez" };
    }
    case "customer.subscription.created":
      return sincronizarSuscripcion(env, db, obj.id, event.created);
    case "customer.subscription.updated":
    case "customer.subscription.deleted": {
      /* Un cambio (reactivación, pago recuperado, cancelación programada)
         puede conceder, aplicar o dejar en espera el mes 13. */
      const out = await sincronizarSuscripcion(env, db, obj.id, event.created);
      if (out.result !== "rechazado" && (await tablasListas(db))) await evaluarFidelidad(env, db, obj.id, { puedeCobrar, escribirEnStripe: fidelidadDesdeWebhook(env) });
      return out;
    }
    case "invoice.finalized":
    case "invoice.paid":
    case "invoice.payment_failed":
    case "invoice.payment_action_required":
    case "invoice.voided":
    case "invoice.marked_uncollectible": {
      const subId = subscriptionIdOf(obj);
      if (!subId) return { result: "ignorado", detail: "factura sin suscripción" };
      /* La suscripción primero (estado y orden), luego la factura desde la API */
      const s = await sincronizarSuscripcion(env, db, subId, event.created);
      if (s.result === "rechazado" && !s.duplicada) return s;
      /* Factura desde la API (fuente de verdad) con el cargo y su transacción
         de saldo: así se obtienen el cargo, el pago y la comisión real en una
         sola consulta. Si la API falla, se usa el evento y la conciliación
         completa lo que falte. */
      const inv = await stripeRequest(env, "GET", `/v1/invoices/${obj.id}`, { expand: EXPANSIONES_VALIDAS.invoice }).catch((e) => {
        console.error("Factura no disponible en la API; se usa el evento", obj.id, (e && (e.code || e.status)) || "error");
        return obj;
      });
      await guardarFactura(env, db, inv, subId, { membershipId: s.duplicada ? s.membershipId : null });
      if (s.duplicada) {
        /* Cobro en una segunda suscripción de la misma membresía: la factura
           queda registrada (nada se oculta) y se alerta para revisión humana.
           Nunca se devuelve dinero automáticamente. */
        if (inv.status === "paid") await auditUnaVez(db, "alerta_critica_cobro_duplicado", s.membershipId, inv.id, `Factura ${inv.number || inv.id} cobrada en la suscripción ${subId}, distinta de la contratada`);
        return { result: "aplicado", detail: "cobro en suscripción duplicada: revisión humana" };
      }
      const sub = await db.prepare("SELECT membership_id FROM billing_subscriptions WHERE stripe_subscription_id = ?").bind(subId).first();
      if (event.type === "invoice.payment_failed" && sub) {
        /* Un aviso de rechazo que llega tarde (la factura ya está pagada) no
           vuelve a abrir el período de gracia. */
        /* Solo una renovación rechazada de una suscripción contratada abre la
           gracia; el rechazo del primer pago (intento «incomplete») no. La
           gracia cuenta desde el cierre de la factura (misma línea de tiempo
           que los reintentos de Stripe, también con relojes de prueba). */
        if (inv.status !== "paid" && (inv.billing_reason || obj.billing_reason) !== "subscription_create") await db.prepare("UPDATE billing_subscriptions SET first_failed_at = COALESCE(first_failed_at, ?), updated_at = ? WHERE stripe_subscription_id = ? AND status IN ('past_due', 'unpaid')").bind(iso((inv.status_transitions && inv.status_transitions.finalized_at) || inv.created || event.created), nowIso(), subId).run();
        await audit(db, "stripe", "pago_rechazado", sub.membership_id, obj.id, `intento ${obj.attempt_count || 1}`);
      }
      if (event.type === "invoice.paid" && sub) {
        await db.prepare("UPDATE billing_subscriptions SET first_failed_at = NULL, updated_at = ? WHERE stripe_subscription_id = ? AND status = 'active'").bind(nowIso(), subId).run();
        if ((inv.billing_reason || obj.billing_reason) === "subscription_create") await primerPagoConfirmado(env, db, sub.membership_id, inv);
        /* Mes 13: la factura de $0 es el comprobante del mes gratuito; cada
           mensualidad pagada puede completar las 12 elegibles. */
        if (await tablasListas(db)) {
          const invMes = { ...inv, billing_reason: inv.billing_reason || obj.billing_reason };
          await registrarFacturaGratuita(db, invMes, subId);
          await detectarCobroMesGratuito(db, invMes, subId);
          await evaluarFidelidad(env, db, subId, { puedeCobrar, escribirEnStripe: fidelidadDesdeWebhook(env) });
          await alertarPendientesAtascados(db);
        }
      }
      return { result: "aplicado" };
    }
    case "charge.refunded": {
      /* Desde 2022-11-15 (y en acacia) el cargo del evento no trae la lista de
         devoluciones: se lee de la API con refunds expandido. */
      let refunds = obj.refunds && obj.refunds.data;
      if (!refunds) refunds = ((await stripeRequest(env, "GET", `/v1/charges/${obj.id}`, { expand: EXPANSIONES_VALIDAS.charge })).refunds || {}).data || [];
      const inv = await db.prepare("SELECT stripe_invoice_id, membership_id FROM billing_invoices WHERE charge_id = ? OR (payment_intent_id IS NOT NULL AND payment_intent_id = ?)").bind(obj.id, obj.payment_intent || "").first();
      for (const rf of refunds) {
        await db
          .prepare("INSERT OR IGNORE INTO billing_refunds (stripe_refund_id, stripe_invoice_id, charge_id, membership_id, amount, currency, status, reason, requested_by, livemode, stripe_created, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'stripe', ?, ?, ?)")
          .bind(rf.id, inv ? inv.stripe_invoice_id : null, obj.id, inv ? inv.membership_id : null, rf.amount, rf.currency, rf.status || null, rf.reason || null, obj.livemode ? 1 : 0, rf.created || null, nowIso())
          .run();
        /* Un estado final (succeeded/failed/canceled) no retrocede a «pending». */
        await db.prepare("UPDATE billing_refunds SET status = ? WHERE stripe_refund_id = ? AND NOT (? = 'pending' AND COALESCE(status, '') IN ('succeeded', 'failed', 'canceled'))").bind(rf.status || null, rf.id, rf.status || "").run();
      }
      /* amount_refunded es acumulado: un evento antiguo no lo reduce. */
      if (inv) await db.prepare("UPDATE billing_invoices SET amount_refunded = MAX(COALESCE(amount_refunded, 0), ?), updated_at = ? WHERE stripe_invoice_id = ?").bind(obj.amount_refunded || 0, nowIso(), inv.stripe_invoice_id).run();
      /* Una mensualidad devuelta deja de contar para el mes 13. */
      if (inv) await reevaluarPorFactura(env, db, inv.stripe_invoice_id);
      return { result: "aplicado" };
    }
    case "charge.dispute.created":
    case "charge.dispute.updated":
    case "charge.dispute.closed": {
      if (!(await tablasListas(db))) {
        const inv = await db.prepare("SELECT membership_id FROM billing_invoices WHERE charge_id = ?").bind(obj.charge || "").first();
        if (event.type !== "charge.dispute.updated") await audit(db, "stripe", event.type === "charge.dispute.created" ? "disputa_abierta" : "disputa_cerrada", inv ? inv.membership_id : null, obj.id, `estado: ${obj.status || "-"}`);
        return { result: "aplicado" };
      }
      /* Estado actual desde la API (un aviso antiguo no pisa uno más nuevo). */
      const d = await stripeRequest(env, "GET", `/v1/disputes/${obj.id}`, {}).catch(() => obj);
      const inv = await registrarDisputa(db, d, event.livemode);
      const accion = event.type === "charge.dispute.created" ? "disputa_abierta" : event.type === "charge.dispute.closed" ? "disputa_cerrada" : "disputa_actualizada";
      await auditUnaVez(db, accion, inv ? inv.membership_id : null, d.id, `estado: ${d.status || "-"}`);
      /* Disputa abierta o perdida: la mensualidad no cuenta; ganada: vuelve a contar. */
      if (inv) await reevaluarPorFactura(env, db, inv.stripe_invoice_id);
      return { result: "aplicado" };
    }
    default:
      return { result: "ignorado", detail: "evento no utilizado" };
  }
}

/* Lee la suscripción ACTUAL en la API (no la del evento) y la guarda con una
   sola escritura atómica (UPSERT condicional):
   - versión = hora (ms) en que se pidió la lectura a Stripe. Una lectura más
     antigua que termine después nunca pisa a una más nueva; con la misma
     versión gana la última (son igual de recientes).
   - Dos eventos simultáneos ya no chocan al crear la suscripción.
   - Solo se actualiza la fila con el MISMO identificador de Stripe: otra
     suscripción de la misma membresía nunca la sobrescribe. */
export async function sincronizarSuscripcion(env, db, subscriptionId, _eventCreated = 0, { reintento = false } = {}) {
  const version = Date.now();
  const s = await stripeRequest(env, "GET", `/v1/subscriptions/${subscriptionId}`, {});
  if (Boolean(s.livemode) !== (modoConfigurado(env) === "live")) return { result: "rechazado", detail: "modo distinto al configurado" };
  const membershipId = (s.metadata && s.metadata.membership_id) || null;
  const known = await db.prepare("SELECT membership_id FROM billing_subscriptions WHERE stripe_subscription_id = ?").bind(s.id).first();
  const mid = (known && known.membership_id) || membershipId;
  if (!mid) {
    await audit(db, "sistema", "alerta_suscripcion_sin_membresia", null, s.id, "Suscripción sin metadata membership_id");
    return { result: "rechazado", detail: "sin membresía" };
  }
  if (known && membershipId && membershipId !== known.membership_id) {
    await auditUnaVez(db, "alerta_membresia_distinta", known.membership_id, s.id, `metadata ${membershipId}`);
  }
  if (!known) {
    const ok = await puedeCobrar(db, mid);
    if (!ok.ok && s.status !== "canceled" && !(await pagoTrasAnulacion(db, mid, ok.motivo))) {
      await audit(db, "sistema", "alerta_cobro_no_permitido", mid, s.id, ok.motivo);
      return { result: "rechazado", detail: "cobro no permitido: " + ok.motivo };
    }
  }
  await alertasCancelacion(db, s, mid);
  const item = (s.items && s.items.data && s.items.data[0]) || {};
  const periodStart = s.current_period_start || item.current_period_start;
  const periodEnd = s.current_period_end || item.current_period_end;
  const price = item.price || {};
  const customer = typeof s.customer === "object" && s.customer ? s.customer.id : s.customer;
  let r;
  try {
    r = await db
      .prepare(
        `INSERT INTO billing_subscriptions (stripe_subscription_id, membership_id, stripe_customer_id, status, cancel_at_period_end, current_period_start, current_period_end, canceled_at, ended_at, price_id, amount, currency, livemode, stripe_created, stripe_updated, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(stripe_subscription_id) DO UPDATE SET status = excluded.status, cancel_at_period_end = excluded.cancel_at_period_end, current_period_start = excluded.current_period_start, current_period_end = excluded.current_period_end,
           canceled_at = excluded.canceled_at, ended_at = excluded.ended_at, price_id = excluded.price_id, amount = excluded.amount, currency = excluded.currency, stripe_updated = excluded.stripe_updated, updated_at = excluded.updated_at
         WHERE excluded.stripe_updated >= COALESCE(billing_subscriptions.stripe_updated, 0)`
      )
      .bind(s.id, mid, customer, s.status, s.cancel_at_period_end ? 1 : 0, iso(periodStart), iso(periodEnd), iso(s.canceled_at), iso(s.ended_at), price.id || null, price.unit_amount != null ? price.unit_amount : null, price.currency || s.currency || null, s.livemode ? 1 : 0, s.created || null, version, nowIso(), nowIso())
      .run();
  } catch (e) {
    if (!/UNIQUE/i.test(String(e && e.message))) throw e;
    /* Otra suscripción (otro identificador) figura vigente para la misma
       membresía. Se relee esa otra en la API: si ya terminó, se corrige y se
       reintenta; si sigue vigente, es un duplicado real y queda como alerta
       para revisión humana. Nunca se sobrescribe. */
    /* Con el índice nuevo (0007) solo choca con otra CONTRATADA; con el antiguo
       también con un intento «incomplete», que se relee por si ya venció. */
    const bloqueantes = [...SUSCRIPCION_CONTRATADA, "incomplete"];
    const otra = await db.prepare(`SELECT stripe_subscription_id, status FROM billing_subscriptions WHERE membership_id = ? AND stripe_subscription_id <> ? AND status IN (${enLista(bloqueantes)}) ORDER BY created_at DESC`).bind(mid, s.id, ...bloqueantes).first();
    if (otra && !reintento) {
      await sincronizarSuscripcion(env, db, otra.stripe_subscription_id, 0, { reintento: true });
      return sincronizarSuscripcion(env, db, s.id, 0, { reintento: true });
    }
    await auditUnaVez(db, "alerta_critica_suscripcion_duplicada", mid, s.id, `Otra suscripción: ${otra ? `${otra.stripe_subscription_id} (${otra.status})` : "?"} · estado de esta: ${s.status}`);
    return { result: "rechazado", detail: "otra suscripción contratada para la membresía", duplicada: true, membershipId: mid };
  }
  if (!cambios(r)) return { result: "ignorado", detail: "ya hay un estado más reciente" };
  if (customer) await db.prepare("INSERT OR IGNORE INTO billing_customers (membership_id, stripe_customer_id, livemode, created_at) VALUES (?, ?, ?, ?)").bind(mid, customer, s.livemode ? 1 : 0, nowIso()).run();
  /* Facturas guardadas antes de conocer la suscripción: quedan vinculadas. */
  await db.prepare("UPDATE billing_invoices SET membership_id = ? WHERE stripe_subscription_id = ? AND membership_id IS NULL").bind(mid, s.id).run();
  return { result: "aplicado" };
}

/* Una alerta por objeto y detalle (no se repite en cada evento). */
async function auditUnaVez(db, action, membershipId, objectId, detail) {
  await db
    .prepare("INSERT INTO billing_audit (at, actor, action, membership_id, object_id, detail) SELECT ?, 'sistema', ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM billing_audit WHERE action = ? AND object_id IS ? AND detail IS ?)")
    .bind(nowIso(), action, membershipId || null, objectId || null, detail || null, action, objectId || null, detail || null)
    .run();
}

/* Cancelaciones que no pidió el cliente desde el portal ni el equipo desde el
   panel: fecha de cancelación fija (cancel_at) o una baja por otro motivo.
   Solo alertan; no cambian el MRR de una suscripción que sigue activa. */
async function alertasCancelacion(db, s, mid) {
  if (s.cancel_at && !s.cancel_at_period_end) await auditUnaVez(db, "alerta_cancelacion_programada", mid, s.id, `cancel_at ${iso(s.cancel_at)}`);
  const motivo = s.cancellation_details && s.cancellation_details.reason;
  if (s.status === "canceled" && motivo && motivo !== "cancellation_requested") await auditUnaVez(db, "alerta_cancelacion_inesperada", mid, s.id, `motivo ${motivo}`);
}

/* Guarda la factura (subtotal, impuestos y total por separado). Su estado solo
   avanza: un evento antiguo no devuelve una factura pagada a «abierta». */
export async function guardarFactura(env, db, inv, subscriptionId, { membershipId = null } = {}) {
  const sub = await db.prepare("SELECT membership_id FROM billing_subscriptions WHERE stripe_subscription_id = ?").bind(subscriptionId).first();
  const line = (inv.lines && inv.lines.data && inv.lines.data[0]) || {};
  const taxes = (inv.total_taxes || inv.total_tax_amounts || []).map((t) => ({ amount: t.amount, rate: t.tax_rate_details || t.tax_rate || null, taxable: t.taxable_amount }));
  const tax = inv.tax != null ? inv.tax : taxes.reduce((a, t) => a + (t.amount || 0), 0);
  const pay = inv.payments && inv.payments.data && inv.payments.data[0] && inv.payments.data[0].payment;
  const pi = typeof inv.payment_intent === "object" && inv.payment_intent ? inv.payment_intent.id : inv.payment_intent || (pay && (typeof pay.payment_intent === "object" ? pay.payment_intent && pay.payment_intent.id : pay.payment_intent)) || null;
  const piObj = (typeof inv.payment_intent === "object" && inv.payment_intent) || (pay && typeof pay.payment_intent === "object" && pay.payment_intent) || null;
  const charge = (typeof inv.charge === "object" && inv.charge ? inv.charge.id : inv.charge) || (pay && pay.charge) || (piObj && (typeof piObj.latest_charge === "object" ? piObj.latest_charge && piObj.latest_charge.id : piObj.latest_charge)) || null;
  const addr = inv.customer_address || {};
  const paidAt = inv.status_transitions && inv.status_transitions.paid_at;
  await db
    .prepare(
      `INSERT INTO billing_invoices (stripe_invoice_id, stripe_subscription_id, membership_id, stripe_customer_id, number, status, billing_reason, currency, subtotal, tax, total, amount_paid, tax_breakdown, customer_province, payment_intent_id, charge_id, hosted_invoice_url, invoice_pdf, period_start, period_end, paid_at, attempt_count, next_payment_attempt, livemode, stripe_created, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(stripe_invoice_id) DO UPDATE SET membership_id = COALESCE(billing_invoices.membership_id, excluded.membership_id), stripe_subscription_id = COALESCE(billing_invoices.stripe_subscription_id, excluded.stripe_subscription_id), number = excluded.number, status = excluded.status, subtotal = excluded.subtotal, tax = excluded.tax, total = excluded.total, amount_paid = excluded.amount_paid, tax_breakdown = excluded.tax_breakdown, customer_province = excluded.customer_province, payment_intent_id = COALESCE(excluded.payment_intent_id, billing_invoices.payment_intent_id), charge_id = COALESCE(excluded.charge_id, billing_invoices.charge_id), hosted_invoice_url = excluded.hosted_invoice_url, invoice_pdf = excluded.invoice_pdf, paid_at = COALESCE(excluded.paid_at, billing_invoices.paid_at), attempt_count = excluded.attempt_count, next_payment_attempt = excluded.next_payment_attempt, updated_at = excluded.updated_at
       WHERE ${RANGO_SQL("excluded.status")} >= ${RANGO_SQL("billing_invoices.status")}`
    )
    .bind(
      inv.id, subscriptionId, sub ? sub.membership_id : membershipId, typeof inv.customer === "object" ? inv.customer && inv.customer.id : inv.customer || null, inv.number || null, inv.status, inv.billing_reason || null, inv.currency || null,
      inv.subtotal != null ? inv.subtotal : null, tax || 0, inv.total != null ? inv.total : null, inv.amount_paid != null ? inv.amount_paid : null, JSON.stringify(taxes), addr.state || null, pi, charge,
      inv.hosted_invoice_url || null, inv.invoice_pdf || null, iso(line.period && line.period.start), iso(line.period && line.period.end), iso(paidAt), inv.attempt_count != null ? inv.attempt_count : null, iso(inv.next_payment_attempt),
      inv.livemode ? 1 : 0, inv.created || null, nowIso(), nowIso()
    )
    .run();
  const chObj = typeof inv.charge === "object" && inv.charge ? inv.charge : null;
  const bt = chObj && typeof chObj.balance_transaction === "object" ? chObj.balance_transaction : null;
  if (inv.status === "paid" && bt && Number.isFinite(bt.fee)) {
    await db.prepare("UPDATE billing_invoices SET stripe_fee = ?, updated_at = ? WHERE stripe_invoice_id = ? AND stripe_fee IS NULL").bind(bt.fee, nowIso(), inv.id).run();
  } else if (inv.status === "paid" && charge) await registrarComision(env, db, inv.id, charge);
}

/* Comisión REAL de Stripe del cobro (balance transaction). Si Stripe todavía
   no la tiene, queda vacía y la conciliación diaria la completa. */
export async function registrarComision(env, db, invoiceId, chargeId) {
  const cur = await db.prepare("SELECT stripe_fee FROM billing_invoices WHERE stripe_invoice_id = ?").bind(invoiceId).first();
  if (!cur || cur.stripe_fee != null) return;
  try {
    const ch = await stripeRequest(env, "GET", `/v1/charges/${chargeId}`, { expand: EXPANSIONES_VALIDAS.charge });
    const bt = ch && typeof ch.balance_transaction === "object" ? ch.balance_transaction : null;
    if (bt && Number.isFinite(bt.fee)) await db.prepare("UPDATE billing_invoices SET stripe_fee = ?, updated_at = ? WHERE stripe_invoice_id = ?").bind(bt.fee, nowIso(), invoiceId).run();
  } catch (e) {
    console.error("Comisión no disponible todavía", invoiceId, (e && (e.code || e.status)) || "error");
  }
}

/* Primer pago confirmado: la solicitud queda «pagada» en su historial (el
   estado editorial no cambia) y se avisa al empresario. Una sola vez. */
async function primerPagoConfirmado(env, db, membershipId, inv) {
  /* Comprobar y registrar en UNA instrucción: dos entregas simultáneas no
     pueden confirmar dos veces. */
  const r = await db
    .prepare("INSERT INTO billing_audit (at, actor, action, membership_id, object_id, detail) SELECT ?, 'stripe', 'primer_pago_confirmado', ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM billing_audit WHERE membership_id = ? AND action = 'primer_pago_confirmado')")
    .bind(nowIso(), membershipId, inv.id, `Factura ${inv.number || inv.id}`, membershipId)
    .run();
  if (!cambios(r)) return;
  const m = await db.prepare("SELECT application_id FROM business_memberships WHERE id = ?").bind(membershipId).first();
  /* Fundador convertido: la transición a Premium de pago se hace efectiva
     ahora, con el primer pago; su miniweb ya está publicada. */
  const conv = await confirmarConversion(db, membershipId, inv);
  const conversion = conv && !conv.anulada;
  if (conv && conv.anulada) {
    await membershipNote(db, membershipId, "pago_confirmado", `Pago recibido (${inv.number || inv.id}) después de anular la conversión de ${conv.businessId}: devolverlo desde el panel.`);
    return;
  }
  if (conversion) {
    await membershipNote(db, membershipId, "pago_confirmado", `Primer pago confirmado (${inv.number || inv.id}). Conversión del fundador ${conv.businessId} confirmada: la miniweb publicada sigue igual.`);
  } else {
    await membershipNote(db, membershipId, "pago_confirmado", `Primer pago confirmado (${inv.number || inv.id}). La miniweb se prepara y se publica tras la aprobación de la vista previa.`);
  }
  if (m && m.application_id) await applicationNote(db, m.application_id, `Solicitud pagada: primer pago confirmado por Stripe (${inv.number || inv.id}). Preparar la miniweb.`);
  await correoConfirmacion(env, db, membershipId, inv, { conversion }).catch((e) => console.error("Correo de confirmación de pago no enviado", membershipId, e && e.message));
}

async function correoConfirmacion(env, db, membershipId, inv, { conversion = false } = {}) {
  if (!env.RESEND_API_KEY || !env.MAIL_FROM) return;
  const link = await db.prepare("SELECT email, business_name FROM billing_payment_links WHERE membership_id = ? AND email IS NOT NULL ORDER BY created_at DESC LIMIT 1").bind(membershipId).first();
  if (!link || !link.email) return;
  const cfg = await settings(db);
  const c = condiciones(cfg);
  const esc = (t) => String(t == null ? "" : t).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
  const portal = env.STRIPE_PORTAL_LOGIN_URL ? `<p>Para actualizar tu tarjeta, ver tus facturas o cancelar la suscripción, usa el portal seguro de Stripe: <a href="${esc(env.STRIPE_PORTAL_LOGIN_URL)}">${esc(env.STRIPE_PORTAL_LOGIN_URL)}</a></p>` : "";
  const html = `<div style="font-family:Arial,sans-serif;color:#111;max-width:560px">
<h2 style="color:#111">¡Gracias! Confirmamos tu pago</h2>
<p>Hola, recibimos el primer pago del <strong>Perfil Empresarial Premium</strong> de <strong>${esc(link.business_name)}</strong>.</p>
<p>${esc(c.inicio)} ${conversion ? "Tu miniweb ya publicada sigue activa, sin cambios." : esc(c.entrega)}</p>
<p>${esc(c.renovacion)} ${esc(c.cancelacion)}</p>
${inv.hosted_invoice_url ? `<p>Tu factura y recibo: <a href="${esc(inv.hosted_invoice_url)}">ver factura</a>. También puedes consultarlos en el portal seguro de Stripe.</p>` : ""}
${portal}
<p style="color:#555;font-size:13px">El Podcast del Migrante · eRadio Global Corp.</p></div>`;
  await fetch(env.RESEND_API_URL || "https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json", "Idempotency-Key": `pago-confirmado-${membershipId}` },
    body: JSON.stringify({ from: env.MAIL_FROM, to: [link.email], reply_to: env.MAIL_REPLY_TO || undefined, subject: "Confirmamos tu pago — Perfil Empresarial Premium", html }),
  }).then((r) => {
    if (!r.ok) throw new Error("Resend " + r.status);
  });
}

/* ---------- Estado financiero derivado (panel) ---------- */
/* No cambia nada: describe la situación para el panel y las reglas comerciales.
   «beneficios_suspendibles» indica que vence la gracia; la suspensión real de
   beneficios es una decisión comercial posterior (nunca automática). */
export function estadoFinanciero(sub, cfg, now = new Date()) {
  if (!sub) return { estado: "sin_suscripcion" };
  if (sub.status === "incomplete_expired") return { estado: "sin_suscripcion" };
  if (sub.status === "canceled") return { estado: "cancelada" };
  if (sub.status === "incomplete") return { estado: "pendiente_pago" };
  if (sub.first_failed_at || sub.status === "past_due" || sub.status === "unpaid") {
    const desde = sub.first_failed_at ? new Date(sub.first_failed_at) : now;
    const dias = Math.floor((now - desde) / 86400000);
    const restantes = Math.max(0, cfg.grace_days - dias);
    return restantes > 0 ? { estado: "en_gracia", dias_restantes: restantes } : { estado: "gracia_vencida", beneficios_suspendibles: true };
  }
  if (sub.cancel_at_period_end) return { estado: "cancela_al_final", hasta: sub.current_period_end };
  return { estado: "al_dia", proximo_cobro: sub.current_period_end };
}

/* ---------- Devolución del primer pago (panel, con confirmación) ---------- */
/* Política aprobada: 100 % del primer pago dentro de 30 días si la empresa no
   puede aprobarse, y cancelación inmediata para evitar renovaciones. */
export async function devolverPrimerPago(env, db, { membershipId, actor, motivo, now = new Date() }) {
  const fail = (code) => Object.assign(new Error(code), { code });
  const inv = await db.prepare("SELECT * FROM billing_invoices WHERE membership_id = ? AND billing_reason = 'subscription_create' AND status = 'paid' ORDER BY stripe_created ASC LIMIT 1").bind(membershipId).first();
  if (!inv) throw fail("sin_primer_pago");
  const cfg = await settings(db);
  const pagado = new Date(inv.paid_at || inv.created_at);
  if (now - pagado > cfg.refund_window_days * 86400000) throw fail("fuera_de_plazo");
  if ((inv.amount_refunded || 0) >= (inv.amount_paid || 0)) throw fail("ya_devuelto");
  /* La factura se actualiza con el webhook charge.refunded; hasta entonces,
     una devolución ya registrada también cuenta (no se pide dos veces). */
  const previa = await db.prepare("SELECT 1 AS x FROM billing_refunds WHERE stripe_invoice_id = ? AND COALESCE(status, '') NOT IN ('failed', 'canceled')").bind(inv.stripe_invoice_id).first();
  if (previa) throw fail("ya_devuelto");
  /* Parámetros ESTABLES para la clave: el motivo (texto libre del panel) no
     viaja a Stripe, se guarda solo en D1. Así un reintento —aunque se escriba
     otro motivo— repite exactamente la misma petición y Stripe devuelve la
     MISMA devolución: nunca un 400 de idempotencia ni una segunda devolución. */
  const importe = (inv.amount_paid || 0) - (inv.amount_refunded || 0);
  const params = { amount: importe, reason: "requested_by_customer", metadata: { membership_id: membershipId, factura: inv.stripe_invoice_id } };
  if (inv.payment_intent_id) params.payment_intent = inv.payment_intent_id;
  else if (inv.charge_id) params.charge = inv.charge_id;
  else throw fail("sin_cargo");
  let refund;
  try {
    refund = await stripeRequest(env, "POST", "/v1/refunds", params, { idempotencyKey: `devolucion-${inv.stripe_invoice_id}-${importe}` });
  } catch (e) {
    if (e instanceof StripeError) e.referencia = await registrarErrorStripe(db, { accion: "error_devolucion", membershipId, objectId: inv.stripe_invoice_id, error: e });
    /* Stripe puede retener la devolución hasta que una persona la apruebe en su
       panel; al aprobarla se ejecuta sola y el webhook la registra. */
    if (e && e.code === "approval_required") throw fail("aprobacion_pendiente");
    throw e;
  }
  await db.prepare("INSERT OR IGNORE INTO billing_refunds (stripe_refund_id, stripe_invoice_id, charge_id, membership_id, amount, currency, status, reason, requested_by, livemode, stripe_created, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").bind(refund.id, inv.stripe_invoice_id, refund.charge || inv.charge_id, membershipId, refund.amount, refund.currency, refund.status || null, String(motivo || "").slice(0, 200), actor, refund.livemode ? 1 : 0, refund.created || null, now.toISOString()).run();
  if (inv.stripe_subscription_id) {
    await stripeRequest(env, "DELETE", `/v1/subscriptions/${inv.stripe_subscription_id}`, {}, {}).catch((e) => {
      if (!(e && e.status === 404)) throw e;
    });
    await sincronizarSuscripcion(env, db, inv.stripe_subscription_id, Math.floor(now.getTime() / 1000)).catch(() => {});
  }
  await db
    .prepare("INSERT INTO billing_audit (at, actor, action, membership_id, object_id, detail) SELECT ?, ?, 'devolucion_primer_pago', ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM billing_audit WHERE action = 'devolucion_primer_pago' AND object_id = ?)")
    .bind(nowIso(), actor, membershipId, refund.id, `${(refund.amount / 100).toFixed(2)} ${String(refund.currency || "").toUpperCase()} · suscripción cancelada`, refund.id)
    .run();
  return { refundId: refund.id, amount: refund.amount };
}

/* ---------- Conciliación (tarea diaria del panel) ---------- */
/* Recorre las suscripciones recientes en Stripe y corrige D1 con la API como
   fuente de verdad. Devuelve el resumen; lo que no se pueda asociar queda como
   alerta en billing_audit para revisión humana. */
export async function conciliar(env, db, { desde = Math.floor(Date.now() / 1000) - 35 * 86400, maxPaginas = 10 } = {}) {
  let after;
  const res = { revisadas: 0, corregidas: 0, alertas: 0 };
  for (let p = 0; p < maxPaginas; p++) {
    const page = await stripeRequest(env, "GET", "/v1/subscriptions", { status: "all", limit: 100, created: { gte: desde }, ...(after ? { starting_after: after } : {}) });
    for (const s of page.data || []) {
      res.revisadas++;
      const known = await db.prepare("SELECT status, cancel_at_period_end FROM billing_subscriptions WHERE stripe_subscription_id = ?").bind(s.id).first();
      if (known && known.status === s.status && !!known.cancel_at_period_end === !!s.cancel_at_period_end) continue;
      const r = await sincronizarSuscripcion(env, db, s.id);
      if (r.result === "aplicado") res.corregidas++;
      else res.alertas++;
    }
    if (!page.has_more || !(page.data || []).length) break;
    after = page.data[page.data.length - 1].id;
  }
  /* Facturas pagadas en Stripe que D1 no tiene (aviso perdido y reintentos de
     Stripe agotados): se registran con la MISMA lógica del webhook
     invoice.paid (suscripción, factura, comisión, primer pago una sola vez,
     alerta si es un cobro duplicado). Solo las de nuestras suscripciones. */
  res.facturas_recuperadas = 0;
  after = undefined;
  for (let p = 0; p < maxPaginas; p++) {
    const page = await stripeRequest(env, "GET", "/v1/invoices", { status: "paid", limit: 100, created: { gte: desde }, ...(after ? { starting_after: after } : {}) });
    for (const inv of page.data || []) {
      const subId = subscriptionIdOf(inv);
      if (!subId) continue;
      const ya = await db.prepare("SELECT status FROM billing_invoices WHERE stripe_invoice_id = ?").bind(inv.id).first();
      if (ya && ya.status === "paid") continue;
      const sub = await db.prepare("SELECT 1 AS x FROM billing_subscriptions WHERE stripe_subscription_id = ?").bind(subId).first();
      const s = sub ? null : await stripeRequest(env, "GET", `/v1/subscriptions/${subId}`, {}).catch(() => null);
      if (!sub && !(s && s.metadata && s.metadata.membership_id)) continue; /* no es nuestra */
      const out = await aplicar(env, db, { id: "conciliacion-" + inv.id, type: "invoice.paid", created: inv.created || 0 }, inv);
      if (out.result === "aplicado") {
        res.facturas_recuperadas++;
        await auditUnaVez(db, "factura_recuperada", null, inv.id, `Factura ${inv.number || inv.id} pagada en Stripe y registrada por la conciliación`);
      } else res.alertas++;
    }
    if (!page.has_more || !(page.data || []).length) break;
    after = page.data[page.data.length - 1].id;
  }
  /* Facturas abiertas en D1 que Stripe ya cerró (anulada, incobrable o pagada):
     p. ej. la del intento de un Checkout vencido, que Stripe anula. */
  res.facturas_actualizadas = 0;
  const abiertas = await db.prepare("SELECT stripe_invoice_id, stripe_subscription_id, status FROM billing_invoices WHERE status IN ('draft', 'open') LIMIT 200").all();
  for (const f of abiertas.results || []) {
    const inv = await stripeRequest(env, "GET", `/v1/invoices/${f.stripe_invoice_id}`, { expand: EXPANSIONES_VALIDAS.invoice }).catch(() => null);
    if (!inv || inv.status === f.status || inv.status === "paid") continue; /* las pagadas las recupera el bloque anterior */
    await guardarFactura(env, db, inv, f.stripe_subscription_id);
    res.facturas_actualizadas++;
  }
  /* Devoluciones hechas en Stripe (panel o Dashboard) cuyo aviso charge.refunded
     se perdió: importe devuelto acumulado (nunca baja) y cada devolución. */
  res.devoluciones_recuperadas = 0;
  /* También repara una factura con el importe devuelto ya anotado pero sin el
     detalle de cada devolución (aviso sin lista de devoluciones). */
  const cobradas = await db.prepare("SELECT stripe_invoice_id, membership_id, charge_id, amount_refunded, (SELECT COALESCE(SUM(r.amount), 0) FROM billing_refunds r WHERE r.stripe_invoice_id = billing_invoices.stripe_invoice_id AND COALESCE(r.status, '') NOT IN ('failed', 'canceled')) AS detallado FROM billing_invoices WHERE status = 'paid' AND charge_id IS NOT NULL AND COALESCE(paid_at, created_at) >= ? LIMIT 200").bind(iso(desde)).all();
  for (const f of cobradas.results || []) {
    const ch = await stripeRequest(env, "GET", `/v1/charges/${f.charge_id}`, { expand: EXPANSIONES_VALIDAS.charge }).catch(() => null);
    if (!ch || !(ch.amount_refunded > (f.amount_refunded || 0) || ch.amount_refunded > (f.detallado || 0))) continue;
    for (const rf of (ch.refunds && ch.refunds.data) || []) {
      await db.prepare("INSERT OR IGNORE INTO billing_refunds (stripe_refund_id, stripe_invoice_id, charge_id, membership_id, amount, currency, status, reason, requested_by, livemode, stripe_created, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'stripe', ?, ?, ?)").bind(rf.id, f.stripe_invoice_id, f.charge_id, f.membership_id, rf.amount, rf.currency || "cad", rf.status || null, rf.reason || null, rf.livemode ? 1 : 0, rf.created || null, nowIso()).run();
    }
    await db.prepare("UPDATE billing_invoices SET amount_refunded = MAX(COALESCE(amount_refunded, 0), ?), updated_at = ? WHERE stripe_invoice_id = ?").bind(ch.amount_refunded, nowIso(), f.stripe_invoice_id).run();
    await auditUnaVez(db, "devolucion_recuperada", f.membership_id, f.charge_id, `Devuelto ${ch.amount_refunded} según Stripe; registrado por la conciliación`);
    res.devoluciones_recuperadas++;
  }
  const sinComision = await db.prepare("SELECT stripe_invoice_id, charge_id FROM billing_invoices WHERE status = 'paid' AND stripe_fee IS NULL AND charge_id IS NOT NULL LIMIT 100").all();
  res.comisiones = 0;
  for (const f of sinComision.results || []) {
    await registrarComision(env, db, f.stripe_invoice_id, f.charge_id);
    const r = await db.prepare("SELECT stripe_fee FROM billing_invoices WHERE stripe_invoice_id = ?").bind(f.stripe_invoice_id).first();
    if (r && r.stripe_fee != null) res.comisiones++;
  }
  await db.prepare("UPDATE billing_payment_links SET status = 'vencido' WHERE status = 'pendiente' AND expires_at <= ?").bind(nowIso()).run();
  /* Mes 13: disputas cuyo aviso se perdió y revisión de cada contratación
     vigente (concede, aplica o anula el beneficio que falte). */
  res.disputas = 0;
  res.fidelidad = { revisadas: 0, aplicadas: 0, errores: 0 };
  if (await tablasListas(db)) {
    after = undefined;
    for (let p = 0; p < maxPaginas; p++) {
      const page = await stripeRequest(env, "GET", "/v1/disputes", { limit: 100, created: { gte: desde }, ...(after ? { starting_after: after } : {}) }).catch(() => null);
      if (!page) break;
      for (const d of page.data || []) {
        const ya = await db.prepare("SELECT status FROM billing_disputes WHERE stripe_dispute_id = ?").bind(d.id).first();
        if (ya && ya.status === d.status) continue;
        const inv = await registrarDisputa(db, d, d.livemode);
        if (inv) {
          res.disputas++;
          await auditUnaVez(db, "disputa_recuperada", inv.membership_id, d.id, `estado: ${d.status || "-"}`);
        }
      }
      if (!page.has_more || !(page.data || []).length) break;
      after = page.data[page.data.length - 1].id;
    }
    const vigentes = await db.prepare(`SELECT stripe_subscription_id FROM billing_subscriptions WHERE status IN (${enLista(SUSCRIPCION_CONTRATADA)})`).bind(...SUSCRIPCION_CONTRATADA).all();
    for (const v of vigentes.results || []) {
      res.fidelidad.revisadas++;
      try {
        const r = await evaluarFidelidad(env, db, v.stripe_subscription_id, { puedeCobrar });
        if (r.estado === "aplicado") res.fidelidad.aplicadas++;
      } catch (e) {
        res.fidelidad.errores++;
        res.alertas++;
        await registrarErrorStripe(db, { accion: "error_fidelidad", objectId: v.stripe_subscription_id, error: e });
      }
    }
  }
  await audit(db, "sistema", "conciliacion", null, null, `revisadas ${res.revisadas}, corregidas ${res.corregidas}, alertas ${res.alertas}, comisiones ${res.comisiones}, facturas recuperadas ${res.facturas_recuperadas}, devoluciones recuperadas ${res.devoluciones_recuperadas}, facturas actualizadas ${res.facturas_actualizadas}, disputas ${res.disputas}, mes 13 revisadas ${res.fidelidad.revisadas}`);
  return res;
}

/* ---------- Acciones administrativas (panel, con confirmación y auditoría) ---------- */
export async function revocarEnlace(db, { linkId, actor, now = new Date() }) {
  const l = await db.prepare("SELECT id, membership_id, status FROM billing_payment_links WHERE id = ?").bind(linkId).first();
  if (!l) throw Object.assign(new Error("no_existe"), { code: "no_existe" });
  if (l.status !== "pendiente") throw Object.assign(new Error("no_pendiente"), { code: "no_pendiente" });
  await db.batch([
    db.prepare("UPDATE billing_payment_links SET status = 'revocado', revoked_at = ?, revoked_by = ? WHERE id = ? AND status = 'pendiente'").bind(now.toISOString(), actor, l.id),
    db.prepare("INSERT INTO billing_audit (at, actor, action, membership_id, object_id) VALUES (?, ?, 'enlace_revocado', ?, ?)").bind(now.toISOString(), actor, l.membership_id, l.id),
  ]);
  return { ok: true };
}

/* Cancelar al final del período (cancelar = true) o deshacerlo (false). */
export async function cancelarAlFinal(env, db, { membershipId, actor, cancelar, now = new Date() }) {
  const sub = await db.prepare(`SELECT stripe_subscription_id, cancel_at_period_end FROM billing_subscriptions WHERE membership_id = ? AND status IN (${enLista(SUSCRIPCION_CONTRATADA)})`).bind(membershipId, ...SUSCRIPCION_CONTRATADA).first();
  if (!sub) throw Object.assign(new Error("sin_suscripcion"), { code: "sin_suscripcion" });
  if (!!sub.cancel_at_period_end === !!cancelar) return { ok: true, sinCambios: true };
  /* Clave = acción + suscripción + número de cambios ya hechos: un reintento de
     la MISMA operación repite la petición; cancelar → reactivar → cancelar
     (aunque sea en el mismo minuto) son tres peticiones distintas. */
  const hechos = await db.prepare("SELECT COUNT(*) AS n FROM billing_audit WHERE object_id = ? AND action IN ('cancelacion_programada', 'cancelacion_retirada')").bind(sub.stripe_subscription_id).first();
  try {
    await stripeRequest(env, "POST", `/v1/subscriptions/${sub.stripe_subscription_id}`, { cancel_at_period_end: !!cancelar }, { idempotencyKey: `${cancelar ? "cancelar" : "reactivar"}-${sub.stripe_subscription_id}-${(hechos && hechos.n) || 0}` });
  } catch (e) {
    if (e instanceof StripeError) e.referencia = await registrarErrorStripe(db, { accion: "error_cancelacion", membershipId, objectId: sub.stripe_subscription_id, error: e });
    throw e;
  }
  await sincronizarSuscripcion(env, db, sub.stripe_subscription_id, Math.floor(now.getTime() / 1000));
  await audit(db, actor, cancelar ? "cancelacion_programada" : "cancelacion_retirada", membershipId, sub.stripe_subscription_id, null);
  return { ok: true };
}

/* Parámetros configurables (con límites). El plazo de entrega cambia el texto
   de las condiciones que se muestran antes del pago. */
export const AJUSTES = {
  delivery_business_days: { min: 1, max: 30, label: "Plazo de entrega de la miniweb (días hábiles)" },
  grace_days: { min: 0, max: 30, label: "Período de gracia (días)" },
  link_ttl_days: { min: 1, max: 30, label: "Vigencia del enlace de pago (días)" },
};
export async function actualizarAjuste(db, { key, value, actor, now = new Date() }) {
  const def = AJUSTES[key];
  const n = Number(value);
  if (!def) throw Object.assign(new Error("ajuste_desconocido"), { code: "ajuste_desconocido" });
  if (!Number.isInteger(n) || n < def.min || n > def.max) throw Object.assign(new Error("fuera_de_rango"), { code: "fuera_de_rango" });
  const prev = await settings(db);
  await db.batch([
    db.prepare("INSERT INTO billing_settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by").bind(key, String(n), now.toISOString(), actor),
    db.prepare("INSERT INTO billing_audit (at, actor, action, object_id, detail) VALUES (?, ?, 'ajuste', ?, ?)").bind(now.toISOString(), actor, key, `${prev[key]} → ${n}`),
  ]);
  return { ok: true, value: n };
}
