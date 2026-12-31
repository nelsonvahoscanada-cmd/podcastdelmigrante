/*
  GET /contratar/config?lang=es|en — ¿Está abierta la contratación directa?
  El formulario solo se muestra si responde { abierta: true }; si no, la
  página indica el procedimiento actual. No revela el motivo del cierre.
*/
import { configuracion } from "../_lib/contratacion-alta.js";

export function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const body = configuracion(env, url, url.searchParams.get("lang"));
  return new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
}

export function onRequest() {
  return new Response(JSON.stringify({ ok: false }), { status: 405, headers: { Allow: "GET", "Content-Type": "application/json; charset=utf-8" } });
}
