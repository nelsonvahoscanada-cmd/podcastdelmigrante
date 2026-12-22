/*
  Calculadora Comercial (OT-005, Fase C2.2): /herramientas/calculadora.
  - Misma protección que el resto del panel: sin identidad verificada, 403.
  - CSP propia y estricta (sin red ni estilos en línea); el resto no cambia.
  - Simulador independiente: sin API del panel, Stripe, registros financieros,
    red, cookies, almacenamiento ni HTML construido con texto.
  - Precio y regla del mes 13 iguales a la landing y a fidelidad.js.
  - Textos ES/EN completos, sin «precio final», con las advertencias
    obligatorias y las reglas D-5 / D-6 documentadas.
  - Advertencias presentes en pantalla, PDF, imagen PNG y TikTok Live.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import worker from "../src/index.js";
import * as C from "../public/js/calculadora-core.js";
import { T } from "../public/js/calculadora-textos.js";
import { CONDITIONS } from "../public/js/propuesta-core.js";
import { REQUERIDAS_DEFECTO } from "../../functions/_lib/fidelidad.js";
import { TOOLS } from "../public/js/herramientas-catalogo.js";

const read = (f) => readFileSync(new URL("../" + f, import.meta.url), "utf8");
const noComments = (js) => js.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const assets = { fetch: async (req) => new Response("asset " + new URL(req.url).pathname, { headers: { "Content-Type": "text/html" } }) };
const local = { ALLOW_LOCAL_DEV: "1", ASSETS: assets };
const get = (path, env, ip = "127.0.0.1") => worker.fetch(new Request("https://admin.podcastdelmigrante.com" + path, { headers: ip ? { "CF-Connecting-IP": ip } : {} }), env);
const STRICT_CSP = "default-src 'self'; script-src 'self'; img-src 'self' data: blob:; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; connect-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
const PANEL_CSP = "default-src 'self'; script-src 'self' https://podcastdelmigrante.com; img-src 'self' https://podcastdelmigrante.com data:; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";
const FILES = ["public/js/calculadora-core.js", "public/js/calculadora-textos.js", "public/js/herramientas-calculadora.js"];

/* ---------------- acceso y CSP ---------------- */
test("sin identidad verificada: 403 en la Calculadora y en sus archivos", async () => {
  for (const p of ["/herramientas/calculadora", "/herramientas/calculadora.html", "/js/herramientas-calculadora.js", "/js/calculadora-core.js", "/js/calculadora-textos.js", "/css/herramientas-calculadora.css"]) {
    assert.equal((await get(p, { ASSETS: assets })).status, 403, p + " sin modo local ni Access");
    assert.equal((await get(p, local, "203.0.113.9")).status, 403, p + " desde fuera de la máquina");
  }
});

test("con identidad: CSP propia y estricta solo en /herramientas/calculadora; el resto no cambia", async () => {
  for (const p of ["/herramientas/calculadora", "/herramientas/calculadora/", "/herramientas/calculadora.html"]) {
    const res = await get(p, local);
    assert.equal(res.status, 200, p);
    assert.equal(res.headers.get("Content-Security-Policy"), STRICT_CSP, p);
    assert.equal(res.headers.get("X-Frame-Options"), "DENY");
    assert.equal(res.headers.get("X-Robots-Tag"), "noindex, nofollow");
    assert.equal(res.headers.get("Referrer-Policy"), "no-referrer");
    assert.equal(res.headers.get("Cache-Control"), "no-store");
  }
  assert.doesNotMatch(STRICT_CSP, /unsafe-inline|unsafe-eval|connect-src (?!'none')/);
  for (const p of ["/herramientas/calculadoras", "/herramientas/calculadora.htm", "/herramientas/calculadora/x", "/js/herramientas-calculadora.js", "/"]) {
    assert.equal((await get(p, local)).headers.get("Content-Security-Policy"), PANEL_CSP, p);
  }
  assert.equal((await get("/herramientas", local)).headers.get("Content-Security-Policy"), STRICT_CSP, "el Centro conserva su CSP");
  assert.equal((await get("/herramientas/propuesta", local)).headers.get("Content-Security-Policy"), STRICT_CSP, "el Generador conserva su CSP");
  assert.match((await get("/herramientas/demo", local)).headers.get("Content-Security-Policy"), /media-src blob:; .*connect-src 'none'/, "la demo conserva su CSP");
});

test("sin ruta pública: el simulador solo existe en el panel privado", () => {
  assert.ok(!existsSync(new URL("../../calculadora.html", import.meta.url)), "no hay /calculadora en el sitio público");
  assert.ok(!existsSync(new URL("../../en/calculadora.html", import.meta.url)));
  assert.ok(!existsSync(new URL("../../functions/calculadora.js", import.meta.url)));
});

/* ---------------- código limpio e independiente ---------------- */
test("sin red, cookies, almacenamiento, API del panel, Stripe ni HTML construido con texto", () => {
  for (const f of FILES) {
    const js = noComments(read(f));
    assert.doesNotMatch(js, /fetch\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|BroadcastChannel|SharedWorker|postMessage/, f);
    assert.doesNotMatch(js, /localStorage|sessionStorage|indexedDB|document\.cookie|caches\./, f);
    assert.doesNotMatch(js, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function/, f);
    assert.doesNotMatch(js, /console\.|stripe\.com|\/api\/|PAGOS_DB|billing|facturacion/i, f);
  }
  assert.deepEqual(noComments(read("public/js/herramientas-calculadora.js")).match(/\.replaceChildren\([^)]/g), null, "contenido siempre con fill(): listas aplanadas y sin «null» como texto");
  const imports = (f) => [...read(f).matchAll(/^import .* from "([^"]+)";$/gm)].map((m) => m[1]);
  assert.deepEqual(imports("public/js/herramientas-calculadora.js"), ["./calculadora-core.js", "./calculadora-textos.js"], "solo el núcleo y los textos");
  assert.deepEqual(imports("public/js/calculadora-core.js"), [], "núcleo sin dependencias");
  assert.doesNotMatch(noComments(read("public/js/calculadora-core.js")), /\b(document|window|location|navigator|self)\./, "núcleo puro, reutilizable en el portal de representantes");
  const html = read("public/herramientas/calculadora.html");
  assert.doesNotMatch(html, /<script>(?!<\/script>)|<style>| style=|<form[^>]* action=/, "sin scripts ni estilos en línea");
  assert.match(html, /<script type="module" src="\/js\/herramientas-calculadora\.js"><\/script>/);
  assert.match(html, /<meta name="robots" content="noindex, nofollow">/);
});

test("navegación del panel idéntica a la del Generador de Propuestas", () => {
  const nav = (f) => read(f).match(/<header class="topbar">[\s\S]*?<\/header>/)[0];
  assert.equal(nav("public/herramientas/calculadora.html"), nav("public/herramientas/propuesta.html"));
  assert.match(read("public/herramientas/calculadora.html"), /<a href="\/herramientas" data-t="crumbHome">/, "vuelta al Centro");
});

test("catálogo: la Calculadora figura como disponible y abre su ruta", () => {
  const t = TOOLS.find((x) => x.id === "calc");
  assert.equal(t.st, "ok");
  assert.deepEqual({ ...t.action }, { kind: "link", href: "/herramientas/calculadora", label: "Abrir calculadora" });
  assert.ok(existsSync(new URL("../public/herramientas/calculadora.html", import.meta.url)));
});

/* ---------------- precio y reglas oficiales ---------------- */
const textOf = (html) => html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ");
test("precio $24.99 CAD y mes 13 iguales a la landing vigente y a fidelidad.js", () => {
  assert.equal(C.money(C.PARAMS.priceCents), CONDITIONS.es.price, "mismo precio que el Generador (copiado de la landing)");
  assert.equal(C.money(C.PARAMS.priceCents), CONDITIONS.en.price);
  assert.equal(C.PARAMS.eligibleBeforeFree, REQUERIDAS_DEFECTO, "12 mensualidades elegibles");
  assert.equal(C.PARAMS.freeMonthIndex, REQUERIDAS_DEFECTO + 1);
  for (const file of ["../../miniweb.html", "../../en/miniweb.html"]) {
    const url = new URL(file, import.meta.url);
    if (!existsSync(url)) continue;
    assert.ok(textOf(readFileSync(url, "utf8")).includes(C.money(C.PARAMS.priceCents)), file);
  }
  const all = FILES.map((f) => noComments(read(f))).join("\n");
  assert.deepEqual([...new Set(all.match(/\$\d+\.\d\d/g))], ["$24.99", "$5.00", "$49.98"], "solo el precio vigente y los ejemplos D-2");
});

/* ---------------- textos ES/EN y advertencias ---------------- */
test("ES/EN: mismas claves y ningún texto vacío", () => {
  assert.deepEqual(Object.keys(T.en).sort(), Object.keys(T.es).sort());
  for (const l of ["es", "en"]) for (const [k, v] of Object.entries(T[l])) assert.ok(typeof v === "string" && v.trim(), `${l}.${k}`);
});

test("sin «precio final», sin HTML en los textos y sin presentar ingresos como salario o garantía", () => {
  const all = FILES.map((f) => noComments(read(f))).join("\n") + read("public/herramientas/calculadora.html");
  assert.doesNotMatch(all, /precio final|final price/i);
  for (const l of ["es", "en"]) for (const [k, v] of Object.entries(T[l])) assert.doesNotMatch(v, /<[a-z/]/i, `${l}.${k}: texto plano`);
  assert.match(T.es.bWarnT, /^No es un salario, un sueldo ni un ingreso garantizado\./);
  assert.match(T.en.bWarnT, /^This is not a salary, a wage or guaranteed income\./);
  assert.match(T.es.liveWarnB, /No es salario ni ingreso garantizado/);
  assert.match(T.en.liveWarnB, /Not a salary or guaranteed income/);
  assert.match(T.es.aWarnT, /no garantiza ventas, clientes ni resultados comerciales/);
  assert.match(T.en.aWarnT, /does not guarantee sales, customers or business results/);
  assert.match(T.es.bHoursHint, /no garantizan ventas/);
  assert.match(T.es.bScenHint, /ni sustituyen las metas comerciales oficiales/);
  assert.match(T.es.legal, /revisión legal antes de usar públicamente/);
  assert.match(T.en.legal, /legal review before using these projections publicly/);
  assert.match(T.es.liveSubA, /\$24\.99 CAD\/mes/);
  assert.doesNotMatch(T.es.band + T.en.band + T.es.prGen + T.en.prGen, /prototip/i);
});

test("D-5 y D-6 documentadas en ES/EN", () => {
  assert.match(T.es.bRules, /indefinida y sin tope mientras el cliente mantenga mensualidades elegibles pagadas y el representante permanezca vinculado y cumpla sus responsabilidades comerciales/);
  assert.match(T.es.bRules, /Los clientes pertenecen a eRadio Global Corp\.: si el representante se retira voluntariamente, conserva las comisiones ya devengadas y deja de generar nuevas/);
  assert.match(T.en.bRules, /indefinite and uncapped/);
  assert.match(T.en.bRules, /Customers belong to eRadio Global Corp\./);
  assert.match(T.es.bNote, /no modela devoluciones \(reversión proporcional\), disputas \(comisión suspendida hasta su resolución\) ni impagos \(sin comisión\)/, "D-4 documentada");
});

test("advertencias en pantalla, PDF, imagen PNG y TikTok Live; aviso legal en el panel y en el PDF B", () => {
  const ui = noComments(read("public/js/herramientas-calculadora.js"));
  const fn = (name) => ui.slice(ui.indexOf(`function ${name}(`), ui.indexOf("\n}\n", ui.indexOf(`function ${name}(`)));
  assert.match(fn("renderA"), /warn\(t\("aWarn"\), t\("aWarnT"\)\)/, "pantalla A");
  assert.match(fn("renderB"), /warn\(t\("bWarn"\), t\("bWarnT"\)\)/, "pantalla B");
  assert.match(fn("renderB"), /cc-legal cc-adm[^)]*t\("legal"\)/, "aviso legal pendiente en el módulo B");
  assert.match(fn("buildPrint"), /warn\(t\("aWarn"\), t\("aWarnT"\)\)/, "PDF A");
  assert.equal((fn("buildPrint").match(/warn\(t\("bWarn"\), t\("bWarnT"\)[,)]/g) || []).length, 2, "PDF B: en las dos hojas");
  assert.match(fn("buildPrint"), /t\("bRules"\)/, "PDF B: reglas D-5/D-6");
  assert.equal((fn("buildPrint").match(/class: "cc-legal cc-prlegal[^"]*" \}, t\("legal"\)/g) || []).length, 2, "PDF B: aviso de revisión legal pendiente en las dos hojas");
  assert.doesNotMatch(fn("buildPrint"), /cc-legal cc-adm/, "en el PDF el aviso legal no se oculta");
  assert.equal((fn("buildPrint").match(/t\("cadNote"\)/g) || []).length, 2, "PDF A: importes en CAD sin impuestos, en las dos hojas");
  assert.match(fn("drawPng"), /wrap\(x, `\$\{d\.warnH\} \$\{d\.warn\}`/, "imagen PNG");
  assert.match(fn("renderLive"), /cc-live__warn[^\n]*d\.warnH[^\n]*d\.warn/, "TikTok Live");
  assert.match(fn("liveData"), /warnH: t\("liveWarnBh"\), warn: t\("liveWarnB"\)/);
  assert.match(fn("liveData"), /warnH: t\("liveWarnAh"\), warn: t\("liveWarnA"\)/);
  const css = read("public/css/herramientas-calculadora.css");
  assert.match(css, /\.cc-print \.cc-adm \{ display: none !important; \}/, "el aviso interno y los botones no salen en el PDF");
  assert.match(css, /\.cc-body\.cc-present [^{]*\.cc-adm[^{]*\{ display: none !important; \}/, "ni en el modo presentación");
  assert.match(css, /@page \{ size: letter; margin: 0; \}/, "PDF carta sin márgenes de página: el navegador no imprime encabezados ni pies");
  assert.match(ui, /cv\.width = W; cv\.height = H;/);
  assert.match(ui, /const W = 1080, H = 1920/, "PNG 1080 × 1920");
});

/* ---------------- correcciones tras las 12 pruebas manuales (R1) ---------------- */
test("R1: cifras ajustables, % y ≈ unidos, tarjetas equilibradas y PNG ajustado", () => {
  const ui = noComments(read("public/js/herramientas-calculadora.js"));
  const css = read("public/css/herramientas-calculadora.css");
  assert.equal(T.es.pct, "{n}\u00a0%", "ES: el % no se separa de la cifra");
  assert.equal(T.es.clientsApprox, "≈\u00a0{n}");
  for (const l of ["es", "en"]) for (const [k, v] of Object.entries(T[l])) assert.doesNotMatch(v, /≈ /, `${l}.${k}: ≈ unido a la cifra`);
  assert.doesNotMatch(ui, /"≈ "|" h"/, "sin espacios normales en cifras construidas");
  assert.match(ui, /val\("cc-kpi__v", v\)/); assert.match(ui, /val\("v", d\.big\.v\)/); assert.match(ui, /val\("v", k\.v\)/);
  assert.match(css, /\.cc-body \.cc-fit \{ white-space: nowrap; font-size: calc\(min\(var\(--fmax\), var\(--fk\) \/ var\(--n, 8\)\) \* var\(--fz, 1\)\); \}/);
  assert.doesNotMatch(css, /overflow: hidden[^}]*\}[^{]*\.cc-fit|text-overflow/, "las cifras no se recortan");
  assert.match(css, /\.cc-cmp--5 > :nth-child\(n\+4\) \{ grid-column: span 3; \}/, "5 tarjetas: 3 + 2");
  assert.match(css, /\.cc-kpis--6 \{ grid-template-columns: repeat\(3, minmax\(0, 1fr\)\); \}/);
  assert.match(ui, /function fitFont\(/); assert.match(ui, /fitFont\(x, d\.big\.v,/); assert.match(ui, /fitFont\(x, k\.v,/);
  for (const l of ["es", "en"]) {
    assert.match(T[l].cadNote, /CAD/);
    assert.match(T[l].pdfHint, l === "es" ? /Encabezados y pies de página/ : /Headers and footers/);
  }
  assert.match(T.es.cadNote, /No incluyen los impuestos/);
  assert.match(read("public/herramientas/calculadora.html"), /id="pdf-hint" data-t="pdfHint">[^<]*Encabezados y pies de página/);
});

/* ---------------- R2: aviso de uso interno en el módulo B ---------------- */
test("R2: aviso de uso interno en presentación, TikTok Live y PNG del módulo B (ES/EN)", () => {
  const ui = noComments(read("public/js/herramientas-calculadora.js"));
  const css = read("public/css/herramientas-calculadora.css");
  const fn = (name) => ui.slice(ui.indexOf(`function ${name}(`), ui.indexOf("\n}\n", ui.indexOf(`function ${name}(`)));
  assert.equal(T.es.internalUse, "USO INTERNO — Pendiente de revisión legal. No autorizado para difusión pública.");
  assert.equal(T.en.internalUse, "INTERNAL USE ONLY — Pending legal review. Not authorized for public distribution.");
  for (const l of ["es", "en"]) assert.equal(`${T[l].internalUseH} — ${T[l].internalUseT}`, T[l].internalUse, `${l}: el texto mostrado es el autorizado`);
  /* Presentación: integrado en los resultados de B (no en controles externos ni oculto como interno) */
  assert.match(fn("renderB"), /h\("div", \{ class: "cc-internal", role: "note" \}, h\("strong", null, t\("internalUseH"\)\), " — ", t\("internalUseT"\)\)/);
  assert.doesNotMatch(fn("renderA"), /internalUse/, "el módulo A no cambia");
  assert.match(css, /\.cc-body\.cc-present \.cc-internal \{ display: block; \}/);
  assert.doesNotMatch(css, /\.cc-present[^{]*\.cc-internal[^{]*\{[^}]*display: none/);
  /* TikTok Live: dentro del escenario vertical, solo en B */
  assert.match(fn("renderLive"), /S\.mod === "b" \? h\("div", \{ class: "cc-live__internal", role: "note" \}, h\("b", null, t\("internalUseH"\)\), " — ", t\("internalUseT"\)\) : null/);
  assert.ok(fn("renderLive").indexOf("cc-live__internal") < fn("renderLive").indexOf("fill($(\"#live-ctl\")"), "en el escenario, no en los controles");
  /* PNG: banda dibujada en el lienzo, solo en B */
  assert.match(fn("drawPng"), /if \(S\.mod === "b"\) \{[\s\S]*t\("internalUseH"\)[\s\S]*t\("internalUseT"\)/);
  /* Se conservan las advertencias existentes */
  assert.match(fn("renderB"), /warn\(t\("bWarn"\), t\("bWarnT"\)\)/);
  assert.match(fn("renderLive"), /cc-live__warn[^\n]*d\.warnH[^\n]*d\.warn/);
  assert.match(fn("drawPng"), /wrap\(x, `\$\{d\.warnH\} \$\{d\.warn\}`/);
});

/* ---------------- R3: aviso de uso interno en las dos hojas del PDF B ---------------- */
test("R3: el PDF B lleva el aviso de uso interno en sus dos hojas, sin tocar el PDF A", () => {
  const ui = noComments(read("public/js/herramientas-calculadora.js"));
  const css = read("public/css/herramientas-calculadora.css");
  const bp = ui.slice(ui.indexOf("function buildPrint("), ui.indexOf("\n}\n", ui.indexOf("function buildPrint(")));
  const partB = bp.slice(bp.indexOf("const sim = simOf(S.b);"));
  const partA = bp.slice(0, bp.indexOf("const sim = simOf(S.b);"));
  assert.match(partB, /const internal = \(\) => h\("div", \{ class: "cc-printernal", role: "note" \}, h\("strong", null, t\("internalUseH"\)\), " — ", t\("internalUseT"\)\);/);
  assert.equal((partB.match(/sheets\.push\(sheet\(\s*internal\(\),/g) || []).length, 2, "al inicio de las dos hojas de B");
  assert.doesNotMatch(partA, /internal|cc-printernal/, "el PDF A no cambia");
  /* Se conservan las advertencias y el aviso legal en las dos hojas */
  assert.equal((partB.match(/warn\(t\("bWarn"\), t\("bWarnT\"\)/g) || []).length, 2);
  assert.equal((partB.match(/cc-legal cc-prlegal/g) || []).length, 2);
  /* Solo visible al imprimir, con color conservado y sin cortes */
  assert.match(css, /^\.cc-printernal \{ display: none; \}$/m);
  assert.match(css, /\.cc-print \.cc-printernal \{ display: block; -webkit-print-color-adjust: exact; print-color-adjust: exact;[^}]*break-inside: avoid; \}/);
});
