/*
  Demostración pública de Miniweb Premium (OT-004, Fase 2):
  /demo-premium y /en/demo-premium.

  - Validador del enlace (js/demo-premium-core.js): solo datos mínimos y no
    sensibles en el fragmento; rechaza inyección, enlaces, teléfonos,
    correos, claves desconocidas, colores y servicios inválidos; caducidad.
  - Publicación: páginas en dist/, noindex, FUERA del sitemap, del
    directorio y de los menús; sin js/analytics.js ni recursos externos.
  - _headers: SOLO las rutas de la demostración.
  - La landing /miniweb y /en/miniweb no cambian.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import * as core from "../js/demo-premium-core.js";
import { build } from "../scripts/build-public.mjs";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const read = (f) => readFileSync(join(ROOT, f), "utf8");
const NOW = Date.UTC(2026, 11, 12, 12, 0, 0);
const DAY = 86400000;

const base = { tpl: "rest", name: "Sabores de Mi Tierra", cat: "rest-latina", city: "cgy", p: "#7a1f1f", s: "#f2b134", services: [0, 1, 2], expires: NOW + 7 * DAY };
const frag = (over = {}) => core.encodeDemo({ ...base, ...over });
/* Sustituye una clave del fragmento por un valor crudo (sin codificar) */
const withRaw = (k, v) => frag().split("&").map((p) => (p.startsWith(k + "=") ? `${k}=${v}` : p)).join("&");
const parse = (h, now = NOW) => core.parseDemo(h, now);

test("formato: un enlace generado se lee igual (ida y vuelta) en las 10 plantillas", () => {
  assert.equal(core.TPL.length, 10);
  for (const t of core.TPL) {
    assert.ok(t.cat.length >= 3, `${t.id}: categorías`);
    assert.ok(t.es.svc.length >= 3 && t.es.svc.length === t.en.svc.length, `${t.id}: servicios ES/EN`);
    const f = frag({ tpl: t.id, cat: t.cat[0].id, services: [0] });
    const r = parse("#" + f);
    assert.equal(r.status, "ok", t.id);
    assert.equal(r.data.tpl.id, t.id);
    assert.equal(r.data.name, "Sabores de Mi Tierra");
  }
});

test("formato: solo las claves aprobadas, en un enlace corto", () => {
  const f = frag();
  assert.deepEqual(f.split("&").map((p) => p.split("=")[0]), ["v", "t", "n", "a", "c", "p", "s", "sv", "x"]);
  const url = core.demoURL("es", f);
  assert.match(url, /^https:\/\/podcastdelmigrante\.com\/demo-premium#v=1&/);
  assert.match(core.demoURL("en", f), /^https:\/\/podcastdelmigrante\.com\/en\/demo-premium#v=1&/);
  assert.ok(url.length < 200, url.length);
  assert.ok(f.length <= core.MAX_FRAGMENT);
});

test("caducidad orientativa de 7 días: vigente, caducada y demasiado lejana", () => {
  assert.equal(core.EXPIRY_DAYS, 7);
  assert.equal(core.expiryFrom(NOW), NOW + 7 * DAY);
  assert.equal(parse("#" + frag(), NOW + 6 * DAY).status, "ok");
  const exp = parse("#" + frag(), NOW + 7 * DAY + 1000);
  assert.equal(exp.status, "expired");
  assert.equal(exp.data, undefined, "una demostración caducada no devuelve sus datos");
  assert.equal(parse("#" + frag({ expires: NOW + 9 * DAY })).status, "invalid");
  assert.equal(parse("#" + frag({ expires: NOW + 8 * DAY - 1000 })).status, "ok", "margen para relojes desajustados");
});

test("sin fragmento: estado vacío (no inválido)", () => {
  assert.equal(parse("").status, "empty");
  assert.equal(parse("#").status, "empty");
  assert.equal(parse(undefined).status, "empty");
});

const INVALID = {
  "clave desconocida": "#" + frag() + "&tel=4035550101",
  "clave repetida": "#" + frag() + "&n=Otro",
  "falta una clave": "#" + frag().replace(/&sv=[^&]*/, ""),
  "versión no admitida": "#" + frag().replace("v=1", "v=2"),
  "plantilla inexistente": "#" + withRaw("t", "spa"),
  "actividad de otra plantilla": "#" + withRaw("a", "build-pintura"),
  "actividad en texto libre": "#" + withRaw("a", "Venta%20de%20autos"),
  "ciudad fuera de la lista": "#" + withRaw("c", "nyc"),
  "ciudad en texto libre": "#" + withRaw("c", "Calle%2010%20%23%2045"),
  "color con #": "#" + withRaw("p", "%237a1f1f"),
  "color en mayúsculas": "#" + withRaw("p", "7A1F1F"),
  "color CSS inyectado": "#" + withRaw("p", "red;background:url(x)"),
  "servicio fuera de rango": "#" + withRaw("sv", "09"),
  "servicio repetido": "#" + withRaw("sv", "00"),
  "más de 4 servicios": "#" + withRaw("sv", "01234"),
  "servicios en texto": "#" + withRaw("sv", "Cocina"),
  "caducidad no numérica": "#" + withRaw("x", "mañana"),
  "% mal codificado": "#" + withRaw("n", "Sabores%E0%A4%A"),
  "fragmento demasiado largo": "#" + frag() + "&" + "z".repeat(400),
  "parte sin =": "#" + frag() + "&n",
  "nombre con etiqueta HTML": "#" + withRaw("n", encodeURIComponent('<img src=x onerror="alert(1)">')),
  "nombre con script": "#" + withRaw("n", encodeURIComponent("<script>alert(1)</script>")),
  "nombre con javascript:": "#" + withRaw("n", encodeURIComponent("javascript:alert(1)")),
  "nombre con comillas dobles": "#" + withRaw("n", encodeURIComponent('Sabores "Mi" Tierra')),
  "nombre con enlace": "#" + withRaw("n", encodeURIComponent("Sabores www.sabores.com")),
  "nombre con dominio": "#" + withRaw("n", encodeURIComponent("Sabores.ca")),
  "nombre con https": "#" + withRaw("n", encodeURIComponent("https sabores")),
  "nombre con correo": "#" + withRaw("n", encodeURIComponent("hola@sabores")),
  "nombre con usuario de red": "#" + withRaw("n", encodeURIComponent("@saboresmitierra")),
  "nombre con teléfono": "#" + withRaw("n", encodeURIComponent("Sabores 403 555 0101")),
  "nombre con teléfono sin espacios": "#" + withRaw("n", encodeURIComponent("Sabores 4035550101")),
  "nombre con control": "#" + withRaw("n", encodeURIComponent("Sabores\u0000Tierra")),
  "nombre con salto de línea": "#" + withRaw("n", encodeURIComponent("Sabores\nTierra")),
  "nombre con bidireccional (RLO)": "#" + withRaw("n", encodeURIComponent("Sabores ‮Tierra")),
  "nombre con aislamiento bidi": "#" + withRaw("n", encodeURIComponent("Sabores ⁦Tierra")),
  "nombre con marca LRM": "#" + withRaw("n", encodeURIComponent("Sabores‎Tierra")),
  "nombre con espacio de ancho cero": "#" + withRaw("n", encodeURIComponent("Sabo​res")),
  "nombre con exceso de diacríticos": "#" + withRaw("n", encodeURIComponent("Sa" + "́".repeat(8) + "bores")),
  "nombre demasiado corto": "#" + withRaw("n", "S"),
  "nombre demasiado largo": "#" + withRaw("n", encodeURIComponent("Sabores ".repeat(9))),
  "nombre sin letras": "#" + withRaw("n", encodeURIComponent("12 34")),
  "nombre con espacios sobrantes": "#" + withRaw("n", encodeURIComponent("  Sabores  de Mi Tierra ")),
  "nombre con emoji": "#" + withRaw("n", encodeURIComponent("Sabores 🌮")),
  "nombre con signo +": "#" + withRaw("n", "Sabores+Tierra"),
};
for (const [label, hash] of Object.entries(INVALID)) {
  test(`validación estricta: rechaza ${label}`, () => {
    const r = parse(hash);
    assert.equal(r.status, "invalid", JSON.stringify(r));
    assert.equal(r.data, undefined, "nunca devuelve datos parciales");
  });
}

test("nombre comercial: acepta nombres reales con tildes, ñ y signos básicos", () => {
  for (const n of ["Peña & Hijos", "Café L'Étoile", "Construcciones Roble · Calgary", "Panadería Ñandú 2", "Smith, Co.", "Bienes Raíces O’Brien", "Taller 24-7"]) {
    assert.equal(core.checkName(n), n, n);
    assert.equal(parse("#" + frag({ name: n })).status, "ok", n);
  }
  assert.equal(core.checkName("  Sabores   de Mi Tierra "), "Sabores de Mi Tierra", "normaliza espacios al generar");
});

test("encodeDemo no genera enlaces con datos no aprobados", () => {
  const bad = [{ name: "Llama al 403 555 0101" }, { name: "x" }, { name: "<b>Sabores</b>" }, { cat: "otra" }, { city: "Calgary" }, { p: "red" }, { services: [] }, { services: [0, 1, 2, 3, 4] }, { services: [0, 0] }, { services: [9] }, { tpl: "nfc" }, { expires: NaN }];
  for (const over of bad) assert.throws(() => frag(over), JSON.stringify(over));
});

test("ciudades: lista cerrada y reconocimiento de la ciudad de la plantilla", () => {
  for (const t of core.TPL) assert.ok(core.cityIdFor(t.city), `${t.id}: ${t.city}`);
  assert.equal(core.cityIdFor("montreal"), "mtl");
  assert.equal(core.cityIdFor("Ciudad inventada"), null);
});

test("UTM aprobados: landing oficial por idioma, sin identificar representantes", () => {
  assert.equal(core.landingURL("es", "qr"), "https://podcastdelmigrante.com/miniweb?utm_source=demo_comercial&utm_medium=qr&utm_campaign=premium_sales_center&utm_content=v3");
  assert.equal(core.landingURL("en", "qr_segundo_dispositivo"), "https://podcastdelmigrante.com/en/miniweb?utm_source=demo_comercial&utm_medium=qr_segundo_dispositivo&utm_campaign=premium_sales_center&utm_content=v3");
  assert.equal(core.landingURL("es", "enlace").includes("utm_medium=enlace"), true);
  assert.throws(() => core.landingURL("es", "rep_01"));
});

test("vCard: siempre FICTICIA (555 / .example), vCard 3.0 con CRLF", () => {
  for (const t of core.TPL) {
    for (const l of ["es", "en"]) {
      const v = core.vcardText(t, l);
      assert.match(v, /^BEGIN:VCARD\r\nVERSION:3\.0\r\n/);
      assert.match(v, /\r\nEND:VCARD\r\n$/);
      assert.match(v, /TEL;TYPE=CELL:\+1 \d{3} 555 01\d\d\r\n/);
      assert.match(v, /EMAIL;TYPE=INTERNET,WORK:hola@[a-z]+\.example\r\n/);
      assert.match(v, l === "es" ? /NOTE:Contacto ficticio de demostración/ : /NOTE:Fictional demo contact/);
    }
    assert.equal(core.vcardFileName(t), `contacto-demo-${t.id}.vcf`);
  }
});

/* ---------------- Páginas y publicación ---------------- */

const PAGES = ["demo-premium.html", "en/demo-premium.html"];

test("páginas: noindex, sin analytics.js, sin recursos externos, banda de demostración", () => {
  for (const f of PAGES) {
    const h = read(f);
    assert.match(h, /<meta name="robots" content="noindex, nofollow, noarchive">/, f);
    assert.match(h, /<meta name="referrer" content="no-referrer">/, f);
    assert.match(h, /require-trusted-types-for 'script'/, f);
    assert.doesNotMatch(h, /analytics\.js|googletagmanager|gtag\(|cloudflareinsights|fonts\.googleapis|youtube/i, f);
    assert.doesNotMatch(h, /<link rel="canonical"|hreflang="x-default"|rel="alternate"/, `${f}: sin canónica ni alternas (página noindex)`);
    assert.doesNotMatch(h, /https?:\/\//, `${f}: ningún recurso absoluto`);
    assert.match(h, /<header class="dp-banner">/, f);
    assert.doesNotMatch(h, /<script>(?!<\/script>)/, `${f}: sin scripts en línea`);
  }
  assert.match(read("demo-premium.html"), /<html lang="es">[\s\S]*DEMOSTRACIÓN[\s\S]*Este no es un perfil real/);
  assert.match(read("en/demo-premium.html"), /<html lang="en">[\s\S]*>DEMO<[\s\S]*This is not a real business profile/);
});

test("JavaScript de la demostración: sin innerHTML, sin red, sin almacenamiento", () => {
  for (const f of ["js/demo-premium.js", "js/demo-premium-core.js"]) {
    const js = read(f).replace(/\/\*[\s\S]*?\*\//g, "");
    assert.doesNotMatch(js, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function/, f);
    assert.doesNotMatch(js, /fetch\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource/, f);
    assert.doesNotMatch(js, /localStorage|sessionStorage|indexedDB|document\.cookie/, f);
  }
  const page = read("js/demo-premium.js");
  assert.match(page, /landingURL\(LANG, "qr_segundo_dispositivo"\)/, "botón de conversión con UTM aprobados");
  assert.match(page, /"aria-disabled": "true"/, "botones de contacto desactivados");
  assert.doesNotMatch(page, /tel:|mailto:|wa\.me|whatsapp\.com/, "nunca abre contacto real");
  assert.match(page, /Quiero mi Miniweb Premium/);
  assert.match(page, /I want my Premium mini website/);
});

test("fuera del sitemap, del directorio y de los menús", () => {
  assert.doesNotMatch(read("sitemap.xml"), /demo-premium/);
  assert.doesNotMatch(read("robots.txt"), /demo-premium/, "no se bloquea en robots.txt (Google debe poder leer el noindex)");
  for (const f of ["js/businesses.js", "negocios-premium.json", "js/nav.js", "index.html", "en/index.html"]) {
    assert.doesNotMatch(read(f), /demo-premium/, f);
  }
  /* CD-01 (orden de Dirección del 29-12-2026, «Demostraciones reales del producto»):
     la landing es la ÚNICA página que abre la demostración, siempre con un enlace
     válido que arma js/miniweb-demo.js. La demostración sigue sin indexarse. */
  const LANDING = ["miniweb.html", "en/miniweb.html"];
  const enlazan = [];
  for (const f of [...readdirSync(ROOT).filter((x) => x.endsWith(".html")), ...readdirSync(join(ROOT, "en")).map((x) => "en/" + x)]) {
    if (PAGES.includes(f) || LANDING.includes(f)) continue;
    if (/demo-premium/.test(read(f))) enlazan.push(f);
  }
  assert.deepEqual(enlazan, [], "ninguna otra página enlaza la demostración");
  for (const f of LANDING) assert.equal((read(f).match(/demo-premium/g) || []).length, 1, `${f}: un solo enlace, el del selector`);
});

test("_headers: SOLO las rutas de la demostración, con noindex y CSP estricta", () => {
  const rules = {};
  let cur = null;
  for (const line of read("_headers").split("\n")) {
    if (!line.trim() || line.startsWith("#")) continue;
    if (!/^\s/.test(line)) { cur = line.trim(); rules[cur] = {}; continue; }
    const i = line.indexOf(":");
    rules[cur][line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  assert.deepEqual(Object.keys(rules).sort(), ["/demo-premium", "/demo-premium.html", "/en/demo-premium", "/en/demo-premium.html"]);
  for (const [path, h] of Object.entries(rules)) {
    assert.ok(!/[*:]/.test(path), `${path}: ruta exacta, sin comodines ni marcadores`);
    assert.equal(h["X-Robots-Tag"], "noindex, nofollow, noarchive", path);
    assert.equal(h["Referrer-Policy"], "no-referrer", path);
  }
  for (const path of ["/demo-premium", "/en/demo-premium"]) {
    const csp = rules[path]["Content-Security-Policy"];
    for (const d of ["default-src 'none'", "script-src 'self'", "connect-src 'none'", "frame-ancestors 'none'", "form-action 'none'", "require-trusted-types-for 'script'"]) assert.ok(csp.includes(d), `${path}: ${d}`);
    assert.doesNotMatch(csp, /https?:|unsafe-|\*/, `${path}: ningún origen externo ni 'unsafe-*'`);
  }
});

test("la landing: solo los cambios aprobados de CD-01 (byte a byte)", () => {
  /* Huella de miniweb.html actualizada el 01-01-2027 por la corrección C-7
     autorizada por Dirección (solo texto en español: «Miniweb Premium» en la
     tarjeta de precio y en una respuesta; en inglés, sin cambios).
     Huellas actualizadas el 29-12-2026 por CD-01 (embudo comercial bilingüe):
     demostración real, para quién es, NFC opcional, atajos y marcas data-cd
     del interruptor de contratación directa. Antes: 14-12-2026 (cierre del
     plan gratuito). La demo no debe tocar la landing por su cuenta. */
  const sha = (f) => createHash("sha256").update(readFileSync(join(ROOT, f))).digest("hex");
  assert.equal(sha("miniweb.html"), "5976d100fd33ed51df22e5cee88d51fddba55945322f27fb9dd1ad1870449e2c");
  assert.equal(sha("en/miniweb.html"), "d1ad9c75ff562e54e26919f6c7d0131f8a4a257980d3a65a09a54268ea997df4");
});

test("dist/: se publican las páginas, el CSS, el JS y _headers", () => {
  const out = mkdtempSync(join(tmpdir(), "pdm-demo-"));
  try {
    const { files, problems } = build(out);
    assert.deepEqual(problems, []);
    for (const f of ["demo-premium.html", "en/demo-premium.html", "js/demo-premium.js", "js/demo-premium-core.js", "css/demo-premium.css", "_headers"]) assert.ok(files.includes(f), f);
    assert.equal(readFileSync(join(out, "_headers"), "utf8"), read("_headers"));
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});
