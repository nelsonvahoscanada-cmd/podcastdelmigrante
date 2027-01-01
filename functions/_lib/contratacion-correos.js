/*
  functions/_lib/contratacion-correos.js — Correos de la contratación directa (CD-02)
  ======================================================================
  Se envían SOLO a la dirección escrita en el formulario (nunca se muestra
  nada de una cuenta en la pantalla). Así nadie puede recuperar el enlace de
  pago de otra persona ni entrar en su portal de Stripe escribiendo su correo.

    copia          (CD-03) copia del enlace de pago que se acaba de mostrar en
                   pantalla: el MISMO token, sin membresía ni enlace nuevos
    recuperacion   contratación abandonada: el MISMO enlace de pago vigente
                   (regenerado: el anterior queda revocado; nunca hay dos válidos)
    portal         ya tiene una suscripción: enlace de acceso al portal de Stripe,
                   que exige el código que Stripe envía a ese correo
    asesor         un asesor continuará (venta asistida): perfiles protegidos,
                   cortesías o una solicitud abierta por el formulario actual

  Usa sendEmail de correos.js (sin modificarlo). Textos sujetos a la revisión
  de Dirección; la versión inglesa, a la revisión jurídica (D-8).
*/
import { sendEmail } from "./correos.js";

/* C-1: una sola forma de escribir el vencimiento, la misma para el cliente y
   para el equipo: fecha y hora de Alberta (p. ej. «8 de enero de 2027, 20:30
   (hora de Alberta)»). */
export function fechaVencimiento(iso, lang) {
  const en = lang === "en";
  try {
    const t = new Intl.DateTimeFormat(en ? "en-CA" : "es-CA", { dateStyle: "long", timeStyle: "short", timeZone: "America/Edmonton" }).format(new Date(iso));
    return `${t} (${en ? "Alberta time" : "hora de Alberta"})`;
  } catch {
    return String(iso || "").slice(0, 16).replace("T", " ") + " UTC";
  }
}

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const TEXTOS = {
  es: {
    firma: "El Podcast del Migrante · Directorio Empresarial",
    noFuiYo: "Si no fuiste tú, ignora este correo: no se realizó ningún cobro.",
    copia: {
      asunto: "Tu enlace de pago de Miniweb Premium",
      titulo: "Tu enlace de pago",
      parrafos: (d) => [
        `Recibimos tu contratación de Miniweb Premium para «${d.negocio}». Te enviamos una copia de tu enlace personal de pago por si cierras la página antes de pagar.`,
        "Con este enlace revisas las condiciones completas y pagas con tarjeta a través de Stripe. Es el único enlace válido: si pides uno nuevo, este deja de funcionar.",
        `El enlace vence el ${d.vence}. Todavía no se ha realizado ningún cobro.`,
      ],
      boton: "Continuar al pago seguro",
    },
    recuperacion: {
      asunto: "Continúa tu contratación de Miniweb Premium",
      titulo: "Continúa tu contratación",
      parrafos: (d) => [
        `Recibimos una solicitud para continuar la contratación de Miniweb Premium de «${d.negocio}».`,
        "Usa este enlace personal para revisar las condiciones completas y pagar con tarjeta a través de Stripe. Es el único enlace válido: cualquier enlace anterior ya no funciona.",
        `El enlace vence el ${d.vence}. Todavía no se ha realizado ningún cobro.`,
      ],
      boton: "Continuar al pago seguro",
    },
    portal: {
      asunto: "Tu suscripción de Miniweb Premium ya está activa",
      titulo: "Ya tienes una suscripción",
      parrafos: () => [
        "Recibimos una solicitud de contratación con este correo, pero ya tienes una suscripción de Miniweb Premium. No es necesario contratar otra vez y no se realizó ningún cobro.",
        "Para ver tus facturas, actualizar tu tarjeta o cancelar, entra al portal seguro de Stripe. Stripe te enviará un código a este correo para comprobar que eres tú.",
      ],
      boton: "Entrar al portal seguro",
      sinPortal: "Para gestionar tu suscripción, responde a este correo y te ayudamos.",
    },
    asesor: {
      asunto: "Recibimos tu interés en Miniweb Premium",
      titulo: "Te escribiremos pronto",
      parrafos: () => [
        "Recibimos una solicitud de contratación con este correo. Un asesor de El Podcast del Migrante revisará tu caso y te escribirá para explicarte los siguientes pasos.",
        "No se realizó ningún cobro.",
      ],
    },
  },
  en: {
    firma: "El Podcast del Migrante · Business Directory",
    noFuiYo: "If this was not you, ignore this email: no charge was made.",
    copia: {
      asunto: "Your Miniweb Premium payment link",
      titulo: "Your payment link",
      parrafos: (d) => [
        `We received your Miniweb Premium subscription for “${d.negocio}”. Here is a copy of your personal payment link in case you close the page before paying.`,
        "With this link you review the full terms and pay by card through Stripe. It is the only valid link: if you request a new one, this one stops working.",
        `The link expires on ${d.vence}. No charge has been made yet.`,
      ],
      boton: "Continue to secure payment",
    },
    recuperacion: {
      asunto: "Continue your Miniweb Premium subscription",
      titulo: "Continue your subscription",
      parrafos: (d) => [
        `We received a request to continue the Miniweb Premium subscription for “${d.negocio}”.`,
        "Use this personal link to review the full terms and pay by card through Stripe. It is the only valid link: any previous link no longer works.",
        `The link expires on ${d.vence}. No charge has been made yet.`,
      ],
      boton: "Continue to secure payment",
    },
    portal: {
      asunto: "Your Miniweb Premium subscription is already active",
      titulo: "You already have a subscription",
      parrafos: () => [
        "We received a subscription request with this email, but you already have a Miniweb Premium subscription. You do not need to subscribe again and no charge was made.",
        "To see your invoices, update your card or cancel, sign in to the secure Stripe portal. Stripe will send a code to this email to confirm it is you.",
      ],
      boton: "Sign in to the secure portal",
      sinPortal: "To manage your subscription, reply to this email and we will help you.",
    },
    asesor: {
      asunto: "We received your interest in Miniweb Premium",
      titulo: "We will write to you soon",
      parrafos: () => [
        "We received a subscription request with this email. An El Podcast del Migrante advisor will review your case and write to you to explain the next steps.",
        "No charge was made.",
      ],
    },
  },
};

function mensaje(lang, tipo, datos = {}) {
  const T = TEXTOS[lang === "en" ? "en" : "es"];
  const t = T[tipo];
  const parrafos = t.parrafos(datos);
  const boton = datos.url && t.boton ? { texto: t.boton, url: datos.url } : null;
  if (tipo === "portal" && !boton) parrafos.push(t.sinPortal);
  parrafos.push(T.noFuiYo);
  const html = `<!doctype html><html lang="${lang === "en" ? "en" : "es"}"><body style="margin:0;background:#f4f4f0;font-family:Arial,sans-serif;color:#111">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" style="max-width:560px;background:#fff;border-radius:8px" cellpadding="0" cellspacing="0">
<tr><td style="padding:24px 28px 8px"><h1 style="margin:0 0 14px;font-family:Georgia,serif;font-size:24px">${esc(t.titulo)}</h1>
${parrafos.map((p) => `<p style="margin:0 0 12px;font-size:15px;line-height:1.6">${esc(p)}</p>`).join("\n")}
${boton ? `<p style="margin:18px 0 22px"><a href="${esc(boton.url)}" style="background:#8fc31f;color:#111;font-weight:700;text-decoration:none;padding:12px 18px;border-radius:6px;display:inline-block">${esc(boton.texto)}</a></p>` : ""}
<p style="margin:0 0 20px;font-size:13px;color:#555">${esc(T.firma)}</p></td></tr></table></td></tr></table></body></html>`;
  const text = [t.titulo, "", ...parrafos.flatMap((p) => [p, ""]), ...(boton ? [boton.url, ""] : []), T.firma].join("\n");
  return { subject: t.asunto, html, text };
}

export const correoContratacion = mensaje;

/* Envía el correo; un fallo no interrumpe la respuesta (queda en los registros sin datos personales). */
export async function enviarCorreoContratacion(env, { lang, tipo, para, datos, clave }) {
  try {
    const m = mensaje(lang, tipo, datos);
    await sendEmail(env, { from: env.MAIL_FROM, to: [para], reply_to: env.MAIL_REPLY_TO || env.MAIL_INTERNAL_TO, ...m }, clave);
    return true;
  } catch (e) {
    console.error("Contratación directa: correo no enviado", tipo, String((e && e.message) || e).slice(0, 120));
    return false;
  }
}

/* Aviso interno al equipo (sin datos sensibles más allá de los del formulario). */
export async function avisoInterno(env, { motivo, solicitud, negocio, contacto, clave }) {
  if (!env.MAIL_INTERNAL_TO) return false;
  try {
    const text = `Contratación directa: revisión manual necesaria.\nMotivo: ${motivo}\nNegocio: ${negocio}\n${contacto ? `Contacto: ${contacto}\n` : ""}${solicitud ? `Solicitud: ${solicitud}\n` : ""}Revisar en el panel. No se generó ningún enlace de pago nuevo.`;
    await sendEmail(env, { from: env.MAIL_FROM, to: [env.MAIL_INTERNAL_TO], subject: `Contratación directa: revisión manual (${motivo})`, text, html: `<pre style="font:14px/1.5 monospace">${esc(text)}</pre>` }, clave);
    return true;
  } catch (e) {
    console.error("Contratación directa: aviso interno no enviado", String((e && e.message) || e).slice(0, 120));
    return false;
  }
}

/* Aviso interno (CD-03): contratación directa INICIADA. NO es un pago: el pago
   confirmado solo lo acredita el sistema de pagos (webhook firmado de Stripe),
   y se ve en el panel (Facturación: «Pagado»; Solicitudes: «Pago confirmado»). */
export function textoIniciada({ solicitud, app, lang, vence, panel }) {
  const cat = app.category === "otra" ? `Otra: ${app.category_other || ""}` : app.category;
  const lineas = [
    "CONTRATACIÓN DIRECTA INICIADA — PAGO PENDIENTE",
    "Esto NO es un pago confirmado. No prepares la miniweb todavía.",
    "",
    `Solicitud: ${solicitud}`,
    `Nombre: ${app.name}`,
    `Contratante: ${app.contratante_tipo || "—"} · Idioma: ${lang}`,
    `Responsable: ${app.representative}`,
    `Correo: ${app.email}`,
    `Ciudad: ${app.city}, ${app.province} · Categoría: ${cat}`,
    `Enlace de pago individual generado automáticamente. Vence el ${fechaVencimiento(vence, "es")}, la misma fecha que recibió el cliente en su copia.`,
    "",
    "El pago se confirma solo en el panel: Facturación → «Pagado» (y Solicitudes → «Pago confirmado»).",
    "Después del pago: pide los materiales al cliente y regístralos en el panel (Solicitudes → Materiales).",
    panel ? `Panel: ${panel}/solicitudes` : "",
  ].filter((x, i, a) => x !== "" || a[i - 1] !== "");
  return { subject: `Contratación directa INICIADA · pago PENDIENTE · ${solicitud}`, text: lineas.join("\n") };
}

export async function avisoIniciada(env, { solicitud, app, lang, vence, clave }) {
  if (!env.MAIL_INTERNAL_TO) return false;
  try {
    const { subject, text } = textoIniciada({ solicitud, app, lang, vence, panel: env.PANEL_URL || "" });
    await sendEmail(env, { from: env.MAIL_FROM, to: [env.MAIL_INTERNAL_TO], subject, text, html: `<pre style="font:14px/1.5 monospace;white-space:pre-wrap">${esc(text)}</pre>` }, clave);
    return true;
  } catch (e) {
    console.error("Contratación directa: aviso de iniciada no enviado", String((e && e.message) || e).slice(0, 120));
    return false;
  }
}
