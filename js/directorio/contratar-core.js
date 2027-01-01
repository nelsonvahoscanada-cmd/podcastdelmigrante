/*
  js/directorio/contratar-core.js — Contratación directa (CD-02): textos y validación
  ======================================================================
  Módulo compartido por el formulario (/contratar, /en/contratar) y el
  servidor (functions/contratar/enviar.js). Mismas reglas en ambos lados.

  Seis datos (Plan Maestro V1.0, sección 3) + tipo de contratante +
  declaración de admisión adaptada a cada tipo + autorización de datos
  (texto vigente directorio-2026-11-v4, reutilizado sin cambios) +
  autorización de cobros recurrentes P-4 (CD-03 simplificado).

  Reglas de los campos: las de solicitud-core.js (LIMITS, EMAIL_RE,
  CATEGORIES, PROVINCES), que no se modifican.

  Sin precio final, créditos, prorrateos ni condiciones nuevas.
  La versión inglesa está sujeta a la revisión jurídica (D-8).
*/
import { CATEGORIES, PROVINCES, EMAIL_RE, LIMITS } from "./solicitud-core.js";

export const ADMISSION_VERSION = "admision-2026-12-v1";
export const CONSENT_VERSION = "directorio-2026-11-v4";
/* Autorización expresa de cobros recurrentes (P-4), texto aprobado para
   desarrollo (CD-03 simplificado, S-3). Su activación queda sujeta a la
   revisión jurídica. Las cifras deben coincidir con PRICE_LABEL de pagos.js
   (lo comprueba una prueba). */
export const AUTORIZACION_VERSION = "autorizacion-cobros-2026-12-v1";

/* Tipos de contratante. Ninguno exige empresa constituida, número de empresa,
   GST/HST ni razón social. «persona»: persona natural, aunque no tenga una
   actividad comercial. */
export const TIPOS = ["empresa", "profesional", "independiente", "persona"];

export const CATEGORIAS_EN = {
  automoviles: "Automotive",
  "seguros-finanzas": "Insurance and financial protection",
  vivienda: "Housing",
  empleo: "Employment",
  salud: "Health",
  "servicios-hogar": "Home services",
  "eventos-celebraciones": "Events and celebrations",
  "produccion-audiovisual": "Audiovisual production and digital content",
  otra: "Other category",
};

export const TEXTOS = {
  es: {
    tipos: {
      empresa: { etiqueta: "Empresa o comercio", ayuda: "Tienes un negocio, una tienda o una empresa, constituida o no." },
      profesional: { etiqueta: "Profesional", ayuda: "Asesor, consultor, agente o especialista." },
      independiente: { etiqueta: "Independiente o emprendedor", ayuda: "Trabajas por tu cuenta, sin necesidad de una empresa." },
      persona: { etiqueta: "Persona natural", ayuda: "Quieres tu miniweb a título personal, aunque no tengas una actividad comercial." },
    },
    nombre: {
      empresa: ["Nombre del negocio", "El nombre con el que te conocen tus clientes."],
      profesional: ["Nombre profesional", "Tu nombre o el nombre con el que ejerces."],
      independiente: ["Nombre del negocio o nombre profesional", "Si trabajas por tu cuenta, escribe el nombre con el que te conocen tus clientes."],
      persona: ["Nombre con el que quieres presentarte", "Tu nombre o el nombre que aparecerá en tu miniweb."],
    },
    declaracion: {
      empresa: "Declaro que el negocio opera en Canadá, que su actividad es lícita y que la información que envío es verdadera, no es engañosa y no infringe derechos de terceros, como exigen los Términos y condiciones.",
      profesional: "Declaro que ejerzo mi actividad profesional en Canadá, que es lícita y que la información que envío es verdadera, no es engañosa y no infringe derechos de terceros, como exigen los Términos y condiciones.",
      independiente: "Declaro que realizo mi actividad por cuenta propia en Canadá, que es lícita y que la información que envío es verdadera, no es engañosa y no infringe derechos de terceros, como exigen los Términos y condiciones.",
      persona: "Declaro que resido en Canadá, que contrato a título personal, que el uso que daré a mi miniweb es lícito y que la información que envío es verdadera, no es engañosa y no infringe derechos de terceros, como exigen los Términos y condiciones.",
    },
    consentimiento: "Autorizo a eRadio Global Corp. (El Podcast del Migrante) a tratar los datos de esta solicitud para gestionarla, como se explica en la Política de privacidad, incluido su tratamiento por Cloudflare, Resend y Gmail (Google), que puede ocurrir fuera de Canadá.",
    autorizacion: "Autorizo a eRadio Global Corp. a realizar cobros recurrentes de $24.99 CAD mensuales a través de Stripe, utilizando la tarjeta que registre, hasta que cancele mi suscripción conforme a estas condiciones y a los Términos y condiciones.",
    otraPersona: ["¿Cómo quieres presentarte?", "Por ejemplo: artista, creador de contenido, conferencista, proyecto comunitario."],
    errores: {
      tipo: "Elige cómo vas a contratar.",
      name: "Escribe el nombre.",
      representative: "Escribe tu nombre y apellido.",
      email: "Escribe un correo válido: ahí recibirás el recibo y los siguientes pasos.",
      province: "Elige la provincia o territorio.",
      city: "Escribe la ciudad.",
      category: "Elige una categoría.",
      categoryOther: "Indica a qué te dedicas.",
      declaracion: "Para continuar, confirma la declaración.",
      consentData: "Necesitamos tu autorización para tratar estos datos.",
      autorizaCobros: "Para contratar, autoriza los cobros mensuales recurrentes.",
      max: (n) => `Máximo ${n} caracteres.`,
      idempotencyKey: "Solicitud no válida. Recarga la página.",
    },
  },
  en: {
    tipos: {
      empresa: { etiqueta: "Business or shop", ayuda: "You have a business, a shop or a company, incorporated or not." },
      profesional: { etiqueta: "Professional", ayuda: "Advisor, consultant, agent or specialist." },
      independiente: { etiqueta: "Independent worker or entrepreneur", ayuda: "You work on your own, without needing a company." },
      persona: { etiqueta: "Individual", ayuda: "You want your mini website in a personal capacity, even without a commercial activity." },
    },
    nombre: {
      empresa: ["Business name", "The name your clients know you by."],
      profesional: ["Professional name", "Your name or the name you practise under."],
      independiente: ["Business or professional name", "If you work on your own, use the name your clients know you by."],
      persona: ["Name you want to present", "Your name or the name shown on your mini website."],
    },
    declaracion: {
      empresa: "I declare that the business operates in Canada, that its activity is lawful, and that the information I submit is true, not misleading and does not infringe third-party rights, as required by the Terms and Conditions.",
      profesional: "I declare that I practise my professional activity in Canada, that it is lawful, and that the information I submit is true, not misleading and does not infringe third-party rights, as required by the Terms and Conditions.",
      independiente: "I declare that I carry out my activity on my own account in Canada, that it is lawful, and that the information I submit is true, not misleading and does not infringe third-party rights, as required by the Terms and Conditions.",
      persona: "I declare that I reside in Canada, that I subscribe in a personal capacity, that my use of the mini website will be lawful, and that the information I submit is true, not misleading and does not infringe third-party rights, as required by the Terms and Conditions.",
    },
    consentimiento: "I authorize eRadio Global Corp. (El Podcast del Migrante) to process the data in this request to manage it, as explained in the Privacy Policy, including its processing by Cloudflare, Resend and Gmail (Google), which may take place outside Canada.",
    autorizacion: "I authorize eRadio Global Corp. to process recurring monthly charges of $24.99 CAD through Stripe, using the card I register, until I cancel my subscription in accordance with these terms and the Terms and Conditions.",
    otraPersona: ["How do you want to present yourself?", "For example: artist, content creator, speaker, community project."],
    errores: {
      tipo: "Choose how you are subscribing.",
      name: "Enter the name.",
      representative: "Enter your first and last name.",
      email: "Enter a valid email: you will receive the receipt and next steps there.",
      province: "Choose the province or territory.",
      city: "Enter the city.",
      category: "Choose a category.",
      categoryOther: "Tell us what you do.",
      declaracion: "To continue, confirm the declaration.",
      consentData: "We need your authorization to process this data.",
      autorizaCobros: "To subscribe, authorize the recurring monthly charges.",
      max: (n) => `Maximum ${n} characters.`,
      idempotencyKey: "Invalid request. Reload the page.",
    },
  },
};

const one = (v) => (typeof v === "string" ? v : v == null ? "" : String(v)).replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
const checked = (v) => v === true || v === "on" || v === "1" || v === "true";

export const idioma = (v) => (v === "en" ? "en" : "es");

/* Objeto plano → datos limpios. Solo se leen los campos conocidos: cualquier
   otro (p. ej. un código de referido o parámetros de campaña) se descarta. */
export function normalizar(raw) {
  const g = (k) => (raw ? raw[k] : "");
  return {
    tipo: one(g("tipo")),
    name: one(g("name")),
    representative: one(g("representative")),
    email: one(g("email")).toLowerCase(),
    province: one(g("province")),
    city: one(g("city")),
    category: one(g("category")),
    categoryOther: one(g("categoryOther")),
    declaracion: checked(g("declaracion")),
    consentData: checked(g("consentData")),
    autorizaCobros: checked(g("autorizaCobros")),
    honey: one(g("company_website")),
    idempotencyKey: one(g("idempotencyKey")),
  };
}

/* Valida datos normalizados. Devuelve { data, errors } (errores en el idioma pedido). */
export function validar(input, lang = "es") {
  const E = TEXTOS[idioma(lang)].errores;
  const d = Object.assign({}, input);
  const e = {};
  if (!TIPOS.includes(d.tipo)) e.tipo = E.tipo;
  for (const k of ["name", "representative", "city"]) {
    if (!d[k]) e[k] = E[k];
    else if (d[k].length > LIMITS.text) e[k] = E.max(LIMITS.text);
  }
  if (!EMAIL_RE.test(d.email) || d.email.length > 200) e.email = E.email;
  if (!PROVINCES.includes(d.province)) e.province = E.province;
  if (!CATEGORIES.some((c) => c.id === d.category)) e.category = E.category;
  if (d.category === "otra") {
    if (!d.categoryOther) e.categoryOther = E.categoryOther;
    else if (d.categoryOther.length > LIMITS.categoryOther) e.categoryOther = E.max(LIMITS.categoryOther);
  } else d.categoryOther = "";
  if (!d.declaracion) e.declaracion = E.declaracion;
  if (!d.consentData) e.consentData = E.consentData;
  if (!d.autorizaCobros) e.autorizaCobros = E.autorizaCobros;
  if (!/^[A-Za-z0-9-]{16,64}$/.test(d.idempotencyKey || "")) e.idempotencyKey = E.idempotencyKey;
  return { data: d, errors: e };
}

/* Textos exactos que la persona acepta en este envío (para las constancias). */
export function textosAceptados(lang, tipo) {
  const T = TEXTOS[idioma(lang)];
  return [
    { kind: `declaracion:${tipo}`, version: ADMISSION_VERSION, texto: T.declaracion[tipo] },
    { kind: "datos", version: CONSENT_VERSION, texto: T.consentimiento },
    { kind: "autorizacion_cobros", version: AUTORIZACION_VERSION, texto: T.autorizacion },
  ];
}

export function categorias(lang) {
  return CATEGORIES.map((c) => ({ id: c.id, label: idioma(lang) === "en" ? CATEGORIAS_EN[c.id] : c.label }));
}

export { PROVINCES };
