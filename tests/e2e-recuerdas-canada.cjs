/*
  Prueba de navegador de «¿Recuerdas a qué viniste a Canadá?»: portada, columna,
  artículo y módulo «Lee o escucha» en computador, tableta y celular.
  1. node scripts/build-public.mjs --out=<carpeta>  2. servir la carpeta
  3. node tests/e2e-recuerdas-canada.cjs   (BASE, SHOTS=<carpeta> opcional)
*/
const { chromium, devices } = require("playwright");
const assert = require("node:assert/strict");
const path = require("node:path");
const BASE = process.env.BASE || "http://127.0.0.1:8890";
const SHOTS = process.env.SHOTS || "";
const SLUG = "recuerdas-a-que-viniste-a-canada";
const PERFILES = {
  computador: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 },
  tableta: { viewport: { width: 768, height: 1024 }, hasTouch: true },
  celular: { ...devices["iPhone 13"], defaultBrowserType: undefined },
};
(async () => {
  const browser = await chromium.launch();
  const probar = async (nombre) => {
    const ctx = await browser.newContext({ ...PERFILES[nombre], locale: "es-CA", timezoneId: "America/Edmonton" });
    const page = await ctx.newPage();
    const errores = [], yt = [];
    page.on("pageerror", (e) => errores.push(e.message));
    page.on("response", (r) => r.status() >= 400 && r.url().startsWith(BASE) && errores.push(`${r.status()} ${r.url()}`));
    page.on("request", (r) => /youtube|ytimg|googlevideo/.test(r.url()) && yt.push(r.url()));
    const foto = async (n) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${n}-${nombre}.png`) }); };
    const sinDesborde = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), `${nombre}: sin desplazamiento horizontal`);

    await page.goto(`${BASE}/`, { waitUntil: "load" });
    const hero = page.locator("#heroMain");
    assert.equal(await hero.locator("h1").innerText(), "¿Recuerdas a qué viniste a Canadá?");
    assert.match(await hero.innerText(), /Lee o escucha/);
    assert.match(await hero.innerText(), /Nelson Vahos/);
    const caja = await hero.locator(".hero-main__media").boundingBox();
    assert.ok(Math.abs(caja.width / caja.height - 1672 / 941) < 0.02, "imagen sin recortes");
    assert.equal(await page.locator("#heroSecondary article").count(), 5);
    assert.match(await page.locator("#latestList").innerText(), /Brooks Mosaic Theatre/, "el informe anterior sigue en la portada");
    assert.match(await page.locator("#columnFeature").innerText(), /¿Recuerdas a qué viniste a Canadá\?/);
    await sinDesborde();
    await foto("portada");

    await page.goto(`${BASE}/columna?slug=entre-dos-mundos`, { waitUntil: "load" });
    assert.equal(await page.locator(".column-entry--published").count(), 3);
    await page.locator(`.column-entry[href*="${SLUG}"]`).click();
    await page.waitForURL(new RegExp(`/articulo-${SLUG}$`));
    await page.waitForLoadState("load");

    assert.equal(await page.title(), "¿Recuerdas a qué viniste a Canadá? | Nelson Vahos");
    assert.match(await page.locator(".column-masthead").innerText(), /Director de El Podcast del Migrante/);
    await sinDesborde();
    await foto("articulo");
    const modulo = page.locator(".article-listen");
    await modulo.scrollIntoViewIfNeeded();
    if (SHOTS) await modulo.screenshot({ path: path.join(SHOTS, `modulo-${nombre}.png`) });
    await page.getByRole("link", { name: "Leer artículo completo" }).click();
    await page.waitForFunction(() => { const y = document.querySelector(".article-body").getBoundingClientRect().top; return y > 0 && y < 320; });
    assert.equal(await page.getByRole("link", { name: /Escuchar en YouTube/ }).getAttribute("href"), "https://youtu.be/rRPH6yUV5n8");
    assert.deepEqual(yt, [], "sin contacto con YouTube antes de pulsar");
    await modulo.locator("[data-video-play]").click();
    assert.match(await modulo.locator("iframe").getAttribute("src"), /^https:\/\/www\.youtube-nocookie\.com\/embed\/rRPH6yUV5n8\?/);
    if (SHOTS) { await page.waitForTimeout(7000); await modulo.screenshot({ path: path.join(SHOTS, `reproductor-${nombre}.png`) }); }
    assert.deepEqual(errores, []);
    await ctx.close();
  };
  await Promise.all(Object.keys(PERFILES).map(probar));
  await browser.close();
  console.log("OK ¿Recuerdas a qué viniste a Canadá?: portada, columna, artículo y reproductor");
})().catch((e) => { console.error(e); process.exit(1); });
