/* Entre dos mundos: «¿Recuerdas a qué viniste a Canadá?» (Nelson Vahos para el
   Magazín Latino, 27-12-2026). Texto íntegro, módulo «Lee o escucha», portada,
   columna y SEO. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import vm from "node:vm";

const ROOT = new URL("../", import.meta.url);
const read = (f) => readFileSync(new URL(f, ROOT), "utf8");
const SLUG = "recuerdas-a-que-viniste-a-canada";
const VIDEO = "rRPH6yUV5n8";
const ctx = vm.createContext({ document: { addEventListener() {} }, URLSearchParams });
ctx.window = ctx;
ctx.PDM = { el() {} };
for (const f of ["js/data.js", "js/articles.js", "js/columns.js", "js/video-cover.js", "js/article.js"]) vm.runInContext(read(f), ctx);
vm.runInContext("globalThis.A = ARTICLES; globalThis.H = HERO; globalThis.COL = COLUMNS;", ctx);
const art = ctx.A.find((a) => a.slug === SLUG);
const pagina = read(`articulo-${SLUG}.html`);

test("texto íntegro del autor: misma huella que el original suministrado", () => {
  const texto = art.bodyHtml.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
  assert.equal(createHash("sha256").update(texto).digest("hex"), "24bc7e2979b0501c79b8fcc08fb5b0d8202e2adbc852b69de91b96a7923c0763");
  assert.equal((art.bodyHtml.match(/<h2>/g) || []).length, 5);
  assert.equal((art.bodyHtml.match(/<strong>/g) || []).length, 5);
  assert.equal((art.bodyHtml.match(/<em>/g) || []).length, 3);
});

test("módulo «Lee o escucha»: después de la imagen, antes del texto, sin contactar a YouTube", () => {
  const i = (t) => { const n = pagina.indexOf(t); assert.ok(n > 0, t); return n; };
  assert.ok(i("article-hero-media") < i("🎧 Escucha esta columna") && i("🎧 Escucha esta columna") < i('id="leer-articulo"') && i('id="leer-articulo"') < i('<div class="article-body">'));
  assert.match(pagina, new RegExp(`href="https://youtu\\.be/${VIDEO}"`));
  assert.match(pagina, new RegExp(`href="articulo-${SLUG}#leer-articulo"`));
  assert.doesNotMatch(pagina, /<iframe/);
  assert.equal(pagina.split("data-video-id=").length, 2, "un solo reproductor");
});

test("reutilizable: solo aparece con un enlace válido; las demás publicaciones no cambian", () => {
  const html = (video) => ctx.PDMArticle.articleContentHtml({ ...art, video });
  assert.match(html({ position: "escucha", youtubeId: "abcdefghijk", title: "x" }), /article-listen/);
  for (const v of [null, { position: "escucha", title: "x" }, { position: "escucha", youtubeId: "no-valido", title: "x" }, { position: "escucha", youtubeId: '"><script>', title: "x" }]) assert.doesNotMatch(html(v), /article-listen|data-video-id/);
  const con = readdirSync(ROOT).filter((f) => /^articulo-.+\.html$/.test(f) && read(f).includes("article-listen"));
  assert.deepEqual(con, [`articulo-${SLUG}.html`]);
});

test("portada y columna: destacada principal con distintivo y última entrega, sin sección duplicada", () => {
  const m = ctx.H.main;
  assert.equal(m.slug, SLUG);
  assert.equal(m.title, art.title);
  assert.equal(m.author, "Nelson Vahos");
  assert.equal(m.category, "Entre dos mundos");
  assert.match(m.badge, /Lee o escucha/);
  assert.equal(ctx.COL.filter((c) => c.title === "Entre dos mundos").length, 1);
  assert.equal(ctx.COL.find((c) => c.slug === "entre-dos-mundos").entries.at(-1).slug, SLUG);
});

test("SEO: título, descripción, canónica, imagen social completa, datos estructurados y sitemap", () => {
  assert.match(pagina, /<title>¿Recuerdas a qué viniste a Canadá\? \| Nelson Vahos<\/title>/);
  assert.match(pagina, /name="description" content="Nelson Vahos reflexiona sobre los sueños, los sacrificios y las promesas de quienes emigraron a Canadá\. Lee o escucha su columna Entre dos mundos\."/);
  assert.match(pagina, new RegExp(`rel="canonical" href="https://podcastdelmigrante\\.com/articulo-${SLUG}"`));
  assert.match(pagina, new RegExp(`property="og:image" content="https://podcastdelmigrante\\.com/assets/social/${SLUG}\\.jpg"`));
  assert.equal(art.heroImage.socialArea, "0% 100%", "la imagen social no recorta textos ni logotipos");
  for (const f of ["assets/entre-dos-mundos-recalcula-tu-ruta.webp", `assets/social/${SLUG}.jpg`, `assets/yt/${VIDEO}.jpg`]) assert.ok(existsSync(new URL(f, ROOT)), f);
  const ld = JSON.parse(pagina.match(/id="articleJsonLd">([\s\S]*?)<\/script>/)[1]);
  assert.equal(ld["@type"], "Article");
  assert.equal(ld.author.name, "Nelson Vahos");
  assert.equal(ld.author.worksFor.name, "El Podcast del Migrante");
  assert.equal(ld.sourceOrganization.name, "Magazín Latino");
  assert.equal(ld.video["@type"], "VideoObject");
  assert.equal(ld.video.uploadDate, "2026-12-27");
  assert.match(read("sitemap.xml"), new RegExp(`<loc>https://podcastdelmigrante\\.com/articulo-${SLUG}</loc>`));
  assert.equal(art.lang, "es");
  assert.equal(art.translationSlug, null);
});
