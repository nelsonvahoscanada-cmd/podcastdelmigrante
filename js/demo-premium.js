/*
  demo-premium.js — Demostración pública de Miniweb Premium (OT-004, Fase 2)
  ======================================================================
  /demo-premium (ES) y /en/demo-premium (EN). El empresario la abre en su
  celular al escanear el QR que le muestra el representante.

  - Lee SOLO el fragmento de la URL (#…), que el navegador nunca envía al
    servidor, y lo valida con js/demo-premium-core.js. Nunca muestra datos
    parcialmente validados.
  - Construye la página con nodos del DOM (textContent): nunca innerHTML.
    La CSP de la ruta exige Trusted Types, así que cualquier innerHTML con
    texto fallaría.
  - Sin red (connect-src 'none'), sin cookies ni almacenamiento del
    navegador, sin js/analytics.js, sin servicios externos.
  - Banda y marca de agua de demostración permanentes; botones de contacto
    desactivados; vCard FICTICIA de la plantilla descargada en el propio
    dispositivo; botón de conversión hacia la landing oficial con los UTM
    aprobados.
========================================================================= */
import { parseDemo, tplById, cover, photo, logoURI, vcardText, vcardFileName, landingURL, onC, safe } from "./demo-premium-core.js";

const LANG = document.documentElement.lang === "en" ? "en" : "es";
const LOGO = "/assets/directorio/logo-pdm-128.webp";

const T = {
  es: {
    demo: "DEMOSTRACIÓN", notReal: "Este no es un perfil real", other: "English", otherPath: "/en/demo-premium", otherLang: "en", wm: "DEMO",
    site: "El Podcast del Migrante", siteR: "Demostración", chip: "Demostración · Miniweb Premium",
    wa: "WhatsApp", call: "Llamar", mail: "Correo", demoTag: "demo", save: "Guardar contacto de demostración",
    demoBtn: "Botón de demostración: en esta página no realiza ninguna acción.", saved: "Se descargó un contacto ficticio de demostración.",
    about: "Sobre nosotros", aboutT: "{a} en {c}. Así se vería la miniweb de {n}: servicios, galería, video y botones de contacto en un solo lugar.",
    svc: "Servicios", gal: "Galería", galIll: "Imágenes ilustrativas", photoOf: "Foto {i} de {n}",
    vidT: "Video de presentación", vidCap: "Video ilustrativo · toca para reproducir", vidTag: "Video ilustrativo", pause: "Pausar", resume: "Reanudar",
    ctaK: "¿Te gusta cómo se ve?", ctaP: "Tu miniweb, tu tarjeta digital y tus códigos QR en una sola suscripción.", cta: "Quiero mi Miniweb Premium",
    note: "Generada por un representante de El Podcast del Migrante. No es un perfil verificado.",
    fic: "Los datos de contacto de esta demostración son ficticios: los botones no llaman ni envían mensajes.",
    until: "Demostración disponible hasta el {d}.",
    privacy: "Este enlace contiene solo el nombre comercial y opciones de diseño. Puede quedar en el historial de tu navegador, y cualquier persona con quien lo compartas podrá verlo.",
    expT: "Esta demostración ha caducado", expP: "Pide a tu representante una nueva demostración o conoce la Miniweb Premium.",
    invT: "Enlace de demostración no válido", invP: "El enlace está incompleto o fue modificado. Pide a tu representante un enlace nuevo o conoce la Miniweb Premium.",
    empT: "Demostración de Miniweb Premium", empP: "Esta página muestra las demostraciones personalizadas que preparan los representantes de El Podcast del Migrante. Escanea el código QR que te muestre tu representante.",
    sample: "Ejemplo genérico", sampleName: "Tu Negocio",
    lbClose: "Cerrar", lbPrev: "Foto anterior", lbNext: "Foto siguiente", lbOf: "{i} de {n}",
    ft: "Demostración de Miniweb Premium · El Podcast del Migrante",
    title: "Demo · {n} | Miniweb Premium", titleD: "Demo · Miniweb Premium | El Podcast del Migrante",
  },
  en: {
    demo: "DEMO", notReal: "This is not a real business profile", other: "Español", otherPath: "/demo-premium", otherLang: "es", wm: "DEMO",
    site: "El Podcast del Migrante", siteR: "Demo", chip: "Demo · Premium mini website",
    wa: "WhatsApp", call: "Call", mail: "Email", demoTag: "demo", save: "Save demo contact",
    demoBtn: "Demo button: it takes no action on this page.", saved: "A fictional demo contact was downloaded.",
    about: "About us", aboutT: "{a} in {c}. This is how the {n} mini website would look: services, gallery, video and contact buttons in one place.",
    svc: "Services", gal: "Gallery", galIll: "Illustrative images", photoOf: "Photo {i} of {n}",
    vidT: "Presentation video", vidCap: "Illustrative video · tap to play", vidTag: "Illustrative video", pause: "Pause", resume: "Resume",
    ctaK: "Like how it looks?", ctaP: "Your mini website, digital card and QR codes in one subscription.", cta: "I want my Premium mini website",
    note: "Created by an El Podcast del Migrante representative. This is not a verified profile.",
    fic: "The contact details in this demo are fictional: the buttons do not call or send messages.",
    until: "Demo available until {d}.",
    privacy: "This link only contains the business name and design choices. It may stay in your browser history, and anyone you share it with will be able to see it.",
    expT: "This demo has expired", expP: "Ask your representative for a new demo, or learn about the Premium mini website.",
    invT: "Invalid demo link", invP: "The link is incomplete or has been changed. Ask your representative for a new link, or learn about the Premium mini website.",
    empT: "Premium mini website demo", empP: "This page shows the custom demos prepared by El Podcast del Migrante representatives. Scan the QR code your representative shows you.",
    sample: "Generic example", sampleName: "Your Business",
    lbClose: "Close", lbPrev: "Previous photo", lbNext: "Next photo", lbOf: "{i} of {n}",
    ft: "Premium mini website demo · El Podcast del Migrante",
    title: "Demo · {n} | Premium mini website", titleD: "Demo · Premium mini website | El Podcast del Migrante",
  },
}[LANG];

const fmt = (s, o) => s.replace(/\{(\w)\}/g, (_, k) => (o[k] ?? ""));

/* Constructor de nodos: solo textContent y setAttribute (nunca HTML) */
function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") e.className = v;
    else if (k === "text") e.textContent = v;
    else if (k === "on") for (const [ev, fn] of Object.entries(v)) e.addEventListener(ev, fn);
    else e.setAttribute(k, v === true ? "" : String(v));
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(String(c)));
  return e;
}
const icon = (n) => h("span", { class: "ic i-" + n, "aria-hidden": "true" });

/* ---------- aviso breve ---------- */
let toastTimer;
function toast(msg) {
  const t = document.getElementById("dp-toast");
  t.textContent = msg;
  t.classList.add("on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("on"), 3400);
}

/* ---------- vCard ficticia: se genera y descarga en el propio dispositivo ---------- */
function downloadVcard(tpl) {
  const blob = new Blob([vcardText(tpl, LANG)], { type: "text/vcard;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = h("a", { href: url, download: vcardFileName(tpl), hidden: true });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  toast(T.saved);
}

/* ---------- visor de galería ---------- */
function openLightbox(items, start) {
  let i = start;
  const img = h("img", { alt: "" }), cap = h("figcaption"), count = h("span", { class: "c" });
  const prev = h("button", { type: "button", class: "lbb p", "aria-label": T.lbPrev }, icon("l"));
  const next = h("button", { type: "button", class: "lbb n", "aria-label": T.lbNext }, icon("r"));
  const close = h("button", { type: "button", class: "x", "aria-label": T.lbClose }, icon("x"));
  const d = h("dialog", { class: "dp-lb", "aria-label": T.gal }, close, count, h("figure", {}, img, cap), prev, next);
  const show = () => {
    img.src = items[i].src;
    img.alt = items[i].cap;
    cap.textContent = items[i].cap + " · " + T.galIll;
    count.textContent = fmt(T.lbOf, { i: i + 1, n: items.length });
    prev.disabled = i === 0;
    next.disabled = i === items.length - 1;
  };
  prev.addEventListener("click", () => { if (i > 0) { i--; show(); } });
  next.addEventListener("click", () => { if (i < items.length - 1) { i++; show(); } });
  close.addEventListener("click", () => d.close());
  d.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft") { e.preventDefault(); prev.click(); }
    if (e.key === "ArrowRight") { e.preventDefault(); next.click(); }
  });
  d.addEventListener("close", () => d.remove());
  document.body.append(d);
  show();
  d.showModal();
  close.focus();
}

/* ---------- video ilustrativo (secuencia de las fotos de la galería) ---------- */
function videoSection(view) {
  const box = h("div", { class: "vid" });
  const facade = h("button", { type: "button", class: "vfac" },
    h("img", { src: view.coverSrc, alt: "" }), h("span", { class: "pl" }, icon("play")), h("span", { class: "vc" }, T.vidCap));
  facade.addEventListener("click", () => {
    const sl = h("div", { class: "sl" });
    sl.style.setProperty("--dur", "12s");
    view.gallery.forEach((g, i) => {
      const im = h("img", { src: g.src, alt: "" });
      im.style.animationDelay = i * 3 + "s";
      sl.append(im);
    });
    const pp = h("button", { type: "button", class: "pp", "aria-label": T.pause }, icon("pause"));
    pp.addEventListener("click", () => {
      const paused = sl.classList.toggle("paused");
      pp.replaceChildren(icon(paused ? "play" : "pause"));
      pp.setAttribute("aria-label", paused ? T.resume : T.pause);
    });
    sl.append(h("span", { class: "tg" }, T.vidTag), pp, h("div", { class: "cap" }, h("b", {}, view.name), h("span", {}, view.activity)), h("i", { class: "bar" }));
    box.replaceChildren(sl);
    pp.focus();
  });
  box.append(facade);
  return h("div", { class: "sec" }, h("h2", {}, T.vidT), box);
}

/* ---------- miniweb ---------- */
function miniweb(view) {
  const mw = h("div", { class: "mw" });
  mw.style.setProperty("--p", view.p);
  mw.style.setProperty("--a", view.s);
  mw.style.setProperty("--pt", onC(view.p));
  mw.style.setProperty("--at", onC(view.s));
  mw.style.setProperty("--pd", safe(view.p));

  const demoButton = (cls, ic, label) => {
    const b = h("button", { type: "button", class: "b " + cls, "aria-disabled": "true" }, icon(ic), label, h("span", { class: "tag" }, T.demoTag));
    b.addEventListener("click", () => toast(T.demoBtn));
    return b;
  };
  const save = h("button", { type: "button", class: "b a" }, icon("save"), T.save);
  save.addEventListener("click", () => downloadVcard(view.tpl));

  const gal = h("div", { class: "gal" });
  view.gallery.forEach((g, i) => {
    const b = h("button", { type: "button", "aria-label": g.cap + " · " + fmt(T.photoOf, { i: i + 1, n: view.gallery.length }) }, h("img", { src: g.src, alt: "", loading: "lazy" }));
    b.addEventListener("click", () => openLightbox(view.gallery, i));
    gal.append(b);
  });

  mw.append(
    h("div", { class: "site" }, h("img", { src: LOGO, alt: "" }), T.site, h("span", {}, T.siteR)),
    h("div", { class: "cov" }, h("img", { src: view.coverSrc, alt: "" })),
    h("div", { class: "in" },
      h("div", { class: "id" },
        h("img", { class: "logo", src: view.logoSrc, alt: "" }),
        h("div", {},
          h("span", { class: "lbl" }, T.chip),
          h(view.sample ? "p" : "h1", { class: view.sample ? "h1" : null }, view.name),
          h("p", { class: "act" }, view.activity),
          h("p", { class: "plc" }, icon("pin"), view.city))),
      h("div", { class: "acts" }, demoButton("p", "wa", T.wa), demoButton("", "call", T.call), demoButton("", "mail", T.mail), save),
      h("div", { class: "sec" }, h("h2", {}, T.about), h("p", {}, fmt(T.aboutT, { a: view.activity, c: view.city, n: view.name }))),
      h("div", { class: "sec" }, h("h2", {}, T.svc), h("ul", { class: "svc" }, view.services.map((s) => h("li", {}, h("i", { "aria-hidden": "true" }, "✓"), s)))),
      h("div", { class: "sec" }, h("h2", {}, T.gal), gal, h("p", { class: "ill" }, T.galIll)),
      videoSection(view)),
    h("div", { class: "ft" }, h("img", { src: LOGO, alt: "" }), h("span", {}, T.ft)));
  return mw;
}

function viewFrom(d) {
  const tpl = d.tpl;
  return {
    tpl, sample: !!d.sample, name: d.name, activity: d.cat[LANG], city: d.city[LANG], p: d.p, s: d.s,
    services: d.services.map((i) => tpl[LANG].svc[i]),
    coverSrc: cover(tpl, d.p, d.s), logoSrc: logoURI(d.name, d.p, d.s),
    gallery: [0, 1, 2, 3].map((i) => ({ src: photo(tpl, i, d.p, d.s), cap: tpl[LANG].cap[i] })),
  };
}

/* Ejemplo genérico (plantilla personalizada) para los avisos: nunca usa los datos del enlace */
function sampleView() {
  const tpl = tplById("custom");
  return viewFrom({ tpl, sample: true, name: T.sampleName, cat: tpl.cat[0], city: { es: "Canadá", en: "Canada" }, p: tpl.c[0], s: tpl.c[1], services: tpl.es.svc.map((_, i) => i) });
}

/* Barra fija: el botón de conversión siempre visible mientras se recorre la miniweb */
function stickyCta() {
  return h("div", { class: "dp-sticky" }, h("a", { class: "dp-btn", href: landingURL(LANG, "qr_segundo_dispositivo"), "data-cta": "sticky" }, T.cta));
}

function cta() {
  return h("section", { class: "dp-cta", "aria-labelledby": "dp-cta-k" },
    h("h2", { class: "k", id: "dp-cta-k" }, T.ctaK), h("p", {}, T.ctaP),
    h("a", { class: "dp-btn", href: landingURL(LANG, "qr_segundo_dispositivo"), "data-cta": "landing" }, T.cta));
}

function render() {
  const res = parseDemo(location.hash);
  const wrap = document.getElementById("dp-main");
  const parts = [];
  const lang = document.querySelector(".dp-lang");
  lang.setAttribute("href", T.otherPath + (res.status === "ok" ? location.hash : ""));
  if (res.status === "ok") {
    const view = viewFrom(res.data);
    document.title = fmt(T.title, { n: view.name });
    parts.push(miniweb(view), cta(),
      h("div", { class: "dp-info" },
        h("p", {}, h("strong", {}, T.note)), h("p", {}, T.fic),
        h("p", {}, fmt(T.until, { d: new Intl.DateTimeFormat(LANG === "es" ? "es-CA" : "en-CA", { dateStyle: "long" }).format(new Date(res.data.expires)) })),
        h("p", {}, T.privacy)), stickyCta());
  } else {
    document.title = T.titleD;
    const [tt, pp] = res.status === "expired" ? [T.expT, T.expP] : res.status === "invalid" ? [T.invT, T.invP] : [T.empT, T.empP];
    parts.push(h("section", { class: "dp-notice", "data-state": res.status, role: res.status === "empty" ? null : "alert" }, h("h1", {}, tt), h("p", {}, pp)),
      cta(), h("div", { class: "dp-info" }, h("p", {}, h("strong", {}, T.sample)), h("p", {}, T.note)), miniweb(sampleView()));
  }
  wrap.replaceChildren(...parts);
  document.body.dataset.state = res.status;
}

document.querySelector(".dp-wm").setAttribute("data-t", T.wm);
window.addEventListener("hashchange", () => { render(); window.scrollTo(0, 0); });
render();
