/*
  Miniweb Live Demo en el panel (OT-004, Fase 2): /herramientas/demo.
  - Misma protección que el resto del panel: sin identidad verificada, 403
    (también para su HTML, JS y CSS).
  - CSP propia SOLO en /herramientas/demo; el resto del panel conserva la suya.
  - La herramienta no usa red, cookies ni almacenamiento del navegador.
  - El módulo compartido es idéntico al del sitio (js/demo-premium-core.js).
  - Acceso visible en la navegación de las cuatro secciones del panel.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import worker from "../src/index.js";

const read = (f) => readFileSync(new URL("../" + f, import.meta.url), "utf8");
const assets = { fetch: async (req) => new Response("asset " + new URL(req.url).pathname, { headers: { "Content-Type": "text/html" } }) };
const local = { ALLOW_LOCAL_DEV: "1", ASSETS: assets };
const get = (path, env, ip = "127.0.0.1") => worker.fetch(new Request("https://admin.podcastdelmigrante.com" + path, { headers: ip ? { "CF-Connecting-IP": ip } : {} }), env);

test("sin identidad verificada: 403 en la herramienta y en sus archivos", async () => {
  for (const p of ["/herramientas/demo", "/herramientas/demo.html", "/js/herramientas-demo.js", "/js/demo-premium-core.js", "/css/herramientas-demo.css", "/js/vendor/qrcode-generator.js"]) {
    assert.equal((await get(p, { ASSETS: assets })).status, 403, p + " sin modo local ni Access");
    assert.equal((await get(p, local, "203.0.113.9")).status, 403, p + " desde fuera de la máquina");
    assert.equal((await get(p, local, null)).status, 403, p + " sin IP");
  }
});

test("con identidad: la herramienta se sirve con su CSP propia, sin red ni scripts externos", async () => {
  for (const p of ["/herramientas/demo", "/herramientas/demo/", "/herramientas/demo.html"]) {
    const res = await get(p, local);
    assert.equal(res.status, 200, p);
    const csp = res.headers.get("Content-Security-Policy");
    assert.match(csp, /script-src 'self';/, p);
    assert.match(csp, /connect-src 'none'/, p);
    assert.match(csp, /img-src 'self' data: blob:/, p);
    assert.match(csp, /media-src blob:/, p);
    assert.match(csp, /style-src-attr 'unsafe-inline'/, p);
    assert.doesNotMatch(csp, /script-src[^;]*(unsafe|https:)/, p);
    assert.equal(res.headers.get("X-Frame-Options"), "DENY");
    assert.equal(res.headers.get("X-Robots-Tag"), "noindex, nofollow");
    assert.equal(res.headers.get("Cache-Control"), "no-store");
  }
});

test("el resto del panel conserva exactamente su CSP", async () => {
  const PANEL = "default-src 'self'; script-src 'self' https://podcastdelmigrante.com; img-src 'self' https://podcastdelmigrante.com data:; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";
  for (const p of ["/", "/solicitudes", "/invitaciones", "/facturacion", "/report", "/js/herramientas-demo.js", "/herramientas/demo-x", "/herramientas/otra"]) {
    assert.equal((await get(p, local)).headers.get("Content-Security-Policy"), PANEL, p);
  }
});

test("la herramienta no usa red, cookies ni almacenamiento, ni abre contactos reales", () => {
  const js = read("public/js/herramientas-demo.js").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.doesNotMatch(js, /fetch\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource/);
  assert.doesNotMatch(js, /localStorage|sessionStorage|indexedDB|document\.cookie/);
  assert.doesNotMatch(js, /href=["'`](tel|mailto):|wa\.me|api\.whatsapp/);
  assert.match(js, /PD\.landingURL\(S\.lang,'enlace'\)/, "cierre conectado a la landing oficial");
  assert.match(js, /PD\.landingURL\(S\.lang,'qr'\)/, "QR de la landing con los UTM aprobados");
  assert.match(js, /PD\.encodeDemo\(/, "QR del segundo dispositivo con el validador compartido");
  assert.match(js, /sh\.consent/, "consentimiento obligatorio");
  const html = read("public/herramientas/demo.html");
  assert.doesNotMatch(html, /<script>(?!<\/script>)|<style>/, "sin scripts ni estilos en línea");
  assert.match(html, /<script src="\/js\/vendor\/qrcode-generator\.js"><\/script>/);
  assert.match(html, /<script type="module" src="\/js\/herramientas-demo\.js"><\/script>/);
  assert.match(read("public/js/vendor/LICENSE-qrcode-generator.txt"), /The MIT License/);
});

/* Sitio y panel se publican con autorizaciones independientes: la copia del
   panel se fija por su huella SHA-256 y, cuando el archivo del sitio existe en
   el mismo árbol, además debe ser idéntica byte a byte. Si cambian las reglas,
   actualizar ambos archivos y esta huella en el mismo cambio. */
const CORE_SHA256 = "cf8666d3647b6938c99de9bfbced6f7b4742d4c33a803e253b5210b98172b177";
test("el módulo compartido es idéntico al del sitio", () => {
  const panel = read("public/js/demo-premium-core.js");
  assert.equal(createHash("sha256").update(panel).digest("hex"), CORE_SHA256, "huella del módulo compartido");
  const site = new URL("../../js/demo-premium-core.js", import.meta.url);
  if (existsSync(site)) assert.equal(panel, readFileSync(site, "utf8"));
});

test("acceso visible desde la navegación de las cuatro secciones del panel", () => {
  for (const f of ["index", "solicitudes", "invitaciones", "facturacion"]) {
    const nav = read(`public/${f}.html`).match(/<nav class="topbar__nav"[\s\S]*?<\/nav>/)[0];
    assert.equal((nav.match(/href="\/herramientas\/demo"/g) || []).length, 1, f);
    assert.match(nav, /<a href="\/facturacion"[^>]*>Facturación<\/a>\n    <a href="\/herramientas\/demo">Miniweb Live Demo<\/a>/, f);
  }
});
