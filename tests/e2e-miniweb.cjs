/*
  Prueba de extremo a extremo de la landing comercial «Miniweb Premium»
  (/miniweb y /en/miniweb) en celular, tableta y computador:
  - sin desborde horizontal en 320, 375, 390, 768, 1024 y 1440 px; imágenes cargadas;
    portada sin solapes entre texto e imagen;
  - primera pantalla del celular: titular, tres pilares, precio y botón principal;
  - barra fija móvil: oculta al cargar, visible tras la portada, oculta en precio,
    cierre y pie; fuera del tabulador cuando no se ve; inexistente desde 700 px;
    el final de la página queda accesible;
  - botones: abren el formulario existente con el plan Premium (el Gratuito
    se cerró a nuevas inscripciones el 14-12-2026: sin botones gratuitos);
  - selector de idioma, preguntas frecuentes con teclado;
  - UTM: js/analytics.js guarda utm_* y los botones emiten su evento, sin
    enviar nada a /api/events.
  Solo lee páginas: no envía el formulario ni hace pagos.

  1. node scripts/build-public.mjs --out=/tmp/dist
  2. npx wrangler pages dev /tmp/dist --port 8890
  3. node tests/e2e-miniweb.cjs   (BASE=http://127.0.0.1:8890, SHOTS=<carpeta> opcional)
*/
const { chromium, devices } = require("playwright");
const assert = require("node:assert/strict");
const path = require("node:path");

const BASE = process.env.BASE || "http://127.0.0.1:8890";
const SHOTS = process.env.SHOTS || "";
const PERFILES = {
  computador: { viewport: { width: 1440, height: 900 } },
  tableta: { ...devices["iPad Mini"] },
  celular: { ...devices["iPhone 13"] },
};
const ANCHOS = [320, 375, 390, 768, 1024, 1440];
const RUTAS = { es: "/miniweb", en: "/en/miniweb" };
const FAKE_TURNSTILE = "window.turnstile={render(){return 'w1';},getResponse(){return '';},isExpired(){return false;},reset(){}};";

async function abrir(browser, opciones, ruta) {
  const ctx = await browser.newContext({ ...opciones, locale: "es-CA", timezoneId: "America/Edmonton" });
  const enviados = [];
  await ctx.route("**/api/events**", (r) => { enviados.push(r.request().url()); r.fulfill({ status: 204, body: "" }); });
  await ctx.route("https://challenges.cloudflare.com/**", (r) => r.fulfill({ contentType: "text/javascript", body: FAKE_TURNSTILE }));
  await ctx.route("**/registro/config", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ ready: true, turnstileSiteKey: "1x00000000000000000000AA" }) }));
  const page = await ctx.newPage();
  const errores = [];
  page.on("pageerror", (e) => errores.push(e.message));
  page.on("console", (m) => m.type() === "error" && !/Failed to load resource/.test(m.text()) && errores.push(m.text()));
  page.on("response", (r) => r.status() >= 400 && r.url().startsWith(BASE) && errores.push(`${r.status()} ${r.url()}`));
  const resp = await page.goto(BASE + ruta, { waitUntil: "networkidle" });
  assert.equal(resp.status(), 200, `${ruta}: estado`);
  await page.evaluate(() => document.fonts.ready);
  return { ctx, page, errores, enviados };
}

async function sinDesborde(page, etiqueta) {
  const [sw, cw] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
  assert.ok(sw <= cw + 1, `${etiqueta}: desplazamiento horizontal ${sw} > ${cw}`);
}
async function imagenesCargadas(page, etiqueta) {
  await page.evaluate(async () => {
    for (const img of document.images) { img.loading = "eager"; if (!img.complete) await new Promise((ok) => { img.onload = img.onerror = ok; }); }
  });
  const rotas = await page.evaluate(() => [...document.images].filter((i) => !i.naturalWidth).map((i) => i.currentSrc || i.src));
  assert.deepEqual(rotas, [], `${etiqueta}: imágenes sin cargar`);
}
const barraVisible = (page) => page.evaluate(() => {
  const b = document.querySelector(".lp-sticky");
  const r = b.getBoundingClientRect();
  return getComputedStyle(b).display !== "none" && getComputedStyle(b).visibility !== "hidden" && b.classList.contains("is-on") && r.top < innerHeight;
});
async function irA(page, selector) {
  await page.evaluate((s) => document.querySelector(s).scrollIntoView({ block: "start", behavior: "instant" }), selector);
  await page.waitForTimeout(450);
}

(async () => {
  const browser = await chromium.launch();
  let comprobaciones = 0;

  /* ---------- Anchos: desborde, imágenes y portada sin solapes ---------- */
  for (const ancho of ANCHOS) {
    for (const [l, ruta] of Object.entries(RUTAS)) {
      const { ctx, page, errores } = await abrir(browser, { viewport: { width: ancho, height: 900 }, isMobile: ancho < 700, hasTouch: ancho < 700 }, ruta);
      await sinDesborde(page, `${ruta} ${ancho}px`);
      await imagenesCargadas(page, `${ruta} ${ancho}px`);
      const solape = await page.evaluate(() => {
        const a = document.querySelector(".lp-hero__txt").getBoundingClientRect();
        const b = document.querySelector(".lp-hero__img img").getBoundingClientRect();
        return !(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top);
      });
      assert.equal(solape, false, `${ruta} ${ancho}px: texto e imagen de la portada se solapan`);
      /* La barra fija no existe desde 700 px */
      if (ancho >= 700) {
        await irA(page, "#identidad-digital");
        assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector(".lp-sticky")).display), "none", `${ruta} ${ancho}px: barra en pantalla grande`);
      }
      assert.deepEqual(errores, [], `${ruta} ${ancho}px: errores`);
      await ctx.close();
      comprobaciones++;
    }
  }

  /* ---------- Perfiles reales: primera pantalla, barra, botones, idioma, FAQ ---------- */
  for (const perfil of Object.keys(PERFILES)) {
    for (const [l, ruta] of Object.entries(RUTAS)) {
      const etiqueta = `${perfil} ${ruta}`;
      const { ctx, page, errores } = await abrir(browser, PERFILES[perfil], ruta);
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `miniweb-${l}-${perfil}.png`), fullPage: true });

      /* Primera pantalla: lo esencial sin desplazarse */
      const alto = await page.evaluate(() => innerHeight);
      for (const sel of ["h1", ".lp-trio", ".lp-pill", ".lp-hero .lp-btn--pri"]) {
        const r = await page.locator(sel).first().boundingBox();
        assert.ok(r && r.y + r.height <= alto, `${etiqueta}: ${sel} fuera de la primera pantalla`);
      }

      if (perfil === "celular") {
        assert.equal(await barraVisible(page), false, `${etiqueta}: barra visible al cargar`);
        assert.equal(await page.getAttribute(".lp-sticky a", "tabindex"), "-1");
        await irA(page, "#identidad-digital");
        assert.equal(await barraVisible(page), true, `${etiqueta}: barra tras la portada`);
        assert.equal(await page.getAttribute(".lp-sticky", "aria-hidden"), "false");
        assert.equal(await page.getAttribute(".lp-sticky a", "tabindex"), "0");
        assert.ok(await page.evaluate(() => document.body.classList.contains("con-barra")), `${etiqueta}: espacio reservado`);
        /* La barra no tapa el contenido que el usuario está leyendo: el titular de la sección queda arriba */
        const tapa = await page.evaluate(() => {
          const b = document.querySelector(".lp-sticky").getBoundingClientRect();
          const h = document.querySelector("#identidad-digital h2").getBoundingClientRect();
          return h.bottom > b.top;
        });
        assert.equal(tapa, false, `${etiqueta}: la barra tapa el titular`);
        for (const sel of ["#precio", "#cierre", "footer.site-footer"]) {
          await irA(page, sel);
          assert.equal(await barraVisible(page), false, `${etiqueta}: barra visible en ${sel}`);
        }
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        await page.waitForTimeout(450);
        assert.equal(await barraVisible(page), false, `${etiqueta}: barra al final`);
        const pieVisible = await page.evaluate(() => { const r = document.querySelector(".footer-bottom").getBoundingClientRect(); return r.bottom <= innerHeight + 1; });
        assert.ok(pieVisible, `${etiqueta}: el final del pie queda a la vista`);
        await page.evaluate(() => window.scrollTo(0, 0));
      }

      /* Preguntas frecuentes: se abren y cierran con el teclado */
      const resumen = page.locator(".lp-faq summary").first();
      await resumen.focus();
      await page.keyboard.press("Enter");
      assert.equal(await page.locator(".lp-faq details").first().evaluate((d) => d.open), true, `${etiqueta}: FAQ abre`);
      await page.keyboard.press("Enter");
      assert.equal(await page.locator(".lp-faq details").first().evaluate((d) => d.open), false, `${etiqueta}: FAQ cierra`);

      /* Selector de idioma */
      const destino = l === "es" ? "/en/miniweb" : "/miniweb";
      assert.equal(await page.getAttribute(".lp-lang", "href"), destino);
      await sinDesborde(page, etiqueta);
      assert.deepEqual(errores, [], `${etiqueta}: errores`);
      await ctx.close();
      comprobaciones++;
    }
  }

  /* ---------- Botones de contratación → formulario existente con el plan elegido ---------- */
  for (const [l, ruta] of Object.entries(RUTAS)) {
    {
      const { ctx, page } = await abrir(browser, PERFILES.computador, ruta);
      assert.equal(await page.locator('.lp-freebox, a[href*="plan=gratuito"], [data-track="miniweb_cta_gratis"]').count(), 0, `${ruta}: sin opción gratuita`);
      await ctx.close();
    }
    for (const [selector, plan] of [[".lp-hero .lp-btn--pri", "premium"], ["#precio .lp-btn--pri", "premium"], ["#cierre .lp-btn--pri", "premium"]]) {
      const { ctx, page } = await abrir(browser, PERFILES.computador, ruta);
      await Promise.all([page.waitForURL(/\/registra-tu-empresa\?plan=/), page.click(selector)]);
      assert.equal(new URL(page.url()).search, `?plan=${plan}`, `${ruta} ${selector}`);
      await page.waitForLoadState("networkidle");
      assert.equal(await page.locator(`[name=plan][value=${plan}]`).isChecked(), true, `${ruta} ${selector}: plan ${plan} marcado en el formulario`);
      await ctx.close();
      comprobaciones++;
    }
    /* Barra fija del celular */
    const { ctx, page } = await abrir(browser, PERFILES.celular, ruta);
    await irA(page, "#identidad-digital");
    await Promise.all([page.waitForURL(/\/registra-tu-empresa\?plan=premium$/), page.tap(".lp-sticky a")]);
    await ctx.close();
    /* Planes y condiciones */
    const p2 = await abrir(browser, PERFILES.computador, ruta);
    await Promise.all([p2.page.waitForURL(/\/planes-directorio$/), p2.page.click("#precio .lp-link")]);
    await p2.ctx.close();
    comprobaciones += 2;
  }

  /* ---------- UTM y eventos: se guardan y se emiten, sin envío al Worker ---------- */
  for (const [l, ruta] of Object.entries(RUTAS)) {
    const { ctx, page, enviados } = await abrir(browser, PERFILES.computador, ruta + "?utm_source=prueba&utm_medium=qr&utm_campaign=miniweb-e2e");
    const canon = await page.getAttribute('link[rel="canonical"]', "href");
    assert.equal(canon, `https://podcastdelmigrante.com${ruta}`, `${ruta}: canónica sin parámetros`);
    await page.waitForFunction(() => window.PDM && window.PDM.analytics);
    await page.evaluate(() => {
      window.__ev = [];
      document.addEventListener("pdm:analytics", (e) => window.__ev.push(e.detail));
      document.querySelectorAll("a[data-track]").forEach((a) => a.addEventListener("click", (ev) => ev.preventDefault()));
    });
    await page.click(".lp-hero .lp-btn--pri");
    await page.click("#precio .lp-link");
    const ev = await page.evaluate(() => window.__ev);
    assert.equal(ev.length, 2, `${ruta}: eventos`);
    assert.equal(ev[0].event, "miniweb_cta_premium");
    assert.equal(ev[0].target, "portada");
    assert.equal(ev[0].utm_source, "prueba");
    assert.equal(ev[0].utm_campaign, "miniweb-e2e");
    assert.equal(ev[0].page, ruta);
    assert.equal(ev[1].event, "miniweb_planes");
    assert.deepEqual(JSON.parse(await page.evaluate(() => sessionStorage.getItem("pdm_utm"))), { utm_source: "prueba", utm_medium: "qr", utm_campaign: "miniweb-e2e" });
    assert.deepEqual(enviados, [], `${ruta}: no se envían eventos a /api/events`);
    await ctx.close();
    comprobaciones++;
  }

  /* ---------- Imagen Open Graph publicada ---------- */
  for (const l of ["es", "en"]) {
    const ctx = await browser.newContext();
    const r = await ctx.request.get(`${BASE}/assets/directorio/miniweb-og-${l}.jpg`);
    assert.equal(r.status(), 200);
    assert.match(r.headers()["content-type"], /image\/jpeg/);
    await ctx.close();
  }

  await browser.close();
  console.log(`e2e-miniweb: ${comprobaciones} grupos de comprobaciones correctos`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
