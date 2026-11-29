/*
  Prueba de extremo a extremo (navegador) del informe especial de cierre de
  temporada «Brooks Mosaic Theatre: un cine que une culturas…» (29-11-2026):
  portada (noticia principal), artículo con sus distintivos, portada completa
  sin recortes, video de YouTube con miniatura local (sin conectar con
  YouTube hasta pulsar «Reproducir»), enlace oficial del teatro y botones
  para compartir, en computador y celular. Solo lee páginas.

  1. node scripts/build-public.mjs --out=<carpeta>
  2. servir <carpeta> (p. ej. npx wrangler pages dev <carpeta> --port 8890)
  3. node tests/e2e-mosaic-theatre.cjs   (BASE=http://127.0.0.1:8890, SHOTS=<carpeta> opcional,
     EXT=".html" si el servidor no resuelve URL sin extensión)
*/
const { chromium, devices } = require("playwright");
const assert = require("node:assert/strict");
const path = require("node:path");

const BASE = process.env.BASE || "http://127.0.0.1:8890";
const EXT = process.env.EXT || "";
const SHOTS = process.env.SHOTS || "";
const SLUG = "brooks-mosaic-theatre-cine-une-culturas";
const TITULO = "Brooks Mosaic Theatre: un cine que une culturas y devuelve la vida a una comunidad";
const VIDEO = "HiPFGj2VUeo";

(async () => {
  const browser = await chromium.launch();
  const perfiles = [
    ["computador", { viewport: { width: 1366, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 }],
    ["celular", { ...devices["iPhone 13"] }],
  ];
  for (const [nombre, opciones] of perfiles) {
    const ctx = await browser.newContext(opciones);
    const page = await ctx.newPage();
    const externos = [];
    page.on("request", (r) => { const u = r.url(); if (/youtube|ytimg|googlevideo/.test(u)) externos.push(u); });

    /* Portada: noticia principal */
    await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
    const hero = page.locator(`a[href*="${SLUG}"]`).first();
    await hero.waitFor();
    assert.ok((await page.content()).includes(TITULO), `${nombre}: titular en la portada`);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `portada-${nombre}.png`) });

    /* Artículo */
    await page.goto(`${BASE}/articulo-${SLUG}${EXT}`, { waitUntil: "networkidle" });
    assert.equal((await page.locator("h1.article-title").innerText()).trim(), TITULO);
    const badges = await page.locator(".article-badge").allInnerTexts();
    assert.deepEqual(badges.map((b) => b.trim().toUpperCase()), ["INFORME ESPECIAL", "CIERRE DE TEMPORADA — NOVIEMBRE 2026"]);
    const autor = await page.locator(".article-byline").innerText();
    assert.match(autor, /Nelson Vahos/);
    assert.match(await page.locator(".article-body").innerText(), /Diana Amaya/);
    /* Portada completa: la imagen se ve entera (no recorta caras ni distintivos) */
    const img = await page.evaluate(() => {
      const el = document.querySelector(".article-hero img, .article-hero, [class*='article-hero']");
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { w: r.width, h: r.height, fit: el.tagName === "IMG" ? getComputedStyle(el).objectFit : getComputedStyle(el).backgroundSize };
    });
    assert.ok(img && img.w > 0 && Math.abs(img.w / img.h - 1672 / 941) < 0.03, `${nombre}: proporción completa de la portada ${JSON.stringify(img)}`);
    /* Enlace oficial del teatro */
    assert.ok(await page.locator('.article-body a[href="https://mosaictheatre.ca/"]').count(), "enlace al teatro");
    /* Video: miniatura local, sin YouTube hasta pulsar */
    const portadaVideo = page.locator(`img[src*="/assets/yt/${VIDEO}.jpg"]`);
    assert.equal(await portadaVideo.count(), 1, "miniatura original local");
    assert.equal(externos.length, 0, `${nombre}: no se contacta a YouTube al abrir: ${externos.join(", ")}`);
    assert.match(await page.locator(".article-video__heading").innerText(), /Mira nuestra entrevista completa/);
    /* Sin desbordamiento horizontal */
    const ancho = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
    assert.ok(ancho[0] <= ancho[1] + 1, `${nombre}: sin desbordamiento horizontal ${ancho}`);
    if (SHOTS) {
      await page.screenshot({ path: path.join(SHOTS, `articulo-${nombre}.png`) });
      await page.locator(".article-video").scrollIntoViewIfNeeded();
      await page.waitForFunction((id) => { const i = document.querySelector(`.article-video img[src*="${id}"]`); return i && i.complete && i.naturalWidth > 0; }, VIDEO);
      await page.screenshot({ path: path.join(SHOTS, `video-${nombre}.png`) });
    }
    /* Al pulsar «Reproducir» se crea el reproductor de youtube-nocookie */
    await page.locator(".article-video button").first().click();
    await page.waitForSelector(`iframe[src*="youtube-nocookie.com/embed/${VIDEO}"]`, { timeout: 10000 });
    console.log(`✔ ${nombre}`);
    await ctx.close();
  }
  await browser.close();
  console.log("e2e Mosaic Theatre: correcto");
})().catch((e) => { console.error(e); process.exit(1); });
