/* =========================================================================
  herramientas-centro.js — Centro de Herramientas Comerciales (OT-005, Fase A)
  Herramienta PRIVADA del panel: admin.podcastdelmigrante.com/herramientas

  - Pinta el catálogo (herramientas-catalogo.js) con estados y filtros.
  - Landing ES/EN: abrir, copiar y compartir con los UTM aprobados.
  - QR de la landing: vista ampliada y descarga en PNG, SVG y hoja imprimible.
    Se generan en el navegador con qrcode-generator (ya publicado en el panel).

  Sin red (CSP connect-src 'none'), sin cookies ni almacenamiento, sin datos
  de clientes y sin HTML construido con texto: todo se crea con el DOM.
========================================================================= */
import { LANDINGS, STATES, TOOLS, landingLink, shortLink } from "./herramientas-catalogo.js";

/* global qrcode */
qrcode.stringToBytes = qrcode.stringToBytesFuncs["UTF-8"];

const $ = (id) => document.getElementById(id);
const SVGNS = "http://www.w3.org/2000/svg";
const QR_MARGIN = 4;

/* ---------- utilidades DOM ---------- */
function el(tag, attrs, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") n.className = v;
    else if (k === "text") n.textContent = v;
    else n.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids) if (k) n.append(k);
  return n;
}
function svg(tag, attrs) {
  const n = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs || {})) n.setAttribute(k, v);
  return n;
}

/* ---------- iconos (trazos simples, sin texto) ---------- */
const ICONS = {
  link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  qr: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 18h2v2h-2zM14 18h2M18 14h2",
  demo: "M3 5h18v12H3zM8 21h8M12 17v4",
  phone: "M7 2h10v20H7zM11 18h2",
  pres: "M3 4h18v12H3zM12 16v4M8 20h8",
  ad: "M4 9v6h4l7 4V5L8 9zM19 9a3 3 0 0 1 0 6",
  calc: "M5 2h14v20H5zM8 6h8M8 11h2M12 11h2M8 15h2M12 15h2M16 11v6",
  learn: "M2 8l10-5 10 5-10 5zM6 10v5c3 2 9 2 12 0v-5",
  prop: "M6 2h9l5 5v15H6zM14 2v6h6M9 13h8M9 17h6",
  plus: "M12 5v14M5 12h14",
};
function icon(name) {
  const s = svg("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true", focusable: "false" });
  s.append(svg("path", { d: ICONS[name] || ICONS.plus }));
  return s;
}

/* ---------- aviso breve ---------- */
let toastTimer;
function say(msg) {
  const t = $("toast");
  t.textContent = msg;
  t.classList.add("is-on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("is-on"), 2600);
}

/* ---------- copiar y compartir ---------- */
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    say("Enlace copiado");
  } catch {
    window.prompt("Copie el enlace:", text);
  }
}
async function share(lang) {
  const url = landingLink(lang, "compartir");
  if (navigator.share) {
    try {
      await navigator.share({ title: "Miniweb Premium · El Podcast del Migrante", url });
      return;
    } catch (e) {
      if (e && e.name === "AbortError") return;
    }
  }
  await copyText(url);
}

/* ---------- QR ---------- */
function qrMatrix(text) {
  const q = qrcode(0, "M");
  q.addData(text, "Byte");
  q.make();
  const n = q.getModuleCount();
  const rows = [];
  for (let r = 0; r < n; r++) {
    const row = [];
    for (let c = 0; c < n; c++) row.push(q.isDark(r, c));
    rows.push(row);
  }
  return rows;
}
function qrPath(m) {
  let d = "";
  m.forEach((row, r) => row.forEach((on, c) => { if (on) d += `M${c} ${r}h1v1h-1z`; }));
  return d;
}
function qrSvgElement(m, label) {
  const n = m.length, t = n + QR_MARGIN * 2;
  const s = svg("svg", { viewBox: `-${QR_MARGIN} -${QR_MARGIN} ${t} ${t}`, role: "img", "aria-label": label, "shape-rendering": "crispEdges" });
  s.append(svg("rect", { x: -QR_MARGIN, y: -QR_MARGIN, width: t, height: t, fill: "#fff" }));
  s.append(svg("path", { d: qrPath(m), fill: "#000" }));
  return s;
}
function qrSvgText(m) {
  const n = m.length, t = n + QR_MARGIN * 2;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="${SVGNS}" viewBox="0 0 ${t} ${t}" width="${t * 10}" height="${t * 10}" shape-rendering="crispEdges"><rect width="${t}" height="${t}" fill="#fff"/><path transform="translate(${QR_MARGIN} ${QR_MARGIN})" d="${qrPath(m)}" fill="#000"/></svg>\n`;
}
function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = el("a", { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
const fileBase = (lang) => `qr-miniweb-premium-${lang}`;

let qrLang = "es";
function renderQr() {
  const l = LANDINGS.find((x) => x.lang === qrLang);
  const url = landingLink(qrLang, "qr");
  $("qrTitle").textContent = `Código QR · ${l.title}`;
  $("qrBox").replaceChildren(qrSvgElement(qrMatrix(url), `Código QR de la ${l.title.toLowerCase()}`));
  $("qrUrl").textContent = url;
  for (const b of document.querySelectorAll("[data-qrlang]")) b.setAttribute("aria-pressed", String(b.dataset.qrlang === qrLang));
}
function openQr(lang) {
  qrLang = lang;
  renderQr();
  const d = $("qrDialog");
  if (typeof d.showModal === "function") d.showModal();
  else d.setAttribute("open", "");
}
function closeQr() {
  const d = $("qrDialog");
  if (typeof d.close === "function") d.close();
  else d.removeAttribute("open");
}
function downloadPng() {
  const m = qrMatrix(landingLink(qrLang, "qr"));
  const scale = 16, t = m.length + QR_MARGIN * 2;
  const c = document.createElement("canvas");
  c.width = c.height = t * scale;
  const g = c.getContext("2d");
  g.fillStyle = "#fff";
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = "#000";
  m.forEach((row, r) => row.forEach((on, col) => { if (on) g.fillRect((col + QR_MARGIN) * scale, (r + QR_MARGIN) * scale, scale, scale); }));
  c.toBlob((b) => { if (b) { download(b, fileBase(qrLang) + ".png"); say("PNG descargado"); } }, "image/png");
}
function downloadSvg() {
  download(new Blob([qrSvgText(qrMatrix(landingLink(qrLang, "qr")))], { type: "image/svg+xml" }), fileBase(qrLang) + ".svg");
  say("SVG descargado");
}
function printSheet() {
  const l = LANDINGS.find((x) => x.lang === qrLang);
  const es = qrLang === "es";
  const url = landingLink(qrLang, "qr");
  const sheet = $("printSheet");
  sheet.replaceChildren(
    el("div", { class: "ctr-print__brand" }, el("img", { src: "/img/logo.png", alt: "", width: "72", height: "72" }), el("p", { text: "El Podcast del Migrante · eRadio Global Corp." })),
    el("h1", { class: "ctr-print__title", text: es ? "Su negocio, con una Miniweb Premium" : "Your business, with a Premium Mini Website" }),
    el("p", { class: "ctr-print__lead", text: es ? "Escanee el código con la cámara de su celular para ver todos los detalles." : "Scan the code with your phone camera to see all the details." }),
    el("div", { class: "ctr-print__qr" }, qrSvgElement(qrMatrix(url), l.title)),
    el("p", { class: "ctr-print__url", text: shortLink(qrLang) }),
  );
  closeQr();
  window.print();
}

/* ---------- landing ES/EN ---------- */
function renderLandings() {
  $("landings").replaceChildren(...LANDINGS.map((l) => {
    const open = el("a", { class: "btn btn--primary", href: landingLink(l.lang, "enlace"), target: "_blank", rel: "noopener", text: "Abrir" });
    const copy = el("button", { type: "button", class: "btn btn--outline", text: "Copiar" });
    copy.addEventListener("click", () => copyText(landingLink(l.lang, "enlace")));
    const shr = el("button", { type: "button", class: "btn btn--outline", text: "Compartir" });
    shr.addEventListener("click", () => share(l.lang));
    const qr = el("button", { type: "button", class: "btn btn--outline", text: "Ver código QR" });
    qr.addEventListener("click", () => openQr(l.lang));
    return el("article", { class: "ctr-lang", lang: l.lang },
      el("div", { class: "ctr-lang__head" }, el("span", { class: "ctr-lang__code", text: l.code, "aria-hidden": "true" }), el("div", {}, el("h3", { class: "ctr-h3", text: l.title }), el("p", { class: "ctr-lang__url", text: shortLink(l.lang) }))),
      el("div", { class: "ctr-actions", lang: "es" }, open, copy, shr, qr),
    );
  }));
}

/* ---------- catálogo ---------- */
let filter = "todas";
function toolCard(t) {
  const head = el("div", { class: "ctr-tool__head" }, el("span", { class: "ctr-tool__icon" }, icon(t.icon)), el("span", { class: `chip chip--${t.st}`, text: STATES[t.st] }));
  const li = el("li", { class: `ctr-tool ctr-tool--${t.st}`, "data-id": t.id },
    head,
    el("h3", { class: "ctr-h3", text: t.title }),
    el("p", { class: "ctr-tool__desc", text: t.desc }),
    t.note ? el("p", { class: "ctr-tool__note", text: t.note }) : null,
  );
  const a = t.action;
  if (a && t.st === "ok") {
    let btn;
    if (a.kind === "link" || a.kind === "anchor") btn = el("a", { class: "btn btn--primary ctr-tool__btn", href: a.href, text: a.label });
    else if (a.kind === "qr") {
      btn = el("button", { type: "button", class: "btn btn--primary ctr-tool__btn", text: a.label });
      btn.addEventListener("click", () => openQr(a.lang));
    }
    if (btn) li.append(btn);
  }
  return li;
}
function renderTools() {
  const list = TOOLS.filter((t) => filter === "todas" || t.st === filter);
  const items = list.map(toolCard);
  if (filter === "todas") {
    items.push(el("li", { class: "ctr-tool ctr-tool--slot" },
      el("div", { class: "ctr-tool__head" }, el("span", { class: "ctr-tool__icon" }, icon("plus"))),
      el("h3", { class: "ctr-h3", text: "Espacio para un nuevo módulo" }),
      el("p", { class: "ctr-tool__desc", text: "Cada herramienta nueva se añade como una tarjeta más, con su estado, sin cambiar la estructura del Centro." }),
    ));
  }
  $("tools").replaceChildren(...items);
  $("toolsEmpty").hidden = items.length > 0;
  for (const b of document.querySelectorAll("[data-f]")) b.setAttribute("aria-pressed", String(b.dataset.f === filter));
}
function renderCounts() {
  const n = (st) => TOOLS.filter((t) => t.st === st).length;
  $("cOk").textContent = n("ok");
  $("cDev").textContent = n("dev");
  $("cPlan").textContent = n("plan");
}

/* ---------- inicio ---------- */
renderCounts();
renderLandings();
renderTools();
for (const b of document.querySelectorAll("[data-f]")) b.addEventListener("click", () => { filter = b.dataset.f; renderTools(); });
for (const b of document.querySelectorAll("[data-qrlang]")) b.addEventListener("click", () => { qrLang = b.dataset.qrlang; renderQr(); });
$("dlPng").addEventListener("click", downloadPng);
$("dlSvg").addEventListener("click", downloadSvg);
$("dlPrint").addEventListener("click", printSheet);
$("qrClose").addEventListener("click", closeQr);
$("qrDialog").addEventListener("click", (e) => { if (e.target === e.currentTarget) closeQr(); });
