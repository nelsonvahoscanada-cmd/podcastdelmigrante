/*
  herramientas-propuesta.js — Generador de Propuestas Comerciales
  (OT-005, Fase C1). Herramienta PRIVADA del panel:
  admin.podcastdelmigrante.com/herramientas/propuesta (Cloudflare Access +
  verificación del JWT y ADMIN_EMAILS en src/index.js, como todo el panel).

  - Diseño de seis páginas aprobado por Dirección el 12-12-2026.
  - Dos formas de uso: con los datos de Miniweb Live Demo (traspaso directo
    entre pestañas, js/propuesta-puente.js) o de forma independiente.
  - PDF tamaño carta con la impresión del propio navegador (D4): sin
    librerías de PDF, sin servidor y sin compartir archivos desde aquí.
  - Todo vive en la memoria de esta pestaña: sin red, sin cookies, sin
    almacenamiento, sin registros. La interfaz se construye con el DOM
    (nunca con HTML en texto) y los colores se aplican por CSSOM, de modo
    que la CSP estricta de la página no necesita estilos en línea.
*/
import * as C from "/js/propuesta-core.js";
import * as PD from "/js/demo-premium-core.js";
import { receiveFromDemo, imageToBlob } from "/js/propuesta-puente.js";

const $ = (s) => document.querySelector(s);
const SVGNS = "http://www.w3.org/2000/svg";

/* el("p", {class, text, attrs…, css:{"--x": v}}, …hijos) */
function el(tag, props, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === "class") n.className = v;
    else if (k === "text") n.textContent = v;
    else if (k === "css") for (const [p, x] of Object.entries(v)) n.style.setProperty(p, x);
    else n.setAttribute(k, v === true ? "" : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) n.append(c);
  return n;
}

/* =================== estado (solo en memoria) =================== */
const SLOTS = [["logo", "Logo o foto"], ["cover", "Portada"], ["g0", "Galería 1"], ["g1", "Galería 2"], ["g2", "Galería 3"]];
const AUTO = ["activity", "city", "desc", "services", "p", "a"]; // se rellenan con la plantilla mientras no se editen
let S;
function fresh(lang = "es") {
  const tpl = PD.TPL[0].id, d = C.templateDefaults(tpl, lang);
  return {
    raw: { lang, kind: "empresa", tpl, name: "", demoConsent: false, activity: d.activity, city: d.city, desc: d.desc, services: d.services.join("\n"), p: d.p, a: d.a, share: null, pages: { p4: true, p6: true }, rep: { nombre: "", cargo: "", telefono: "", correo: "" } },
    touched: new Set(), img: {}, source: "manual",
  };
}
S = fresh();
const model = () => C.normalize({ ...S.raw, services: S.raw.services });

/* =================== imágenes =================== */
const MAX_UPLOAD = 25 * 1024 * 1024;
function setImg(slot, blob) {
  if (S.img[slot]) URL.revokeObjectURL(S.img[slot].url);
  S.img[slot] = blob ? { blob, url: URL.createObjectURL(blob) } : null;
}
/* Comprueba el tipo y el tamaño, decodifica y vuelve a codificar (sin
   metadatos). Devuelve un Blob o null. */
async function safeImage(blob, slot) {
  if (!(blob instanceof Blob) || !C.isImageType(blob.type) || !blob.size || blob.size > MAX_UPLOAD) return null;
  const tmp = URL.createObjectURL(blob);
  try {
    const out = await imageToBlob(tmp, { type: slot === "logo" ? "image/png" : "image/jpeg" });
    return out && out.size <= C.MAX_IMAGE_BYTES ? out : null;
  } finally { URL.revokeObjectURL(tmp); }
}
const tplObj = (m) => PD.tplById(m.tpl);
const imgSrc = (m, slot) => {
  if (S.img[slot]) return S.img[slot].url;
  if (slot === "logo") return PD.logoURI(m.name || PD.initials(""), m.p, m.a);
  if (slot === "cover") return PD.cover(tplObj(m), m.p, m.a);
  return PD.photo(tplObj(m), Number(slot.slice(1)), m.p, m.a);
};

/* =================== QR (SVG vectorial) =================== */
qrcode.stringToBytes = qrcode.stringToBytesFuncs["UTF-8"];
const QR_CACHE = new Map();
function qrPath(text, ecl) {
  const key = ecl + "|" + text;
  if (QR_CACHE.has(key)) return QR_CACHE.get(key);
  const q = qrcode(0, ecl); q.addData(text, "Byte"); q.make();
  const n = q.getModuleCount(); let d = "";
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
  const v = { n, d }; QR_CACHE.set(key, v); return v;
}
function qrSVG(text, label, cls, ecl = "M") {
  const { n, d } = qrPath(text, ecl);
  const s = document.createElementNS(SVGNS, "svg");
  s.setAttribute("viewBox", `-4 -4 ${n + 8} ${n + 8}`); s.setAttribute("role", "img"); s.setAttribute("aria-label", label);
  s.setAttribute("shape-rendering", "crispEdges"); s.setAttribute("class", "pg-qr " + (cls || "")); s.dataset.qr = text;
  const bg = document.createElementNS(SVGNS, "rect");
  for (const [k, v] of [["x", -4], ["y", -4], ["width", n + 8], ["height", n + 8], ["fill", "#fff"]]) bg.setAttribute(k, v);
  const p = document.createElementNS(SVGNS, "path"); p.setAttribute("d", d); p.setAttribute("fill", "#000");
  s.append(bg, p); return s;
}

/* =================== páginas =================== */
function frame(m, tx, id, plan, ctx, ...body) {
  const pg = el("article", { class: "pg pg-" + id, "data-page": id, lang: m.lang, "aria-label": C.fmt(tx.page, { i: plan.num[id], n: plan.total }),
    css: { "--cp": m.p, "--ca": m.a, "--cpt": PD.onC(m.p), "--cps": PD.mix(m.p, "#ffffff", 0.82) } },
    el("header", { class: "pg-head" }, el("img", { src: "/img/logo.png", alt: "" }),
      el("p", {}, el("strong", { text: tx.org }), tx.corp, el("br"), tx.sub), el("span", { class: "pg-demo", text: tx.demo })),
    ...body,
    el("footer", { class: "pg-foot" }, el("span", { text: C.fmt(tx.foot, { n: ctx.name, d: ctx.dShort }) }), el("span", { text: C.fmt(tx.page, { i: plan.num[id], n: plan.total }) })));
  return pg;
}
const kicker = (t) => el("p", { class: "pg-k", text: t });
const secHead = (tx, plan, id, k, t, l) => el("div", { class: "pg-sec" }, kicker(`${plan.sec[id]} · ${k}`), el("h2", { class: "pg-h2", text: t }), l && el("p", { class: "pg-lead2", text: l }));
const tag = (t, cls = "") => el("span", { class: "pg-tag " + cls, text: t });

function page1(m, tx, plan, ctx) {
  const t = tplObj(m);
  return frame(m, tx, "p1", plan, ctx,
    el("div", { class: "pg-cover-text" }, kicker(tx.p1k), el("h1", { class: "pg-h1" }, tx.p1t[0], el("br"), tx.p1t[1]), el("p", { class: "pg-lead", text: tx.p1l })),
    el("div", { class: "pg-hero" }, el("img", { src: imgSrc(m, "cover"), alt: C.fmt(tx.coverAlt, { a: t[m.lang].n.toLowerCase() }) }), !S.img.cover && tag(tx.illImg, "pg-tag--on")),
    el("div", { class: "pg-for" }, el("img", { class: "pg-logo", src: imgSrc(m, "logo"), alt: C.fmt(tx.logoAlt, { n: ctx.name }) }),
      el("div", {}, el("p", { class: "pg-mut", text: tx.prepFor }), el("p", { class: "pg-name", text: ctx.name }),
        el("p", { class: "pg-sub", text: [m.activity, C.placeLong(m.city, m.lang)].filter(Boolean).join(" · ") }))),
    el("div", { class: "pg-meta" },
      el("div", {}, el("p", { class: "pg-mut", text: tx.prepBy }), el("p", { class: "pg-b", text: ctx.rep }), m.rep.cargo && el("p", { class: "pg-mut", text: m.rep.cargo })),
      el("div", {}, el("p", { class: "pg-mut", text: tx.date }), el("p", { class: "pg-b", text: ctx.dLong })),
      el("div", {}, el("p", { class: "pg-mut", text: tx.lang }), el("p", { class: "pg-b", text: tx.langV }))));
}

function page2(m, tx, plan, ctx) {
  const t = tplObj(m), svcs = m.services.length ? m.services : t[m.lang].svc.slice(0, 4);
  const act = t[m.lang].n.toLowerCase();
  return frame(m, tx, "p2", plan, ctx,
    secHead(tx, plan, "p2", tx.p2k, tx.p2t, tx.p2l),
    el("div", { class: "pg-row" },
      el("div", { class: "pg-phone" },
        el("div", { class: "pg-phone__cov" }, el("img", { src: imgSrc(m, "cover"), alt: "" }), el("img", { class: "pg-phone__logo", src: imgSrc(m, "logo"), alt: "" })),
        el("div", { class: "pg-phone__in" },
          el("p", { class: "pg-phone__name", text: ctx.name }),
          el("p", { class: "pg-phone__sub", text: [m.activity, m.city].filter(Boolean).join(" · ") }),
          el("div", { class: "pg-phone__btns" }, el("span", { class: "on", text: tx.call }), el("span", { text: tx.wa }), el("span", { text: tx.mail })),
          m.desc && el("p", { class: "pg-phone__desc", text: m.desc }),
          el("ul", { class: "pg-phone__svc" }, svcs.map((s) => el("li", {}, el("i"), s))),
          el("div", { class: "pg-phone__gal" }, ["g0", "g1", "g2"].map((g) => el("img", { src: imgSrc(m, g), alt: "" }))))),
      el("div", { class: "pg-feats" },
        tx.p2f.map(([h, p]) => el("div", { class: "pg-feat" }, el("p", { class: "pg-b", text: h }), el("p", { text: C.fmt(p, { a: act }) }))),
        el("p", { class: "pg-note" }, tag(tx.ill), " ", tx.p2n))));
}

function page3(m, tx, plan, ctx) {
  const c = C.demoContact(m), qp = ctx.qr;
  const web = qp.mode === "demo"
    ? [tx.qrDemoT, C.fmt(tx.qrDemoP, { d: C.dateLong(qp.expires, m.lang) })]
    : [tx.qrLandT, tx.qrLandP];
  return frame(m, tx, "p3", plan, ctx,
    secHead(tx, plan, "p3", tx.p3k, tx.p3t, tx.p3l),
    el("div", { class: "pg-vc" }, el("img", { class: "pg-logo pg-logo--s", src: imgSrc(m, "logo"), alt: "" }),
      el("div", { class: "pg-vc__in" },
        el("p", { class: "pg-vc__name" }, c.given, " ", el("span", { class: "pg-demo pg-demo--s", text: tx.demoShort })),
        el("p", { class: "pg-mut", text: [c.title, c.org].filter(Boolean).join(" · ") }),
        el("p", { class: "pg-vc__ct" }, c.phone, el("br"), c.email, el("br"), C.placeLong(c.city, m.lang))),
      tag(tx.fict, "pg-tag--top")),
    el("p", { class: "pg-note", text: C.fmt(tx.p3n, { fn: c.fn }) }),
    el("div", { class: "pg-qrs" },
      el("div", { class: "pg-qrbox", "data-qr-kind": qp.mode }, qrSVG(qp.web, web[0], "pg-qr--l"), el("div", {}, el("p", { class: "pg-b pg-b--l", text: web[0] }), el("p", { text: web[1] }))),
      el("div", { class: "pg-qrbox", "data-qr-kind": "vcard" }, qrSVG(ctx.vcard, tx.qrVcT, "pg-qr--l", "L"), el("div", {}, el("p", { class: "pg-b pg-b--l", text: tx.qrVcT }), el("p", { text: tx.qrVcP })))),
    el("div", { class: "pg-uses" }, tx.p3u.map(([h, p]) => el("div", {}, el("p", { class: "pg-b", text: h }), el("p", { text: p })))));
}

function page4(m, tx, plan, ctx) {
  const w = [78, 34, 46, 22];
  return frame(m, tx, "p4", plan, ctx,
    secHead(tx, plan, "p4", tx.p4k, tx.p4t),
    el("div", { class: "pg-cols3" }, tx.p4c.map(([h, p]) => el("div", {}, el("p", { class: "pg-b pg-b--l", text: h }), el("p", { text: p })))),
    el("div", { class: "pg-report" },
      el("div", { class: "pg-report__h" }, el("p", { class: "pg-b", text: tx.p4r }), tag(tx.ill)),
      tx.p4rows.map((r, i) => el("div", { class: "pg-bar" }, el("span", { text: r }), el("i", { class: "w" + w[i] }))),
      el("p", { class: "pg-note", text: tx.p4rn })),
    el("div", { class: "pg-trans" }, el("p", { class: "pg-b", text: tx.p4tt }), el("p", { text: C.CONDITIONS[m.lang].noGuarantee })));
}

function page5(m, tx, plan, ctx) {
  const K = C.CONDITIONS[m.lang];
  return frame(m, tx, "p5", plan, ctx,
    secHead(tx, plan, "p5", tx.p5k, tx.p5t),
    el("div", { class: "pg-row" },
      el("div", { class: "pg-price" }, el("p", { class: "pg-b", text: tx.plan }), el("p", { class: "pg-price__n", text: K.price }), el("p", { text: K.per }),
        el("p", { class: "pg-price__t", text: C.fmt(tx.p5terms, { commit: K.commit, month13: K.month13, cancel: K.cancel }) }),
        el("p", { class: "pg-price__f", text: tx.p5full })),
      el("div", { class: "pg-inc" }, tx.p5inc.map(([h, l]) => el("div", {}, el("p", { class: "pg-b", text: h }), el("ul", {}, l.map((x) => el("li", { text: x }))))))),
    el("div", {}, el("p", { class: "pg-b pg-b--l pg-how", text: tx.p5how }),
      el("div", { class: "pg-steps" }, tx.p5s.map(([h, p], i) => el("div", {}, el("span", { class: "pg-step__n", text: String(i + 1).padStart(2, "0") }), el("div", {}, el("p", { class: "pg-b", text: h }), el("p", { text: p })))))),
    el("div", { class: "pg-qrs" },
      el("div", { class: "pg-qrbox", "data-qr-kind": "landing" }, qrSVG(ctx.qr.landing, tx.p5qrT, "pg-qr--m"), el("div", {}, el("p", { class: "pg-b pg-b--l", text: tx.p5qrT }), el("p", { text: C.fmt(tx.p5qrP, { noPay: K.noPay }) }))),
      el("div", { class: "pg-rep" }, el("p", { class: "pg-k", text: tx.p5rep }), el("p", { class: "pg-b pg-b--l", text: ctx.rep }),
        m.rep.cargo && el("p", { class: "pg-mut", text: m.rep.cargo }),
        el("p", { text: [m.rep.telefono || tx.repTel, m.rep.correo || tx.repMail].join(" · ") }))),
    plan.guaranteeOnP5 && el("p", { class: "pg-note pg-guar", "data-guarantee": "p5", text: K.noGuarantee }));
}

function page6(m, tx, plan, ctx) {
  const c = C.demoContact(m), qp = ctx.qr, t = tplObj(m);
  return frame(m, tx, "p6", plan, ctx,
    secHead(tx, plan, "p6", tx.p6k, tx.p6t, tx.p6l[qp.mode]),
    el("div", { class: "pg-cards" },
      el("div", { class: "pg-card" },
        el("div", { class: "pg-card__id" }, el("img", { class: "pg-logo pg-logo--xs", src: imgSrc(m, "logo"), alt: "" }),
          el("div", {}, el("p", { class: "pg-card__name", text: ctx.name }), el("p", { class: "pg-mut", text: [m.activity || t[m.lang].n, m.city].filter(Boolean).join(" · ") }))),
        el("div", { class: "pg-card__ct" }, el("p", { class: "pg-b", text: c.fn }), el("p", { text: [c.title, c.phone].filter(Boolean).join(" · ") })),
        el("div", { class: "pg-card__band" })),
      el("div", { class: "pg-card pg-card--back" },
        el("div", { "data-qr-kind": qp.mode }, qrSVG(qp.web, tx.p6q[qp.mode], "pg-qr--s"), el("p", { text: tx.p6q[qp.mode] })),
        el("div", { "data-qr-kind": "vcard" }, qrSVG(ctx.vcard, tx.p6save, "pg-qr--s", "L"), el("p", { text: tx.p6save })))),
    el("p", { class: "pg-note pg-center", text: tx.p6dim }),
    el("div", { class: "pg-avail" }, el("p", { class: "pg-b", text: tx.p6avT }), el("p", { text: tx.p6av })),
    el("div", { class: "pg-next" }, el("p", {}, el("strong", { text: tx.p6nextT }), C.fmt(tx.p6next, { p: plan.num.p5, r: ctx.rep })), el("p", { class: "pg-mut", text: C.shortLanding(m.lang) })));
}
const BUILD = { p1: page1, p2: page2, p3: page3, p4: page4, p5: page5, p6: page6 };

/* =================== render =================== */
let raf = 0;
const schedule = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(render); };
function render() {
  const m = model(), tx = C.texts(m.lang, m.kind), plan = C.pagePlan(m.pages), now = Date.now();
  const ctx = {
    name: m.name || (m.lang === "en" ? "[CLIENT NAME]" : "[NOMBRE DEL CLIENTE]"),
    rep: m.rep.nombre || tx.repName, dLong: C.dateLong(now, m.lang), dShort: C.dateShort(now, m.lang),
    qr: C.qrPlan(m, now), vcard: C.vcardText(m),
  };
  const doc = $("#doc");
  doc.replaceChildren(...plan.ids.map((id) => el("div", { class: "pg-wrap" }, BUILD[id](m, tx, plan, ctx))));
  fit();
  $("#prevInfo").textContent = `${plan.total} páginas · carta · ${m.lang === "en" ? "English" : "Español"}`;
  renderIssues(m, ctx.qr);
  renderErrors(m);
}
function fit() {
  const doc = $("#doc"), w = doc.clientWidth;
  if (!w) return;
  const s = Math.min(1, w / 816);
  doc.style.setProperty("--s", String(s));
}
new ResizeObserver(fit).observe($("#doc"));

function renderIssues(m, qp) {
  const out = [];
  for (const k of C.readyIssues(m)) out.push(["warn", { nombre: "Escriba el nombre del cliente.", repNombre: "Falta el nombre del representante.", repContacto: "Falta el teléfono o el correo del representante." }[k]]);
  if (m.kind === "persona") out.push(["info", "Persona natural: los QR llevan a la página oficial y a la vCard de demostración; el enlace no contiene datos personales."]);
  else if (qp.mode === "landing" && !m.demoConsent) out.push(["info", "Sin autorización para el enlace de demostración: el QR llevará a la página oficial, rotulado como tal."]);
  else if (qp.mode === "landing" && m.name) out.push(["info", "El nombre no es válido para el enlace de demostración: el QR llevará a la página oficial, rotulado como tal."]);
  else if (qp.mode === "demo") out.push(["info", `El QR de la miniweb abre la demostración con el nombre comercial (válida hasta el ${C.dateLong(qp.expires, "es")}).`]);
  $("#issues").replaceChildren(...out.map(([k, t]) => el("li", { class: "gp-issue gp-issue--" + k, text: t })));
}
function renderErrors(m) {
  const r = C.cleanRep(S.raw.rep);
  $("#repTelefonoErr").hidden = !r.errors.telefono;
  $("#repCorreoErr").hidden = !r.errors.correo;
  const bad = m.kind === "empresa" && m.name && !PD.checkName(m.name);
  $("#nameErr").hidden = !bad;
  $("#nameErr").textContent = bad ? "Este nombre no se puede usar en el enlace de demostración (no se admiten enlaces, correos, teléfonos ni símbolos). La propuesta usará el QR de la página oficial." : "";
}

/* =================== formulario =================== */
const FIELDS = ["name", "activity", "city", "desc", "services"];
function fillForm() {
  const r = S.raw;
  document.querySelectorAll('input[name="kind"]').forEach((i) => { i.checked = i.value === r.kind; });
  $("#demoConsent").checked = !!r.demoConsent;
  for (const k of FIELDS) { const e = $("#" + k); if (e.value !== r[k]) e.value = r[k]; }
  $("#tpl").value = r.tpl; $("#cP").value = r.p; $("#cA").value = r.a;
  for (const k of ["nombre", "cargo", "telefono", "correo"]) { const e = $("#rep" + k[0].toUpperCase() + k.slice(1)); if (e.value !== r.rep[k]) e.value = r.rep[k]; }
  document.querySelectorAll("[data-lang]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.lang === r.lang)));
  labels(); renderPages(); renderImgs();
}
function labels() {
  const p = S.raw.kind === "persona";
  $("#nameLbl").textContent = p ? "Nombre y apellido" : "Nombre comercial";
  $("#actLbl").textContent = p ? "Profesión o actividad" : "Actividad";
  $("#name").placeholder = p ? "Ej.: Ana María Torres" : "Ej.: " + PD.tplById(S.raw.tpl).biz;
  $("#consentBox").hidden = p;
  $("#kindHint").textContent = p
    ? "Profesional independiente. Textos y vCard adaptados; el QR lleva a la página oficial, sin datos personales en el enlace."
    : "Negocio con nombre comercial. Con su autorización, el QR puede abrir la demostración con ese nombre.";
}
function renderPages() {
  const names = ["Portada", "Su miniweb", "Tarjeta digital y QR", "Visibilidad digital", "Inversión y contratación", "Tarjeta física"];
  $("#pages").replaceChildren(...C.PAGES.map((id, i) => {
    const opt = C.OPTIONAL_PAGES.includes(id);
    const box = el("input", { type: "checkbox", "data-page": id, checked: opt ? S.raw.pages[id] !== false : true, disabled: !opt });
    return el("li", {}, el("label", {}, box, ` ${i + 1} · ${names[i]}`, !opt && el("small", { text: " (obligatoria)" })));
  }));
  $("#pagesHint").textContent = S.raw.pages.p4 === false ? "Se excluye la página 4: su aviso «sin garantías» se incluye en la página de inversión." : "";
}
function renderImgs() {
  const m = model();
  $("#imgs").replaceChildren(...SLOTS.map(([slot, label]) => el("div", { class: "gp-img" },
    el("img", { class: slot === "logo" ? "round" : "", src: imgSrc(m, slot), alt: "" }),
    el("div", {}, el("span", { class: "gp-label", id: "lb-" + slot, text: label }),
      el("span", { class: "gp-img__st", text: S.img[slot] ? "Imagen propia" : "Ilustración de la plantilla" }),
      el("div", { class: "gp-img__btns" },
        el("label", { class: "btn btn--outline btn--small" }, "Cargar", el("input", { type: "file", accept: C.IMAGE_TYPES.join(","), "data-slot": slot, "aria-labelledby": "lb-" + slot, class: "gp-file" })),
        S.img[slot] && el("button", { type: "button", class: "btn btn--outline btn--small", "data-del": slot, text: "Quitar" }))))));
}

function applyTemplate(id, keepTouched = true) {
  const d = C.templateDefaults(id, S.raw.lang);
  S.raw.tpl = id; S.raw.share = null;
  for (const k of AUTO) if (!keepTouched || !S.touched.has(k)) S.raw[k] = k === "services" ? d.services.join("\n") : d[k];
}
function setLang(lang) {
  const d = C.templateDefaults(S.raw.tpl, lang);
  S.raw.lang = lang;
  for (const k of ["activity", "desc", "services"]) if (!S.touched.has(k)) S.raw[k] = k === "services" ? d.services.join("\n") : d[k];
}

const form = $("#form");
form.addEventListener("submit", (e) => e.preventDefault());
form.addEventListener("input", (e) => {
  const t = e.target, id = t.id;
  if (FIELDS.includes(id)) { S.raw[id] = t.value; S.touched.add(id); if (id === "name") renderImgs(); }
  else if (id === "cP" || id === "cA") { S.raw[id === "cP" ? "p" : "a"] = t.value; S.touched.add(id === "cP" ? "p" : "a"); renderImgs(); }
  else if (id.startsWith("rep")) { const k = id.slice(3).toLowerCase(); S.raw.rep[k] = t.value; }
  else return;
  schedule();
});
form.addEventListener("change", async (e) => {
  const t = e.target;
  if (t.name === "kind") { S.raw.kind = t.value; labels(); schedule(); return; }
  if (t.id === "demoConsent") { S.raw.demoConsent = t.checked; schedule(); return; }
  if (t.id === "tpl") { applyTemplate(t.value); fillForm(); schedule(); return; }
  if (t.dataset.page) { S.raw.pages[t.dataset.page] = t.checked; renderPages(); schedule(); return; }
  if (t.dataset.slot) {
    const f = t.files && t.files[0]; t.value = "";
    if (!f) return;
    if (!C.isImageType(f.type)) { toast("Formato no admitido. Use JPG, PNG o WebP."); return; }
    if (f.size > MAX_UPLOAD) { toast("La imagen supera los 25 MB."); return; }
    const b = await safeImage(f, t.dataset.slot);
    if (!b) { toast("No se pudo leer la imagen."); return; }
    setImg(t.dataset.slot, b); renderImgs(); schedule();
  }
});
form.addEventListener("click", (e) => {
  const d = e.target.closest("[data-del]");
  if (d) { setImg(d.dataset.del, null); renderImgs(); schedule(); return; }
  const l = e.target.closest("[data-lang]");
  if (l && l.dataset.lang !== S.raw.lang) { setLang(l.dataset.lang); fillForm(); schedule(); }
});

/* =================== guardar / imprimir (D4) =================== */
async function printDoc() {
  render();
  const m = model(), issues = C.readyIssues(m);
  if (issues.length && !window.confirm("La propuesta tiene datos pendientes (se imprimirán como [TEXTO ENTRE CORCHETES]). ¿Continuar de todos modos?")) return;
  try { await document.fonts.ready; } catch (_) { /* sin fuentes web: se usan las del sistema */ }
  await Promise.all([...document.querySelectorAll("#doc img")].map((i) => (i.decode ? i.decode().catch(() => {}) : null)));
  const title = document.title;
  document.title = C.fileName(m, Date.now());
  window.addEventListener("afterprint", () => { document.title = title; }, { once: true });
  window.print();
}
$("#btnPdf").addEventListener("click", printDoc);
$("#btnPrint").addEventListener("click", printDoc);

/* =================== borrar datos =================== */
function clearAll(msg) {
  for (const k of Object.keys(S.img)) setImg(k, null);
  S = fresh(S.raw.lang);
  fillForm(); render();
  if (msg) toast(msg);
}
$("#btnClear").addEventListener("click", () => { clearAll("Datos borrados. Lista para una nueva propuesta."); setSource("Modo independiente: complete los datos del cliente."); });
window.addEventListener("pagehide", () => { for (const k of Object.keys(S.img)) setImg(k, null); });

/* =================== aviso =================== */
let tt;
function toast(t) { const e = $("#toast"); e.textContent = t; e.classList.add("on"); clearTimeout(tt); tt = setTimeout(() => e.classList.remove("on"), 3600); }
const setSource = (t, ok) => { const e = $("#source"); e.textContent = t; e.classList.toggle("gp-source--ok", !!ok); };

/* =================== inicio =================== */
$("#tpl").replaceChildren(...PD.TPL.map((t) => el("option", { value: t.id, text: t.es.n })));
$("#cities").replaceChildren(...PD.CITIES.filter((c) => c.id !== "ca").map((c) => el("option", { value: c.es })));
fillForm(); render();

receiveFromDemo({
  onData: async (msg) => {
    const m = C.fromDemo(msg && msg.data);
    if (!m) { setSource("No se recibieron datos válidos de la demo. Complete el formulario."); return; }
    S.raw = { ...S.raw, lang: m.lang, kind: "empresa", tpl: m.tpl, name: m.name, activity: m.activity, city: m.city, desc: m.desc, services: m.services.join("\n"), p: m.p, a: m.a, share: m.share, demoConsent: m.demoConsent };
    for (const k of ["name", ...AUTO]) S.touched.add(k);
    const im = msg.images && typeof msg.images === "object" ? msg.images : {};
    const list = [["logo", im.logo], ["cover", im.cover], ...[0, 1, 2].map((i) => ["g" + i, Array.isArray(im.gallery) ? im.gallery[i] : null])];
    let n = 0;
    for (const [slot, b] of list) { if (!b) continue; const ok = await safeImage(b, slot); if (ok) { setImg(slot, ok); n++; } }
    fillForm(); render();
    setSource(`Datos recibidos de Miniweb Live Demo${n ? ` (${n} imagen${n > 1 ? "es" : ""})` : ""}. Solo están en esta pestaña; no se ha guardado nada.`, true);
  },
  onNone: (why) => setSource(why ? "No se recibieron datos de Miniweb Live Demo (la pestaña de la demo se cerró o el enlace ya se usó). Complete el formulario." : "Modo independiente: complete los datos del cliente."),
});
