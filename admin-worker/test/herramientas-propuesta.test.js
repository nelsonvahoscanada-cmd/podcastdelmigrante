/*
  Generador de Propuestas Comerciales (OT-005, Fase C1): /herramientas/propuesta.
  - Misma protección que el resto del panel: sin identidad verificada, 403.
  - CSP propia y estricta (sin red ni estilos en línea); el resto no cambia.
  - Condiciones comerciales idénticas a la landing vigente (D5).
  - Empresa / Persona natural, QR según su destino real (D2, D2-bis).
  - Páginas 4 y 6 opcionales; aviso «sin garantías» siempre presente (D3).
  - Traspaso desde la demo: código de un solo uso, origen, emisor y
    destinatario verificados; sin datos personales de contacto (D1-C).
  - Sin red, cookies, almacenamiento ni HTML construido con texto.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import vm from "node:vm";
import worker from "../src/index.js";
import * as C from "../public/js/propuesta-core.js";
import * as B from "../public/js/propuesta-puente.js";
import * as PD from "../public/js/demo-premium-core.js";

const read = (f) => readFileSync(new URL("../" + f, import.meta.url), "utf8");
const noComments = (js) => js.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const assets = { fetch: async (req) => new Response("asset " + new URL(req.url).pathname, { headers: { "Content-Type": "text/html" } }) };
const local = { ALLOW_LOCAL_DEV: "1", ASSETS: assets };
const get = (path, env, ip = "127.0.0.1") => worker.fetch(new Request("https://admin.podcastdelmigrante.com" + path, { headers: ip ? { "CF-Connecting-IP": ip } : {} }), env);
const STRICT_CSP = "default-src 'self'; script-src 'self'; img-src 'self' data: blob:; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; connect-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
const PANEL_CSP = "default-src 'self'; script-src 'self' https://podcastdelmigrante.com; img-src 'self' https://podcastdelmigrante.com data:; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";
const NOW = Date.UTC(2026, 11, 19, 18, 0, 0);

/* ---------------- acceso y CSP ---------------- */
test("sin identidad verificada: 403 en el Generador y en sus archivos", async () => {
  for (const p of ["/herramientas/propuesta", "/herramientas/propuesta.html", "/js/herramientas-propuesta.js", "/js/propuesta-core.js", "/js/propuesta-puente.js", "/css/herramientas-propuesta.css"]) {
    assert.equal((await get(p, { ASSETS: assets })).status, 403, p + " sin modo local ni Access");
    assert.equal((await get(p, local, "203.0.113.9")).status, 403, p + " desde fuera de la máquina");
  }
});

test("con identidad: CSP propia y estricta solo en /herramientas/propuesta; el resto no cambia", async () => {
  for (const p of ["/herramientas/propuesta", "/herramientas/propuesta/", "/herramientas/propuesta.html"]) {
    const res = await get(p, local);
    assert.equal(res.status, 200, p);
    assert.equal(res.headers.get("Content-Security-Policy"), STRICT_CSP, p);
    assert.equal(res.headers.get("X-Frame-Options"), "DENY");
    assert.equal(res.headers.get("Referrer-Policy"), "no-referrer");
    assert.equal(res.headers.get("Cache-Control"), "no-store");
  }
  assert.doesNotMatch(STRICT_CSP, /unsafe-inline|unsafe-eval|connect-src (?!'none')/, "ninguna directiva relajada para el traspaso");
  for (const p of ["/herramientas/propuestas", "/herramientas/propuesta.htm", "/herramientas/propuesta/x", "/js/herramientas-propuesta.js", "/"]) {
    assert.equal((await get(p, local)).headers.get("Content-Security-Policy"), PANEL_CSP, p);
  }
  assert.equal((await get("/herramientas", local)).headers.get("Content-Security-Policy"), STRICT_CSP, "el Centro conserva su CSP");
  assert.match((await get("/herramientas/demo", local)).headers.get("Content-Security-Policy"), /media-src blob:; .*connect-src 'none'/, "la demo conserva su CSP");
});

/* ---------------- código limpio ---------------- */
test("sin red, cookies, almacenamiento, registros ni HTML construido con texto", () => {
  for (const f of ["public/js/propuesta-core.js", "public/js/propuesta-puente.js", "public/js/herramientas-propuesta.js"]) {
    const js = noComments(read(f));
    assert.doesNotMatch(js, /fetch\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|BroadcastChannel|SharedWorker/, f);
    assert.doesNotMatch(js, /localStorage|sessionStorage|indexedDB|document\.cookie|caches\./, f);
    assert.doesNotMatch(js, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function/, f);
    assert.doesNotMatch(js, /console\.|stripe\.com|\/api\//i, f + ": sin registros ni llamadas a la API o a Stripe");
  }
  assert.doesNotMatch(noComments(read("public/js/propuesta-core.js")), /\b(document|window|location|navigator)\./, "el núcleo es puro (portable al portal de representantes)");
  const html = read("public/herramientas/propuesta.html");
  assert.doesNotMatch(html, /<script>(?!<\/script>)|<style>| style=/, "sin scripts ni estilos en línea");
  assert.match(html, /<script src="\/js\/vendor\/qrcode-generator\.js"><\/script>\n<script type="module" src="\/js\/herramientas-propuesta\.js"><\/script>/);
  assert.match(html, /<meta name="robots" content="noindex, nofollow">/);
  assert.match(html, /<span class="topbar__glabel" id="navCom">Gestión comercial<\/span><a href="\/herramientas">Centro de herramientas<\/a>/);
  assert.doesNotMatch(html, /navigator\.share|Compartir archivo/, "no se ofrece compartir archivos desde la herramienta (D4)");
});

test("impresión: tamaño carta sin márgenes, una página por hoja de 816 × 1056 px", () => {
  const css = read("public/css/herramientas-propuesta.css");
  assert.match(css, /@page \{ size: letter; margin: 0; \}/);
  assert.match(css, /\.pg \{ width: 816px; height: 1056px;/);
  assert.match(css, /\.pg-wrap \{ width: 8\.5in !important; height: 11in !important;[^}]*break-after: page;/);
  assert.match(css, /print-color-adjust: exact/);
});

/* ---------------- condiciones comerciales (D5) ---------------- */
const textOf = (html) => html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ");
test("precio y condiciones idénticos a la landing vigente, sin plan gratuito ni otros precios", () => {
  for (const [lang, file] of [["es", "../../miniweb.html"], ["en", "../../en/miniweb.html"]]) {
    const url = new URL(file, import.meta.url);
    if (!existsSync(url)) continue; // el panel se prueba también fuera del árbol del sitio
    const landing = textOf(readFileSync(url, "utf8"));
    for (const [k, v] of Object.entries(C.CONDITIONS[lang])) assert.ok(landing.includes(v), `${lang}.${k} no coincide con la landing: «${v}»`);
    assert.ok(landing.includes(`${C.CONDITIONS[lang].price} ${C.CONDITIONS[lang].per}`), lang + ": precio completo");
  }
  const core = noComments(read("public/js/propuesta-core.js"));
  assert.deepEqual([...new Set(core.match(/\$\d+\.\d\d/g))], ["$24.99"], "un único precio: $24.99 CAD");
  assert.doesNotMatch(core, /gratuit|free plan|free listing/i, "sin plan gratuito");
  for (const l of C.LANGS) for (const k of C.KINDS) {
    const tx = C.texts(l, k);
    assert.match(tx.p5s[3][1], /Stripe/, "paso 4: enlace individual y pago con tarjeta por Stripe");
  }
});

/* ---------------- textos ES/EN, empresa/persona (D2) ---------------- */
const shape = (v) => (Array.isArray(v) ? (v.every((x) => typeof x === "string") ? "lista" : v.map(shape)) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, shape(v[k])])) : typeof v);
test("textos completos y con la misma estructura en español e inglés, para empresa y persona", () => {
  for (const k of C.KINDS) assert.deepEqual(shape(C.texts("en", k)), shape(C.texts("es", k)), k);
  const e = C.texts("es", "empresa"), p = C.texts("es", "persona");
  assert.match(e.p1l, /su negocio/); assert.match(p.p1l, /su actividad profesional/);
  assert.equal(e.p2f[0][0], "Su negocio en una sola dirección"); assert.equal(p.p2f[0][0], "Sus servicios en una sola dirección");
  assert.match(C.texts("en", "persona").p5s[0][1], /professional details/);
  assert.throws(() => C.texts("fr", "empresa"), /idioma/);
  assert.throws(() => C.texts("es", "otro"), /tipo/);
  const walk = (v) => (typeof v === "string" ? [v] : Object.values(v || {}).flatMap(walk));
  for (const l of C.LANGS) for (const k of C.KINDS) for (const s of walk(C.texts(l, k))) assert.doesNotMatch(s, /\{(?!n\}|d\}|i\}|a\}|fn\}|p\}|r\}|commit\}|month13\}|cancel\}|noPay\})/, "marcadores conocidos: " + s);
});

/* ---------------- revisión editorial (C1-B) ---------------- */
test("revisión editorial: trato de usted, sin Plan Gratuito, sin promesas no implementadas ni garantías", () => {
  const walk = (v) => (typeof v === "string" ? [v] : Object.values(v || {}).flatMap(walk));
  for (const k of C.KINDS) {
    const es = C.texts("es", k);
    for (const [h, d] of es.p5s) {
      assert.doesNotMatch(h, /^(Envía|Aprueba|Contrata|Completa)\b/, "usted: " + h);
      assert.doesNotMatch(d, /\b(Completa|recibe|tu|tus|puedes|tienes)\b/, "usted: " + d);
    }
  }
  for (const l of C.LANGS) for (const k of C.KINDS) {
    const all = walk(C.texts(l, k)).join(" ");
    assert.doesNotMatch(all, /plan gratuito|free plan|gratuit|free listing|fichas gratuitas/i, "sin Plan Gratuito");
    assert.doesNotMatch(all, /bilingüe|bilingual/i, "la miniweb bilingüe no está implementada");
    assert.doesNotMatch(all, /\bcite\b|\bcitar|garantizamos (?!posiciones)|we guarantee/i, "sin promesas de cita ni garantías");
    if (k === "persona") assert.doesNotMatch(all.replace(/condiciones completas[^.]*\.|full terms[^.]*\./gi, ""), /Directorio|Directory/, "persona: sin clasificación en el Directorio");
    else assert.match(all, l === "es" ? /Prioridad en el Directorio/ : /Priority in the Directory/);
  }
});

/* ---------------- QR y UTM (D2-bis) ---------------- */
test("UTM del QR de la propuesta: exacto, genérico y sin datos del representante", () => {
  assert.equal(C.landingURL("es"), "https://podcastdelmigrante.com/miniweb?utm_source=centro_comercial&utm_medium=propuesta_pdf&utm_campaign=premium_sales_center&utm_content=v1");
  assert.equal(C.landingURL("en"), "https://podcastdelmigrante.com/en/miniweb?utm_source=centro_comercial&utm_medium=propuesta_pdf&utm_campaign=premium_sales_center&utm_content=v1");
  assert.deepEqual([...new URL(C.landingURL("es")).searchParams.keys()], ["utm_source", "utm_medium", "utm_campaign", "utm_content"]);
  assert.throws(() => C.landingURL("fr"), /idioma/);
});

const base = (o = {}) => C.normalize({ lang: "es", kind: "empresa", tpl: "rest", name: "La Fonda de Rosa", city: "Calgary", rep: { nombre: "Ana Pérez", telefono: "+1 403 000 0000" }, ...o });
test("QR de la miniweb: demostración solo para empresas autorizadas; si no, la landing rotulada como tal", () => {
  const demo = C.qrPlan(base({ demoConsent: true }), NOW);
  assert.equal(demo.mode, "demo");
  assert.match(demo.web, /^https:\/\/podcastdelmigrante\.com\/demo-premium#v=1&/);
  const parsed = PD.parseDemo(demo.web.split("#")[1], NOW);
  assert.equal(parsed.status, "ok"); assert.equal(parsed.data.name, "La Fonda de Rosa");
  assert.equal(demo.expires - NOW <= 7 * 864e5 && demo.expires - NOW > 6.9 * 864e5, true, "caduca a los 7 días");
  assert.match(C.qrPlan(base({ demoConsent: true, lang: "en" }), NOW).web, /^https:\/\/podcastdelmigrante\.com\/en\/demo-premium#v=1&/);
  for (const [why, m] of [
    ["sin autorización", base()],
    ["persona natural, aun con autorización", base({ kind: "persona", name: "Ana María Torres", demoConsent: true })],
    ["nombre con enlace", base({ demoConsent: true, name: "Fonda www.fonda.com" })],
    ["nombre con teléfono", base({ demoConsent: true, name: "Fonda 4035550101" })],
  ]) {
    const q = C.qrPlan(m, NOW);
    assert.equal(q.mode, "landing", why);
    assert.equal(q.web, C.landingURL("es"), why);
    assert.doesNotMatch(q.web, /#|Ana|Fonda/, why + ": sin datos personales en la URL");
  }
  assert.equal(base({ kind: "persona", demoConsent: true }).demoConsent, false, "la autorización solo aplica a empresas");
  const tx = C.texts("es", "persona");
  assert.equal(tx.qrLandT, "QR de la página oficial"); assert.doesNotMatch(tx.qrLandP, /abre su miniweb/i, "no se presenta como QR de una miniweb personalizada");
  assert.equal(tx.p6q.landing, "Página oficial");
});

test("vCard de demostración: UTF-8, «(DEMO)», nota de contacto ficticio y teléfono/correo inexistentes", () => {
  const e = C.vcardText(base({ name: "Panadería Ñandú; Café, Té" }));
  assert.match(e, /^BEGIN:VCARD\r\nVERSION:3\.0\r\n/);
  assert.match(e, /\r\nFN:Camila Restrepo \(DEMO\)\r\n/);
  assert.match(e, /\r\nN:Restrepo \(DEMO\);Camila;;;\r\n/);
  assert.match(e, /\r\nORG:Panadería Ñandú\\; Café\\, Té\r\n/, "nombre comercial escapado");
  assert.match(e, /\r\nTEL;TYPE=CELL:\+1 403 555 0101\r\n/);
  assert.match(e, /\r\nEMAIL;TYPE=INTERNET,WORK:hola@panaderianandu.*\.example\r\n/);
  assert.match(e, /\r\nNOTE:DEMOSTRACIÓN - contacto ficticio\\, no es un contacto real\r\nEND:VCARD\r\n$/);
  const p = C.vcardText(base({ kind: "persona", name: "Ana María Torres", activity: "Asesora de seguros", lang: "en" }));
  assert.match(p, /\r\nFN:Ana María Torres \(DEMO\)\r\n/);
  assert.match(p, /\r\nTITLE:Asesora de seguros\r\n/);
  assert.doesNotMatch(p, /\r\nORG:/, "persona natural: sin empresa");
  assert.match(p, /EMAIL;TYPE=INTERNET,WORK:contact@anamariatorres\.example/);
  assert.match(p, /NOTE:DEMO - fictional contact\\, not a real person/);
});

test("los QR caben en el tamaño previsto (vCard más larga y enlace de demostración)", () => {
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(read("public/js/vendor/qrcode-generator.js") + ";this.qrcode=qrcode;", ctx);
  ctx.qrcode.stringToBytes = ctx.qrcode.stringToBytesFuncs["UTF-8"];
  const long = base({ kind: "persona", name: "Á".repeat(60), activity: "É".repeat(80), city: "Í".repeat(40) });
  for (const [text, ecl] of [[C.vcardText(long), "L"], [C.vcardText(base()), "L"], [C.qrPlan(base({ demoConsent: true, name: "Ñ".repeat(60) }), NOW).web, "M"], [C.landingURL("en"), "M"]]) {
    const q = ctx.qrcode(0, ecl); q.addData(text, "Byte"); q.make();
    assert.ok(q.getModuleCount() <= 97, "QR legible a 128 px: " + q.getModuleCount() + " módulos");
  }
});

/* ---------------- páginas (D3) ---------------- */
test("seis páginas por defecto; la 4 y la 6 opcionales, el aviso «sin garantías» nunca falta", () => {
  const all = C.pagePlan({});
  assert.deepEqual(all.ids, ["p1", "p2", "p3", "p4", "p5", "p6"]);
  assert.deepEqual(all.sec, { p2: 1, p3: 2, p4: 3, p5: 4, p6: 5 });
  assert.equal(all.guaranteeOnP5, false);
  const no4 = C.pagePlan({ p4: false });
  assert.deepEqual(no4.ids, ["p1", "p2", "p3", "p5", "p6"]);
  assert.equal(no4.total, 5); assert.equal(no4.num.p5, 4); assert.equal(no4.sec.p6, 4);
  assert.equal(no4.guaranteeOnP5, true, "el aviso pasa a la página de inversión");
  assert.deepEqual(C.pagePlan({ p4: false, p6: false }).ids, ["p1", "p2", "p3", "p5"]);
  assert.deepEqual(base({ pages: { p1: false, p2: false, p3: false, p5: false } }).pages, { p1: true, p2: true, p3: true, p4: true, p5: true, p6: true }, "1, 2, 3 y 5 son obligatorias");
  const ui = read("public/js/herramientas-propuesta.js");
  assert.match(ui, /plan\.guaranteeOnP5 && el\("p", \{ class: "pg-note pg-guar", "data-guarantee": "p5", text: K\.noGuarantee \}\)/);
  assert.match(ui, /C\.CONDITIONS\[m\.lang\]\.noGuarantee/, "página 4: aviso literal de la landing");
});

/* ---------------- saneamiento ---------------- */
test("entradas saneadas: sin controles ni caracteres de dirección, colores válidos, límites", () => {
  const m = C.normalize({ name: "Fonda\u202e de\u0000 Rosa\n", city: "Calgary\u200f", desc: "a\r\nb\u0007", p: '#zzz"><script>', a: "#ABCDEF", services: ["Uno", "", "Dos", "Tres", "Cuatro", "Cinco"], rep: { nombre: "Ana", telefono: "llámame", correo: "ana@" } });
  assert.equal(m.name, "Fonda de Rosa");
  assert.equal(m.city, "Calgary");
  assert.equal(m.desc, "a\nb");
  assert.equal(m.p, PD.tplById("rest").c[0], "color inválido → color de la plantilla");
  assert.equal(m.a, "#abcdef");
  assert.deepEqual(m.services, ["Uno", "Dos", "Tres", "Cuatro"]);
  assert.equal(m.rep.telefono, ""); assert.equal(m.rep.correo, "");
  assert.deepEqual(m.rep.errors, { telefono: true, correo: true });
  assert.equal(C.normalize({ name: "x".repeat(200) }).name.length, C.MAX.name);
  assert.equal(C.normalize({ tpl: "inexistente" }).tpl, PD.TPL[0].id);
  assert.equal(C.normalize({ share: { cat: "rest-otra", city: "cgy", sv: [0] } }).share, null, "selección de la demo validada");
  assert.deepEqual(C.readyIssues(C.normalize({})), ["nombre", "repNombre", "repContacto"]);
  assert.deepEqual(C.readyIssues(base()), []);
});

test("datos recibidos de la demo: solo los campos de la propuesta, nunca el contacto personal", () => {
  const m = C.fromDemo({ lang: "en", tpl: "beauty", name: "Studio Luz", owner: "María Real", phone: "+1 403 222 3333", email: "maria@real.ca", instagram: "@maria", desc: "Hola", services: ["A"], p: "#112233", a: "#445566", share: null, demoConsent: true, kind: "persona" });
  assert.equal(m.kind, "empresa"); assert.equal(m.lang, "en"); assert.equal(m.name, "Studio Luz"); assert.equal(m.demoConsent, true);
  assert.doesNotMatch(JSON.stringify(m), /María Real|222 3333|maria@real|@maria/);
  for (const bad of [null, [], "x", { tpl: "rest" }, { tpl: "nope", name: "X" }]) assert.equal(C.fromDemo(bad), null, JSON.stringify(bad));
  assert.deepEqual([...C.DEMO_FIELDS].sort(), ["a", "activity", "city", "demoConsent", "desc", "lang", "name", "p", "services", "share", "tpl"]);
});

/* ---------------- traspaso entre pestañas (D1-C) ---------------- */
test("código de un solo uso: 128 bits aleatorios, formato estricto", () => {
  const seen = new Set();
  for (let i = 0; i < 200; i++) { const c = B.newCode(); assert.ok(B.isCode(c), c); seen.add(c); }
  assert.equal(seen.size, 200);
  const k = B.newCode();
  assert.equal(B.codeFromHash("#k=" + k), k);
  for (const h of ["", "#", "#k=", "#k=" + k + "&n=Fonda", "#k=" + k.toUpperCase(), "#k=" + k.slice(1), "#v=1&k=" + k, "k=" + k]) assert.equal(B.codeFromHash(h), null, h);
});

test("demo: el aviso «listo» solo se acepta del destinatario correcto, con su código, a tiempo y una vez", () => {
  const win = {}, other = {}, k = B.newCode(), origin = "https://admin.podcastdelmigrante.com";
  const pending = { k, win, exp: 1000, used: false };
  const ev = (o = {}) => ({ origin, source: win, data: { type: B.MSG_READY, k }, ...o });
  assert.equal(B.acceptReady(ev(), pending, origin, 999), true);
  assert.equal(B.acceptReady(ev({ origin: "https://podcastdelmigrante.com" }), pending, origin, 999), false, "otro origen");
  assert.equal(B.acceptReady(ev({ origin: "null" }), pending, origin, 999), false, "origen opaco");
  assert.equal(B.acceptReady(ev({ source: other }), pending, origin, 999), false, "otra ventana");
  assert.equal(B.acceptReady(ev({ data: { type: B.MSG_READY, k: B.newCode() } }), pending, origin, 999), false, "otro código");
  assert.equal(B.acceptReady(ev({ data: { type: B.MSG_DATA, k } }), pending, origin, 999), false, "otro tipo");
  assert.equal(B.acceptReady(ev({ data: "listo" }), pending, origin, 999), false, "mensaje no estructurado");
  assert.equal(B.acceptReady(ev(), pending, origin, 1001), false, "código caducado");
  assert.equal(B.acceptReady(ev(), { ...pending, used: true }, origin, 999), false, "código ya usado");
  assert.equal(B.acceptReady(ev(), null, origin, 999), false);
  assert.equal(B.CODE_TTL_MS, 120000); assert.equal(B.WAIT_MS, 10000);
});

test("Generador: los datos solo se aceptan de la pestaña que lo abrió, del mismo origen y con su código", () => {
  const opener = {}, k = B.newCode(), origin = "https://admin.podcastdelmigrante.com";
  const expect = { origin, opener, k };
  const ev = (o = {}) => ({ origin, source: opener, data: { type: B.MSG_DATA, k, data: {} }, ...o });
  assert.equal(B.acceptData(ev(), expect), true);
  assert.equal(B.acceptData(ev({ origin: "https://evil.example" }), expect), false);
  assert.equal(B.acceptData(ev({ source: {} }), expect), false);
  assert.equal(B.acceptData(ev({ data: { type: B.MSG_DATA, k: B.newCode() } }), expect), false);
  assert.equal(B.acceptData(ev({ data: { type: B.MSG_READY, k } }), expect), false);
  assert.equal(B.acceptData(ev(), { ...expect, opener: null }), false, "sin pestaña de origen");
});

test("puente: código solo en el fragmento, se borra al llegar, destino restringido al mismo origen", () => {
  const js = noComments(read("public/js/propuesta-puente.js"));
  assert.match(js, /window\.open\(`\$\{PATH\}#k=\$\{k\}`, "_blank"\)/);
  assert.match(js, /history\.replaceState\(null, "", location\.pathname \+ location\.search\)/);
  assert.match(js, /window\.opener = null/);
  assert.equal((js.match(/postMessage\(/g) || []).length, 2);
  assert.equal((js.match(/postMessage\([^)]*location\.origin\)/g) || []).length, 2, "nunca con destino «*»");
  assert.doesNotMatch(js, /postMessage\([^)]*["']\*["']/);
});

test("Miniweb Live Demo: único cambio, el botón «Generar propuesta» y su emisor sin datos de contacto", () => {
  const js = noComments(read("public/js/herramientas-demo.js"));
  assert.match(js, /import \{ openGenerator, imageToBlob \} from "\/js\/propuesta-puente\.js";/);
  const payload = js.match(/function propPayload\(\)\{[\s\S]*?\n\$\('#btnProp'\)/)[0];
  assert.doesNotMatch(payload, /owner|phone|email|\bwa\b|instagram|facebook|tiktok|linkedin|role/, "no viajan persona, teléfonos, correos ni redes");
  assert.match(payload, /data:\{lang:S\.lang,tpl:S\.tpl,name:f\.bizName,activity:f\.activity,city:f\.city,desc:f\.desc,services:f\.svcs\.slice\(0,4\),p:S\.c\.p,a:S\.c\.a,/);
  const html = read("public/herramientas/demo.html");
  assert.equal((html.match(/id="btnProp"/g) || []).length, 1);
  assert.match(html, /<button type="button" class="btn" id="btnProp" data-i="propBtn">Generar propuesta<\/button>/);
});
