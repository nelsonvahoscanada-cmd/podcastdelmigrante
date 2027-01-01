/*
  podcastdelmigrante-admin — Panel privado y reportes mensuales de los
  Perfiles Empresariales ("Quién puede ayudarte").

  Worker SEPARADO del que recibe eventos (podcastdelmigrante-analytics, que
  no se toca). Este Worker solo LEE agregados de la misma base D1.

  Rutas (todas exigen identidad verificada; denegado por defecto):
    GET /                          panel (public/index.html)
    GET /report?business_id&month  reporte imprimible (public/report.html)
    GET /api/businesses            empresas con eventos registrados
    GET /api/stats?business_id=BIZ-002&month=2026-10
    GET  /solicitudes                          solicitudes del directorio (public/solicitudes.html)
    GET  /api/solicitudes?status=pendiente     lista
    GET  /api/solicitudes/SOL-…                detalle (incluye el correo privado) + historial
    GET  /api/solicitudes/SOL-…/imagen         imagen privada (R2)
    GET  /api/solicitudes/SOL-…/adicional/1–3  fotografías adicionales privadas (R2)
    GET  /api/solicitudes/SOL-…/paquete        ficha para publicar con un Pull Request
    GET  /api/solicitudes/SOL-…/constancias    constancias de aceptación verificadas (contratación directa)
    POST /api/solicitudes/SOL-…/materiales[/imagen|/quitar|/confirmar]  materiales de una contratación directa
    POST /api/solicitudes/SOL-…/estado         cambio de estado (JSON, mismo origen; queda en el historial)
    POST /api/solicitudes/SOL-…/eliminacion    pedido de eliminación: programar | cancelar | ejecutar
    GET  /api/eliminaciones                    registro de pedidos de eliminación
    POST /api/eliminaciones/N/pasos            pasos manuales: correos borrados en Gmail, respuesta enviada
    GET  /api/reportes/correo                  ¿está activado el envío del reporte por correo?
    POST /api/reportes/enviar                  envía el PDF del reporte por correo (desactivado por defecto)
    GET  /invitaciones                         invitaciones y membresías (public/invitaciones.html)
    GET  /api/invitaciones?month=AAAA-MM       invitaciones, membresías y sus estadísticas del mes
    POST /api/invitaciones                     crea una invitación (el enlace se muestra UNA vez)
    POST /api/invitaciones/instalar            «Preparar tablas»: migración 0005 (solo tablas nuevas)
    POST /api/invitaciones/INV-…/revocar       revoca una invitación pendiente
    POST /api/invitaciones/INV-…/renovar       enlace nuevo (el anterior deja de funcionar)
    GET  /api/membresias/MEM-…                 historial de una membresía
    POST /api/membresias/MEM-…/accion          activar | suspender | reactivar | retirar (con confirmación)
    GET  /facturacion                          suscripciones y facturación (public/facturacion.html)
    GET  /api/facturacion/resumen|suscripciones|pendientes|facturas|auditoria   (filtros: empresa, estado, desde, hasta, periodo)
    GET  /api/facturacion/membresias/MEM-…     historia editorial + financiera
    GET  /api/facturacion/exportar?tipo=facturas|suscripciones|resumen   CSV
    POST /api/facturacion/enlaces              enlace individual de pago (se muestra UNA vez)
    POST /api/facturacion/enlaces/PAY-…/revocar
    POST /api/facturacion/membresias/MEM-…/cancelar|reactivar|devolver
    POST /api/facturacion/fundadores/BIZ-…/convertir|anular   fundador → Premium de pago (individual)
    POST /api/facturacion/conciliar            conciliación manual (también diaria, programada)
    POST /api/facturacion/ajustes              plazo de entrega, gracia y vigencia del enlace
    GET  /herramientas/demo                    Miniweb Live Demo (public/herramientas/demo.html, OT-004):
                                               herramienta comercial 100 % en el navegador; no usa D1, R2,
                                               Stripe ni secretos. CSP propia: DEMO_TOOL_CSP.
    GET  /herramientas                         Centro de Herramientas Comerciales (public/herramientas/index.html,
                                              OT-005 Fase A): catálogo, landing ES/EN con UTM y QR. Sin red ni
                                              datos. CSP propia: TOOLS_CENTER_CSP.
    GET  /herramientas/propuesta               Generador de Propuestas Comerciales (public/herramientas/propuesta.html,
                                              OT-005 Fase C1): PDF carta ES/EN en el navegador, con datos de la
                                              demo (postMessage entre pestañas) o de forma independiente. Sin red,
                                              almacenamiento, Stripe ni facturación. CSP propia: PROPOSAL_CSP.
    GET  /herramientas/calculadora             Calculadora Comercial (public/herramientas/calculadora.html, OT-005
                                              Fase C2.2): inversión del cliente y simulador hipotético de comisiones,
                                              modo presentación, TikTok Live 9:16, PDF carta y PNG 1080 × 1920 en el
                                              navegador. Sin red, almacenamiento, registros financieros, Stripe ni
                                              facturación. CSP propia: CALCULATOR_CSP.
    Facturación: solo con PAGOS_DB y PAGOS_MODO ("test" o "live", con clave del mismo modo); las
    acciones exigen BILLING_ADMIN_EMAILS. Ver src/facturacion.js.
*/

import { verifyAccess, localDevIdentity, canViewBusiness } from "./auth.js";
import { canManageBilling } from "./facturacion.js";
import { parseMonth, DEFAULT_TIMEZONE } from "./period.js";
import { listBusinesses, businessStats, BUSINESS_ID_RE } from "./stats.js";
import { listApplications, getApplication, applicationImage, applicationExtraImage, updateApplication, publicationPackage, applicationHistory, materialesPendientes, MATERIALES_PENDIENTES } from "./solicitudes.js";
import { estadoDirecta, guardarTextos, subirImagen, quitarAdicional, confirmarMateriales, constancias } from "./materiales.js";
import { LIMITS as SOL_LIMITS } from "../../js/directorio/solicitud-core.js";
import { deletionState, scheduleDeletion, cancelDeletion, executeDeletion, listDeletions, markDeletionStep } from "./eliminaciones.js";
import { emailConfig, sendReportEmail, MAX_BODY_BYTES } from "./reportes.js";
import { overview, createInvitation, revokeInvitation, renewInvitation, prepareSchema, membershipAction, membershipHistory } from "./membresias.js";
import * as F from "./facturacion.js";
import { conciliar, puedeCobrar, schemaReady } from "../../functions/_lib/pagos.js";
import { revisionFidelidad } from "../../functions/_lib/fidelidad.js";

const SITE_ORIGIN = "https://podcastdelmigrante.com";

const SECURITY_HEADERS = {
  "Cache-Control": "no-store",
  "X-Robots-Tag": "noindex, nofollow",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy": [
    "default-src 'self'",
    `script-src 'self' ${SITE_ORIGIN}`,
    `img-src 'self' ${SITE_ORIGIN} data:`,
    "style-src 'self' https://fonts.googleapis.com",
    "font-src https://fonts.gstatic.com",
    "connect-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'self'",
  ].join("; "),
};

/* Miniweb Live Demo (OT-004): la herramienta muestra en el propio navegador
   las fotos y el video que carga el representante (URL blob:, nunca se
   suben) y la maqueta usa estilos en atributos (style-src-attr). Los
   scripts siguen limitados a 'self'. Solo para esta ruta; el resto del
   panel conserva SECURITY_HEADERS sin cambios. */
const DEMO_TOOL_PATH = /^\/herramientas\/demo(?:\.html)?\/?$/;
const DEMO_TOOL_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "img-src 'self' data: blob:",
  "media-src blob:",
  "style-src 'self' https://fonts.googleapis.com",
  "style-src-elem 'self' https://fonts.googleapis.com",
  "style-src-attr 'unsafe-inline'",
  "font-src https://fonts.gstatic.com",
  "connect-src 'none'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

/* Centro de Herramientas Comerciales (OT-005, Fase A): misma política que la
   herramienta anterior pero aún más estricta (sin video ni estilos en
   atributos). Los QR se dibujan en el navegador y se descargan como blob:. */
const TOOLS_CENTER_PATH = /^\/herramientas(?:\/|\/index(?:\.html)?)?$/;
const TOOLS_CENTER_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "img-src 'self' data: blob:",
  "style-src 'self' https://fonts.googleapis.com",
  "font-src https://fonts.gstatic.com",
  "connect-src 'none'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");
/* Generador de Propuestas Comerciales (OT-005, Fase C1): la misma política
   estricta del Centro (sin red, sin estilos en línea; los colores se aplican
   por CSSOM). Los datos de Miniweb Live Demo llegan por postMessage entre
   pestañas del mismo origen, que no requiere relajar ninguna directiva. */
const PROPOSAL_PATH = /^\/herramientas\/propuesta(?:\.html)?\/?$/;
const PROPOSAL_CSP = TOOLS_CENTER_CSP;
/* Calculadora Comercial (OT-005, Fase C2.2): la misma política estricta del
   Centro. Simulador independiente: no consulta la API del panel ni ningún
   servicio (connect-src 'none'); la imagen PNG se descarga como blob:. */
const CALCULATOR_PATH = /^\/herramientas\/calculadora(?:\.html)?\/?$/;
const CALCULATOR_CSP = TOOLS_CENTER_CSP;
const toolsCsp = (path) => (DEMO_TOOL_PATH.test(path) ? DEMO_TOOL_CSP : TOOLS_CENTER_PATH.test(path) ? TOOLS_CENTER_CSP : PROPOSAL_PATH.test(path) ? PROPOSAL_CSP : CALCULATOR_PATH.test(path) ? CALCULATOR_CSP : undefined);

function withSecurity(response, csp) {
  const res = new Response(response.body, response);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.headers.set(k, v);
  if (csp) res.headers.set("Content-Security-Policy", csp);
  return res;
}

function json(data, status = 200) {
  return withSecurity(
    new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json; charset=utf-8" } })
  );
}

const deny = (status, error) => json({ error }, status);
/* Las respuestas con un enlace de invitación no se guardan en ninguna caché */
function withNoStore(res) {
  res.headers.set("Cache-Control", "no-store");
  return res;
}

/* Únicas rutas que aceptan POST (todas JSON y del mismo origen). */
const POST_ROUTES = [/^\/api\/solicitudes\/[^/]+\/(?:estado|eliminacion)$/, /^\/api\/solicitudes\/[^/]+\/materiales(?:\/(?:imagen|quitar|confirmar))?$/, /^\/api\/eliminaciones\/[^/]+\/pasos$/, /^\/api\/reportes\/enviar$/, /^\/api\/invitaciones(?:\/instalar|\/[^/]+\/(?:revocar|renovar))?$/, /^\/api\/membresias\/[^/]+\/accion$/, F.BILLING_POST_RE];

/* Defensa contra CSRF además de Access: mismo origen y JSON.
   Devuelve { input } o { error: Response }. */
async function readJson(request, url) {
  const origin = request.headers.get("Origin");
  if (origin && origin !== url.origin) return { error: deny(403, "Origen no permitido") };
  if (!(request.headers.get("Content-Type") || "").startsWith("application/json")) return { error: deny(415, "Se espera JSON") };
  const input = await request.json().catch(() => null);
  if (!input || typeof input !== "object") return { error: deny(400, "JSON inválido") };
  return { input };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    const isPost = request.method === "POST" && POST_ROUTES.some((re) => re.test(url.pathname));
    if (request.method !== "GET" && request.method !== "HEAD" && !isPost) return deny(405, "Método no permitido");
    if (url.pathname === "/robots.txt") {
      return withSecurity(new Response("User-agent: *\nDisallow: /\n", { headers: { "Content-Type": "text/plain" } }));
    }

    let identity = null;
    try {
      identity = localDevIdentity(request, env) || (await verifyAccess(request, env));
    } catch {
      identity = null;
    }
    if (!identity) return deny(403, "Acceso restringido");

    if (url.pathname === "/api/businesses") {
      return json({ businesses: await listBusinesses(env.DB) });
    }

    if (url.pathname === "/api/stats") {
      const businessId = url.searchParams.get("business_id") || "";
      if (!BUSINESS_ID_RE.test(businessId)) return deny(400, "business_id inválido");
      const period = parseMonth(url.searchParams.get("month"), env.REPORT_TIMEZONE || DEFAULT_TIMEZONE);
      if (!period) return deny(400, "Mes inválido (formato AAAA-MM)");
      if (!canViewBusiness(identity, businessId)) return deny(403, "Sin permiso para esta empresa");
      return json(await businessStats(env.DB, businessId, period));
    }

    /* ---------- Entrega del reporte por correo ---------- */
    if (url.pathname === "/api/reportes/correo") return json(emailConfig(env));
    if (url.pathname === "/api/reportes/enviar") {
      if (!isPost) return deny(405, "Método no permitido");
      if (Number(request.headers.get("Content-Length") || 0) > MAX_BODY_BYTES) return deny(413, "El PDF supera el tamaño permitido (4 MB)");
      const { input, error } = await readJson(request, url);
      if (error) return error;
      if (!canViewBusiness(identity, String(input.business_id || ""))) return deny(403, "Sin permiso para esta empresa");
      const out = await sendReportEmail(env, input);
      return out.ok ? json({ ok: true, to: out.to }) : deny(out.status, out.error);
    }

    /* ---------- Solicitudes del directorio ---------- */
    if (url.pathname === "/api/solicitudes" || url.pathname.startsWith("/api/solicitudes/") || url.pathname.startsWith("/api/eliminaciones")) {
      if (!env.DIRECTORIO_DB || !env.SOLICITUDES) return deny(503, "Falta configurar DIRECTORIO_DB y SOLICITUDES en wrangler.toml");
      if (url.pathname === "/api/solicitudes") {
        return json(await listApplications(env.DIRECTORIO_DB, url.searchParams.get("status") || ""));
      }
      if (url.pathname === "/api/eliminaciones") {
        return json({ deletions: await listDeletions(env.DIRECTORIO_DB) });
      }
      const step = url.pathname.match(/^\/api\/eliminaciones\/([^/]+)\/pasos$/);
      if (step && isPost) {
        const { input, error } = await readJson(request, url);
        if (error) return error;
        const out = await markDeletionStep(env.DIRECTORIO_DB, step[1], input, identity);
        return out.ok ? json({ deletion: out.deletion }) : deny(out.status, out.error);
      }
      const extra = url.pathname.match(/^\/api\/solicitudes\/([^/]+)\/adicional\/([1-3])$/);
      if (extra) {
        const img = await applicationExtraImage(env, extra[1], extra[2]);
        return img ? withSecurity(img) : deny(404, "Imagen no encontrada");
      }
      const cons = url.pathname.match(/^\/api\/solicitudes\/([^/]+)\/constancias$/);
      if (cons) {
        if (identity.role !== "admin") return deny(403, "Solo administradores");
        const lista = await constancias(env, cons[1]);
        return lista ? json({ constancias: lista }) : deny(404, "Solicitud no encontrada");
      }
      /* Materiales de una contratación directa (CD-03): solo administradores, mismo origen. */
      const mat = url.pathname.match(/^\/api\/solicitudes\/([^/]+)\/materiales(?:\/(imagen|quitar|confirmar))?$/);
      if (mat) {
        if (!isPost) return deny(405, "Método no permitido");
        if (identity.role !== "admin") return deny(403, "Solo administradores");
        const [, mid, paso] = mat;
        let out;
        if (paso === "imagen") {
          /* Cuerpo binario: el Origin es obligatorio (defensa contra CSRF además de Access). */
          if (request.headers.get("Origin") !== url.origin) return deny(403, "Origen no permitido");
          if (!/^image\/(jpeg|png|webp)$/.test(request.headers.get("Content-Type") || "")) return deny(415, "Formato no admitido: usa JPG, PNG o WebP.");
          if (Number(request.headers.get("Content-Length") || 0) > SOL_LIMITS.imageMaxBytes) return deny(413, "La imagen pesa demasiado (máximo 5 MB).");
          const bytes = new Uint8Array(await request.arrayBuffer());
          if (bytes.byteLength > SOL_LIMITS.imageMaxBytes) return deny(413, "La imagen pesa demasiado (máximo 5 MB).");
          out = await subirImagen(env, mid, { slot: url.searchParams.get("slot") || "", kind: url.searchParams.get("kind") || "", bytes }, identity);
        } else {
          const { input, error } = await readJson(request, url);
          if (error) return error;
          if (!paso) out = await guardarTextos(env.DIRECTORIO_DB, mid, input, identity);
          else if (paso === "quitar") out = await quitarAdicional(env, mid, input, identity);
          else out = await confirmarMateriales(env.DIRECTORIO_DB, mid, input, identity);
        }
        if (!out.ok) return out.errors ? json({ error: out.error, errors: out.errors }, out.status) : deny(out.status, out.error);
        const row = await getApplication(env.DIRECTORIO_DB, mid);
        return json({ ok: true, reconfirmar: !!out.reconfirmar, application: row, directa: await estadoDirecta(env.DIRECTORIO_DB, row), history: await applicationHistory(env.DIRECTORIO_DB, mid) });
      }
      const m = url.pathname.match(/^\/api\/solicitudes\/([^/]+)(?:\/(imagen|paquete|estado|eliminacion))?$/);
      if (!m) return deny(404, "No encontrado");
      const [, id, action] = m;
      if (action === "imagen") {
        const img = await applicationImage(env, id);
        return img ? withSecurity(img) : deny(404, "Imagen no encontrada");
      }
      if (action === "estado" || action === "eliminacion") {
        if (!isPost) return deny(405, "Método no permitido");
        const { input, error } = await readJson(request, url);
        if (error) return error;
        if (action === "estado") {
          const out = await updateApplication(env.DIRECTORIO_DB, id, input, identity);
          return out.ok ? json({ application: out.row }) : deny(out.status, out.error);
        }
        const run = { programar: () => scheduleDeletion(env.DIRECTORIO_DB, id, input, identity), cancelar: () => cancelDeletion(env.DIRECTORIO_DB, id, input, identity), ejecutar: () => executeDeletion(env, id, input, identity) }[input.action];
        if (!run) return deny(400, "Acción no válida");
        const out = await run();
        return out.ok ? json({ ok: true, deletion: out.deletion || null }) : deny(out.status, out.error);
      }
      const row = await getApplication(env.DIRECTORIO_DB, id);
      if (!row) return deny(404, "Solicitud no encontrada");
      if (action === "paquete") return materialesPendientes(row) ? deny(409, MATERIALES_PENDIENTES) : json(publicationPackage(row));
      return json({ application: row, directa: await estadoDirecta(env.DIRECTORIO_DB, row), history: await applicationHistory(env.DIRECTORIO_DB, id), deletion: await deletionState(env.DIRECTORIO_DB, id) });
    }

    /* ---------- Invitaciones empresariales y membresías ---------- */
    if (url.pathname === "/api/invitaciones" || url.pathname.startsWith("/api/invitaciones/") || url.pathname.startsWith("/api/membresias/")) {
      if (identity.role !== "admin") return deny(403, "Solo administradores");
      if (!env.DIRECTORIO_DB) return deny(503, "Falta configurar DIRECTORIO_DB en wrangler.toml");
      const db = env.DIRECTORIO_DB;
      if (url.pathname === "/api/invitaciones" && !isPost) {
        const tz = env.REPORT_TIMEZONE || DEFAULT_TIMEZONE;
        const month = url.searchParams.get("month") || new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit" }).format(new Date()).slice(0, 7);
        const period = parseMonth(month, tz);
        if (!period) return deny(400, "Mes inválido (formato AAAA-MM)");
        return json(await overview(env, period));
      }
      const hist = url.pathname.match(/^\/api\/membresias\/([^/]+)$/);
      if (hist && !isPost) return json({ history: await membershipHistory(db, hist[1]) });
      if (!isPost) return deny(405, "Método no permitido");
      const { input, error } = await readJson(request, url);
      if (error) return error;
      let out;
      const inv = url.pathname.match(/^\/api\/invitaciones\/([^/]+)\/(revocar|renovar)$/);
      const mem = url.pathname.match(/^\/api\/membresias\/([^/]+)\/accion$/);
      if (url.pathname === "/api/invitaciones") out = await createInvitation(db, input, identity);
      else if (url.pathname === "/api/invitaciones/instalar") out = await prepareSchema(db, input, identity);
      else if (inv) out = inv[2] === "revocar" ? await revokeInvitation(db, inv[1], input, identity) : await renewInvitation(db, inv[1], input, identity);
      else if (mem) out = await membershipAction(db, mem[1], input, identity);
      else return deny(404, "No encontrado");
      if (!out.ok) return json({ error: out.error, errors: out.errors || undefined }, out.status);
      const { ok, status, ...rest } = out;
      return withNoStore(json(Object.assign({ ok: true }, rest)));
    }

    /* ---------- Suscripciones y Facturación (base y modo según PAGOS_DB y PAGOS_MODO) ---------- */
    if (url.pathname.startsWith("/api/facturacion/")) {
      if (identity.role !== "admin") return deny(403, "Solo administradores");
      const faltan = F.billingConfig(env);
      if (faltan.length) return json({ error: "Facturación no configurada en este panel", faltan }, 503);
      /* Antes de aplicar las migraciones 0006–0008: aviso claro, sin consultas que fallen */
      if (!(await schemaReady(env.PAGOS_DB))) return json({ error: "Facturación sin migrar en esta base", faltan: ["migraciones 0006, 0007 y 0008 en PAGOS_DB"] }, 503);
      const db = env.PAGOS_DB;
      if (isPost) {
        if (!canManageBilling(identity, env)) return deny(403, "Sin permiso de facturación (BILLING_ADMIN_EMAILS)");
        const ruta = F.rutaAccion(url.pathname);
        if (!ruta) return deny(404, "No encontrado");
        const necesitaStripe = ["cancelar", "reactivar", "devolver", "conciliar", "anular"].includes(ruta.tipo);
        const faltaStripe = F.billingConfig(env, { necesitaStripe });
        if (faltaStripe.length) return json({ error: "Falta configuración de Stripe", faltan: faltaStripe }, 503);
        const { input, error } = await readJson(request, url);
        if (error) return error;
        const out = await F.accion(env, identity, ruta, input, env.PAGOS_SITE_ORIGIN);
        if (!out.ok) return json({ error: out.error }, out.status);
        const { ok, status, ...rest } = out;
        return withNoStore(json(Object.assign({ ok: true, modo: env.PAGOS_MODO === "live" ? "real" : "prueba" }, rest)));
      }
      const f = F.parseFiltros(url.searchParams);
      const base = { modo: env.PAGOS_MODO === "live" ? "real" : "prueba", puedeGestionar: canManageBilling(identity, env) };
      if (url.pathname === "/api/facturacion/resumen") return json(Object.assign(base, await F.resumen(db, f)));
      if (url.pathname === "/api/facturacion/suscripciones") return json(Object.assign(base, { suscripciones: await F.suscripciones(db, f) }));
      if (url.pathname === "/api/facturacion/pendientes") return json(Object.assign(base, { pendientes: await F.pendientesDePago(db) }));
      if (url.pathname === "/api/facturacion/facturas") return json(Object.assign(base, { facturas: await F.facturas(db, f) }));
      if (url.pathname === "/api/facturacion/auditoria") return json(Object.assign(base, { auditoria: await F.auditoria(db, f) }));
      const det = url.pathname.match(/^\/api\/facturacion\/membresias\/([^/]+)$/);
      if (det) {
        const d = await F.detalle(db, det[1]);
        return d ? json(Object.assign(base, d)) : deny(404, "Membresía no encontrada");
      }
      if (url.pathname === "/api/facturacion/exportar") {
        const tipo = url.searchParams.get("tipo") || "";
        const csv = await F.exportarCSV(db, tipo, f);
        if (csv == null) return deny(400, "Tipo de informe no válido");
        const nombre = `facturacion-${tipo}-prueba-${new Date().toISOString().slice(0, 10)}.csv`;
        return withSecurity(new Response("\uFEFF" + csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${nombre}"` } }));
      }
      return deny(404, "No encontrado");
    }

    if (url.pathname.startsWith("/api/")) return deny(404, "No encontrado");

    /* Archivos del panel (public/). Pasan por aquí gracias a run_worker_first,
       así que ningún archivo se sirve sin identidad verificada. */
    return withSecurity(await env.ASSETS.fetch(request), toolsCsp(url.pathname));
  },

  /* Tareas programadas (Cron Triggers; hoy solo en el entorno de pruebas:
     [env.pruebas.triggers] en wrangler.toml). Sin PAGOS_DB o sin una clave
     válida para el modo configurado no hacen nada.
       F.CRON_FIDELIDAD (cada hora, «47 * * * *»): revisión del mes 13
         (pone o retira el cupón; latido para detectar un cron detenido).
       cualquier otro (diario, «17 9 * * *»): conciliación completa con Stripe. */
  async scheduled(event, env, ctx) {
    if (F.billingConfig(env, { necesitaStripe: true }).length) {
      console.log("Tarea programada omitida: facturación no configurada en este panel");
      return;
    }
    if (!(await schemaReady(env.PAGOS_DB))) {
      console.log("Tarea programada omitida: faltan las migraciones de facturación en PAGOS_DB");
      return;
    }
    if (event && event.cron === F.CRON_FIDELIDAD) {
      ctx.waitUntil(
        revisionFidelidad(env, env.PAGOS_DB, { puedeCobrar })
          .then((r) => console.log("Revisión del mes 13", JSON.stringify(r)))
          .catch((e) => console.error("Revisión del mes 13 con error", (e && (e.code || e.status)) || "error"))
      );
      return;
    }
    ctx.waitUntil(
      conciliar(env, env.PAGOS_DB)
        .then((r) => console.log("Conciliación diaria", JSON.stringify(r)))
        .catch((e) => console.error("Conciliación diaria con error", (e && (e.code || e.status)) || "error"))
    );
  },
};
