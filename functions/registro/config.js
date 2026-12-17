/*
  GET /registro/config — ¿el registro está abierto? + clave PÚBLICA de Turnstile.
  El formulario la consulta al abrir: si está cerrado (interruptor
  REGISTRO_ABIERTO distinto de "1") o falta configuración, avisa antes de que
  la persona llene nada. No revela qué falta: los NOMBRES quedan en los
  registros de Functions, nunca los valores.
*/
import { registrationStatus, closedReason, jsonResponse, planGratuitoAbierto } from "../_lib/registro-env.js";

export async function onRequestGet({ env }) {
  const status = registrationStatus(env);
  if (!status.open) console.warn(closedReason(status));
  if (!status.open) return jsonResponse({ ready: false, turnstileSiteKey: "" });
  /* planes: los que admiten nuevas inscripciones (el Gratuito, cerrado desde
     el 14-12-2026 salvo REGISTRO_GRATUITO_ABIERTO="1"). Solo con el registro abierto. */
  const planes = planGratuitoAbierto(env) ? ["gratuito", "premium"] : ["premium"];
  return jsonResponse({ ready: true, turnstileSiteKey: env.TURNSTILE_SITE_KEY, planes });
}
