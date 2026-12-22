/* =========================================================================
  herramientas-calculadora.js — Calculadora Comercial (OT-005, Fase C2.2).
  Herramienta PRIVADA del panel: admin.podcastdelmigrante.com/herramientas/calculadora

  Módulo A · Calculadora de inversión del cliente (Perfil Empresarial Premium).
  Módulo B · Simulador de comisiones de representantes (hipotético).
  Modo presentación, modo TikTok Live 9:16, PDF carta (impresión del
  navegador) e imagen PNG 1080 × 1920 dibujada en un lienzo.

  - Simulador independiente: no lee ni escribe registros financieros,
    clientes, perfiles ni datos personales. Sin red (CSP connect-src 'none'),
    sin cookies ni almacenamiento: los valores solo viven en memoria y se
    pierden al cerrar la pestaña.
  - Sin HTML construido con texto: todo se crea con nodos DOM y textContent.
  - Advertencias obligatorias en pantalla, PDF, imagen y modo TikTok Live.
========================================================================= */
import * as C from "./calculadora-core.js";
import { T } from "./calculadora-textos.js";

const LOGO = "/img/logo.png";
const B_MONTHS = [3, 6, 12, 24];
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

/* ---------------------------------------------------------------- */
/* Estado (solo memoria)                                              */
/* ---------------------------------------------------------------- */
const S = {
  lang: "es", mod: "a",
  a: { months: 12, rec: false, ticket: 80, margin: 30, extra: 2 },
  b: { scenario: "moderado", months: 12, ...C.SCENARIOS.moderado },
};

const t = (k, v = {}) => String(T[S.lang][k] ?? T.es[k] ?? k).replace(/\{(\w+)\}/g, (_, x) => (x in v ? v[x] : ""));
const money = (c, d) => C.money(c, S.lang, d === undefined ? {} : { decimals: d });
const nf = (v, d = 0) => C.number(v, S.lang, d);
const nfa = (v) => nf(v, v % 1 ? 1 : 0);
const pct = (v, d = 0) => t("pct", { n: nf(v, d) });
const unit = (n) => (n === 1 ? t("month") : t("months"));

/* ---------------------------------------------------------------- */
/* Construcción de nodos (sin innerHTML)                              */
/* ---------------------------------------------------------------- */
function put(e, kids) {
  for (const k of kids.flat(Infinity)) {
    if (k === null || k === undefined || k === false || k === "") continue;
    e.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
  return e;
}
function setAttrs(e, props) {
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "class") e.setAttribute("class", v);
    else if (k === "text") e.textContent = v;
    else e.setAttribute(k, v === true ? "" : String(v));
  }
  return e;
}
/* Sustituye el contenido de un nodo; admite listas y omite null/false. */
const fill = (e, ...kids) => { e.replaceChildren(); return put(e, kids); };
const h = (tag, props, ...kids) => put(setAttrs(document.createElement(tag), props), kids);
const SVGNS = "http://www.w3.org/2000/svg";
const s = (tag, props, ...kids) => put(setAttrs(document.createElementNS(SVGNS, tag), props), kids);
const fx = (n) => n.toFixed(1);

/* ---------------------------------------------------------------- */
/* Cifras que se ajustan a su espacio                                 */
/* Las cifras no se recortan ni se ocultan: el tamaño de letra se      */
/* calcula con la longitud de la cifra y el ancho disponible (CSS,     */
/* variable --n) y, en pantalla, refit() lo afina midiendo el texto.   */
/* ---------------------------------------------------------------- */
const NUMERIC = /^[\s\u00a0≈$\d.,−\-%h—×]+$/;
const glyphs = (v) => [...v.trim()].reduce((a, ch) => a + (/[.,]/.test(ch) ? 0.42 : /\s/.test(ch) ? 0.36 : 1), 0);
function val(cls, v) {
  const e = h("div", { class: cls }, v);
  if (typeof v === "string" && NUMERIC.test(v)) {
    e.classList.add("cc-fit");
    e.style.setProperty("--n", Math.max(4, glyphs(v)).toFixed(2));
  }
  return e;
}
function refit(root = document) {
  for (const e of root.querySelectorAll(".cc-fit")) e.style.removeProperty("--fz");
  for (const e of root.querySelectorAll(".cc-fit")) {
    const w = e.clientWidth;
    if (w && e.scrollWidth > w + 0.5) e.style.setProperty("--fz", Math.max(0.4, (w / e.scrollWidth) * 0.97).toFixed(3));
  }
}
let refitQueued = false;
const queueRefit = () => { if (refitQueued) return; refitQueued = true; requestAnimationFrame(() => { refitQueued = false; refit(); }); };

/* ---------------------------------------------------------------- */
/* Gráficas SVG                                                       */
/* ---------------------------------------------------------------- */
function niceMax(v) {
  if (!(v > 0)) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const k of [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (k * p >= v) return k * p;
  return 10 * p;
}

/* Barras (comisión mensual) + línea (cartera activa) con eje secundario. */
function chartB(sim, { w = 640, h: H = 270 } = {}) {
  const pad = { l: 64, r: 52, t: 16, b: 30 };
  const iw = w - pad.l - pad.r, ih = H - pad.t - pad.b;
  const n = sim.rows.length;
  const maxC = niceMax(Math.max(...sim.rows.map((r) => r.commissionCents)) / 100);
  const maxA = niceMax(Math.max(...sim.rows.map((r) => r.active)));
  const bw = iw / n;
  const g = [];
  for (let i = 0; i <= 4; i++) {
    const y = pad.t + ih - (ih * i) / 4;
    g.push(s("line", { x1: pad.l, x2: w - pad.r, y1: y, y2: y, stroke: "#e6e8dc" }));
    g.push(s("text", { x: pad.l - 8, y: y + 4, "font-size": 11, "text-anchor": "end", fill: "#4a4d42" }, money(((maxC * i) / 4) * 100, 0)));
    g.push(s("text", { x: w - pad.r + 8, y: y + 4, "font-size": 11, fill: "#4a4d42" }, nf((maxA * i) / 4)));
  }
  const step = n > 12 ? 3 : 1;
  sim.rows.forEach((r, i) => {
    const bh = (r.commissionCents / 100 / maxC) * ih;
    g.push(s("rect", { x: fx(pad.l + i * bw + bw * 0.16), y: fx(pad.t + ih - bh), width: fx(bw * 0.68), height: fx(bh), rx: 2, fill: "#6f9a03" },
      s("title", null, `${t("thM")} ${r.month}: ${money(r.commissionCents)}`)));
    if ((r.month - 1) % step === 0 || r.month === n) g.push(s("text", { x: fx(pad.l + i * bw + bw / 2), y: H - 10, "font-size": 11, "text-anchor": "middle", fill: "#4a4d42" }, r.month));
  });
  const X = (i) => fx(pad.l + i * bw + bw / 2), Y = (r) => fx(pad.t + ih - (r.active / maxA) * ih);
  g.push(s("polyline", { points: sim.rows.map((r, i) => `${X(i)},${Y(r)}`).join(" "), fill: "none", stroke: "#0b0b0b", "stroke-width": 2.5, "stroke-linejoin": "round" }));
  sim.rows.forEach((r, i) => g.push(s("circle", { cx: X(i), cy: Y(r), r: 3, fill: "#0b0b0b" })));
  return s("svg", { class: "cc-chart", viewBox: `0 0 ${w} ${H}`, role: "img", "aria-label": t("chB") }, g);
}

/* Dos líneas: inversión acumulada frente a ganancia estimada acumulada (A). */
function chartRec(rec, { w = 640, h: H = 250 } = {}) {
  const pad = { l: 70, r: 16, t: 14, b: 30 };
  const iw = w - pad.l - pad.r, ih = H - pad.t - pad.b;
  const n = rec.rows.length;
  const max = niceMax(Math.max(...rec.rows.map((r) => Math.max(r.cumCostCents, r.cumGainCents))) / 100);
  const X = (i) => pad.l + (n === 1 ? iw / 2 : (iw * i) / (n - 1));
  const Y = (c) => pad.t + ih - (c / 100 / max) * ih;
  const g = [];
  for (let i = 0; i <= 4; i++) {
    const y = pad.t + ih - (ih * i) / 4;
    g.push(s("line", { x1: pad.l, x2: w - pad.r, y1: y, y2: y, stroke: "#e6e8dc" }));
    g.push(s("text", { x: pad.l - 8, y: y + 4, "font-size": 11, "text-anchor": "end", fill: "#4a4d42" }, money(((max * i) / 4) * 100, 0)));
  }
  const line = (k, col, dash) => s("polyline", { points: rec.rows.map((r, i) => `${fx(X(i))},${fx(Y(r[k]))}`).join(" "), fill: "none", stroke: col, "stroke-width": 3, "stroke-dasharray": dash ? "6 5" : null, "stroke-linejoin": "round" });
  g.push(line("cumCostCents", "#0b0b0b", true), line("cumGainCents", "#6f9a03", false));
  const step = n > 12 ? 3 : 1;
  rec.rows.forEach((r, i) => {
    if (i % step === 0 || i === n - 1) g.push(s("text", { x: fx(X(i)), y: H - 10, "font-size": 11, "text-anchor": "middle", fill: "#4a4d42" }, r.month));
  });
  if (rec.breakEvenMonth) {
    const i = rec.breakEvenMonth - 1;
    g.push(s("circle", { cx: fx(X(i)), cy: fx(Y(rec.rows[i].cumGainCents)), r: 6, fill: "#8fc408", stroke: "#0b0b0b", "stroke-width": 2 }));
  }
  return s("svg", { class: "cc-chart", viewBox: `0 0 ${w} ${H}`, role: "img", "aria-label": t("rChart") }, g);
}

/* Leyendas con la misma marca que la gráfica: barra, línea, línea discontinua o punto. */
const SWATCH = {
  bar: () => [s("rect", { x: 7, y: 1, width: 14, height: 12, rx: 2, fill: "#6f9a03" })],
  line: (c) => [s("line", { x1: 1, y1: 7, x2: 27, y2: 7, stroke: c, "stroke-width": 3, "stroke-linecap": "round" })],
  dash: (c) => [s("line", { x1: 1, y1: 7, x2: 27, y2: 7, stroke: c, "stroke-width": 3, "stroke-dasharray": "6 4" })],
  dotline: (c) => [s("line", { x1: 1, y1: 7, x2: 27, y2: 7, stroke: c, "stroke-width": 2.5 }), s("circle", { cx: 14, cy: 7, r: 3.5, fill: c })],
  dot: () => [s("circle", { cx: 14, cy: 7, r: 6, fill: "#8fc408", stroke: "#0b0b0b", "stroke-width": 2 })],
};
const legend = (items) => h("div", { class: "cc-legend" }, items.map(([kind, color, txt]) =>
  h("span", null, s("svg", { class: "cc-sw", viewBox: "0 0 28 14", width: 28, height: 14, "aria-hidden": "true" }, SWATCH[kind](color)), txt)));
const legendA = (rec) => legend([["dash", "#0b0b0b", t("lgInv")], ["line", "#6f9a03", t("lgGain")], rec.breakEvenMonth ? ["dot", "", t("lgBreak")] : null].filter(Boolean));
const legendB = () => legend([["bar", "", t("lgComm")], ["dotline", "#0b0b0b", t("lgPort")]]);
const warn = (strong, text, extra = "") => h("div", { class: "cc-warn " + extra }, h("strong", null, strong), text);

/* ---------------------------------------------------------------- */
/* Módulo A · Inversión                                               */
/* ---------------------------------------------------------------- */
function aData() {
  const inv = C.investment(S.a.months);
  const profit = C.profitPerClient({ ticket: S.a.ticket, marginPct: S.a.margin });
  const rec = S.a.rec ? C.recovery({ profitCents: profit, extraClientsPerMonth: S.a.extra, months: S.a.months }) : null;
  return { inv, profit, rec };
}

const kpi = (l, v, sub = "", cls = "") => h("div", { class: "cc-kpi " + cls }, h("div", { class: "cc-kpi__l" }, l), val("cc-kpi__v", v), sub ? h("div", { class: "cc-kpi__s" }, sub) : null);
const badge = (txt) => h("span", { class: "cc-badge" }, txt);

function table(heads, rows, rowClass = () => "") {
  return h("div", { class: "cc-tblwrap" }, h("table", { class: "cc-tbl" },
    h("thead", null, h("tr", null, heads.map((x) => h("th", { scope: "col" }, x)))),
    h("tbody", null, rows.map((cells, i) => h("tr", { class: rowClass(i) || null }, cells.map((c) => h("td", null, c)))))));
}

function periodTable(sel) {
  const ps = C.STANDARD_PERIODS.includes(sel) ? C.STANDARD_PERIODS : [...C.STANDARD_PERIODS, sel].sort((x, y) => x - y);
  const list = C.investmentTable(ps);
  return table(
    [t("thPeriod"), t("thPaid"), t("thFree"), t("thTotal"), t("thAvg"), t("thDaily")],
    list.map((i) => [`${i.months} ${unit(i.months)}`, i.paidMonths, i.freeMonths ? badge(t("yes")) : t("no"), money(i.totalCents), money(i.avgMonthlyCents), money(i.dailyCents)]),
    (k) => (list[k].months === sel ? "is-sel" : ""));
}

function aKpis(inv) {
  return [
    kpi(t("kTotal", { n: inv.months, u: unit(inv.months) }), money(inv.totalCents), [t("kPaid", { p: inv.paidMonths }), inv.freeMonths ? [" · ", badge(t("kFreeBadge"))] : null], "cc-kpi--hero"),
    kpi(t("kDaily"), money(inv.dailyCents), t("kDailyS", { d: inv.days })),
    kpi(t("kAvg"), money(inv.avgMonthlyCents), t("kAvgS")),
    kpi(t("k13"), inv.freeMonths ? t("k13v") : t("k13pend"), inv.freeMonths ? t("k13yes") : t("k13no"), "cc-kpi--soft"),
  ];
}

function recKpis(rec) {
  return [
    kpi(t("rProfit"), money(rec.profitCents), t("rProfitS")),
    kpi(t("rCover"), rec.clientsToCover === null ? "—" : nf(rec.clientsToCover), t("rCoverS"), "cc-kpi--soft"),
    kpi(t("rBreak"), rec.breakEvenMonth ? t("rBreakV", { m: rec.breakEvenMonth }) : t("rBreakNo"), t("rBreakS")),
    kpi(t("rNet"), money(rec.totalNetCents), t("rNetS")),
  ];
}

const cmpRow = (l, v) => h("div", { class: "cc-cmp__r" }, h("span", null, l), h("b", null, v));
/* Rejilla de tarjetas equilibrada según cuántas haya (3, 4 o 5) y el ancho disponible. */
const cmpGrid = (cards) => h("div", { class: "cc-cmpwrap" }, h("div", { class: `cc-cmp cc-cmp--${cards.length}` }, cards));

function recScenarios(profit) {
  const opts = [["rHalf", S.a.extra / 2], ["rYours", S.a.extra], ["rDouble", S.a.extra * 2]];
  return cmpGrid(opts.map(([k, c]) => {
    const r = C.recovery({ profitCents: profit, extraClientsPerMonth: c, months: S.a.months });
    return h("div", { class: "cc-cmp__c" + (k === "rYours" ? " is-cur" : "") },
      h("div", { class: "cc-cmp__t" }, t(k)),
      cmpRow(t("rClients"), nf(c, c % 1 ? 1 : 0)),
      cmpRow(t("rGain"), money(r.totalGainCents)),
      cmpRow(t("rRes"), money(r.totalNetCents)),
      cmpRow(t("rBk"), r.breakEvenMonth ? t("rBreakV", { m: r.breakEvenMonth }) : t("rBreakNo")));
  }));
}

function renderA() {
  const { inv, profit, rec } = aData();
  fill($("#res-a"),
    h("div", { class: "cc-kpis cc-kpis--4" }, aKpis(inv)),
    h("div", { class: "cc-card" }, h("h2", { class: "cc-h2" }, t("tPeriods")), periodTable(inv.months), h("p", { class: "cc-note" }, t("aNote"))),
    rec ? h("div", { class: "cc-card" },
      h("h2", { class: "cc-h2" }, t("rTitle")),
      h("div", { class: "cc-kpis cc-kpis--4" }, recKpis(rec)),
      h("h3", { class: "cc-h3" }, t("rChart")), chartRec(rec),
      legendA(rec),
      h("h3", { class: "cc-h3" }, t("rScen")), recScenarios(profit)) : null,
    warn(t("aWarn"), t("aWarnT")),
    h("p", { class: "cc-note cc-cad" }, t("cadNote")));
  queueRefit();
}

/* ---------------------------------------------------------------- */
/* Módulo B · Comisiones (hipotético)                                 */
/* ---------------------------------------------------------------- */
const simOf = (p) => C.simulate({ ...p, months: S.b.months });

function salesHint() {
  const v = S.b.salesPerDay;
  if (!(v > 0)) return t("salesNone");
  if (v < 1) return t("salesEvery", { d: nfa(1 / v) });
  return t("salesPerWeek", { n: nfa(v * 5) });
}

function bKpis(sim) {
  const m = sim.months;
  return [
    kpi(t("kComm", { t: m }), money(sim.monthlyCommissionEndCents), t("kCommS"), "cc-kpi--hero"),
    kpi(t("kCum"), money(sim.cumCommissionCents), t("kCumS", { t: m }), "cc-kpi--soft"),
    kpi(t("kPort", { t: m }), t("clientsApprox", { n: nf(C.clients(sim.activeEnd)) }), t("kPortS", { c: nf(C.clients(sim.totalNew)), b: nf(C.clients(sim.totalChurn)) })),
    kpi(t("kNew"), t("clientsApprox", { n: nfa(sim.newPerMonth) }), t("kNewS")),
    kpi(t("kHours"), t("hours", { n: nfa(sim.hoursPerMonth) }), t("kHoursS", { h: nfa(sim.inputs.hoursPerDay), d: sim.inputs.activeDays })),
    kpi(t("kRate"), sim.closeRate ? pct(sim.closeRate * 100, 1) : "—", sim.prospectsPerSale ? t("kRateS", { p: nfa(sim.prospectsPerSale) }) : t("kRateNone")),
  ];
}

function bScenarioList() {
  const list = C.SCENARIO_KEYS.map((k) => ({ k: "sc_" + k, id: k, p: C.SCENARIOS[k] }));
  return S.b.scenario === "custom" ? [{ k: "cmpCur", p: S.b }, ...list] : list;
}

/* PDF: la misma comparación en forma de tabla compacta (escenarios en columnas),
   con todas las filas, para que el detalle de 24 meses quepa en la hoja 2. */
function bCompareTable() {
  const all = bScenarioList().map((o) => ({ ...o, r: simOf(o.p), cur: o.id ? o.id === S.b.scenario : true }));
  const rows = [
    [t("bSales"), (o) => nf(o.p.salesPerDay, 2)], [t("bRet"), (o) => pct(o.p.retentionPct)],
    [t("cNew"), (o) => t("clientsApprox", { n: nfa(o.r.newPerMonth) })], [t("cPort"), (o) => t("clientsApprox", { n: nf(C.clients(o.r.activeEnd)) })],
    [t("cComm", { t: S.b.months }), (o) => money(o.r.monthlyCommissionEndCents)], [t("cCum"), (o) => money(o.r.cumCommissionCents)],
  ];
  return h("div", { class: "cc-tblwrap" }, h("table", { class: "cc-tbl cc-prcmp" },
    h("thead", null, h("tr", null, h("th", { scope: "col" }, ""), all.map((o) => h("th", { scope: "col", class: o.cur ? "is-cur" : null }, t(o.k), o.cur ? " ✓" : "")))),
    h("tbody", null, rows.map(([l, f]) => h("tr", null, h("th", { scope: "row" }, l), all.map((o) => h("td", { class: o.cur ? "is-cur" : null }, f(o))))))));
}

function bCompare({ forPrint = false } = {}) {
  const all = bScenarioList();
  return cmpGrid(all.map((o) => {
    const r = simOf(o.p);
    const isCur = o.id ? o.id === S.b.scenario : true;
    return h("div", { class: "cc-cmp__c" + (isCur ? " is-cur" : "") },
      h("div", { class: "cc-cmp__t" }, h("span", null, t(o.k)), isCur ? badge("✓") : null),
      cmpRow(t("bSales"), nf(o.p.salesPerDay, 2)),
      cmpRow(t("bRet"), pct(o.p.retentionPct)),
      cmpRow(t("cNew"), t("clientsApprox", { n: nfa(r.newPerMonth) })),
      cmpRow(t("cPort"), t("clientsApprox", { n: nf(C.clients(r.activeEnd)) })),
      cmpRow(t("cComm", { t: r.months }), money(r.monthlyCommissionEndCents)),
      cmpRow(t("cCum"), money(r.cumCommissionCents)),
      o.id && !isCur && !forPrint ? h("button", { type: "button", class: "cc-btn cc-adm", "data-use": o.id }, t("cmpUse")) : null);
  }));
}

function bDetail(sim) {
  return table(
    [t("thM"), t("thNew"), t("thChurn"), t("thActive"), t("thFreeM"), t("thPaying"), t("thColl"), t("thComm"), t("thCum")],
    sim.rows.map((r) => [r.month, nf(r.newClients, 1), nf(r.churn, 1), nf(r.active, 1), nf(r.inFreeMonth, 1), nf(r.paying, 1), money(r.collectedCents), money(r.commissionCents), money(r.cumCommissionCents)]));
}

function renderB() {
  const errs = C.validateSim(S.b);
  const errEl = $("#b-err");
  const salesBad = errs.includes("salesGtProspects");
  $("#b-sales").setAttribute("aria-invalid", String(salesBad));
  if (errs.length) {
    errEl.hidden = false; errEl.textContent = salesBad ? t("errSales") : t("errGeneric");
    fill($("#res-b"), warn(t("bWarn"), errEl.textContent));
    return;
  }
  errEl.hidden = true;
  const sim = simOf(S.b);
  fill($("#res-b"),
    warn(t("bWarn"), t("bWarnT")),
    h("div", { class: "cc-legal cc-adm" }, t("legal")),
    /* R2: aviso de uso interno integrado en el modo presentación (solo módulo B). */
    h("div", { class: "cc-internal", role: "note" }, h("strong", null, t("internalUseH")), " — ", t("internalUseT")),
    h("div", { class: "cc-kpis cc-kpis--6" }, bKpis(sim)),
    h("div", { class: "cc-card" }, h("h2", { class: "cc-h2" }, t("chB")), chartB(sim), legendB()),
    h("div", { class: "cc-card" }, h("h2", { class: "cc-h2" }, t("cmpB", { t: sim.months })), bCompare()),
    h("p", { class: "cc-rules" }, t("bRules")),
    h("details", { class: "cc-card cc-adm" }, h("summary", null, t("det")), bDetail(sim), h("p", { class: "cc-note" }, t("bNote"))));
  queueRefit();
}

/* ---------------------------------------------------------------- */
/* Formularios                                                        */
/* ---------------------------------------------------------------- */
function segButtons(box, items, cur, attr) {
  fill(box, items.map(([v, l]) => h("button", { type: "button", ["data-" + attr]: v, "aria-pressed": String(String(v) === String(cur)) }, l)));
}

function syncFormA() {
  segButtons($("#a-periods"), C.STANDARD_PERIODS.map((n) => [n, `${n} ${unit(n)}`]), S.a.months, "per");
  const custom = $("#a-custom");
  if (document.activeElement !== custom) custom.value = C.STANDARD_PERIODS.includes(S.a.months) ? "" : S.a.months;
  $("#a-rec").checked = S.a.rec; $("#a-rec-body").hidden = !S.a.rec;
  $("#a-margin-o").textContent = pct(S.a.margin);
  $("#a-extra-o").textContent = nfa(S.a.extra);
}

function syncFormB() {
  segButtons($("#b-scen"), [...C.SCENARIO_KEYS.map((k) => [k, t("sc_" + k)]), ["custom", t("sc_custom")]], S.b.scenario, "scen");
  $("#b-scen [data-scen=custom]").disabled = S.b.scenario !== "custom";
  segButtons($("#b-months"), B_MONTHS.map((n) => [n, `${n} ${unit(n)}`]), S.b.months, "bm");
  const set = (id, v, txt) => { if (document.activeElement !== $(id)) $(id).value = v; $(id + "-o").textContent = txt; };
  set("#b-hours", S.b.hoursPerDay, t("hours", { n: nfa(S.b.hoursPerDay) }));
  set("#b-prosp", S.b.prospectsPerDay, nf(S.b.prospectsPerDay));
  set("#b-sales", S.b.salesPerDay, nf(S.b.salesPerDay, 2));
  set("#b-days", S.b.activeDays, nf(S.b.activeDays));
  set("#b-ret", S.b.retentionPct, pct(S.b.retentionPct));
  $("#b-sales-h").textContent = salesHint();
}

function applyI18n() {
  document.documentElement.lang = S.lang;
  $$("[data-t]").forEach((e) => { e.textContent = t(e.dataset.t); });
  $$("[data-lang]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.lang === S.lang)));
  document.title = `${t("title")} · Panel`;
}

function renderAll() {
  applyI18n(); syncFormA(); syncFormB(); renderA(); renderB();
  if (!$("#live").hidden) renderLive();
}

function setMod(m) {
  S.mod = m;
  $$(".cc-tab").forEach((b) => { b.setAttribute("aria-selected", String(b.dataset.mod === m)); b.tabIndex = b.dataset.mod === m ? 0 : -1; });
  $("#mod-a").hidden = m !== "a"; $("#mod-b").hidden = m !== "b";
  if (!$("#live").hidden) renderLive();
  queueRefit();
}

/* ---------------------------------------------------------------- */
/* TikTok Live: los mismos datos alimentan la pantalla y la imagen     */
/* ---------------------------------------------------------------- */
function liveData() {
  if (S.mod === "b") {
    const sim = simOf(S.b);
    const summ = `${nf(S.b.salesPerDay, 2)} ${S.lang === "en" ? "sales/day" : "ventas/día"} · ${S.b.activeDays} ${S.lang === "en" ? "days" : "días"} · ${pct(S.b.retentionPct)}`;
    return {
      title: t("liveTitleB"), sub: t("liveSubB", { s: summ }),
      big: { l: t("liveBigB", { t: sim.months }), v: money(sim.monthlyCommissionEndCents), s: t("liveBigBs", { n: nf(C.clients(sim.activeEnd)) }) },
      ks: [
        { l: t("liveK1B"), v: t("clientsApprox", { n: nfa(sim.newPerMonth) }) },
        { l: t("liveK2B", { t: sim.months }), v: money(sim.cumCommissionCents, 0) },
        { l: t("liveK3B"), v: sim.closeRate ? pct(sim.closeRate * 100, 1) : "—" },
        { l: t("liveK4B"), v: pct(S.b.retentionPct) },
      ],
      chartL: t("liveChartB"), bars: sim.rows.map((r) => r.commissionCents), barLabels: sim.rows.map((r) => r.month), muted: sim.rows.map(() => false),
      warnH: t("liveWarnBh"), warn: t("liveWarnB"), valid: !C.validateSim(S.b).length,
    };
  }
  const inv = C.investment(S.a.months), i12 = C.investment(12);
  const cover = C.clientsToCover(C.profitPerClient({ ticket: S.a.ticket, marginPct: S.a.margin }));
  const per = C.investmentTable();
  return {
    title: t("liveTitleA"), sub: t("liveSubA"),
    big: { l: t("liveBigA"), v: money(inv.dailyCents), s: t("liveBigAs") },
    ks: [
      { l: t("liveK1A"), v: money(i12.totalCents) },
      { l: t("liveK2A"), v: t("k13v") },
      { l: t("liveK3A", { n: inv.months }), v: money(inv.totalCents) },
      { l: t("liveK4A"), v: S.a.rec && cover ? nf(cover) : "—" },
    ],
    chartL: t("liveChartA"), bars: per.map((p) => p.totalCents), barLabels: per.map((p) => p.months + t("m")), muted: per.map((p) => p.months !== inv.months),
    warnH: t("liveWarnAh"), warn: t("liveWarnA"), valid: true,
  };
}

function liveBarsSvg(d) {
  const w = 600, H = 260, n = d.bars.length, max = Math.max(...d.bars, 1) * (S.mod === "a" ? 1.18 : 1), bw = w / n;
  const g = [];
  const step = n > 12 ? 3 : 1;
  d.bars.forEach((v, i) => {
    const bh = (v / max) * (H - 40);
    if (S.mod === "a") g.push(s("text", { x: fx(i * bw + bw / 2), y: fx(H - 34 - bh), "font-size": 15, "font-weight": 700, "text-anchor": "middle", fill: d.muted[i] ? "#c9d3ad" : "#8fc408" }, money(v)));
    g.push(s("rect", { x: fx(i * bw + bw * 0.14), y: fx(H - 26 - bh), width: fx(bw * 0.72), height: fx(bh), rx: fx(Math.min(6, bh / 2)), fill: d.muted[i] ? "#3a3c32" : "#8fc408" }));
    if (S.mod === "a" || i % step === 0 || i === n - 1) g.push(s("text", { x: fx(i * bw + bw / 2), y: H - 4, "font-size": n > 12 ? 16 : 18, "text-anchor": "middle", fill: "#9fa294" }, d.barLabels[i]));
  });
  return s("svg", { viewBox: `0 0 ${w} ${H}`, preserveAspectRatio: "none", "aria-hidden": "true" }, g);
}

const liveK = (k) => h("div", { class: "cc-live__k" }, h("div", { class: "l" }, k.l), val("v", k.v));
const seg = (items) => h("div", { class: "cc-seg" }, items.map(([attr, v, label, on]) => h("button", { type: "button", ["data-" + attr]: v, "aria-pressed": String(on) }, label)));

function renderLive({ controls = true } = {}) {
  const d = liveData();
  fill($("#live-stage"),
    h("div", { class: "cc-live__hd" }, h("img", { src: LOGO, alt: "" }), h("b", null, "El Podcast del Migrante", h("small", null, "Premium Sales Center")), h("span", { class: "cc-live__tag" }, "LIVE")),
    S.mod === "b" ? h("div", { class: "cc-live__internal", role: "note" }, h("b", null, t("internalUseH")), " — ", t("internalUseT")) : null,
    h("h2", { class: "cc-live__title" }, d.title), h("p", { class: "cc-live__sub" }, d.sub),
    d.valid ? [
      h("div", { class: "cc-live__big" }, h("div", { class: "l" }, d.big.l), val("v", d.big.v), h("div", { class: "s" }, d.big.s)),
      h("div", { class: "cc-live__row" }, d.ks.slice(0, 2).map(liveK)),
      h("div", { class: "cc-live__row" }, d.ks.slice(2).map(liveK)),
      h("div", { class: "cc-live__chart" }, h("div", { class: "l" }, d.chartL), liveBarsSvg(d)),
    ] : [h("div", { class: "cc-live__warn" }, t("errSales")), h("div", { class: "cc-live__chart" })],
    h("div", { class: "cc-live__warn" }, h("b", null, d.warnH), " ", d.warn),
    h("div", { class: "cc-live__ft" }, h("span", null, t("liveFoot")), h("span", null, t("liveFoot2"))));
  queueRefit();

  if (!controls) {
    /* Mientras se arrastra un control no se reconstruye el panel: solo sus valores. */
    const o = (id, v) => { const out = $(`label[for="${id}"] output`); if (out) out.textContent = v; };
    o("l-sales", nf(S.b.salesPerDay, 2)); o("l-ret", pct(S.b.retentionPct));
    return;
  }
  fill($("#live-ctl"),
    h("h2", { class: "cc-h2" }, t("liveCtl")), h("p", { class: "cc-hint" }, t("liveCtlHint")),
    h("p", { class: "cc-lbl" }, t("liveMod")), seg([["lmod", "a", "A", S.mod === "a"], ["lmod", "b", "B", S.mod === "b"]]),
    h("p", { class: "cc-lbl" }, "ES / EN"), seg([["lang", "es", "ES", S.lang === "es"], ["lang", "en", "EN", S.lang === "en"]]),
    S.mod === "b" ? [
      h("label", { class: "cc-lbl", for: "l-sales" }, h("span", null, t("liveSales")), h("output", null, nf(S.b.salesPerDay, 2))),
      h("input", { class: "cc-rng", id: "l-sales", type: "range", min: 0, max: 5, step: 0.05, value: S.b.salesPerDay }),
      h("label", { class: "cc-lbl", for: "l-ret" }, h("span", null, t("liveRet")), h("output", null, pct(S.b.retentionPct))),
      h("input", { class: "cc-rng", id: "l-ret", type: "range", min: 50, max: 100, step: 1, value: S.b.retentionPct }),
      h("p", { class: "cc-lbl" }, t("liveMonths")), seg(B_MONTHS.map((n) => ["bm", n, n, n === S.b.months])),
    ] : [
      h("p", { class: "cc-lbl" }, t("liveMonths")), seg(C.STANDARD_PERIODS.map((n) => ["per", n, n, n === S.a.months])),
    ],
    h("button", { type: "button", class: "cc-btn cc-btn--viv", id: "l-export" }, t("liveExport")),
    h("button", { type: "button", class: "cc-btn", id: "l-exit" }, t("liveExit")));
}

function openLive() {
  $("#live").hidden = false; document.body.classList.add("cc-live-open"); renderLive(); $("#live").scrollTop = 0;
  $("#l-exit").focus({ preventScroll: true });
}
function closeLive() {
  if ($("#live").hidden) return;
  $("#live").hidden = true; document.body.classList.remove("cc-live-open"); $("#btn-live").focus();
}

/* ---------- PNG 1080 × 1920 (dibujo directo en un lienzo) ---------- */
function rr(x, X, Y, w, hh, r) { x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + w, Y, X + w, Y + hh, r); x.arcTo(X + w, Y + hh, X, Y + hh, r); x.arcTo(X, Y + hh, X, Y, r); x.arcTo(X, Y, X + w, Y, r); x.closePath(); }
function lines(x, text, maxW) {
  const out = []; let line = "";
  for (const w of text.split(" ")) {
    const test = line ? line + " " + w : w;
    if (x.measureText(test).width > maxW && line) { out.push(line); line = w; } else line = test;
  }
  if (line) out.push(line);
  return out;
}
function wrap(x, text, X, Y, maxW, lh) {
  let line = "", y = Y;
  for (const w of text.split(" ")) {
    const test = line ? line + " " + w : w;
    if (x.measureText(test).width > maxW && line) { x.fillText(line, X, y); line = w; y += lh; } else line = test;
  }
  if (line) x.fillText(line, X, y);
  return y + lh;
}
/* Ajusta el tamaño de letra para que el texto quepa en maxW (sin recortarlo). */
function fitFont(x, text, weight, size, family, maxW) {
  x.font = `${weight} ${size}px ${family}`;
  const w = x.measureText(text).width;
  if (w > maxW) x.font = `${weight} ${Math.floor((size * maxW) / w)}px ${family}`;
}
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const pngName = (mod, lang, day) => `calculadora-${mod === "a" ? "inversion" : "comisiones"}-${lang}-${day}.png`;

async function drawPng() {
  const d = liveData();
  if (document.fonts && document.fonts.ready) await document.fonts.ready;
  const W = 1080, H = 1920, P = 64, cv = document.createElement("canvas");
  cv.width = W; cv.height = H;
  const x = cv.getContext("2d");
  const FD = '"Fraunces", Georgia, serif', FU = '"Public Sans", "Segoe UI", Arial, sans-serif';
  x.fillStyle = "#0b0b0b"; x.fillRect(0, 0, W, H);
  const logo = new Image(); logo.src = LOGO; await logo.decode().catch(() => {});
  x.save(); x.beginPath(); x.arc(P + 60, 150, 60, 0, Math.PI * 2); x.fillStyle = "#fff"; x.fill(); x.clip();
  if (logo.complete && logo.naturalWidth) x.drawImage(logo, P, 90, 120, 120);
  x.restore();
  x.fillStyle = "#fff"; x.font = `700 44px ${FU}`; x.fillText("El Podcast del Migrante", P + 150, 142);
  x.fillStyle = "#c9d3ad"; x.font = `500 32px ${FU}`; x.fillText("Premium Sales Center", P + 150, 186);
  x.font = `800 30px ${FU}`; x.fillStyle = "#e4002b"; rr(x, W - P - 130, 118, 130, 56, 28); x.fill(); x.fillStyle = "#fff"; x.textAlign = "center"; x.fillText("LIVE", W - P - 65, 157); x.textAlign = "left";
  /* R2: banda de uso interno integrada en la imagen (solo módulo B). Texto en
     negrita + normal, repartido en las líneas necesarias (sin desbordar). */
  let ty = 330;
  if (S.mod === "b") {
    const BOLD = `800 30px ${FU}`, REG = `600 30px ${FU}`, maxW = W - 2 * P - 56, lh = 40;
    const words = [...(t("internalUseH") + " —").split(" ").map((w) => [w, BOLD]), ...t("internalUseT").split(" ").map((w) => [w, REG])];
    const rows = [[]]; let used = 0;
    for (const [w, f] of words) {
      x.font = f; const ww = x.measureText(w).width, sp = x.measureText(" ").width;
      if (rows[rows.length - 1].length && used + sp + ww > maxW) { rows.push([]); used = 0; }
      used += (rows[rows.length - 1].length ? sp : 0) + ww; rows[rows.length - 1].push([w, f]);
    }
    const bh = 30 + rows.length * lh;
    x.fillStyle = "#e4002b"; rr(x, P, 226, W - 2 * P, bh, 22); x.fill(); x.fillStyle = "#fff";
    rows.forEach((row, i) => {
      let cx = P + 28;
      row.forEach(([w, f], j) => { x.font = f; if (j) cx += x.measureText(" ").width; x.fillText(w, cx, 226 + 45 + i * lh); cx += x.measureText(w).width; });
    });
    ty = 226 + bh + 84;
  }
  x.fillStyle = "#fff"; x.font = `700 84px ${FD}`; let y = wrap(x, d.title, P, ty, W - 2 * P, 92);
  x.fillStyle = "#d9dccd"; x.font = `500 38px ${FU}`; y = wrap(x, d.sub, P, y, W - 2 * P, 48) + 10;
  if (d.valid) {
    x.fillStyle = "#8fc408"; rr(x, P, y, W - 2 * P, 330, 48); x.fill();
    const inner = W - 2 * P - 100;
    x.fillStyle = "#0b0b0b"; fitFont(x, d.big.l.toUpperCase(), 800, 36, FU, inner); x.fillText(d.big.l.toUpperCase(), P + 50, y + 70);
    fitFont(x, d.big.v, 700, 160, FD, inner); x.fillText(d.big.v, P + 44, y + 232);
    fitFont(x, d.big.s, 600, 34, FU, inner); x.fillText(d.big.s, P + 50, y + 292);
    y += 360;
    const cw = (W - 2 * P - 30) / 2;
    d.ks.forEach((k, i) => {
      const cx = P + (i % 2) * (cw + 30), cy = y + Math.floor(i / 2) * 200;
      x.fillStyle = "#1b1c17"; rr(x, cx, cy, cw, 176, 36); x.fill(); x.strokeStyle = "#33352b"; x.lineWidth = 2; x.stroke();
      x.fillStyle = "#c9d3ad"; fitFont(x, k.l.toUpperCase(), 700, 28, FU, cw - 72); x.fillText(k.l.toUpperCase(), cx + 36, cy + 58);
      x.fillStyle = "#fff"; fitFont(x, k.v, 700, 76, FD, cw - 68); x.fillText(k.v, cx + 32, cy + 142);
    });
    y += 420;
    x.fillStyle = "#c9d3ad"; fitFont(x, d.chartL.toUpperCase(), 700, 28, FU, W - 2 * P); x.fillText(d.chartL.toUpperCase(), P, y);
    const ch = 1600 - y - 60, n = d.bars.length, max = Math.max(...d.bars, 1) * (S.mod === "a" ? 1.2 : 1), bw = (W - 2 * P) / n;
    const step = n > 12 ? 3 : 1;
    d.bars.forEach((v, i) => {
      const bh = Math.max((v / max) * (ch - 50), 6);
      x.fillStyle = d.muted[i] ? "#3a3c32" : "#8fc408";
      rr(x, P + i * bw + bw * 0.14, y + 20 + ch - 40 - bh, bw * 0.72, bh, Math.min(12, bw * 0.2, bh / 2)); x.fill();
      x.textAlign = "center";
      if (S.mod === "a") { x.fillStyle = d.muted[i] ? "#c9d3ad" : "#8fc408"; fitFont(x, money(v), 700, 28, FU, bw * 0.96); x.fillText(money(v), P + i * bw + bw / 2, y + 20 + ch - 52 - bh); }
      if (S.mod === "a" || i % step === 0 || i === n - 1) { x.fillStyle = "#9fa294"; fitFont(x, String(d.barLabels[i]), 600, 26, FU, bw * 2.6); x.fillText(String(d.barLabels[i]), P + i * bw + bw / 2, y + 20 + ch); }
      x.textAlign = "left";
    });
  }
  /* Advertencia obligatoria, siempre visible */
  const wy = 1610;
  x.strokeStyle = "#f2c14e"; x.lineWidth = 4; rr(x, P, wy, W - 2 * P, 190, 32); x.stroke();
  x.fillStyle = "#ffe7a8"; x.font = `600 32px ${FU}`; wrap(x, `${d.warnH} ${d.warn}`, P + 36, wy + 56, W - 2 * P - 72, 42);
  x.fillStyle = "#9fa294"; x.font = `500 28px ${FU}`; x.fillText(t("liveFoot"), P, H - 50); x.textAlign = "right"; x.fillText(t("liveFoot2"), W - P, H - 50); x.textAlign = "left";
  return cv;
}

async function exportPng() {
  const cv = await drawPng();
  const blob = await new Promise((r) => cv.toBlob(r, "image/png"));
  if (!blob) return;
  const url = URL.createObjectURL(blob);
  const a = h("a", { href: url, download: pngName(S.mod, S.lang, today()), hidden: true });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  toast(t("saved"));
}

function toast(msg) {
  const el = $("#cc-toast");
  el.textContent = msg; el.hidden = false;
  clearTimeout(toast.tm); toast.tm = setTimeout(() => { el.hidden = true; }, 2600);
}

/* ---------------------------------------------------------------- */
/* PDF tamaño carta (impresión del navegador)                         */
/* ---------------------------------------------------------------- */
const prKpi = (l, v, sub = "", hero = false) => h("div", { class: "cc-prkpi" + (hero ? " hero" : "") }, h("div", { class: "l" }, l), val("v", v), sub ? h("div", { class: "s" }, sub) : null);
const prSec = (title, ...kids) => h("div", { class: "cc-prsec" }, h("h2", null, title), kids);

function buildPrint() {
  const hd = () => h("div", { class: "cc-prhd" }, h("img", { src: LOGO, alt: "" }), h("div", null, h("b", null, "El Podcast del Migrante"), h("small", null, `Premium Sales Center · ${S.lang === "en" ? "Canada" : "Canadá"}`)));
  const ft = () => h("div", { class: "cc-prft" }, t("prGen", { d: today() }));
  /* Cada hoja es una página carta completa (márgenes propios: @page sin márgenes). */
  const sheet = (...kids) => h("div", { class: "cc-sheet" }, hd(), kids, ft());
  const sheets = [];
  if (S.mod === "a") {
    const { inv, profit, rec } = aData();
    sheets.push(sheet(
      h("h1", { class: "cc-prh1" }, t("prTitleA")), h("p", { class: "cc-prsub" }, t("cadNote")),
      h("div", { class: "cc-prkpis cc-prkpis--4" },
        prKpi(t("kTotal", { n: inv.months, u: unit(inv.months) }), money(inv.totalCents), t("kPaid", { p: inv.paidMonths }), true),
        prKpi(t("kDaily"), money(inv.dailyCents), t("kDailyS", { d: inv.days })),
        prKpi(t("kAvg"), money(inv.avgMonthlyCents), t("kAvgS")),
        prKpi(t("k13"), inv.freeMonths ? t("k13v") : t("k13pend"), inv.freeMonths ? t("k13yes") : t("k13no"))),
      prSec(t("tPeriods"), periodTable(inv.months), h("p", { class: "cc-note" }, t("aNote"))),
      h("div", { class: "cc-prsec" }, warn(t("aWarn"), t("aWarnT")))));
    if (rec) {
      sheets.push(sheet(
        h("h1", { class: "cc-prh1" }, t("rTitle")), h("p", { class: "cc-prsub" }, t("cadNote")),
        h("div", { class: "cc-prkpis cc-prkpis--4" },
          prKpi(t("rProfit"), money(rec.profitCents), `${money(Math.round(S.a.ticket * 100))} × ${pct(S.a.margin)}`),
          prKpi(t("rCover"), rec.clientsToCover === null ? "—" : nf(rec.clientsToCover), t("rCoverS")),
          prKpi(t("rBreak"), rec.breakEvenMonth ? t("rBreakV", { m: rec.breakEvenMonth }) : t("rBreakNo"), `${t("rClients")}: ${nfa(S.a.extra)}`),
          prKpi(t("rNet"), money(rec.totalNetCents), t("rNetS"))),
        prSec(t("rChart"), chartRec(rec), legendA(rec)),
        prSec(t("rScen"), recScenarios(profit)),
        h("div", { class: "cc-prsec" }, warn(t("aWarn"), t("aWarnT")))));
    }
  } else {
    const sim = simOf(S.b);
    /* R3: aviso de uso interno al inicio de cada hoja del PDF B (texto autorizado). */
    const internal = () => h("div", { class: "cc-printernal", role: "note" }, h("strong", null, t("internalUseH")), " — ", t("internalUseT"));
    sheets.push(sheet(
      internal(),
      h("h1", { class: "cc-prh1" }, t("prTitleB")), warn(t("bWarn"), t("bWarnT")),
      h("div", { class: "cc-legal cc-prlegal" }, t("legal")),
      h("div", { class: "cc-prkpis" },
        prKpi(t("kComm", { t: sim.months }), money(sim.monthlyCommissionEndCents), t("kCommS"), true),
        prKpi(t("kCum"), money(sim.cumCommissionCents), t("kCumS", { t: sim.months })),
        prKpi(t("kPort", { t: sim.months }), t("clientsApprox", { n: nf(C.clients(sim.activeEnd)) }), t("kPortS", { c: nf(C.clients(sim.totalNew)), b: nf(C.clients(sim.totalChurn)) })),
        prKpi(t("kNew"), t("clientsApprox", { n: nfa(sim.newPerMonth) })),
        prKpi(t("kHours"), t("hours", { n: nfa(sim.hoursPerMonth) }), t("bHoursHint")),
        prKpi(t("kRate"), sim.closeRate ? pct(sim.closeRate * 100, 1) : "—", sim.prospectsPerSale ? t("kRateS", { p: nfa(sim.prospectsPerSale) }) : "")),
      prSec(t("prInputs"), h("p", { class: "cc-note" }, [
        [t("bHours"), t("hours", { n: nf(S.b.hoursPerDay, 1) })], [t("bProsp"), nf(S.b.prospectsPerDay)], [t("bSales"), nf(S.b.salesPerDay, 2)],
        [t("bDays"), String(S.b.activeDays)], [t("bRet"), pct(S.b.retentionPct)], [t("bMonths"), `${sim.months}\u00a0${unit(sim.months)}`],
      ].map(([l, v], i) => [i ? " · " : "", h("span", { class: "cc-prin" }, `${l}: `, h("b", null, v))]))),
      h("div", { class: "cc-prsec cc-prsec--chartb" }, h("h2", null, t("chB")), chartB(sim), legendB()),
      h("p", { class: "cc-note cc-prrules" }, t("bRules"))));
    sheets.push(sheet(
      internal(),
      prSec(t("cmpB", { t: sim.months }), bCompareTable()),
      h("div", { class: "cc-prsec cc-prdet" }, h("h2", null, t("det")), bDetail(sim), h("p", { class: "cc-note" }, t("bNote"))),
      warn(t("bWarn"), t("bWarnT"), "cc-warn--sm"),
      h("div", { class: "cc-legal cc-prlegal cc-prlegal--sm" }, t("legal"))));
  }
  fill($("#cc-print"), sheets);
}

/* ---------------------------------------------------------------- */
/* Eventos                                                            */
/* ---------------------------------------------------------------- */
document.addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return;
  if (b.dataset.lang) { S.lang = b.dataset.lang; renderAll(); return; }
  if (b.dataset.mod) { setMod(b.dataset.mod); return; }
  if (b.dataset.lmod) { setMod(b.dataset.lmod); return; }
  if (b.dataset.per) { S.a.months = Number(b.dataset.per); renderAll(); return; }
  if (b.dataset.bm) { S.b.months = Number(b.dataset.bm); renderAll(); return; }
  if (b.dataset.scen && b.dataset.scen !== "custom") { Object.assign(S.b, C.SCENARIOS[b.dataset.scen], { scenario: b.dataset.scen }); renderAll(); return; }
  if (b.dataset.use) { Object.assign(S.b, C.SCENARIOS[b.dataset.use], { scenario: b.dataset.use }); renderAll(); return; }
  switch (b.id) {
    case "btn-present": document.body.classList.add("cc-present"); window.scrollTo(0, 0); $("#btn-present-exit").focus(); refit(); break;
    case "btn-present-exit": document.body.classList.remove("cc-present"); $("#btn-present").focus(); refit(); break;
    case "btn-live": openLive(); break;
    case "l-exit": closeLive(); break;
    case "l-export": case "btn-img": exportPng(); break;
    case "btn-pdf": buildPrint(); window.print(); break;
  }
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") { document.body.classList.remove("cc-present"); closeLive(); queueRefit(); }
  /* Pestañas A/B con flechas (patrón ARIA tablist) */
  if (e.target.classList?.contains("cc-tab") && (e.key === "ArrowRight" || e.key === "ArrowLeft")) {
    const m = S.mod === "a" ? "b" : "a"; setMod(m); $(`.cc-tab[data-mod="${m}"]`).focus();
  }
});
window.addEventListener("beforeprint", buildPrint);
window.addEventListener("resize", queueRefit);
if (document.fonts && document.fonts.ready) document.fonts.ready.then(queueRefit);

const onB = (id, k) => $(id).addEventListener("input", (e) => { S.b[k] = Number(e.target.value); S.b.scenario = "custom"; renderAll(); });
onB("#b-hours", "hoursPerDay"); onB("#b-prosp", "prospectsPerDay"); onB("#b-sales", "salesPerDay"); onB("#b-days", "activeDays"); onB("#b-ret", "retentionPct");
document.addEventListener("input", (e) => {
  const k = { "l-sales": "salesPerDay", "l-ret": "retentionPct" }[e.target.id];
  if (k) { S.b[k] = Number(e.target.value); S.b.scenario = "custom"; syncFormB(); renderB(); renderLive({ controls: false }); }
});
$("#a-custom").addEventListener("change", (e) => {
  const v = Math.round(Number(e.target.value));
  const ok = v >= 1 && v <= 60;
  e.target.setAttribute("aria-invalid", String(!ok && e.target.value !== ""));
  if (ok) { S.a.months = v; renderAll(); }
});
$("#a-rec").addEventListener("change", (e) => { S.a.rec = e.target.checked; renderAll(); });
$("#a-ticket").addEventListener("input", (e) => { S.a.ticket = Math.max(0, Number(e.target.value) || 0); renderA(); });
$("#a-margin").addEventListener("input", (e) => { S.a.margin = Number(e.target.value); syncFormA(); renderA(); });
$("#a-extra").addEventListener("input", (e) => { S.a.extra = Number(e.target.value); syncFormA(); renderA(); });

renderAll(); setMod("a");
$("#cc-ready").hidden = true;
