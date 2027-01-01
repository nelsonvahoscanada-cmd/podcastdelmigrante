/*
  js/contratar.js — Formulario de contratación directa (CD-02)
  ======================================================================
  /contratar (es) y /en/contratar (en). Idioma: <html lang>.

  - El formulario está oculto hasta que /contratar/config responde
    { abierta: true }; si no, se muestra el procedimiento actual.
  - Validación con las mismas reglas del servidor (contratar-core.js).
  - Un envío a la vez: botón desactivado y una clave por formulario
    (idempotencyKey), que el servidor usa contra los envíos dobles.
  - Turnstile: la misma verificación del formulario actual (casilla de
    Cloudflare); el token se renueva antes de vencer.
  - El siguiente paso (/pago#t=…) lleva el token en el fragmento: no viaja
    al servidor ni queda en registros o en la cabecera Referer.
*/
import { TEXTOS, TIPOS, validar, normalizar, categorias, PROVINCES } from "./directorio/contratar-core.js";

const lang = document.documentElement.lang === "en" ? "en" : "es";
const T = TEXTOS[lang];
const $ = (s, el = document) => el.querySelector(s);
const vista = /[?&]vista=contratacion-directa\b/.test(location.search);

const UI = {
  es: {
    enviando: "Enviando…",
    continuar: "Continuar al pago seguro",
    revisar: "Revisa los campos marcados.",
    red: "No pudimos conectar con el servidor. Revisa tu conexión: tus datos siguen en el formulario.",
    verificar: "Marca la casilla de verificación de Cloudflare para continuar.",
    redirigiendo: "Listo. Te llevamos al pago seguro… También te enviamos una copia del enlace a tu correo.",
    elegir: { category: "Elige una categoría", province: "Elige la provincia o territorio" },
  },
  en: {
    enviando: "Sending…",
    continuar: "Continue to secure payment",
    revisar: "Check the highlighted fields.",
    red: "We could not reach the server. Check your connection: your details are still in the form.",
    verificar: "Tick the Cloudflare verification box to continue.",
    redirigiendo: "Done. Taking you to secure payment… We also sent a copy of the link to your email.",
    elegir: { category: "Choose a category", province: "Choose the province or territory" },
  },
}[lang];

/* ---------- Turnstile (como el formulario actual) ---------- */
const TURNSTILE_JS = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
const TOKEN_MAX_MS = 240000;
let tsId = null;
let tsToken = "";
let tsAt = 0;
function cargarTurnstile(siteKey) {
  return new Promise((resolve) => {
    const render = () => {
      try {
        tsId = window.turnstile.render($("#ctTurnstile"), {
          sitekey: siteKey, language: lang, theme: "light", size: "flexible", "refresh-expired": "auto",
          callback: (t) => { tsToken = t; tsAt = Date.now(); },
          "expired-callback": () => { tsToken = ""; },
          "error-callback": () => { tsToken = ""; },
        });
      } catch (e) { tsId = null; }
      resolve();
    };
    if (window.turnstile) return render();
    const s = document.createElement("script");
    s.src = TURNSTILE_JS;
    s.async = true;
    s.onload = render;
    s.onerror = () => resolve();
    document.head.appendChild(s);
  });
}
function tokenVigente() {
  if (!tsToken || Date.now() - tsAt > TOKEN_MAX_MS) return "";
  return tsToken;
}
function renovarTurnstile() {
  tsToken = "";
  try { if (window.turnstile && tsId !== null) window.turnstile.reset(tsId); } catch (e) { /* sin acción */ }
}

/* ---------- Clave contra envíos dobles ---------- */
function nuevaClave() {
  const b = new Uint8Array(18);
  crypto.getRandomValues(b);
  return "cd-" + [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
}

/* ---------- Formulario ---------- */
const form = $("#ctForm");
const btn = $("#ctSubmit");
const estado = $("#ctStatus");
let clave = nuevaClave();
let enviando = false;

function opciones() {
  const cat = $("#ctCategory");
  for (const c of categorias(lang)) cat.add(new Option(c.label, c.id));
  const prov = $("#ctProvince");
  for (const p of PROVINCES) prov.add(new Option(p, p));
}

function aplicarTipo() {
  const tipo = (form.querySelector('input[name="tipo"]:checked') || {}).value || "empresa";
  const [etiqueta, ayuda] = T.nombre[tipo];
  $("#ctNameLabel").firstChild.nodeValue = etiqueta + " ";
  $("#ctNameHint").textContent = ayuda;
  $("#ctDeclText").textContent = T.declaracion[tipo];
  $("#ctName").setAttribute("autocomplete", tipo === "persona" ? "name" : "organization");
  /* Persona natural: las categorías del directorio son comerciales; se propone
     «Otra categoría» y se pregunta cómo quiere presentarse (sin cambiar la lista). */
  const otraLabel = $("#ctOtherLabel");
  const otraHint = $("#ctOtherHint");
  if (otraLabel && !otraLabel.dataset.base) otraLabel.dataset.base = otraLabel.firstChild.nodeValue;
  if (tipo === "persona") {
    if (otraLabel) otraLabel.firstChild.nodeValue = T.otraPersona[0] + " ";
    if (otraHint) { otraHint.textContent = T.otraPersona[1]; otraHint.hidden = false; }
    const cat = $("#ctCategory");
    if (!cat.value) { cat.value = "otra"; $("#ctOtherBox").hidden = false; }
  } else {
    if (otraLabel) otraLabel.firstChild.nodeValue = otraLabel.dataset.base;
    if (otraHint) otraHint.hidden = true;
  }
}

function mostrarEstado(texto, tipo = "error") {
  estado.className = "ct-status ct-status--" + tipo;
  estado.textContent = texto;
  estado.hidden = !texto;
}

function limpiarErrores() {
  form.querySelectorAll("[aria-invalid]").forEach((el) => el.removeAttribute("aria-invalid"));
  form.querySelectorAll(".ct-err").forEach((el) => { el.textContent = ""; el.hidden = true; });
}

function marcarErrores(errores) {
  let primero = null;
  for (const [campo, texto] of Object.entries(errores)) {
    const caja = form.querySelector(`[data-err="${campo}"]`);
    if (caja) { caja.textContent = texto; caja.hidden = false; }
    const input = form.querySelector(`[name="${campo}"]`);
    if (input) {
      input.setAttribute("aria-invalid", "true");
      if (!primero) primero = input;
    }
  }
  if (primero) primero.focus();
}

function datos() {
  const fd = new FormData(form);
  const o = {};
  for (const [k, v] of fd.entries()) o[k] = v;
  o.declaracion = !!fd.get("declaracion");
  o.consentData = !!fd.get("consentData");
  o.autorizaCobros = !!fd.get("autorizaCobros");
  o.idempotencyKey = clave;
  o.lang = lang;
  /* Modo piloto: el código de invitación va en el fragmento (#inv=…), nunca en la dirección. */
  const inv = /(?:^#|&)inv=([A-Za-z0-9_-]{16,64})/.exec(location.hash);
  if (inv) o.invitacion = inv[1];
  return o;
}

async function enviar(ev) {
  ev.preventDefault();
  if (enviando) return;
  limpiarErrores();
  mostrarEstado("");
  const body = datos();
  const { errors } = validar(normalizar(body), lang);
  delete errors.idempotencyKey;
  if (Object.keys(errors).length) {
    mostrarEstado(UI.revisar);
    marcarErrores(errors);
    return;
  }
  if (!vista) {
    const t = tokenVigente();
    if (!t) {
      mostrarEstado(UI.verificar);
      $("#ctTurnstile").scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    body["cf-turnstile-response"] = t;
  }
  enviando = true;
  btn.disabled = true;
  btn.textContent = UI.enviando;
  form.setAttribute("aria-busy", "true");
  let res = null;
  let r = null;
  try {
    r = await fetch("/contratar/enviar" + (vista ? "?vista=contratacion-directa" : ""), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      credentials: "same-origin",
      referrerPolicy: "no-referrer",
    });
    res = await r.json().catch(() => null);
  } catch (e) {
    res = null;
  }
  form.removeAttribute("aria-busy");
  if (res && res.ok && res.siguiente && /^\/pago#t=[A-Za-z0-9_-]{32}$/.test(res.siguiente)) {
    mostrarEstado(UI.redirigiendo, "ok");
    location.assign(res.siguiente);
    return;
  }
  enviando = false;
  btn.disabled = false;
  btn.textContent = UI.continuar;
  if (res && res.ok) {
    /* «Revisa tu correo» o la vista previa: el formulario se cierra. */
    form.hidden = true;
    mostrarEstado(res.mensaje || "", res.simulado ? "notice" : "ok");
    /* El formulario largo desaparece: se lleva la vista al mensaje (en el celular quedaba en el pie). */
    estado.scrollIntoView({ block: "center" });
    estado.focus({ preventScroll: true });
    return;
  }
  if (!res) return mostrarEstado(UI.red);
  mostrarEstado(res.error || UI.red);
  if (res.errors) marcarErrores(res.errors);
  if (res.code === "no_disponible") { form.hidden = true; $("#ctCerrado").hidden = false; estado.scrollIntoView({ block: "center" }); }
  /* Un rechazo de Turnstile o de los límites pide otra verificación;
     un error de los datos conserva la clave (no se crea nada nuevo). */
  if (!vista && r && r.status !== 400 && r.status !== 409) renovarTurnstile();
}

async function iniciar() {
  opciones();
  form.querySelectorAll('input[name="tipo"]').forEach((el) => el.addEventListener("change", aplicarTipo));
  $("#ctCategory").addEventListener("change", (e) => { $("#ctOtherBox").hidden = e.target.value !== "otra"; });
  form.addEventListener("submit", enviar);
  /* Al corregir un campo, su error desaparece. */
  const limpiar = (e) => {
    const name = e.target.name;
    if (!name) return;
    form.querySelectorAll(`[name="${name}"]`).forEach((el) => el.removeAttribute("aria-invalid"));
    const caja = form.querySelector(`[data-err="${name}"]`);
    if (caja) { caja.textContent = ""; caja.hidden = true; }
    if (!form.querySelector("[aria-invalid]")) mostrarEstado("");
  };
  form.addEventListener("input", limpiar);
  form.addEventListener("change", limpiar);
  let cfg = null;
  try {
    const r = await fetch(`/contratar/config?lang=${lang}${vista ? "&vista=contratacion-directa" : ""}`, { credentials: "same-origin" });
    cfg = await r.json();
  } catch (e) {
    cfg = null;
  }
  $("#ctCargando").hidden = true;
  if (!cfg || !cfg.abierta) {
    $("#ctCerrado").hidden = false;
    return;
  }
  if (cfg.vista) $("#ctVista").hidden = false;
  form.hidden = false;
  aplicarTipo();
  if (!cfg.vista && cfg.turnstileSiteKey) await cargarTurnstile(cfg.turnstileSiteKey);
  else $("#ctTurnstile").hidden = true;
  /* Al volver a la pestaña con un token viejo, se pide otro antes de enviar. */
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && !vista && tsId !== null && !enviando && Date.now() - tsAt > TOKEN_MAX_MS) renovarTurnstile();
  });
}

if (TIPOS.length) iniciar();
