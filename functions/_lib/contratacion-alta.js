/*
  functions/_lib/contratacion-alta.js — Alta por contratación directa (CD-02)
  ======================================================================
  Lógica de POST /contratar/enviar (functions/contratar/enviar.js).

  Flujo (nada se cobra, aprueba ni publica aquí):
    1. Formato: POST JSON ≤ 16 KB, Origin del sitio.
    2. Validación de los 6 datos, el tipo de contratante, la declaración de
       admisión y la autorización de datos (js/directorio/contratar-core.js).
    3. Vista previa de revisión (solo despliegues de prueba + ?vista=…):
       valida y responde «simulado» SIN tocar la base de datos, Turnstile,
       el correo ni Stripe.
    (antes de validar) Interruptor (contratacionAbierta): apagado → 503 sin tocar nada.
    5. Campo trampa, Turnstile (verifyTurnstile del formulario actual, sin
       modificarlo) y límites (5 por IP y hora, 3 por correo y día).
    6. Duplicados y relaciones previas (ver resolverExistente):
         - mismo envío (misma clave y misma conexión): el MISMO enlace, regenerado;
         - suscripción vigente con ese correo: correo con el portal de Stripe
           (que exige un código enviado a ese correo); nada en pantalla;
         - contratación abandonada (mismo correo y negocio): correo con el
           enlace regenerado, en la MISMA solicitud y la MISMA membresía;
         - perfiles protegidos, cortesías o una solicitud del formulario
           actual: venta asistida (aviso interno), sin enlace.
       Todas esas respuestas son idénticas («revisa tu correo»): la pantalla
       nunca revela datos de una cuenta.
    7. Solicitud «en_revision», canal = 'directo', con valores provisionales
       (sin reseña ni imagen) que el panel no deja aprobar ni publicar.
       Índice único: una sola contratación directa abierta por correo y
       negocio (dos envíos simultáneos no crean dos solicitudes).
    8. Enlace de pago con crearEnlacePago (SIN MODIFICAR): una membresía
       PREMIUM_PAID por solicitud y un solo enlace válido.
    9. Constancia (CD-03 simplificado): texto exacto, versión, idioma, fecha e
       identidad de cada aceptación (declaración, datos y autorización de
       cobros recurrentes P-4), vinculada a la solicitud, la membresía y el
       enlace de pago. Se guarda como un registro JSON de una sola escritura en
       el bucket privado (constancias/SOL-…/<enlace>.json, nunca se
       sobrescribe) y su huella SHA-256 queda en el historial de la solicitud.
       Sin tablas ni disparadores nuevos en D1 (la base es la misma que la de
       pagos y su verificador exige su estructura exacta). Si la constancia no
       se puede guardar, el enlace se revoca (revocarEnlace, sin modificar) y
       no se continúa.
   10. Respuesta: { siguiente: "/pago#t=…" } (el token solo en el fragmento),
       una copia del MISMO enlace al correo del contratante y, si la solicitud
       es nueva, un aviso interno «INICIADA · pago pendiente» (no es un pago).
       Con CONTRATACION_SOLO_CORREO=1 el enlace va solo por correo y todas las
       respuestas son iguales («revisa tu correo»): sin enumeración de correos.

  Usa PAGOS_DB (la misma base que DIRECTORIO_DB en cada entorno), porque la
  solicitud, la membresía y el enlace deben quedar en la misma base.
*/
import { normalizar, validar, idioma, textosAceptados, ADMISSION_VERSION, CONSENT_VERSION, AUTORIZACION_VERSION } from "../../js/directorio/contratar-core.js";
import { newRequestId } from "../../js/directorio/solicitud-core.js";
import { verifyTurnstile } from "../registro/enviar.js";
import { missingConfig as faltaRegistro } from "./registro-env.js";
import { pagosStatus } from "./pagos-env.js";
import { crearEnlacePago, revocarEnlace, SUSCRIPCION_CONTRATADA } from "./pagos.js";
import { recordEvent } from "./historial.js";
import { contratacionStatus, destinoDisponible, destinoPruebas, vistaPrevia } from "./contratacion-env.js";
import { enviarCorreoContratacion, avisoInterno, avisoIniciada, fechaVencimiento } from "./contratacion-correos.js";
import { portalDe } from "./pagos-mensajes.js";

export const LIMITE_IP_HORA = 5;
export const LIMITE_CORREO_DIA = 3;
export const MAX_CUERPO = 16 * 1024;
/* Reintento del mismo navegador: si el último enlace tiene menos de esto, se
   considera una petición simultánea (doble clic) y no se regenera. */
export const ESPERA_SIMULTANEA_MS = 20 * 1000;
/* Recuperación por correo: como mucho un enlace nuevo cada 10 minutos y 3 al
   día por membresía (evita que alguien revoque una y otra vez el enlace de otro). */
export const ESPERA_RECUPERACION_MS = 10 * 60 * 1000;
export const RECUPERACIONES_DIA = 3;
/* Copias del enlace al correo: como mucho esta cantidad de enlaces por
   membresía en 24 horas (cada copia lleva el único enlace válido). */
export const COPIAS_DIA = 3;
const ACTOR = "sistema:contratacion-directa";
const ORIGENES = ["https://podcastdelmigrante.com", "https://www.podcastdelmigrante.com"];
const HOST_PRUEBA = /^https:\/\/[a-z0-9][a-z0-9-]{0,62}\.podcastdelmigrante\.pages\.dev$/;
const LOCAL = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/;

const MENSAJES = {
  es: {
    cerrada: "La contratación en línea todavía no está disponible. Puedes enviar tu solicitud con el formulario actual y te ayudamos.",
    formato: "Solicitud no válida.",
    revisar: "Revisa los campos marcados.",
    correo: "Revisa tu correo: te enviamos los siguientes pasos para continuar. Si no lo ves en unos minutos, mira en la carpeta de correo no deseado.",
    proceso: "Ya estamos procesando una contratación con estos datos. Espera unos segundos e inténtalo de nuevo.",
    ip: "Recibimos varias solicitudes desde tu conexión. Inténtalo de nuevo más tarde.",
    limiteCorreo: "Ya recibimos varias solicitudes con este correo hoy. Revisa tu correo o escríbenos.",
    error: "No pudimos completar la solicitud. Tus datos siguen en el formulario: inténtalo de nuevo en unos minutos.",
    turnstile: "No pudimos completar la verificación de seguridad. Vuelve a marcar la casilla de Cloudflare y pulsa «Continuar».",
    turnstileFallo: "No pudimos completar la verificación de seguridad en este momento. Inténtalo de nuevo en unos minutos.",
    simulado: "Vista previa de revisión: los datos son válidos. Aquí continuaría el pago seguro. No se guardó nada ni se envió ningún correo.",
  },
  en: {
    cerrada: "Online subscription is not available yet. You can send your request with the current form and we will help you.",
    formato: "Invalid request.",
    revisar: "Check the highlighted fields.",
    correo: "Check your email: we sent you the next steps to continue. If you do not see it in a few minutes, check your spam folder.",
    proceso: "We are already processing a subscription with these details. Wait a few seconds and try again.",
    ip: "We received several requests from your connection. Try again later.",
    limiteCorreo: "We already received several requests with this email today. Check your email or write to us.",
    error: "We could not complete the request. Your details are still in the form: try again in a few minutes.",
    turnstile: "We could not complete the security check. Tick the Cloudflare box again and press “Continue”.",
    turnstileFallo: "We could not complete the security check right now. Try again in a few minutes.",
    simulado: "Review preview: the details are valid. Secure payment would continue here. Nothing was saved and no email was sent.",
  },
};

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });

async function sha256(text) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

/* ¿Tiene la base las columnas de la migración 0009? Sin ellas: cerrado. */
export async function esquemaListo(db) {
  try {
    const { results } = await db.prepare("PRAGMA table_info(business_applications)").all();
    const cols = new Set((results || []).map((r) => r.name));
    return ["canal", "lang", "contratante_tipo", "admission_version", "materials_received_at", "ref_code"].every((c) => cols.has(c));
  } catch {
    return false;
  }
}

/* Enlace solo por correo (todas las respuestas iguales). */
export const soloCorreo = (env) => String(env.CONTRATACION_SOLO_CORREO || "").trim() === "1";

/* Interruptor completo para un idioma. Devuelve { abierta, motivo }. */
export function contratacionAbierta(env, lang, { invitacionValida = false } = {}) {
  const s = contratacionStatus(env);
  if (s.modo === "apagada") return { abierta: false, motivo: "interruptor" };
  if (s.modo === "piloto" && !invitacionValida) return { abierta: false, motivo: "piloto" };
  if (!destinoDisponible(env)) return { abierta: false, motivo: "destino" };
  if (lang === "en" && !s.en) return { abierta: false, motivo: "ingles" };
  if (!pagosStatus(env).open) return { abierta: false, motivo: "ventas" };
  if (faltaRegistro(env).length) return { abierta: false, motivo: "configuracion" };
  if (!env.PAGOS_DB) return { abierta: false, motivo: "configuracion" };
  /* Sin el bucket privado no se pueden guardar las constancias: cerrado. */
  if (!env.SOLICITUDES || typeof env.SOLICITUDES.put !== "function") return { abierta: false, motivo: "configuracion" };
  return { abierta: true, motivo: "" };
}

/* Modo piloto: el código de invitación (en el fragmento del enlace) cuyo SHA-256 esté en CONTRATACION_PILOTO. */
export async function invitacionPiloto(env, codigo) {
  const c = String(codigo || "").trim();
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(c)) return false;
  const lista = String(env.CONTRATACION_PILOTO || "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
  return lista.includes(await sha256(c));
}

export function origenPermitido(env, origin, url) {
  if (!origin) return false;
  if (ORIGENES.includes(origin)) return true;
  if (vistaPrevia(url) && HOST_PRUEBA.test(origin)) return true;
  if (destinoPruebas(env) && (HOST_PRUEBA.test(origin) || LOCAL.test(origin))) return true;
  return false;
}

/* ---------- C-5: los cinco perfiles especiales ----------
   BIZ-001 a BIZ-005 (billing_protected). Nombres, representantes y correos
   PÚBLICOS de js/businesses.js (una prueba comprueba que coinciden). Una
   coincidencia NO bloquea: lleva a revisión humana («un asesor te escribirá»,
   aviso interno con los datos de contacto y sin enlace de pago). */
export const PERFILES_ESPECIALES = [
  { id: "BIZ-001", nombres: ["Tomás Velázquez"], correos: ["tomasvl1977@gmail.com"] },
  { id: "BIZ-002", nombres: ["Carlos D. Castillo"], correos: ["advice@carlosdar.io"] },
  { id: "BIZ-003", nombres: ["Santa Latino", "Héctor Rivero"], correos: ["santalatinoon@gmail.com"] },
  { id: "BIZ-004", nombres: ["1JuanRomero1 Inc.", "Juan Sebastián Vahos Alvarado"], correos: ["contact1juanromero1@gmail.com"] },
  { id: "BIZ-005", nombres: ["Nelson Vahos", "eRadio Global Corp."], correos: ["eradioglobal@gmail.com"] },
];
/* Sin tildes, mayúsculas, signos, iniciales ni sufijos legales; z = s (Velázquez / Velásquez). */
export function nombreComparable(v) {
  return String(v || "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/z/g, "s").replace(/[^a-z0-9]+/g, " ")
    .split(" ").filter((t) => t.length > 1 && !["inc", "corp", "ltd", "llc", "ltda", "co"].includes(t))
    .join(" ");
}
export function perfilEspecial(data) {
  const correo = String(data.email || "").toLowerCase();
  const nombre = nombreComparable(data.name);
  const responsable = nombreComparable(data.representative);
  for (const p of PERFILES_ESPECIALES) {
    if (p.correos.includes(correo)) return { id: p.id, por: "correo" };
    const nombres = p.nombres.map(nombreComparable);
    if (nombre && nombres.includes(nombre)) return { id: p.id, por: "nombre" };
    if (responsable && nombres.includes(responsable)) return { id: p.id, por: "responsable" };
  }
  return null;
}

/* ---------- C-6: límite por conexión para TODAS las respuestas ----------
   Se aplica antes de mirar si el correo ya es cliente. Cuenta las solicitudes
   nuevas de la conexión (D1) y todos los envíos procesados (contador por
   hora en la caché de Cloudflare, del mismo sitio). Como todas las
   respuestas gastan el mismo cupo, el límite no revela nada. */
async function contadorConexion(ctx, sumar) {
  const { ipHash, now, base } = ctx;
  if (!ipHash || typeof caches === "undefined" || !caches.default) return 0;
  const key = new Request(`${base}/__limites/contratacion/${ipHash}/${now.toISOString().slice(0, 13)}`);
  try {
    const r = await caches.default.match(key);
    let n = r ? Number(await r.text()) || 0 : 0;
    if (sumar) {
      n += 1;
      await caches.default.put(key, new Response(String(n), { headers: { "Cache-Control": "max-age=3600" } }));
    }
    return n;
  } catch {
    return 0;
  }
}
async function cupoConexionAgotado(ctx) {
  const { db, ipHash, now } = ctx;
  if (!ipHash) return false;
  const r = await db.prepare("SELECT COUNT(*) AS n FROM business_applications WHERE ip_hash = ? AND created_at > ?").bind(ipHash, new Date(now.getTime() - 3600e3).toISOString()).first();
  const previos = Math.max((r && r.n) || 0, await contadorConexion(ctx, false));
  if (previos >= LIMITE_IP_HORA) return true;
  await contadorConexion(ctx, true);
  return false;
}

/* ---------- Relaciones previas con ese correo ---------- */
async function suscripcionVigente(db, email) {
  const r = await db
    .prepare(
      `SELECT 1 AS x FROM billing_subscriptions s JOIN business_memberships m ON m.id = s.membership_id
       LEFT JOIN business_applications a ON a.id = m.application_id
       WHERE s.status IN (${SUSCRIPCION_CONTRATADA.map(() => "?").join(",")})
         AND (lower(a.email) = ? OR EXISTS (SELECT 1 FROM billing_payment_links l WHERE l.membership_id = m.id AND lower(l.email) = ?))
       LIMIT 1`
    )
    .bind(...SUSCRIPCION_CONTRATADA, email, email)
    .first();
  return !!r;
}

async function perfilProtegido(db, email) {
  const r = await db
    .prepare(
      `SELECT 1 AS x FROM business_memberships m
       LEFT JOIN business_applications a ON a.id = m.application_id
       WHERE m.status <> 'retirada'
         AND (m.plan = 'PREMIUM_GIFT' OR (m.business_id IS NOT NULL AND EXISTS (SELECT 1 FROM billing_protected p WHERE p.business_id = m.business_id)))
         AND (lower(a.email) = ? OR EXISTS (SELECT 1 FROM billing_payment_links l WHERE l.membership_id = m.id AND lower(l.email) = ?))
       LIMIT 1`
    )
    .bind(email, email)
    .first();
  return !!r;
}

const membresiaDe = (db, appId) => db.prepare("SELECT id FROM business_memberships WHERE application_id = ? AND status <> 'retirada' ORDER BY created_at DESC LIMIT 1").bind(appId).first();
const ultimoEnlace = (db, membershipId) => db.prepare("SELECT id, status, created_at FROM billing_payment_links WHERE membership_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1").bind(membershipId).first();
async function contratada(db, membershipId) {
  const r = await db.prepare(`SELECT 1 AS x FROM billing_subscriptions WHERE membership_id = ? AND status IN (${SUSCRIPCION_CONTRATADA.map(() => "?").join(",")}) LIMIT 1`).bind(membershipId, ...SUSCRIPCION_CONTRATADA).first();
  return !!r;
}
async function enlacesUltimoDia(db, membershipId, now) {
  const r = await db.prepare("SELECT COUNT(*) AS n FROM billing_payment_links WHERE membership_id = ? AND created_at > ?").bind(membershipId, new Date(now.getTime() - 86400e3).toISOString()).first();
  return (r && r.n) || 0;
}

/* ---------- Procesamiento ---------- */
export async function procesarContratacion({ request, env, waitUntil }) {
  const url = new URL(request.url);
  let lang = "es";
  try {
    if (request.method !== "POST") return json({ ok: false, error: MENSAJES.es.formato }, 405);
    if (!/^application\/json\b/i.test(request.headers.get("Content-Type") || "")) return json({ ok: false, error: MENSAJES.es.formato }, 415);
    if (Number(request.headers.get("Content-Length") || 0) > MAX_CUERPO) return json({ ok: false, error: MENSAJES.es.formato }, 413);
    const texto = await request.text();
    if (texto.length > MAX_CUERPO) return json({ ok: false, error: MENSAJES.es.formato }, 413);
    let raw;
    try {
      raw = JSON.parse(texto);
    } catch {
      return json({ ok: false, error: MENSAJES.es.formato }, 400);
    }
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return json({ ok: false, error: MENSAJES.es.formato }, 400);
    lang = idioma(raw.lang);
    const M = MENSAJES[lang];
    if (!origenPermitido(env, request.headers.get("Origin") || "", url)) return json({ ok: false, error: M.formato }, 403);

    const vista = vistaPrevia(url);
    /* Cerrada: 503 antes de validar o tocar nada (salvo la vista previa de revisión). */
    if (!vista) {
      const invitacionValida = contratacionStatus(env).modo === "piloto" ? await invitacionPiloto(env, raw.invitacion) : false;
      const gate = contratacionAbierta(env, lang, { invitacionValida });
      if (!gate.abierta) {
        console.warn("Contratación directa cerrada:", gate.motivo);
        return json({ ok: false, code: "no_disponible", error: M.cerrada }, 503);
      }
    }

    const { data, errors } = validar(normalizar(raw), lang);
    if (Object.keys(errors).length) return json({ ok: false, error: M.revisar, errors }, 400);

    /* Vista previa de revisión: nada se guarda ni se envía. */
    if (vista) return json({ ok: true, simulado: true, mensaje: M.simulado });
    const db = env.PAGOS_DB;
    if (!(await esquemaListo(db))) {
      console.warn("Contratación directa cerrada: falta la migración 0009");
      return json({ ok: false, code: "no_disponible", error: M.cerrada }, 503);
    }

    /* Campo trampa: misma respuesta que un envío correcto «revisa tu correo», sin hacer nada. */
    if (data.honey) return json({ ok: true, estado: "revisa_correo", mensaje: M.correo }, 202);

    const ip = request.headers.get("CF-Connecting-IP") || "";
    const human = await verifyTurnstile(env, raw["cf-turnstile-response"], ip);
    if (!human.ok) {
      const fallo = human.reason === "unavailable" || human.reason === "config";
      return json({ ok: false, code: fallo ? "turnstile_unavailable" : "turnstile", error: fallo ? M.turnstileFallo : M.turnstile }, fallo ? 503 : 403);
    }

    const now = new Date();
    const ipHash = ip ? await sha256(env.IP_HASH_SALT + "|" + ip) : null;
    const ua = request.headers.get("User-Agent") || "";
    const ctx = { env, db, data, lang, now, ipHash, uaHash: ua ? await sha256(ua) : null, base: url.origin, waitUntil, M };

    /* 1. El mismo envío (misma clave): reintento o doble clic. */
    const previa = await db.prepare("SELECT id, status, canal, ip_hash, email, name, created_at FROM business_applications WHERE idempotency_key = ?").bind(data.idempotencyKey).first();
    if (previa) return resolverExistente(ctx, previa, { mismoNavegador: previa.canal === "directo" && !!ipHash && previa.ip_hash === ipHash && previa.email === data.email });

    /* C-6: el límite por conexión vale para todas las respuestas, también para correos que ya son clientes. */
    if (await cupoConexionAgotado(ctx)) return json({ ok: false, code: "limite", error: M.ip }, 429);

    /* 2. Relaciones previas con ese correo. */
    if (await suscripcionVigente(db, data.email)) return correoNeutral(ctx, "portal", null);
    if (await perfilProtegido(db, data.email)) return correoNeutral(ctx, "asesor", null, "perfil protegido o cortesía");
    /* C-5: posible perfil especial (BIZ-001 a BIZ-005) por correo, nombre o responsable: revisión humana. */
    const especial = perfilEspecial(data);
    if (especial) return correoNeutral(ctx, "asesor", null, `posible perfil especial ${especial.id} (coincidencia por ${especial.por}); revisión humana`);

    /* 3. Mismo correo y negocio con una solicitud abierta. */
    const abierta = await db
      .prepare("SELECT id, status, canal, ip_hash, email, name, created_at, idempotency_key FROM business_applications WHERE email = ? AND lower(name) = lower(?) AND status IN ('pendiente','en_revision','aprobada') ORDER BY created_at DESC LIMIT 1")
      .bind(data.email, data.name)
      .first();
    /* Si es el MISMO envío (misma clave) que se creó en paralelo, se trata como doble clic (CD-03: corrige la carrera). */
    if (abierta) return resolverExistente(ctx, abierta, { mismoNavegador: abierta.idempotency_key === data.idempotencyKey && abierta.canal === "directo" && !!ipHash && abierta.ip_hash === ipHash });

    /* 4. Límite por correo (solicitudes nuevas; el de la conexión ya se aplicó, C-6). */
    const r2 = await db.prepare("SELECT COUNT(*) AS n FROM business_applications WHERE email = ? AND created_at > ?").bind(data.email, new Date(now.getTime() - 86400e3).toISOString()).first();
    if (r2 && r2.n >= LIMITE_CORREO_DIA) return json({ ok: false, code: "limite", error: M.limiteCorreo }, 429);

    /* 5. Solicitud nueva. */
    let id = "";
    for (let i = 0; i < 3 && !id; i++) {
      const c = newRequestId(now);
      if (!(await db.prepare("SELECT 1 AS x FROM business_applications WHERE id = ?").bind(c).first())) id = c;
    }
    if (!id) return json({ ok: false, error: M.error }, 500);
    const iso = now.toISOString();
    const categoria = data.category === "otra" ? data.categoryOther : data.category;
    const notas = `Plan solicitado: Plan Premium ($24.99 CAD al mes). Canal: contratación directa (CD-02). Contratante: ${data.tipo}. Idioma: ${lang}. Declaración ${ADMISSION_VERSION}. Autorización de cobros ${AUTORIZACION_VERSION}. Materiales pendientes (CD-04).`;
    try {
      await db
        .prepare(
          `INSERT INTO business_applications (id, idempotency_key, created_at, updated_at, status, name, category, category_other, city, province,
            representative, summary, email, image_kind, image_key, image_type, image_bytes, consent_version, consent_at, ip_hash, notes,
            canal, lang, contratante_tipo, admission_version)
           VALUES (?, ?, ?, ?, 'en_revision', ?, ?, ?, ?, ?, ?, '', ?, 'logo', '', '', 0, ?, ?, ?, ?, 'directo', ?, ?, ?)`
        )
        .bind(id, data.idempotencyKey, iso, iso, data.name, data.category, data.categoryOther || null, data.city, data.province, data.representative, data.email, CONSENT_VERSION, iso, ipHash, notas, lang, data.tipo, ADMISSION_VERSION)
        .run();
    } catch (e) {
      /* Índice único (otro envío simultáneo con el mismo correo y negocio, o la misma clave). */
      if (/UNIQUE|constraint/i.test(String(e && e.message))) return json({ ok: false, code: "en_proceso", error: M.proceso }, 409);
      throw e;
    }
    await recordEvent(db, { id, at: iso, actor: ACTOR, action: "recibida", to: "en_revision", detail: `Contratación directa (${lang}) · ${data.tipo} · ${categoria} · Declaración ${ADMISSION_VERSION} · Datos ${CONSENT_VERSION} · Cobros ${AUTORIZACION_VERSION} · Materiales pendientes` });
    return generarEnlace(ctx, id, { responderConEnlace: true, nueva: true });
  } catch (e) {
    console.error("Error inesperado en /contratar/enviar:", String((e && e.message) || e).slice(0, 160));
    return json({ ok: false, error: MENSAJES[lang].error }, 500);
  }
}

/* Una solicitud que ya existe (misma clave, o mismo correo y negocio). */
async function resolverExistente(ctx, app, { mismoNavegador }) {
  const { db, now, M } = ctx;
  if (app.canal !== "directo") return correoNeutral(ctx, "asesor", app.id, "ya existe una solicitud del formulario actual");
  if (!["en_revision", "aprobada"].includes(app.status)) return correoNeutral(ctx, "asesor", app.id, `solicitud en estado ${app.status}`);
  const m = await membresiaDe(db, app.id);
  if (m && (await contratada(db, m.id))) return correoNeutral(ctx, "portal", app.id);
  const ultimo = m ? await ultimoEnlace(db, m.id) : null;
  const edad = ultimo ? now.getTime() - Date.parse(ultimo.created_at) : Infinity;
  if (mismoNavegador) {
    /* Doble clic o dos pestañas: no se regenera (el otro envío ya tiene su enlace). */
    if (edad < ESPERA_SIMULTANEA_MS || (!ultimo && now.getTime() - Date.parse(app.created_at) < ESPERA_SIMULTANEA_MS)) return json({ ok: false, code: "en_proceso", error: M.proceso }, 409);
    return generarEnlace(ctx, app.id, { responderConEnlace: true });
  }
  /* Otra conexión: solo por correo y con límites. */
  if (edad < ESPERA_RECUPERACION_MS || (!ultimo && now.getTime() - Date.parse(app.created_at) < ESPERA_SIMULTANEA_MS)) return json({ ok: true, estado: "revisa_correo", mensaje: M.correo }, 202);
  if (m && (await enlacesUltimoDia(db, m.id, now)) >= RECUPERACIONES_DIA) return json({ ok: true, estado: "revisa_correo", mensaje: M.correo }, 202);
  return generarEnlace(ctx, app.id, { responderConEnlace: false });
}

/* crearEnlacePago (sin cambios): revoca el enlace pendiente anterior y crea
   uno nuevo; nunca dos válidos a la vez ni una segunda membresía. */
async function generarEnlace(ctx, appId, { responderConEnlace, nueva = false }) {
  const { env, db, lang, M, base } = ctx;
  let l;
  try {
    l = await crearEnlacePago(db, { applicationId: appId, actor: ACTOR, livemode: env.PAGOS_MODO === "live" ? 1 : 0 });
  } catch (e) {
    const code = (e && e.code) || "";
    if (code === "ya_suscrita") return correoNeutral(ctx, "portal", appId);
    if (code === "concurrente") return json({ ok: false, code: "en_proceso", error: M.proceso }, 409);
    if (["cortesia", "duplicado", "protegido", "perfil_protegido", "gratuito", "estado", "membresia_no_vigente"].includes(code) || /cortesia|protegido/.test(code)) {
      return correoNeutral(ctx, "asesor", appId, `enlace no generado (${code})`);
    }
    throw e;
  }
  /* Sin constancia no hay contratación: el enlace se revoca y no se entrega. */
  try {
    await guardarConstancias(ctx, appId, l);
  } catch (e) {
    console.error("Contratación directa: constancias no guardadas; enlace revocado", String((e && e.message) || e).slice(0, 120));
    await revocarEnlace(db, { linkId: l.linkId, actor: ACTOR }).catch(() => {});
    return json({ ok: false, error: M.error }, 500);
  }
  const siguiente = `/pago#t=${l.token}`;
  const enPantalla = responderConEnlace && !soloCorreo(env);
  const app = await db.prepare("SELECT name, email, representative, city, province, category, category_other, contratante_tipo FROM business_applications WHERE id = ?").bind(appId).first();
  const trabajos = [];
  /* Copia del MISMO enlace (o el enlace, si no se muestra en pantalla). Una por enlace, con límite diario. */
  if (!enPantalla || (await enlacesUltimoDia(db, l.membershipId, ctx.now)) <= COPIAS_DIA) {
    const tipo = responderConEnlace ? "copia" : "recuperacion";
    trabajos.push(enviarCorreoContratacion(env, { lang, tipo, para: app.email, datos: { negocio: app.name, vence: fechaVencimiento(l.expiresAt, lang), url: base + siguiente }, clave: `cd03-${tipo}-${l.linkId}` }));
  }
  if (nueva) trabajos.push(avisoIniciada(env, { solicitud: appId, app, lang, vence: l.expiresAt, clave: `cd03-iniciada-${appId}` }));
  const todo = Promise.all(trabajos);
  if (ctx.waitUntil) ctx.waitUntil(todo);
  else await todo;
  if (enPantalla) return json({ ok: true, requestId: appId, siguiente, copia: true }, 201);
  return json({ ok: true, estado: "revisa_correo", mensaje: M.correo }, 202);
}

/* Constancia de una sola escritura en el bucket privado + huella en el historial. */
export const PREFIJO_CONSTANCIAS = "constancias/";
export async function guardarConstancias(ctx, appId, l) {
  const { env, db, data, lang, now, ipHash, uaHash } = ctx;
  const iso = now.toISOString();
  const textos = [];
  for (const t of textosAceptados(lang, data.tipo)) textos.push({ kind: t.kind, version: t.version, sha256: await sha256(t.texto), texto: t.texto });
  const registro = {
    tipo: "constancia-contratacion-directa",
    formato: 1,
    accepted_at: iso,
    lang,
    application_id: appId,
    membership_id: l.membershipId,
    payment_link_id: l.linkId,
    identidad: {
      contratante_tipo: data.tipo,
      nombre: data.name,
      responsable: data.representative,
      email: data.email,
      email_sha256: await sha256(String(data.email || "").toLowerCase()),
    },
    ip_hash: ipHash,
    ua_sha256: uaHash,
    textos,
  };
  const cuerpo = JSON.stringify(registro, null, 2);
  const huella = await sha256(cuerpo);
  const key = `${PREFIJO_CONSTANCIAS}${appId}/${l.linkId}.json`;
  /* Una sola escritura: el identificador del enlace es único; si ya existiera, es un error. */
  if (await env.SOLICITUDES.get(key)) throw new Error("constancia_existente");
  await env.SOLICITUDES.put(key, new TextEncoder().encode(cuerpo), { httpMetadata: { contentType: "application/json" }, customMetadata: { sha256: huella, application: appId } });
  /* Historial: la tabla solo admite recibida|correos|estado|revision (CHECK de 0002); se usa «revision». */
  const anotada = await recordEvent(db, {
    id: appId,
    at: iso,
    actor: ACTOR,
    action: "revision",
    to: "en_revision",
    detail: `Constancia ${key} · sha256 ${huella} · ${lang} · ${textos.map((t) => `${t.kind} ${t.version} ${t.sha256.slice(0, 16)}`).join(" · ")}`,
  });
  if (!anotada) throw new Error("constancia_sin_historial");
}

/* Respuesta neutral («revisa tu correo») + el correo que corresponde. */
async function correoNeutral(ctx, tipo, appId, motivo) {
  const { env, data, lang, M, now } = ctx;
  const dia = now.toISOString().slice(0, 10);
  /* C-6: como máximo un correo de cada tipo al día por dirección, cambie o no el nombre del negocio. */
  const clave = `cd03-${tipo}-${(await sha256(data.email)).slice(0, 24)}-${dia}`;
  const claveInterna = `cd03-interno-${(await sha256(data.email + "|" + data.name.toLowerCase())).slice(0, 24)}-${dia}`;
  const trabajos = [
    enviarCorreoContratacion(env, { lang, tipo, para: data.email, datos: tipo === "portal" ? { url: portalDe(env) } : {}, clave }),
  ];
  if (tipo === "asesor") trabajos.push(avisoInterno(env, { motivo: motivo || "revisión manual", solicitud: appId, negocio: data.name, contacto: `${data.representative || "—"} · ${data.email}`, clave: claveInterna }));
  const todo = Promise.all(trabajos);
  if (ctx.waitUntil) ctx.waitUntil(todo);
  else await todo;
  return json({ ok: true, estado: "revisa_correo", mensaje: M.correo }, 202);
}

/* GET /contratar/config: ¿está abierta? (para mostrar el formulario o el aviso) */
export function configuracion(env, url, lang) {
  const l = idioma(lang);
  if (vistaPrevia(url)) return { abierta: true, vista: true, turnstileSiteKey: "", lang: l };
  const s = contratacionStatus(env);
  const g = contratacionAbierta(env, l, { invitacionValida: s.modo === "piloto" });
  return { abierta: g.abierta, piloto: s.modo === "piloto" && g.abierta, vista: false, turnstileSiteKey: g.abierta ? env.TURNSTILE_SITE_KEY : "", lang: l };
}
