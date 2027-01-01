/*
  functions/_lib/contratacion-landing.js — Landing con contratación directa (CD-01)
  ======================================================================
  /miniweb, /en/miniweb y /planes-directorio se publican con los textos de
  HOY (solicitud → revisión → enlace de pago). Los elementos que cambian
  cuando la contratación directa está activa llevan data-cd="…":

    cta          botón principal: href y texto
    cta-barra    botón de la barra fija del celular: href y texto
    como-titulo  título de «Cómo funciona»
    pasos        los cuatro pasos
    aviso        aviso bajo el precio
    faq-pago     respuesta de «¿Cuándo pago?»
    aviso-es     (inglés) aviso «solo en español»
    aviso-planes / faq-planes   textos de /planes-directorio

  Con el interruptor apagado (functions/_lib/contratacion-env.js) la función
  no lee ni toca la página: devuelve la respuesta estática tal cual.
  Textos sujetos a la aprobación de Dirección (P-5). No usan la expresión
  «precio final» (P-1) y no cambian ninguna condición comercial.
========================================================================= */

import { landingDirecta, vistaPrevia } from "./contratacion-env.js";

export const RUTAS = new Map([
  ["/miniweb", "es"],
  ["/en/miniweb", "en"],
  ["/planes-directorio", "es"],
]);

export const DESTINO = { es: "/contratar", en: "/en/contratar" };

export const TEXTOS = {
  es: {
    cta: "Contratar ahora",
    ctaBarra: "Contratar ahora",
    comoTitulo: "De la contratación a tu miniweb publicada",
    pasos: [
      ["Contrata en línea", "Como empresa, profesional, independiente o persona natural: completa seis datos, revisa las condiciones y paga con tarjeta a través de Stripe. Tu suscripción empieza el día en que se confirma tu primer pago."],
      ["Envíanos tus materiales", "Te enviamos un enlace privado para compartir tu logotipo o tu fotografía, tus imágenes y tus servicios."],
      ["Preparamos tu miniweb", "Te enviamos una vista previa en un plazo máximo de 10 días hábiles, contados a partir de la confirmación del primer pago y de la recepción completa de todos los materiales necesarios."],
      ["Apruebas y publicamos", "Nada se publica sin tu aprobación."],
    ],
    aviso: "Contratas en línea y pagas con tarjeta a través de Stripe. Antes de pagar ves las condiciones completas. Si tu solicitud no puede aprobarse para el Directorio o no podemos prestarte el servicio, te devolvemos el 100 % del primer pago y cancelamos la suscripción. Emitimos la devolución dentro de los 30 días siguientes a la confirmación del primer pago.",
    faqPago: "Al contratar en línea: pagas el primer mes con tarjeta a través de Stripe y la suscripción se renueva automáticamente cada mes, conforme a las condiciones de renovación, hasta que la canceles. Antes de pagar ves las condiciones completas.",
    avisoPlanes: "Contratas en línea y pagas con tarjeta a través de Stripe. Tu suscripción empieza el día en que se confirma tu primer pago y recibes la vista previa en un plazo máximo de 10 días hábiles, contados a partir de la confirmación del primer pago y de la recepción completa de todos los materiales necesarios. Sin permanencia mínima.",
    faqPlanes: "Contratas en línea y pagas con tarjeta a través de Stripe; antes de pagar ves las condiciones completas.",
    vista: "Vista previa de revisión (CD-03): así se verá esta página con la contratación directa activada. No es visible al público. Los botones «Contratar ahora» abren el formulario en modo de revisión: no se guarda nada ni se cobra.",
  },
  en: {
    cta: "Subscribe now",
    ctaBarra: "Subscribe now",
    comoTitulo: "From subscribing to your published mini website",
    pasos: [
      ["Subscribe online", "As a business, professional, independent worker or individual: fill in six details, review the terms and pay by card through Stripe. Your subscription starts on the day your first payment is confirmed."],
      ["Send us your materials", "We send you a private link to share your logo or photo, your images and your services."],
      ["We build your mini website", "We send you a preview within a maximum of 10 business days, counted from the confirmation of the first payment and the complete receipt of all the necessary materials."],
      ["You approve, we publish", "Nothing is published without your approval."],
    ],
    aviso: "You subscribe online and pay by card through Stripe. You see the full terms before you pay. If your request cannot be approved for the Directory or we cannot provide the service, we refund 100% of the first payment and cancel the subscription. We issue the refund within 30 days of the confirmation of the first payment.",
    faqPago: "When you subscribe online: you pay the first month by card through Stripe, and the subscription renews automatically every month, in accordance with the renewal terms, until you cancel it. You see the full terms before you pay.",
    avisoEs: "The plans page is currently available in Spanish only.",
    vista: "Review preview (CD-03): this is how this page will look with direct subscription turned on. It is not visible to the public. The “Subscribe now” buttons open the form in review mode: nothing is saved or charged.",
  },
};

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/* Sustituye el contenido de cada elemento <tag … data-cd="clave" …>…</tag>.
   Los elementos marcados no contienen otro elemento del mismo tipo. */
function contenido(html, clave, fn) {
  const re = new RegExp(`<([a-z0-9]+)((?:\\s[^>]*)?\\sdata-cd="${clave}"[^>]*)>([\\s\\S]*?)</\\1>`, "g");
  return html.replace(re, (_, tag, attrs, inner) => {
    const r = fn(attrs, inner);
    return `<${tag}${r.attrs}>${r.inner}</${tag}>`;
  });
}

const textoTrasIcono = (inner, nuevo) => {
  const i = inner.lastIndexOf("</svg>");
  return i >= 0 ? inner.slice(0, i + 6) + esc(nuevo) : esc(nuevo);
};

const conHref = (attrs, href, lang) => {
  let a = attrs.replace(/\shref="[^"]*"/, ` href="${esc(href)}"`);
  if (lang === "en") a = a.replace(/\shreflang="es"/, "");
  return a;
};

export function transformar(html, lang, { previa = false } = {}) {
  const T = TEXTOS[lang];
  const destino = previa ? `${DESTINO[lang]}?vista=contratacion-directa` : DESTINO[lang];
  let h = html;
  h = contenido(h, "cta", (attrs, inner) => ({ attrs: conHref(attrs, destino, lang), inner: textoTrasIcono(inner, T.cta) }));
  h = contenido(h, "cta-barra", (attrs) => ({ attrs: conHref(attrs, destino, lang), inner: esc(T.ctaBarra) }));
  h = contenido(h, "como-titulo", (attrs) => ({ attrs, inner: esc(T.comoTitulo) }));
  h = contenido(h, "pasos", (attrs) => ({
    attrs,
    inner: T.pasos.map(([t, p], i) => `<li><b aria-hidden="true">0${i + 1}</b><h3>${esc(t)}</h3><p>${esc(p)}</p></li>`).join(""),
  }));
  h = contenido(h, "aviso", (attrs) => ({ attrs, inner: esc(T.aviso) }));
  h = contenido(h, "faq-pago", (attrs, inner) => ({ attrs, inner: inner.replace(/<p>[\s\S]*?<\/p>/, `<p>${esc(T.faqPago)}</p>`) }));
  if (T.avisoEs) h = contenido(h, "aviso-es", (attrs) => ({ attrs, inner: esc(T.avisoEs) }));
  if (T.avisoPlanes) h = contenido(h, "aviso-planes", (attrs) => ({ attrs, inner: esc(T.avisoPlanes) }));
  if (T.faqPlanes) h = contenido(h, "faq-planes", (attrs) => ({ attrs, inner: esc(T.faqPlanes) }));
  if (previa) {
    h = h.replace(/<head>/, '<head>\n<meta name="robots" content="noindex, nofollow">');
    h = h.replace(/(<body[^>]*>)/, `$1\n<div id="cd01-vista-previa" role="note" style="position:relative;z-index:50;background:#fff4c2;color:#3d2e00;border-bottom:2px solid #c99a00;padding:10px 16px;font:600 14px/1.4 system-ui,sans-serif">${esc(T.vista)}</div>`);
  }
  return h;
}

/* Pages Function: responde la página tal cual salvo que la contratación
   directa esté activa para ese idioma o se pida la vista previa de revisión
   en un despliegue de prueba. Ante cualquier error, la página original. */
export async function landingContratacion(context, url) {
  const lang = RUTAS.get(url.pathname);
  const previa = vistaPrevia(url);
  if (!lang || context.request.method !== "GET" || !(previa || landingDirecta(context.env, lang))) return context.next();
  const res = await context.next();
  try {
    const tipo = res.headers.get("Content-Type") || "";
    if (res.status !== 200 || !tipo.includes("text/html")) return res;
    const html = await res.clone().text();
    const headers = new Headers(res.headers);
    headers.delete("Content-Length");
    headers.delete("ETag");
    if (previa) {
      headers.set("Cache-Control", "no-store");
      headers.set("X-Robots-Tag", "noindex, nofollow");
    }
    return new Response(transformar(html, lang, { previa }), { status: 200, headers });
  } catch {
    return res;
  }
}
