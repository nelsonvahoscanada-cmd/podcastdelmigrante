/*
  POST /contratar/enviar — Contratación directa de Miniweb Premium (CD-02)
  Lógica y protecciones: functions/_lib/contratacion-alta.js.
  Cerrado por defecto (functions/_lib/contratacion-env.js). No cobra, no
  aprueba y no publica: crea la solicitud y el enlace de pago individual.
*/
import { procesarContratacion } from "../_lib/contratacion-alta.js";

export function onRequestPost(context) {
  return procesarContratacion({ request: context.request, env: context.env, waitUntil: context.waitUntil ? (p) => context.waitUntil(p) : null });
}

export function onRequest() {
  return new Response(JSON.stringify({ ok: false }), { status: 405, headers: { Allow: "POST", "Content-Type": "application/json; charset=utf-8" } });
}
