/*
  POST /pagos/checkout — Crea (o reutiliza) la sesión de Stripe Checkout del
  enlace. Cuerpo JSON: { token, aceptaCondiciones: true, condiciones: "<versión>" }.
  Responde { ok, url } para redirigir a la página de pago alojada por Stripe.
  Nunca recibe datos de tarjeta. Mismo origen obligatorio.
*/
import { pagosStatus, closedResponse, jsonResponse, ventaPermitida } from "../_lib/pagos-env.js";
import { crearCheckout, enlacePorToken, schemaReady, limpiarError } from "../_lib/pagos.js";
import { MENSAJES, CON_PORTAL, portalDe } from "../_lib/pagos-mensajes.js";

const SITE_ORIGIN = "https://podcastdelmigrante.com";

function originOf(request, env) {
  const url = new URL(request.url);
  /* En vistas previas (pages.dev) el regreso de Stripe vuelve a la misma vista previa */
  return env.PAGOS_SITE_ORIGIN || (url.hostname.endsWith(".pages.dev") || url.hostname === "127.0.0.1" || url.hostname === "localhost" ? url.origin : SITE_ORIGIN);
}

export async function onRequestPost({ request, env, waitUntil }) {
  const status = pagosStatus(env);
  if (!status.ventas) return closedResponse(status);
  const origin = request.headers.get("Origin");
  if (origin && origin !== new URL(request.url).origin) return jsonResponse({ ok: false, error: "Origen no permitido." }, 403);
  if (!/^application\/json\b/i.test(request.headers.get("Content-Type") || "")) return jsonResponse({ ok: false, error: "Formato no admitido." }, 415);
  if (!(await schemaReady(env.PAGOS_DB))) return jsonResponse({ ok: false, error: "El pago en línea todavía no está disponible." }, 503);
  const body = await request.json().catch(() => ({}));
  if (!body || body.aceptaCondiciones !== true) return jsonResponse({ ok: false, error: "Debes aceptar las condiciones antes de pagar." }, 400);
  /* Modo piloto: solo los enlaces de las solicitudes autorizadas */
  if (!status.open && !ventaPermitida(env, status, (await enlacePorToken(env.PAGOS_DB, body.token)).link)) return closedResponse(status);
  try {
    /* El trabajo continúa aunque el navegador se desconecte (recarga, cierre,
       doble pulsación): la sesión creada en Stripe siempre queda guardada en
       el enlace o cerrada. Sin esto, una cancelación entre Stripe y D1 dejaba
       una sesión abierta que el enlace no conocía (incidente DEMTS3, 21:33). */
    const tarea = crearCheckout(env, env.PAGOS_DB, { token: body.token, termsVersion: body.condiciones, siteOrigin: originOf(request, env) });
    if (typeof waitUntil === "function") waitUntil(tarea.catch(() => {}));
    const r = await tarea;
    return jsonResponse({ ok: true, url: r.url });
  } catch (e) {
    if (e && e.status && MENSAJES[e.code]) {
      const portal = CON_PORTAL.has(e.code) ? portalDe(env) : null;
      return jsonResponse({ ok: false, estado: e.code, error: MENSAJES[e.code], ...(portal ? { portal } : {}) }, e.status);
    }
    /* Error de Stripe ya registrado en la auditoría (con su Request-Id): el
       cliente solo recibe un mensaje genérico y una referencia para citarla.
       Permisos o configuración (401/403) → 503; el resto → 502. */
    const referencia = (e && e.referencia) || null;
    if (e && (e.status === 401 || e.status === 403)) {
      return jsonResponse({ ok: false, error: "El pago en línea no está disponible en este momento. Ya registramos el problema; inténtalo más tarde o escríbenos.", ...(referencia ? { referencia } : {}) }, 503);
    }
    if (!referencia) console.error("Checkout no creado", limpiarError(e));
    return jsonResponse({ ok: false, error: "No pudimos abrir la página de pago. Intenta de nuevo en unos minutos.", ...(referencia ? { referencia } : {}) }, 502);
  }
}

export function onRequest() {
  return jsonResponse({ ok: false, error: "Método no permitido." }, 405, { Allow: "POST" });
}
