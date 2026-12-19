/*
  propuesta-core.js — Reglas del Generador de Propuestas Comerciales
  (OT-005, Fase C1). Módulo PURO: sin DOM, sin red, sin almacenamiento y
  sin datos del panel. Lo usa la pantalla /herramientas/propuesta y está
  preparado para servirse tal cual desde el futuro portal independiente de
  representantes (los datos del representante llegan como un objeto simple,
  {nombre, cargo, telefono, correo}; hoy se escriben a mano).

  Decisiones aprobadas por Dirección (19-12-2026):
    D2      Tipo de cliente Empresa / Persona natural, con textos y vCard
            adaptados en ambos idiomas.
    D2-bis  El QR de la demostración (enlace #v=1, que contiene el nombre
            comercial) solo se usa para EMPRESAS, con un nombre válido para
            el enlace y con la autorización del cliente marcada. En
            cualquier otro caso (personas naturales incluidas) se usa el QR
            de la landing oficial, rotulado como tal.
    D3      Seis páginas por defecto; la 4 y la 6 se pueden excluir. Si se
            excluye la 4, su aviso «sin garantías» pasa a la página 5.
    D5      Precio y condiciones copiados de la landing vigente (/miniweb y
            /en/miniweb). Una prueba automática compara ambos textos.
            NUNCA se consulta Stripe ni la facturación.

  El UTM del QR de la propuesta es genérico (utm_medium=propuesta_pdf): no
  identifica al representante ni sirve para atribuir clientes o comisiones.
*/
import * as PD from "./demo-premium-core.js";

export const VERSION = 1;
export const SITE = "https://podcastdelmigrante.com";
export const UTM = Object.freeze({ source: "centro_comercial", medium: "propuesta_pdf", campaign: "premium_sales_center", content: "v1" });
export const KINDS = Object.freeze(["empresa", "persona"]);
export const LANGS = Object.freeze(["es", "en"]);
export const PAGES = Object.freeze(["p1", "p2", "p3", "p4", "p5", "p6"]);
export const OPTIONAL_PAGES = Object.freeze(["p4", "p6"]);
export const MAX = Object.freeze({ name: 60, activity: 80, city: 40, desc: 320, service: 50, services: 4, rep: 60, phone: 20, email: 120 });
export const IMAGE_TYPES = Object.freeze(["image/jpeg", "image/png", "image/webp"]);
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

/* =================== condiciones comerciales (D5) =================== */
/* Copia LITERAL de la landing publicada. Si la landing cambia, la prueba
   «condiciones idénticas a la landing» falla y obliga a actualizar aquí. */
export const CONDITIONS = Object.freeze({
  es: Object.freeze({
    price: "$24.99", per: "CAD / mes",
    commit: "Sin permanencia mínima",
    month13: "Mes 13 gratis después de completar 12 mensualidades elegibles.",
    cancel: "la cancelación se aplica al final del período pagado",
    noPay: "Enviar el formulario no implica ningún pago.",
    noGuarantee: "No garantizamos posiciones en buscadores ni apariciones en herramientas de terceros. Las estadísticas muestran visitas e interacciones registradas; no equivalen a ventas ni clientes obtenidos.",
    stripe: "Te enviamos un enlace individual para pagar con tarjeta a través de Stripe.",
  }),
  en: Object.freeze({
    price: "$24.99", per: "CAD / month",
    commit: "No minimum commitment",
    month13: "Get your 13th month free after completing 12 eligible monthly payments.",
    cancel: "the cancellation takes effect at the end of the paid period",
    noPay: "Submitting the form involves no payment.",
    noGuarantee: "We do not guarantee search rankings or appearances in third-party tools. Statistics show recorded visits and interactions; they do not equal sales or customers gained.",
    stripe: "We send you a personal link to pay by card through Stripe.",
  }),
});

/* =================== textos de las seis páginas =================== */
/* Un valor {e, p} se elige según el tipo de cliente (empresa / persona). */
const ES = {
  org: "El Podcast del Migrante", corp: " · eRadio Global Corp.", sub: "Propuesta comercial · Miniweb Premium", demo: "DEMOSTRACIÓN", demoShort: "DEMO",
  foot: "Preparada para {n} · {d} · Contiene elementos demostrativos con datos ficticios", page: "Página {i} de {n}",
  ill: "Ilustrativo", illImg: "Imagen ilustrativa", fict: "Contacto ficticio",
  p1k: "PROPUESTA PERSONALIZADA", p1t: ["Su Miniweb Premium,", "lista para mostrar"],
  p1l: { e: "Identidad digital, presencia empresarial y visibilidad digital en una sola suscripción, preparadas para su negocio.", p: "Identidad digital, presencia profesional y visibilidad digital en una sola suscripción, preparadas para su actividad profesional." },
  prepFor: "Preparada para", prepBy: "Preparada por", date: "Fecha", lang: "Idioma", langV: "Español · disponible en inglés",
  logoAlt: { e: "Logotipo de {n}", p: "Foto o iniciales de {n}" }, coverAlt: "Ilustración de la actividad: {a}",
  p2k: { e: "PRESENCIA EMPRESARIAL", p: "PRESENCIA PROFESIONAL" }, p2t: "Así se vería su miniweb",
  p2l: "Diseño con sus colores y su actividad. La versión final se prepara con sus fotos y textos, y nada se publica sin su aprobación.",
  call: "Llamar", wa: "WhatsApp", mail: "Correo",
  p2f: [
    [{ e: "Su negocio en una sola dirección", p: "Sus servicios en una sola dirección" }, "Servicios, galería, video, redes sociales y botones de contacto directo."],
    ["Con sus colores", { e: "Colores corporativos y estilo según su actividad: {a}.", p: "Sus colores y un estilo acorde a su actividad: {a}." }],
    ["Para cualquier pantalla", "Diseño adaptado a celular, computadora y tableta."],
    { e: ["Prioridad en el Directorio", "Su perfil destaca dentro del Directorio de El Podcast del Migrante."], p: ["Contacto directo", "Botones de llamada, WhatsApp y correo con sus datos."] },
  ],
  p2n: "Imágenes, servicios y textos de demostración. Botones sin función en esta propuesta.",
  p3k: "IDENTIDAD DIGITAL", p3t: "Tarjeta digital, códigos QR y vCard", p3l: "Sus clientes guardan su contacto con un toque, sin tarjetas de papel que se pierden.",
  p3n: { e: "Persona, teléfono (555) y correo (.example) ficticios. Al guardarla, la vCard aparece en la agenda como «{fn}» con la nota «contacto ficticio, no es un contacto real».", p: "Teléfono (555) y correo (.example) ficticios. Al guardarla, la vCard aparece en la agenda como «{fn}» con la nota «contacto ficticio, no es un contacto real»." },
  qrDemoT: "QR de su miniweb", qrDemoP: "Abre su miniweb en el celular del cliente. En esta propuesta abre la demostración, disponible hasta el {d}.",
  qrLandT: "QR de la página oficial", qrLandP: "Abre la página oficial de Miniweb Premium. Con la suscripción recibirá el QR de su propia miniweb.",
  qrVcT: "QR de su vCard", qrVcP: "Guarda el contacto ficticio de demostración en la agenda del teléfono.",
  p3u: [
    [{ e: "Mostrador y vitrina", p: "Oficina y reuniones" }, { e: "Un QR visible para que lo escaneen al pasar.", p: "Un QR a mano para compartir su contacto." }],
    [{ e: "Volantes y menús", p: "Volantes y presentaciones" }, "Del papel a su miniweb en un segundo."],
    ["Redes y mensajes", "Comparta el enlace por WhatsApp o redes."],
  ],
  p4k: "VISIBILIDAD DIGITAL", p4t: "Buscadores, inteligencia artificial y estadísticas",
  p4c: [
    ["Optimización SEO", { e: "Información de su negocio con estructura clara y datos estructurados, fácil de interpretar por los buscadores.", p: "Información de su actividad profesional con estructura clara y datos estructurados, fácil de interpretar por los buscadores." }],
    ["Búsquedas con IA", "Preparada para que las nuevas herramientas de búsqueda con inteligencia artificial puedan entender qué ofrece y dónde."],
    ["Estadísticas", "Visitas e interacciones registradas en su perfil, en un reporte mensual."],
  ],
  p4r: "Ejemplo de reporte mensual", p4rows: ["Visitas", "Llamadas", "WhatsApp", "Guardar contacto"], p4rn: "Valores de ejemplo, no son datos reales ni una previsión.", p4tt: "Con transparencia",
  p5k: "INVERSIÓN Y CONTRATACIÓN", p5t: "Tres soluciones, una sola suscripción", plan: "Perfil Empresarial Premium",
  p5terms: "{commit}. {month13} Puede cancelar cuando quiera: {cancel}.",
  p5full: "Condiciones completas: podcastdelmigrante.com/planes-directorio. Precio vigente a la fecha de esta propuesta.",
  p5inc: [["Identidad digital", ["Tarjeta profesional digital vCard", "Dos códigos QR"]], { e: ["Presencia empresarial", ["Miniweb profesional personalizada", "Video, enlaces y redes sociales", "Botones de contacto directo", "Prioridad en el Directorio"]], p: ["Presencia profesional", ["Miniweb profesional personalizada", "Video, enlaces y redes sociales", "Botones de contacto directo"]] }, ["Visibilidad digital", ["Optimización SEO", "Preparación para búsquedas con IA", "Estadísticas de su perfil"]]],
  p5how: "Cómo contratar",
  p5s: [
    ["Envíe su solicitud", { e: "Complete el formulario con los datos de su negocio y recibirá un número de solicitud.", p: "Complete el formulario con sus datos profesionales y recibirá un número de solicitud." }],
    ["Revisamos y le contactamos", "Confirmamos el servicio y preparamos su miniweb de forma personalizada."],
    ["Apruebe la vista previa", "Nada se publica sin su aprobación."],
    ["Contrate de forma segura", "Le enviamos un enlace individual para pagar con tarjeta a través de Stripe."],
  ],
  p5qrT: "Quiero mi Miniweb Premium", p5qrP: "Escanee para solicitarla en la página oficial. {noPay}",
  p5rep: "SU REPRESENTANTE", repName: "[NOMBRE DEL REPRESENTANTE]", repTel: "[TELÉFONO]", repMail: "[CORREO]",
  p6k: "PROPUESTA VISUAL", p6t: "Tarjeta física personalizada",
  p6l: { demo: "Una tarjeta impresa con sus dos códigos QR: uno abre su miniweb y el otro guarda su contacto.", landing: "Una tarjeta impresa con dos códigos QR: uno abre una página web y el otro guarda su contacto. En esta propuesta, el primero abre la página oficial de Miniweb Premium." },
  p6q: { demo: "Mi miniweb", landing: "Página oficial" }, p6save: "Guardar contacto",
  p6dim: "Anverso y reverso · 3,5 × 2 in · Diseño de demostración con datos ficticios",
  p6avT: "Disponibilidad y condiciones", p6av: "La tarjeta física está sujeta a disponibilidad y a las condiciones de producción y entrega vigentes. Esta página es una propuesta visual: no incluye precio, cantidad ni plazo de entrega, que se confirmarían por separado.",
  p6nextT: "¿Siguiente paso?", p6next: " Escanee el QR de la página {p} o hable con {r}.",
  vNote: "DEMOSTRACIÓN - contacto ficticio, no es un contacto real", country: "Canadá", mailUser: { e: "hola", p: "contacto" },
};
const EN = {
  org: "El Podcast del Migrante", corp: " · eRadio Global Corp.", sub: "Business proposal · Premium Mini Website", demo: "DEMO", demoShort: "DEMO",
  foot: "Prepared for {n} · {d} · Contains demo elements with fictional data", page: "Page {i} of {n}",
  ill: "Illustrative", illImg: "Illustrative image", fict: "Fictional contact",
  p1k: "PERSONALIZED BUSINESS PROPOSAL", p1t: ["Your Premium Mini Website,", "ready to show"],
  p1l: { e: "Digital identity, business presence and digital visibility in one subscription, tailored to your business.", p: "Digital identity, professional presence and digital visibility in one subscription, tailored to your professional practice." },
  prepFor: "Prepared for", prepBy: "Prepared by", date: "Date", lang: "Language", langV: "English · also available in Spanish",
  logoAlt: { e: "{n} logo", p: "Photo or initials of {n}" }, coverAlt: "Illustration of the activity: {a}",
  p2k: { e: "BUSINESS PRESENCE", p: "PROFESSIONAL PRESENCE" }, p2t: "Your professional mini website",
  p2l: "Designed around your colours and your type of business. The final version is built with your own photos and text, and nothing is published without your approval.",
  call: "Call", wa: "WhatsApp", mail: "Email",
  p2f: [
    [{ e: "Your business at one address", p: "Your services at one address" }, "Services, photo gallery, video, social media and direct contact buttons."],
    ["In your brand colours", { e: "Your brand colours, styled for your type of business: {a}.", p: "Your colours, styled for your line of work: {a}." }],
    ["For any screen", "Designed for phones, computers and tablets."],
    { e: ["Priority in the Directory", "Your profile stands out in the El Podcast del Migrante Business Directory."], p: ["Direct contact", "Call, WhatsApp and email buttons with your details."] },
  ],
  p2n: "Demo images, services and text. Buttons are not functional in this proposal.",
  p3k: "DIGITAL IDENTITY", p3t: "Digital business card, QR codes and vCard", p3l: "Customers save your contact in one tap — no more paper cards that get lost.",
  p3n: { e: "Fictional person, phone (555) and email (.example). Once saved, the vCard appears in the phone’s contacts as “{fn}” with the note “fictional contact, not a real person”.", p: "Fictional phone (555) and email (.example). Once saved, the vCard appears in the phone’s contacts as “{fn}” with the note “fictional contact, not a real person”." },
  qrDemoT: "Mini website QR code", qrDemoP: "Opens your mini website on your customer’s phone. In this proposal it opens the demo, available until {d}.",
  qrLandT: "Official page QR code", qrLandP: "Opens the official Premium Mini Website page. With your subscription you receive the QR code for your own mini website.",
  qrVcT: "vCard QR code", qrVcP: "Saves the fictional demo contact to the phone’s address book.",
  p3u: [
    [{ e: "Counter and window", p: "Office and meetings" }, { e: "A visible QR code people can scan as they walk by.", p: "A QR code at hand to share your contact." }],
    [{ e: "Flyers and menus", p: "Flyers and presentations" }, "From print to your mini website in a second."],
    ["Social media and messages", "Share your link on WhatsApp or social media."],
  ],
  p4k: "DIGITAL VISIBILITY", p4t: "Search engines, artificial intelligence and analytics",
  p4c: [
    ["SEO optimization", { e: "Well-organized titles, descriptions and business details, with structured data search engines can easily read.", p: "Well-organized titles, descriptions and professional details, with structured data search engines can easily read." }],
    ["AI search readiness", "Clear, consistent information so AI-powered search tools can understand what you offer and where."],
    ["Analytics", "Recorded visits and interactions on your profile, such as button clicks and vCard and QR downloads, in a monthly report."],
  ],
  p4r: "Sample monthly report", p4rows: ["Visits", "Calls", "WhatsApp", "Contact saves"], p4rn: "Sample values only — not real data or a forecast.", p4tt: "Our commitment to transparency",
  p5k: "INVESTMENT AND SUBSCRIPTION", p5t: "Three solutions. One monthly subscription.", plan: "Premium Business Profile",
  p5terms: "{commit}. {month13} Cancel anytime: {cancel}.",
  p5full: "Full terms (in Spanish): podcastdelmigrante.com/planes-directorio. Price current as of the date of this proposal.",
  p5inc: [["Digital identity", ["Professional digital card", "vCard", "Two QR codes"]], { e: ["Business presence", ["Custom professional mini website", "Video, links and social media", "Direct contact buttons", "Priority in the Directory"]], p: ["Professional presence", ["Custom professional mini website", "Video, links and social media", "Direct contact buttons"]] }, ["Digital visibility", ["SEO optimization", "AI search readiness", "Your profile statistics"]]],
  p5how: "How to subscribe",
  p5s: [
    ["Send your request", { e: "Fill out the form with your business details. You’ll receive a request number.", p: "Fill out the form with your professional details. You’ll receive a request number." }],
    ["We review and contact you", "We confirm the service and build your mini website for you."],
    ["You approve the preview", "Nothing is published without your approval."],
    ["Subscribe securely", "We send you a personal link to pay by card through Stripe."],
  ],
  p5qrT: "I want my Premium mini website", p5qrP: "Scan to request it on the official page. {noPay}",
  p5rep: "YOUR SALES REPRESENTATIVE", repName: "[SALES REPRESENTATIVE NAME]", repTel: "[PHONE]", repMail: "[EMAIL]",
  p6k: "VISUAL PROPOSAL", p6t: "Personalized physical business card",
  p6l: { demo: "A printed card with your two QR codes: one opens your mini website, the other saves your contact.", landing: "A printed card with two QR codes: one opens a web page, the other saves your contact. In this proposal, the first one opens the official Premium Mini Website page." },
  p6q: { demo: "My mini website", landing: "Official page" }, p6save: "Save contact",
  p6dim: "Front and back · 3.5 × 2 in · Demo design with fictional data",
  p6avT: "Availability and terms", p6av: "The physical card is subject to availability and to current production and delivery terms. This page is a visual proposal only: it does not include price, quantity or delivery time, which would be confirmed separately.",
  p6nextT: "Next step?", p6next: " Scan the QR code on page {p} or contact {r}.",
  vNote: "DEMO - fictional contact, not a real person", country: "Canada", mailUser: { e: "hello", p: "contact" },
};
const TEXTS = Object.freeze({ es: ES, en: EN });

/* Resuelve los valores {e, p} para un tipo de cliente, en profundidad. */
function pick(v, kind) {
  if (Array.isArray(v)) return v.map((x) => pick(x, kind));
  if (v && typeof v === "object") {
    if (Object.hasOwn(v, "e") && Object.hasOwn(v, "p") && Object.keys(v).length === 2) return kind === "persona" ? v.p : v.e;
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, pick(x, kind)]));
  }
  return v;
}
export function texts(lang, kind) {
  if (!LANGS.includes(lang)) throw new Error("idioma");
  if (!KINDS.includes(kind)) throw new Error("tipo");
  return pick(TEXTS[lang], kind);
}
export const fmt = (s, o) => String(s).replace(/\{(\w+)\}/g, (_, k) => (o[k] ?? ""));

/* =================== saneamiento de texto =================== */
const CTRL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g;
const BIDI = /[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;
/* Texto plano, sin caracteres de control ni de dirección (evita textos
   que se muestran distinto de como están escritos). La interfaz nunca lo
   interpreta como HTML. */
export function cleanText(v, max, { multiline = false } = {}) {
  let s = String(v ?? "").normalize("NFC").replace(BIDI, "");
  s = multiline ? s.replace(/\r\n?/g, "\n").replace(CTRL, "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n") : s.replace(/[\r\n\t]+/g, " ").replace(CTRL, "").replace(/\s+/g, " ");
  s = s.trim();
  return [...s].slice(0, max).join("").trim();
}
export const HEX6 = /^#[0-9a-f]{6}$/;
export const cleanColor = (v, fallback) => { const c = String(v || "").trim().toLowerCase(); return HEX6.test(c) ? c : fallback; };

const PHONE = /^\+?[0-9 ().-]{7,20}$/;
const EMAIL = /^[^\s@<>()[\],;:"]{1,64}@[a-z0-9.-]{1,190}\.[a-z]{2,}$/i;
/* Datos del representante: contrato estable para el futuro portal. Devuelve
   los valores limpios y, por campo, si son válidos ("" = vacío). */
export function cleanRep(r = {}) {
  const nombre = cleanText(r.nombre, MAX.rep), cargo = cleanText(r.cargo, MAX.rep);
  const telefono = cleanText(r.telefono, MAX.phone), correo = cleanText(r.correo, MAX.email).toLowerCase();
  const errors = {};
  if (nombre && !/\p{L}/u.test(nombre)) errors.nombre = true;
  if (telefono && !PHONE.test(telefono)) errors.telefono = true;
  if (correo && !EMAIL.test(correo)) errors.correo = true;
  return { nombre: errors.nombre ? "" : nombre, cargo, telefono: errors.telefono ? "" : telefono, correo: errors.correo ? "" : correo, errors };
}

/* =================== modelo de la propuesta =================== */
const tplOr = (id) => PD.tplById(id) || PD.TPL[0];
export function templateDefaults(tplId, lang) {
  const t = tplOr(tplId), l = lang === "en" ? "en" : "es";
  return { name: t.biz, activity: t[l].act, city: t.city, desc: t[l].desc, services: t[l].svc.slice(0, MAX.services), p: t.c[0], a: t.c[1] };
}

/* Normaliza cualquier entrada (formulario o datos recibidos de la demo).
   Nunca devuelve valores sin validar; lo inválido vuelve a su valor por
   defecto de la plantilla. */
export function normalize(raw = {}) {
  const lang = LANGS.includes(raw.lang) ? raw.lang : "es";
  const kind = KINDS.includes(raw.kind) ? raw.kind : "empresa";
  const tpl = tplOr(raw.tpl).id;
  const d = templateDefaults(tpl, lang);
  const services = (Array.isArray(raw.services) ? raw.services : String(raw.services ?? "").split("\n"))
    .map((s) => cleanText(s, MAX.service)).filter(Boolean).slice(0, MAX.services);
  const pages = {};
  for (const p of PAGES) pages[p] = OPTIONAL_PAGES.includes(p) ? raw.pages?.[p] !== false : true;
  const sh = raw.share && typeof raw.share === "object" ? raw.share : null;
  const t = PD.tplById(tpl);
  const share = sh && t.cat.some((c) => c.id === sh.cat) && PD.cityById(sh.city) && Array.isArray(sh.sv)
    && sh.sv.length >= 1 && sh.sv.length <= 4 && new Set(sh.sv).size === sh.sv.length && sh.sv.every((i) => Number.isInteger(i) && i >= 0 && i < t.es.svc.length)
    ? { cat: sh.cat, city: sh.city, sv: [...sh.sv].sort((a, b) => a - b) } : null;
  return {
    v: VERSION, lang, kind, tpl,
    name: cleanText(raw.name, MAX.name),
    activity: cleanText(raw.activity, MAX.activity) || d.activity,
    city: cleanText(raw.city, MAX.city),
    desc: cleanText(raw.desc, MAX.desc, { multiline: true }),
    services,
    p: cleanColor(raw.p, d.p), a: cleanColor(raw.a, d.a),
    share, pages,
    demoConsent: kind === "empresa" && raw.demoConsent === true,
    rep: cleanRep(raw.rep),
  };
}

/* Datos recibidos de Miniweb Live Demo (D1-C). Solo se aceptan los campos
   de la propuesta; los datos de contacto de la demo (persona, teléfono,
   correo, redes) NO se transfieren. */
export const DEMO_FIELDS = Object.freeze(["lang", "tpl", "name", "activity", "city", "desc", "services", "p", "a", "share", "demoConsent"]);
export function fromDemo(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const raw = {};
  for (const k of DEMO_FIELDS) if (Object.hasOwn(data, k)) raw[k] = data[k];
  if (typeof raw.name !== "string" || !PD.tplById(raw.tpl)) return null;
  return normalize({ ...raw, kind: "empresa" });
}

export function readyIssues(m) {
  const out = [];
  if (cleanText(m.name, MAX.name).length < 2) out.push("nombre");
  if (!m.rep.nombre) out.push("repNombre");
  if (!m.rep.telefono && !m.rep.correo) out.push("repContacto");
  return out;
}

/* =================== páginas (D3) =================== */
export function pagePlan(pages = {}) {
  const ids = PAGES.filter((p) => !OPTIONAL_PAGES.includes(p) || pages[p] !== false);
  const sec = {};
  let n = 0;
  for (const id of ids) if (id !== "p1") sec[id] = ++n;
  return { ids, total: ids.length, num: Object.fromEntries(ids.map((id, i) => [id, i + 1])), sec, guaranteeOnP5: !ids.includes("p4") };
}

/* =================== enlaces y QR (D2-bis) =================== */
export function landingURL(lang) {
  if (!LANGS.includes(lang)) throw new Error("idioma");
  const q = new URLSearchParams({ utm_source: UTM.source, utm_medium: UTM.medium, utm_campaign: UTM.campaign, utm_content: UTM.content });
  return `${SITE}${lang === "en" ? "/en" : ""}/miniweb?${q}`;
}
export const shortLanding = (lang) => `podcastdelmigrante.com${lang === "en" ? "/en" : ""}/miniweb`;

/* QR «de la miniweb»: enlace de demostración #v=1 SOLO para empresas con
   un nombre comercial válido y la autorización del cliente; en cualquier
   otro caso, la landing oficial (sin datos personales), con su rótulo. */
export function qrPlan(m, now = Date.now()) {
  const landing = landingURL(m.lang);
  if (m.kind === "empresa" && m.demoConsent === true) {
    const name = PD.checkName(m.name);
    if (name) {
      const t = PD.tplById(m.tpl);
      const fold = (s) => String(s).toLowerCase().trim();
      const cat = m.share?.cat || (t.cat.find((c) => fold(c.es) === fold(m.activity) || fold(c.en) === fold(m.activity)) || t.cat[0]).id;
      const city = m.share?.city || PD.cityIdFor(m.city) || "ca";
      const sv = m.share?.sv || t.es.svc.map((_, i) => i).slice(0, 4);
      const expires = PD.expiryFrom(now);
      try {
        const frag = PD.encodeDemo({ tpl: t.id, name, cat, city, p: m.p, s: m.a, services: sv, expires });
        return { mode: "demo", web: PD.demoURL(m.lang, frag), landing, expires: Math.floor(expires / 1000) * 1000 };
      } catch (_) { /* nombre o datos no aptos para el enlace: landing */ }
    }
  }
  return { mode: "landing", web: landing, landing, expires: null };
}

/* =================== vCard de demostración (ficticia) =================== */
const escV = (v) => String(v).replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/([,;])/g, "\\$1");
export const slug = (s) => (String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "negocio").slice(0, 40).replace(/-$/, "");
/* Empresa: persona ficticia de la plantilla, con el nombre comercial (ORG).
   Persona natural: su nombre y actividad, con teléfono 555 y correo .example
   ficticios. Siempre «(DEMO)» y la nota de contacto ficticio. */
export function demoContact(m) {
  const t = tplOr(m.tpl), tx = TEXTS[m.lang];
  const person = m.kind === "persona";
  const who = person ? (m.name || t.owner) : t.owner;
  return {
    fn: `${who} (DEMO)`, given: who,
    title: person ? m.activity : t[m.lang].role,
    org: person ? "" : (m.name || t.biz),
    phone: t.phone,
    email: `${person ? tx.mailUser.p : tx.mailUser.e}@${slug(m.name || t.biz).replace(/-/g, "")}.example`,
    city: m.city || t.city,
  };
}
export function vcardText(m) {
  const c = demoContact(m), tx = TEXTS[m.lang];
  const [fn, ...ln] = c.given.split(" ");
  return [
    "BEGIN:VCARD", "VERSION:3.0",
    `N:${escV(ln.join(" ") + (ln.length ? " " : "") + "(DEMO)")};${escV(fn)};;;`, `FN:${escV(c.fn)}`,
    c.org && `ORG:${escV(c.org)}`, c.title && `TITLE:${escV(c.title)}`,
    `TEL;TYPE=CELL:${c.phone}`, `EMAIL;TYPE=INTERNET,WORK:${c.email}`,
    `ADR;TYPE=WORK:;;;${escV(c.city)};;;${escV(tx.country)}`,
    `NOTE:${escV(tx.vNote)}`, "END:VCARD",
  ].filter(Boolean).join("\r\n") + "\r\n";
}

/* =================== fechas, provincia y archivo =================== */
const PROV = { cgy: "AB", edm: "AB", red: "AB", leth: "AB", brooks: "AB", mhat: "AB", yyz: "ON", ott: "ON", van: "BC", mtl: "QC", wpg: "MB", sask: "SK", regina: "SK", hfx: "NS" };
const PROV_NAMES = { AB: ["Alberta", "Alberta"], ON: ["Ontario", "Ontario"], BC: ["Columbia Británica", "British Columbia"], QC: ["Quebec", "Quebec"], MB: ["Manitoba", "Manitoba"], SK: ["Saskatchewan", "Saskatchewan"], NS: ["Nueva Escocia", "Nova Scotia"] };
export function placeLong(city, lang) {
  const id = PD.cityIdFor(city), pr = id && PROV[id];
  return pr ? `${city}, ${PROV_NAMES[pr][lang === "en" ? 1 : 0]}` : city;
}
export const dateLong = (ms, lang) => new Intl.DateTimeFormat(lang === "en" ? "en-CA" : "es-CA", { dateStyle: "long" }).format(new Date(ms));
export function dateShort(ms, lang) {
  if (lang === "en") return dateLong(ms, lang);
  const d = new Date(ms);
  return `${String(d.getDate()).padStart(2, "0")}-${String(d.getMonth() + 1).padStart(2, "0")}-${d.getFullYear()}`;
}
export function fileName(m, ms) {
  const d = new Date(ms), iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return `${m.lang === "en" ? "Proposal-Premium-Mini-Website" : "Propuesta-Miniweb-Premium"}-${slug(m.name)}-${iso}`;
}
export const isImageType = (t) => IMAGE_TYPES.includes(t);
