/*
  Mensajes al cliente de las páginas /pago (enlace y checkout). Cada estado de
  la suscripción tiene su propio texto y, cuando corresponde, un camino de
  recuperación: el portal seguro de Stripe (nunca un segundo cobro).
*/
export const MENSAJES = {
  invalido: "Este enlace de pago no es válido. Revisa que lo copiaste completo o escríbenos.",
  vencido: "Este enlace de pago venció. Escríbenos y te enviamos uno nuevo.",
  usado: "Este enlace de pago ya se usó. Si ya pagaste, puedes consultar tu recibo y tu factura en el portal seguro de Stripe.",
  revocado: "Este enlace de pago ya no está activo. Escríbenos si necesitas ayuda.",
  no_permitido: "Este enlace no requiere ningún pago. Escríbenos si tienes dudas.",
  condiciones: "Las condiciones cambiaron: recarga la página y vuelve a revisarlas.",
  suscripcion_activa: "Tu suscripción ya está activa: no necesitas pagar otra vez. Puedes gestionarla en el portal seguro de Stripe.",
  suscripcion_en_prueba: "Tu suscripción está en período de prueba: no necesitas pagar ahora. Puedes gestionarla en el portal seguro de Stripe.",
  suscripcion_pago_pendiente: "Tu suscripción tiene un pago pendiente. Actualiza tu tarjeta en el portal seguro de Stripe para ponerte al día; no necesitas contratar de nuevo.",
  suscripcion_impagada: "Tu suscripción tiene pagos sin cobrar. Actualiza tu tarjeta en el portal seguro de Stripe o escríbenos para regularizarla; no necesitas contratar de nuevo.",
  suscripcion_pausada: "Tu suscripción está en pausa. Escríbenos para reactivarla; no necesitas contratar de nuevo.",
  pago_en_proceso: "Tu pago ya se completó y lo estamos confirmando. No vuelvas a pagar: en unos minutos verás la confirmación.",
  en_curso: "Estamos preparando tu página de pago. Vuelve a intentarlo en unos segundos.",
};

/* Estados en los que se ofrece el portal de Stripe como recuperación */
export const CON_PORTAL = new Set(["usado", "suscripcion_activa", "suscripcion_en_prueba", "suscripcion_pago_pendiente", "suscripcion_impagada", "suscripcion_pausada"]);

/* Aviso informativo cuando hubo un intento anterior sin pagar (se puede reintentar) */
export const AVISO_INTENTO = {
  incomplete: "Tu intento de pago anterior no se completó. Puedes intentarlo de nuevo con otra tarjeta.",
  incomplete_expired: "Tu intento de contratación anterior venció sin completarse. Puedes contratar de nuevo con este enlace.",
};

export function portalDe(env) {
  const u = String((env && env.STRIPE_PORTAL_LOGIN_URL) || "");
  return /^https:\/\/billing\.stripe\.com\//.test(u) ? u : null;
}
