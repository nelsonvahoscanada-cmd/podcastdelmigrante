/*
  Configuración de los pagos (Cloudflare Pages → el proyecto → Settings →
  Variables and Secrets / Bindings). Ver docs/pagos-configuracion-pruebas.md
  y docs/pagos-lanzamiento.md.

    Binding:   PAGOS_DB            D1 del entorno (pruebas: «…-directorio-test»;
                                   producción: «podcastdelmigrante-directorio»)
    Secretos:  STRIPE_SECRET_KEY   clave RESTRINGIDA del MISMO modo que PAGOS_MODO
               STRIPE_WEBHOOK_SECRET  secreto de firma del endpoint de ese modo (whsec_…)
    Variables: STRIPE_PRICE_ID     price_… del producto en ese modo (no es secreto)
               PAGOS_MODO          "test" (vista previa) o "live" (producción)
               PAGOS_ABIERTOS      VENTAS (contrataciones nuevas):
                                     "1"       abiertas (cualquier enlace vigente)
                                     "piloto"  solo los enlaces de las solicitudes
                                               de PAGOS_PILOTO (primer cobro controlado)
                                     otro      cerradas (por defecto)
               PAGOS_PILOTO        lista de solicitudes SOL-… separadas por comas
               STRIPE_PORTAL_LOGIN_URL  enlace de acceso al portal del cliente (opcional, público)
               STRIPE_AUTOMATIC_TAX   NO definir hasta confirmar las obligaciones fiscales

  CERRAR LAS VENTAS NO DETIENE LAS SUSCRIPCIONES EXISTENTES: con la
  configuración completa, el webhook (renovaciones, pagos fallidos,
  devoluciones, disputas, cancelaciones) y la página de confirmación siguen
  funcionando aunque PAGOS_ABIERTOS no sea "1". Solo /pagos/enlace y
  /pagos/checkout (contratar) dependen del interruptor.

  Sin configuración completa → /pagos/* responde 503 («cerrado»).
  Los pagos usan su propio binding (PAGOS_DB), nunca DIRECTORIO_DB.
*/
import { keyMode, motivoModo } from "./stripe.js";
import { jsonResponse } from "./registro-env.js";

export const REQUIRED = ["PAGOS_DB", "STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET", "STRIPE_PRICE_ID"];
const PRICE_RE = /^price_[A-Za-z0-9]{8,}$/;

/* Nombres (nunca valores) de lo que falta o no es válido. */
export function missingConfig(env) {
  const missing = REQUIRED.filter((k) => !env || !env[k]);
  const modoValido = !!env && (env.PAGOS_MODO === "test" || env.PAGOS_MODO === "live");
  if (env && env.STRIPE_SECRET_KEY) {
    const motivo = motivoModo(env, env.STRIPE_SECRET_KEY);
    if (motivo === "clave_invalida") missing.push("STRIPE_SECRET_KEY (formato no válido)");
    else if (motivo === "modo_real_desactivado") missing.push("STRIPE_SECRET_KEY (es una clave REAL: los cobros reales están desactivados)");
    else if (motivo === "modo_cruzado" && modoValido) missing.push(`STRIPE_SECRET_KEY (clave de ${keyMode(env.STRIPE_SECRET_KEY) === "live" ? "modo REAL" : "PRUEBA"} con PAGOS_MODO="${env.PAGOS_MODO}")`);
  }
  if (env && env.STRIPE_PRICE_ID && !PRICE_RE.test(String(env.STRIPE_PRICE_ID))) missing.push("STRIPE_PRICE_ID (formato no válido)");
  if (env && env.STRIPE_WEBHOOK_SECRET && !/^whsec_/.test(String(env.STRIPE_WEBHOOK_SECRET).trim())) missing.push("STRIPE_WEBHOOK_SECRET (formato no válido)");
  if (!modoValido) missing.push('PAGOS_MODO ("test" o "live")');
  return missing;
}

const SOL_RE = /^SOL-\d{8}-[A-Z0-9]{6}$/;

/* Solicitudes autorizadas en modo piloto (formato válido; el resto se ignora). */
export function solicitudesPiloto(env) {
  return String((env && env.PAGOS_PILOTO) || "").split(",").map((x) => x.trim()).filter((x) => SOL_RE.test(x));
}

/*   ready      configuración completa: procesar eventos y confirmar pagos
     open       ventas abiertas para cualquier enlace vigente
     piloto     ventas solo para las solicitudes de PAGOS_PILOTO
     ventas     open || piloto (hay que comprobar el enlace con ventaPermitida) */
export function pagosStatus(env) {
  const missing = missingConfig(env);
  const ready = missing.length === 0;
  const switchOpen = !!env && env.PAGOS_ABIERTOS === "1";
  const piloto = ready && !switchOpen && !!env && env.PAGOS_ABIERTOS === "piloto" && solicitudesPiloto(env).length > 0;
  return { ready, open: switchOpen && ready, piloto, ventas: (switchOpen && ready) || piloto, missing, switchOpen, modo: env && env.PAGOS_MODO === "live" ? "live" : "test" };
}

/* ¿Este enlace puede contratar ahora? (ventas abiertas, o piloto y su solicitud está en la lista) */
export function ventaPermitida(env, status, link) {
  if (status.open) return true;
  return !!(status.piloto && link && solicitudesPiloto(env).includes(link.application_id));
}

export function closedResponse(status) {
  const parts = [];
  if (!status.switchOpen && !status.piloto) parts.push('interruptor PAGOS_ABIERTOS distinto de "1"');
  if (status.piloto) parts.push("modo piloto: enlace fuera de PAGOS_PILOTO");
  if (status.missing.length) parts.push("falta: " + status.missing.join(", "));
  console.log("Pagos cerrados — " + parts.join(" · "));
  return jsonResponse({ ok: false, error: "El pago en línea todavía no está disponible. Escríbenos y te ayudamos." }, 503);
}

export { jsonResponse };
