/*
  Prueba de extremo a extremo de la internacionalización (fase 1):
  selector ES | EN, preferencia guardada, sugerencia sin redirección, cambio
  entre páginas equivalentes, interfaz en inglés y visualización en celular,
  tableta y computador. Solo lee páginas: /api/* se responde localmente.

  1. node scripts/build-public.mjs --out=<carpeta>
  2. servir <carpeta> con URL sin .html (p. ej. npx wrangler pages dev <carpeta> --port 8890)
  3. node tests/e2e-i18n.cjs   (BASE=http://127.0.0.1:8890, SHOTS=<carpeta> opcional)
*/
const { chromium, devices } = require("playwright");
const assert = require("node:assert/strict");
const path = require("node:path");

const BASE = process.env.BASE || "http://127.0.0.1:8890";
const SHOTS = process.env.SHOTS || "";
const ES_ART = "/articulo-brooks-mosaic-theatre-cine-une-culturas";
const EN_ART = "/articulo-brooks-mosaic-theatre-cinema-brings-cultures-together";

async function contexto(browser, opts = {}) {
  const ctx = await browser.newContext({ locale: "es-CA", ...opts });
  await ctx.route((u) => !u.href.startsWith(BASE), (r) => r.abort());
  await ctx.route(/\/api\//, (r) => r.fulfill({ status: 204, body: "" }));
  return ctx;
}
const ruta = (page) => new URL(page.url()).pathname;
const selector = async (page) => page.locator(".site-header .lang-switch").evaluate((b) => [...b.querySelectorAll(".lang-switch__opt")].map((o) => ({ t: o.textContent, activo: o.classList.contains("is-active"), href: o.getAttribute("href") })));

(async () => {
  const browser = await chromium.launch();

  /* 1. Español → inglés en páginas equivalentes, preferencia guardada */
  {
    const ctx = await contexto(browser, { viewport: { width: 1366, height: 900 } });
    const page = await ctx.newPage();
    const errores = [];
    page.on("pageerror", (e) => errores.push(e.message));
    await page.goto(BASE + "/", { waitUntil: "networkidle" });
    assert.deepEqual(await selector(page), [{ t: "ES", activo: true, href: null }, { t: "EN", activo: false, href: "/en/" }]);
    assert.equal(await page.locator(".lang-suggest").count(), 0, "navegador en español: sin sugerencia");
    await page.click(".lang-switch a[hreflang=en]");
    await page.waitForLoadState("networkidle");
    assert.equal(ruta(page), "/en/");
    assert.equal(await page.evaluate(() => document.documentElement.lang), "en");
    assert.equal(await page.evaluate(() => localStorage.getItem("pdm_lang")), "en", "preferencia guardada");
    const menu = await page.locator("#navPrimary a").allInnerTexts();
    assert.ok(menu.includes("Home") && menu.includes("News"), `menú en inglés: ${menu}`);
    assert.match(await page.locator("footer").innerText(), /All rights reserved/);
    assert.ok(await page.locator(`.en-list a[href="${EN_ART}"]`).count(), "historia en inglés listada");
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "en-portada-computador.png") });

    /* Artículo: ES → EN equivalente, e interfaz del artículo en inglés */
    await page.goto(BASE + ES_ART, { waitUntil: "networkidle" });
    assert.equal(await page.locator(".lang-suggest").count(), 1, "preferencia EN: sugiere la versión inglesa");
    assert.equal(ruta(page), ES_ART, "sin redirección automática");
    assert.equal(await page.locator(".lang-suggest__go").getAttribute("href"), EN_ART);
    await page.click(".lang-switch a[hreflang=en]");
    await page.waitForLoadState("networkidle");
    assert.equal(ruta(page), EN_ART, "lleva a la página equivalente, no a la portada");
    const meta = await page.locator(".article-meta").innerText();
    assert.match(meta, /November 29, 2026/);
    assert.match(meta, /min read/);
    assert.match(await page.locator(".article-sources__heading").innerText(), /Sources/);
    assert.match(await page.locator(".article-share__label").innerText(), /Share/);
    assert.match(await page.locator(".article-video__heading").innerText(), /Watch our full interview \(in Spanish\)/);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "en-articulo-computador.png") });
    /* EN → ES equivalente */
    await page.click(".lang-switch a[hreflang=es]");
    await page.waitForLoadState("networkidle");
    assert.equal(ruta(page), ES_ART);
    assert.equal(await page.evaluate(() => localStorage.getItem("pdm_lang")), "es");
    /* Página sin versión inglesa: EN lleva a /en/ y lo explica */
    await page.goto(BASE + "/privacidad", { waitUntil: "networkidle" });
    const priv = await selector(page);
    assert.equal(priv[1].href, "/en/");
    assert.match(await page.locator(".lang-switch a[hreflang=en]").getAttribute("title"), /only in Spanish/);
    assert.deepEqual(errores, []);
    await ctx.close();
  }

  /* 2. Navegador en inglés sin preferencia: sugerencia, sin redirección; cerrarla la recuerda */
  {
    const ctx = await contexto(browser, { locale: "en-CA", viewport: { width: 1366, height: 900 } });
    const page = await ctx.newPage();
    await page.goto(BASE + ES_ART, { waitUntil: "networkidle" });
    assert.equal(ruta(page), ES_ART, "no redirige");
    assert.equal(await page.locator(".lang-suggest").count(), 1);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "sugerencia-ingles.png") });
    await page.click(".lang-suggest__close");
    assert.equal(await page.locator(".lang-suggest").count(), 0);
    await page.reload({ waitUntil: "networkidle" });
    assert.equal(await page.locator(".lang-suggest").count(), 0, "al cerrarla queda la preferencia");
    /* Página sin equivalente: no se sugiere nada */
    await page.evaluate(() => localStorage.removeItem("pdm_lang"));
    await page.goto(BASE + "/privacidad", { waitUntil: "networkidle" });
    assert.equal(await page.locator(".lang-suggest").count(), 0);
    await ctx.close();
  }

  /* 3. Visible y sin desbordes en celular, tableta y computador, en ambos idiomas */
  const perfiles = { "iPhone SE": devices["iPhone SE"], "iPhone 13": devices["iPhone 13"], tableta: devices["iPad Mini"], computador: { viewport: { width: 1440, height: 900 } } };
  for (const [nombre, perfil] of Object.entries(perfiles)) {
    const ctx = await contexto(browser, perfil);
    const page = await ctx.newPage();
    for (const url of ["/", "/en/", "/en/news", EN_ART, "/quien-puede-ayudarte", "/canada-en-datos/"]) {
      await page.goto(BASE + url, { waitUntil: "networkidle" });
      const caja = await page.locator(".site-header .lang-switch").boundingBox();
      assert.ok(caja && caja.width > 40 && caja.height >= 30, `${nombre} ${url}: selector visible`);
      const [sw, cw] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
      assert.ok(sw <= cw + 1, `${nombre} ${url}: sin desplazamiento horizontal (${sw} > ${cw})`);
      assert.ok(caja.x + caja.width <= cw + 0.5, `${nombre} ${url}: selector dentro de la pantalla`);
      const tocable = await page.locator(".lang-switch__opt").first().boundingBox();
      assert.ok(tocable.height >= 30, `${nombre}: tamaño táctil`);
    }
    if (SHOTS) {
      await page.goto(BASE + "/en/", { waitUntil: "networkidle" });
      await page.screenshot({ path: path.join(SHOTS, `en-portada-${nombre.replace(/\s+/g, "-")}.png`) });
      await page.goto(BASE + "/", { waitUntil: "networkidle" });
      await page.screenshot({ path: path.join(SHOTS, `es-portada-${nombre.replace(/\s+/g, "-")}.png`), clip: { x: 0, y: 0, width: (perfil.viewport || {}).width || 375, height: 180 } });
    }
    console.log(`ok ${nombre}`);
    await ctx.close();
  }
  await browser.close();
  console.log("OK internacionalización: selector, preferencia, sugerencia y páginas equivalentes");
})().catch((e) => { console.error(e); process.exit(1); });
