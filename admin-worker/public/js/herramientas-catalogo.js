/* =========================================================================
  herramientas-catalogo.js — Catálogo del Centro de Herramientas Comerciales
  (OT-005, Fase A). Herramienta PRIVADA del panel: admin.podcastdelmigrante.com/herramientas

  Único archivo que hay que editar para añadir, activar o retirar una
  herramienta. Es un módulo JavaScript y no un JSON porque la página prohíbe
  cualquier conexión de red (CSP connect-src 'none'): el catálogo llega con la
  propia página, sin fetch.

  Estados:
    "ok"   Disponible     publicada y lista para usar con clientes
    "dev"  En desarrollo  construida o en revisión; aún no publicada
    "plan" Planificada    prevista; requiere autorización de Dirección

  Sin datos de clientes, sin precios propios, sin almacenamiento, sin red.
========================================================================= */

export const SITE = "https://podcastdelmigrante.com";

/* ---------- Enlaces de origen (UTM), convención aprobada por Dirección ----------
   utm_source   = centro_comercial          (origen: este Centro)
   utm_medium   = enlace | qr | compartir   (cómo llegó el enlace al cliente)
   utm_campaign = premium_sales_center      (la misma campaña que Miniweb Live Demo)
   utm_content  = v1                        (versión del material)

   Los UTM solo describen el ORIGEN del tráfico para las estadísticas. No
   identifican a ningún representante y no sirven para asignar clientes ni
   comisiones. La atribución futura de representantes usará un mecanismo
   propio verificado en el servidor (orden de trabajo aparte), nunca estos
   parámetros, que cualquiera puede escribir a mano. */
export const UTM = Object.freeze({ source: "centro_comercial", campaign: "premium_sales_center", content: "v1" });
export const UTM_MEDIA = Object.freeze(["enlace", "qr", "compartir"]);

export const LANDINGS = Object.freeze([
  Object.freeze({ lang: "es", code: "ES", title: "Landing en español", path: "/miniweb" }),
  Object.freeze({ lang: "en", code: "EN", title: "Landing in English", path: "/en/miniweb" }),
]);

export function landingLink(lang, medium) {
  const l = LANDINGS.find((x) => x.lang === lang);
  if (!l) throw new Error("idioma");
  if (!UTM_MEDIA.includes(medium)) throw new Error("medio");
  const q = new URLSearchParams({ utm_source: UTM.source, utm_medium: medium, utm_campaign: UTM.campaign, utm_content: UTM.content });
  return `${SITE}${l.path}?${q}`;
}

export const shortLink = (lang) => SITE.replace(/^https:\/\//, "") + LANDINGS.find((x) => x.lang === lang).path;

/* ---------- Herramientas ----------
   action.kind: "link" (abre una ruta del panel), "qr" (abre el QR de la
   landing en ese idioma) o "anchor" (va a una sección de esta página).
   Sin action = tarjeta informativa. */
export const STATES = Object.freeze({
  ok: "Disponible",
  dev: "En desarrollo",
  plan: "Planificada",
});

export const TOOLS = Object.freeze([
  {
    id: "landing", st: "ok", icon: "link",
    title: "Landing comercial Miniweb Premium",
    desc: "Página oficial de la Miniweb Premium en español e inglés, con precio y condiciones vigentes.",
    note: "Abrir, copiar o compartir el enlace oficial con su origen identificado",
    action: { kind: "anchor", href: "#landing", label: "Ver enlaces" },
  },
  {
    id: "qr", st: "ok", icon: "qr",
    title: "Códigos QR comerciales",
    desc: "QR de la landing en español e inglés para pantallas, volantes y tarjetas. Descarga en PNG, SVG y hoja imprimible.",
    note: "Generados en el navegador, sin servicios externos",
    action: { kind: "qr", lang: "es", label: "Ver QR" },
  },
  {
    id: "demo", st: "ok", icon: "demo",
    title: "Miniweb Live Demo",
    desc: "Presentación guiada en 7 pasos con 10 plantillas, personalización en vivo, QR, tarjeta digital y versión en inglés.",
    note: "Publicada el 17-12-2026 (OT-004B)",
    action: { kind: "link", href: "/herramientas/demo", label: "Abrir herramienta" },
  },
  {
    id: "phone", st: "ok", icon: "phone",
    title: "Demostración en el celular del cliente",
    desc: "El empresario abre en su propio teléfono la demostración con su nombre comercial, desde un QR que caduca en 7 días.",
    note: "Se genera en el paso 4 «Tecnología» de Miniweb Live Demo, con autorización del empresario",
  },
  {
    id: "prop", st: "ok", icon: "prop",
    title: "Generador de propuestas comerciales",
    desc: "Propuesta en PDF tamaño carta, en español o inglés, para empresas y personas naturales: miniweb, tarjeta digital, QR, inversión y tarjeta física.",
    note: "Se abre vacío o desde el paso 7 de Miniweb Live Demo con sus datos, sin volver a escribirlos",
    action: { kind: "link", href: "/herramientas/propuesta", label: "Abrir generador" },
  },
  {
    id: "calc", st: "ok", icon: "calc",
    title: "Calculadora comercial",
    desc: "Inversión del cliente con el precio y las condiciones vigentes, y simulador hipotético de comisiones de representantes. Modo presentación, TikTok Live, PDF e imagen vertical, en español e inglés.",
    note: "Simulador independiente: sin registros financieros, clientes ni datos personales",
    action: { kind: "link", href: "/herramientas/calculadora", label: "Abrir calculadora" },
  },
  {
    id: "pres", st: "plan", icon: "pres",
    title: "Presentaciones comerciales",
    desc: "Diapositivas oficiales para reuniones, en español e inglés, para ver o descargar.",
    note: "Planificada",
  },
  {
    id: "ad", st: "plan", icon: "ad",
    title: "Material publicitario",
    desc: "Volantes, imágenes para redes y piezas impresas con la identidad oficial.",
    note: "Planificada",
  },
  {
    id: "learn", st: "plan", icon: "learn",
    title: "Capacitación",
    desc: "Guías y videos breves para presentar la Miniweb Premium.",
    note: "Planificada",
  },
].map((t) => Object.freeze(t)));
