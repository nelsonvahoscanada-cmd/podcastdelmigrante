/*
  Internacionalización ES/EN (fase 1): reglas SEO que no dependen del
  navegador. Ver docs/i18n-arquitectura.md.
  - Toda página con <link rel="alternate" hreflang> declara es, en y
    x-default (= la versión española), y la página enlazada declara
    exactamente los mismos enlaces (reciprocidad).
  - Cada versión tiene su canónica propia y el atributo lang de su idioma.
  - Las páginas en inglés están en el sitemap y en la carpeta pública.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";

const ROOT = new URL("../", import.meta.url);
const SITE = "https://podcastdelmigrante.com";
const read = (f) => readFileSync(new URL(f, ROOT), "utf8");
const fileFor = (url) => {
  const p = url.replace(SITE, "").replace(/^\//, "");
  if (p === "") return "index.html";
  if (p.endsWith("/")) return p + "index.html";
  return p + ".html";
};
const alternates = (html) => Object.fromEntries([...html.matchAll(/<link rel="alternate" hreflang="([a-z-]+)" href="([^"]+)">/g)].map((m) => [m[1], m[2]]));
const canonical = (html) => (html.match(/<link[^>]*rel="canonical"[^>]*href="([^"]+)"/) || [])[1];
const lang = (html) => (html.match(/<html lang="([a-z]+)"/) || [])[1];

const paginas = [...readdirSync(ROOT).filter((f) => f.endsWith(".html")), ...readdirSync(new URL("en/", ROOT)).map((f) => "en/" + f)];
const conAlternas = paginas.filter((f) => /hreflang="en"/.test(read(f).split("</head>")[0]));

test("hay pares ES/EN: portada, noticias y los dos artículos traducidos", () => {
  for (const f of ["quien-puede-ayudarte.html", "en/business-directory.html", "cine-latino-navidad-sin-fronteras.html", "en/cine-latino-christmas-without-borders.html", "index.html", "noticias.html", "en/index.html", "en/news.html", "articulo-brooks-mosaic-theatre-cine-une-culturas.html", "articulo-brooks-mosaic-theatre-cinema-brings-cultures-together.html", "articulo-salud-rural-urbana-alberta-atencion-medica.html", "articulo-rural-vs-urban-healthcare-high-level-review.html"]) {
    assert.ok(conAlternas.includes(f), `${f} declara sus versiones`);
  }
});

test("hreflang recíprocos, x-default = español, canónica propia y lang correcto", () => {
  for (const f of conAlternas) {
    const html = read(f);
    const alt = alternates(html.split("</head>")[0]);
    assert.deepEqual(Object.keys(alt).sort(), ["en", "es", "x-default"], f);
    assert.equal(alt["x-default"], alt.es, `${f}: x-default es la versión española`);
    const propia = canonical(html);
    assert.ok(propia === alt[lang(html)], `${f}: la canónica (${propia}) es su propia versión (${lang(html)})`);
    for (const l of ["es", "en"]) {
      const g = fileFor(alt[l]);
      assert.ok(existsSync(new URL(g, ROOT)), `${f}: existe ${g}`);
      const otra = read(g);
      assert.equal(lang(otra), l, `${g}: lang="${l}"`);
      assert.deepEqual(alternates(otra.split("</head>")[0]), alt, `${g}: mismos hreflang que ${f}`);
      assert.equal(canonical(otra), alt[l], `${g}: canónica propia`);
    }
  }
});

test("las canónicas existentes en español no cambian (siguen apuntando a sí mismas)", () => {
  assert.equal(canonical(read("index.html")), `${SITE}/`);
  assert.equal(canonical(read("noticias.html")), `${SITE}/noticias`);
  assert.equal(canonical(read("articulo-brooks-mosaic-theatre-cine-une-culturas.html")), `${SITE}/articulo-brooks-mosaic-theatre-cine-une-culturas`);
});

test("páginas en inglés: metadatos sociales en inglés, sin depender de JavaScript", () => {
  for (const f of ["en/index.html", "en/news.html"]) {
    const html = read(f);
    assert.match(html, /<meta property="og:locale" content="en_CA">/, f);
    assert.match(html, /<title>[^<]*(News|news)[^<]*<\/title>/, f);
    assert.match(html, /<h1 class="(article-title|hero-main__title)">.+<\/h1>/, `${f}: título en el HTML`);
    assert.match(html, /<ul class="en-list">[\s\S]*brooks-mosaic-theatre-cinema-brings-cultures-together/, `${f}: lista escrita en el HTML`);
    assert.match(html, /<script src="\/js\/nav\.js"><\/script>/, `${f}: selector de idioma`);
    assert.doesNotMatch(html, /Saltar al contenido|Abrir menú|Todos los derechos reservados/, `${f}: interfaz en inglés`);
  }
  const art = read("articulo-brooks-mosaic-theatre-cinema-brings-cultures-together.html");
  assert.match(art, /<meta id="ogLocale" property="og:locale" content="en_CA">/);
  assert.match(art, /min read/);
  assert.match(art, /Translated from the original Spanish report/);
});

test("sitemap y carpeta pública incluyen la sección en inglés", () => {
  const sm = read("sitemap.xml");
  for (const u of ["/en/", "/en/news", "/articulo-brooks-mosaic-theatre-cinema-brings-cultures-together"]) assert.ok(sm.includes(`<loc>${SITE}${u}</loc>`), u);
  assert.match(read("scripts/build-public.mjs"), /\n  en: \["html"\]/);
});

test("el selector nunca redirige automáticamente", () => {
  const nav = read("js/nav.js");
  assert.doesNotMatch(nav, /location\.(replace|assign)\(|location\.href\s*=/, "sin redirecciones por idioma");
  assert.match(nav, /pdm_lang/);
});

test("Cine Latino: datos oficiales iguales en ES y EN, mecanismo de solicitud existente, sin sistema propio de boletas", () => {
  const es = read("cine-latino-navidad-sin-fronteras.html");
  const en = read("en/cine-latino-christmas-without-borders.html");
  for (const [h, datos] of [
    [es, [/Jueves 24 de diciembre de 2026/, /6:00 p\. m\. a 8:00 p\. m\./, /Mosaic Theatre, Brooks, Alberta, Canadá/, /190 personas/, /100 % gratuita/, /Película en español/, /eRadio Global Corp\. y El Podcast del Migrante/]],
    [en, [/Thursday, December 24, 2026/, /6:00 p\.m\. to 8:00 p\.m\./, /Mosaic Theatre, Brooks, Alberta, Canada/, /190 people/, /100% free/, /the movie will be shown in Spanish/, /eRadio Global Corp\. and El Podcast del Migrante/]],
  ]) for (const re of datos) assert.match(h, re);
  for (const h of [es, en]) {
    assert.match(h, /href="https:\/\/wa\.me\/14034276901\?text=/, "WhatsApp Business oficial");
    assert.match(h, /href="https:\/\/go\.nelsonvahos\.com\/navidad-sin-fronteras\/"/, "página oficial del evento");
    assert.doesNotMatch(h.slice(h.indexOf('<main id="main">'), h.indexOf("</main>")), /<form\b/, "sin formulario propio de boletas");
    const ld = JSON.parse(h.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)[1]);
    assert.equal(ld["@type"], "Event");
    assert.equal(ld.startDate, "2026-12-24T18:00:00-07:00");
    assert.equal(ld.endDate, "2026-12-24T20:00:00-07:00");
    assert.equal(ld.maximumAttendeeCapacity, 190);
    assert.equal(ld.isAccessibleForFree, true);
    assert.equal(ld.inLanguage, "es", "la película es en español");
    /* Cartel oficial (sin aviso provisional) y metadatos para compartir */
    assert.match(h, /<figure class="cine-cartel">\s*<img src="\/assets\/eventos\/cine-latino-navidad-sin-fronteras\.jpg" width="1100" height="1204" alt="[^"]{80,}"/);
    assert.doesNotMatch(h, /data-solo-vista-previa|cine-poster/);
    assert.match(h, /<meta property="og:image" content="https:\/\/podcastdelmigrante\.com\/assets\/social\/cine-latino-navidad-sin-fronteras\.jpg">/);
    assert.deepEqual(ld.image, ["https://podcastdelmigrante.com/assets/eventos/cine-latino-navidad-sin-fronteras.jpg", "https://podcastdelmigrante.com/assets/social/cine-latino-navidad-sin-fronteras.jpg"]);
  }
});

test("directorio en inglés: interfaz y categorías traducidas; textos comerciales originales marcados lang=es", () => {
  const h = read("en/business-directory.html");
  assert.match(h, /<p class="biz-card__category">Automotive<\/p>/);
  assert.match(h, /<p class="biz-card__title" lang="es">Asesor de ventas automotrices<\/p>/);
  assert.match(h, /href="\/perfil-tomas-velazquez" hreflang="es">View profile \(in Spanish\) →<\/a>/);
  assert.doesNotMatch(h, /Ver perfil →/);
  /* El directorio español no cambia */
  const es = read("quien-puede-ayudarte.html");
  assert.match(es, /href="perfil-tomas-velazquez">Ver perfil →<\/a>/);
  assert.doesNotMatch(es, /biz-card__category|lang="es">/);
});

test("imágenes de Cine Latino: optimizadas y con las medidas declaradas", () => {
  const tam = (f) => { const b = readFileSync(new URL(f, ROOT)); let i = 2; while (i < b.length) { const m = b[i + 1], l = b.readUInt16BE(i + 2); if (m >= 0xc0 && m <= 0xc2) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5), b.length]; i += 2 + l; } };
  const [w, h, bytes] = tam("assets/eventos/cine-latino-navidad-sin-fronteras.jpg");
  assert.deepEqual([w, h], [1100, 1204]);
  assert.ok(bytes < 360_000, `cartel: ${bytes} B`);
  const [sw, sh, sb] = tam("assets/social/cine-latino-navidad-sin-fronteras.jpg");
  assert.deepEqual([sw, sh], [1200, 630]);
  assert.ok(sb < 200_000, `social: ${sb} B`);
});
