/*
  POST /pagos/enlace — Comprueba un enlace individual de pago (página /pago).
  Cuerpo JSON: { token }. Responde el nombre del negocio y las CONDICIONES que
  deben mostrarse antes del pago. No crea nada en Stripe.
  El token llega en el cuerpo (no en la URL): en el navegador va después de «#».
*/
import { pagosStatus, closedResponse, jsonResponse, ventaPermitida } from "../_lib/pagos-env.js";
import { enlacePorToken, condiciones, settings, schemaReady, conversionDeMembresia } from "../_lib/pagos.js";
import { MENSAJES, CON_PORTAL, AVISO_INTENTO, portalDe } from "../_lib/pagos-mensajes.js";


export async function onRequestPost({ request, env }) {
  const status = pagosStatus(env);
  if (!status.ventas) return closedResponse(status);
  if (!/^application\/json\b/i.test(request.headers.get("Content-Type") || "")) return jsonResponse({ ok: false, error: "Formato no admitido." }, 415);
  if (!(await schemaReady(env.PAGOS_DB))) return jsonResponse({ ok: false, error: "El pago en línea todavía no está disponible." }, 503);
  const body = await request.json().catch(() => ({}));
  const r = await enlacePorToken(env.PAGOS_DB, body && body.token);
  /* Modo piloto: solo los enlaces de las solicitudes autorizadas */
  if (!ventaPermitida(env, status, r.link)) return closedResponse(status);
  if (r.estado !== "valido") {
    const portal = CON_PORTAL.has(r.estado) ? portalDe(env) : null;
    return jsonResponse({ ok: false, estado: r.estado, error: MENSAJES[r.estado] || MENSAJES.invalido, ...(portal ? { portal } : {}) }, r.estado === "invalido" ? 404 : 409);
  }
  const cfg = await settings(env.PAGOS_DB);
  /* Fundador convertido: su miniweb ya está publicada (no se promete elaborarla) */
  const miniwebPublicada = !r.link.application_id && !!(await conversionDeMembresia(env.PAGOS_DB, r.link.membership_id));
  const aviso = (r.intentoAnterior && AVISO_INTENTO[r.intentoAnterior]) || null;
  return jsonResponse({ ok: true, negocio: r.link.business_name, vence: r.link.expires_at, condiciones: condiciones(cfg, { miniwebPublicada }), modoPrueba: status.modo !== "live", ...(aviso ? { aviso } : {}) });
}

export function onRequest() {
  return jsonResponse({ ok: false, error: "Método no permitido." }, 405, { Allow: "POST" });
}
