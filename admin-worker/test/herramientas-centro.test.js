/*
  Centro de Herramientas Comerciales (OT-005, Fase A): /herramientas.
  - Misma protección que el resto del panel: sin identidad verificada, 403.
  - CSP propia y estricta SOLO en /herramientas; el resto conserva la suya.
  - Enlaces UTM exactos y aprobados, sin identificación de representantes.
  - Catálogo coherente: estados válidos, acciones solo en herramientas disponibles.
  - Sin red, cookies, almacenamiento ni HTML construido con texto.
  - Grupo «Gestión comercial → Centro de herramientas» en la navegación.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import worker from "../src/index.js";
import { TOOLS, STATES, LANDINGS, UTM, UTM_MEDIA, landingLink, shortLink } from "../public/js/herramientas-catalogo.js";

const read = (f) => readFileSync(new URL("../" + f, import.meta.url), "utf8");
const assets = { fetch: async (req) => new Response("asset " + new URL(req.url).pathname, { headers: { "Content-Type": "text/html" } }) };
const local = { ALLOW_LOCAL_DEV: "1", ASSETS: assets };
const get = (path, env, ip = "127.0.0.1") => worker.fetch(new Request("https://admin.podcastdelmigrante.com" + path, { headers: ip ? { "CF-Connecting-IP": ip } : {} }), env);
const CENTER_CSP = "default-src 'self'; script-src 'self'; img-src 'self' data: blob:; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; connect-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
const PANEL_CSP = "default-src 'self'; script-src 'self' https://podcastdelmigrante.com; img-src 'self' https://podcastdelmigrante.com data:; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";

test("sin identidad verificada: 403 en el Centro y en sus archivos", async () => {
  for (const p of ["/herramientas", "/herramientas/", "/herramientas/index.html", "/js/herramientas-centro.js", "/js/herramientas-catalogo.js", "/css/herramientas-centro.css"]) {
    assert.equal((await get(p, { ASSETS: assets })).status, 403, p + " sin modo local ni Access");
    assert.equal((await get(p, local, "203.0.113.9")).status, 403, p + " desde fuera de la máquina");
  }
});

test("con identidad: CSP propia y estricta solo en /herramientas", async () => {
  for (const p of ["/herramientas", "/herramientas/", "/herramientas/index", "/herramientas/index.html"]) {
    const res = await get(p, local);
    assert.equal(res.status, 200, p);
    assert.equal(res.headers.get("Content-Security-Policy"), CENTER_CSP, p);
    assert.equal(res.headers.get("X-Frame-Options"), "DENY");
    assert.equal(res.headers.get("Cache-Control"), "no-store");
  }
  for (const p of ["/herramientas/otra", "/herramientas/index.htm", "/herramientasx", "/js/herramientas-centro.js", "/"]) {
    assert.equal((await get(p, local)).headers.get("Content-Security-Policy"), PANEL_CSP, p);
  }
  assert.match((await get("/herramientas/demo", local)).headers.get("Content-Security-Policy"), /media-src blob:/, "la demo conserva su CSP");
});

test("UTM: estructura exacta aprobada, sin datos de representantes", () => {
  assert.deepEqual({ ...UTM }, { source: "centro_comercial", campaign: "premium_sales_center", content: "v1" });
  assert.deepEqual([...UTM_MEDIA], ["enlace", "qr", "compartir"]);
  assert.equal(landingLink("es", "enlace"), "https://podcastdelmigrante.com/miniweb?utm_source=centro_comercial&utm_medium=enlace&utm_campaign=premium_sales_center&utm_content=v1");
  assert.equal(landingLink("en", "qr"), "https://podcastdelmigrante.com/en/miniweb?utm_source=centro_comercial&utm_medium=qr&utm_campaign=premium_sales_center&utm_content=v1");
  assert.equal(landingLink("es", "compartir"), "https://podcastdelmigrante.com/miniweb?utm_source=centro_comercial&utm_medium=compartir&utm_campaign=premium_sales_center&utm_content=v1");
  assert.throws(() => landingLink("es", "rep_ana"), /medio/);
  assert.throws(() => landingLink("fr", "qr"), /idioma/);
  for (const l of LANDINGS) for (const m of UTM_MEDIA) {
    const u = new URL(landingLink(l.lang, m));
    assert.equal(u.origin, "https://podcastdelmigrante.com");
    assert.deepEqual([...u.searchParams.keys()], ["utm_source", "utm_medium", "utm_campaign", "utm_content"], "solo los cuatro UTM: ni utm_term, ni ref, ni representante");
  }
  assert.equal(shortLink("en"), "podcastdelmigrante.com/en/miniweb");
});

test("catálogo: estados válidos, ids únicos y acciones solo en herramientas disponibles", () => {
  const ids = TOOLS.map((t) => t.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const t of TOOLS) {
    assert.ok(Object.hasOwn(STATES, t.st), t.id);
    assert.ok(t.title && t.desc, t.id);
    if (t.st !== "ok") assert.equal(t.action, undefined, `${t.id}: una herramienta no disponible no tiene botón`);
    if (t.action?.kind === "link") assert.ok(existsSync(new URL("../public" + t.action.href + ".html", import.meta.url)), t.action.href);
  }
  assert.deepEqual(TOOLS.filter((t) => t.st === "ok").map((t) => t.id), ["landing", "qr", "demo", "phone", "prop", "calc"]);
  assert.equal(TOOLS.find((t) => t.id === "prop").action.href, "/herramientas/propuesta", "Generador de propuestas (OT-005 C1)");
  assert.equal(TOOLS.find((t) => t.id === "calc").action.href, "/herramientas/calculadora", "Calculadora comercial (OT-005 C2.2)");
});

test("sin red, cookies, almacenamiento ni HTML construido con texto", () => {
  for (const f of ["public/js/herramientas-centro.js", "public/js/herramientas-catalogo.js"]) {
    const js = read(f).replace(/\/\*[\s\S]*?\*\//g, "");
    assert.doesNotMatch(js, /fetch\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource/, f);
    assert.doesNotMatch(js, /localStorage|sessionStorage|indexedDB|document\.cookie/, f);
    assert.doesNotMatch(js, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function/, f);
    assert.doesNotMatch(js, /stripe|\/api\//i, f);
  }
  const html = read("public/herramientas/index.html");
  assert.doesNotMatch(html, /<script>(?!<\/script>)|<style>| style=/, "sin scripts ni estilos en línea");
  assert.match(html, /<script src="\/js\/vendor\/qrcode-generator\.js"><\/script>\n<script type="module" src="\/js\/herramientas-centro\.js"><\/script>/);
  assert.match(html, /<meta name="robots" content="noindex, nofollow">/);
});

test("navegación: grupo «Gestión comercial → Centro de herramientas» en todas las secciones, sin duplicar la demo", () => {
  for (const f of ["index", "solicitudes", "invitaciones", "facturacion", "herramientas/index"]) {
    const nav = read(`public/${f}.html`).match(/<nav class="topbar__nav"[\s\S]*?<\/nav>/)[0];
    assert.match(nav, /<span class="topbar__glabel" id="navCom">Gestión comercial<\/span><a href="\/herramientas"[^>]*>Centro de herramientas<\/a>/, f);
    assert.equal((nav.match(/href="\/herramientas"/g) || []).length, 1, f);
    assert.equal((nav.match(/href="\/herramientas\/demo"/g) || []).length, 1, f + ": acceso directo a Miniweb Live Demo, una sola vez");
  }
  assert.match(read("public/herramientas/index.html"), /<a href="\/herramientas" aria-current="page">Centro de herramientas<\/a>/);
});
