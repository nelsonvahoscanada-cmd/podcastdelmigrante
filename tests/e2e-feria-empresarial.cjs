/*
  Prueba de extremo a extremo de la Gran Feria Empresarial Latina (Fase 1,
  «Próximamente») en /feria-empresarial, en computador, tableta y celular.
  Solo lee páginas: /api/events se intercepta y no llega a ningún servidor.

  Comprueba:
    - la página responde 200 en la URL definitiva y /feria-empresarial.html
      redirige a ella;
    - sin desbordamiento horizontal, sin errores de consola ni recursos rotos;
    - el contenido completo se ve SIN JavaScript (paquetes, avisos de
      convocatoria cerrada);
    - navegación por teclado: el salto al contenido y los botones de la
      portada reciben el foco con contorno visible, y las anclas llevan a su
      sección;
    - el logotipo oficial carga completo (AVIF), con su proporción 3:2, dentro
      de la pantalla y con resolución suficiente;
    - prelanzamiento: noindex, fuera del sitemap y metadatos sociales con la
      imagen 1200×630;
    - rendimiento: LCP < 2,5 s y menos de 1,2 MB transferidos (local);
    - todos los enlaces internos de la página responden 200;
    - ningún formulario ni control de envío en el contenido.

  1. node scripts/build-public.mjs --out=/tmp/dist
  2. npx wrangler pages dev /tmp/dist --port 8890
  3. node tests/e2e-feria-empresarial.cjs   (BASE=http://127.0.0.1:8890, SHOTS=<carpeta> opcional)
*/
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const path = require("node:path");

const BASE = process.env.BASE || "http://127.0.0.1:8890";
const SHOTS = process.env.SHOTS || "";
const URL_FERIA = `${BASE}/feria-empresarial`;
const PERFILES = {
  computador: { viewport: { width: 1440, height: 900 } },
  tableta: { viewport: { width: 820, height: 1180 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
  celular: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 },
};

(async () => {
  const browser = await browser_();
  let fallos = 0;
  const caso = async (nombre, fn) => {
    try {
      await fn();
      console.log(`ok   ${nombre}`);
    } catch (e) {
      fallos++;
      console.log(`FALLA ${nombre}\n      ${e.message.split("\n").join("\n      ")}`);
    }
  };

  /* Redirección de la URL con .html */
  await caso("/feria-empresarial.html redirige a /feria-empresarial", async () => {
    const r = await fetch(`${BASE}/feria-empresarial.html`, { redirect: "manual" });
    assert.ok([301, 308].includes(r.status), `estado ${r.status}`);
    assert.equal(new URL(r.headers.get("location"), BASE).pathname, "/feria-empresarial");
  });

  for (const [perfil, opts] of Object.entries(PERFILES)) {
    const ctx = await browser.newContext({ ...opts, locale: "es-CA" });
    await ctx.route("**/api/events**", (r) => r.fulfill({ status: 204, body: "" }));
    const page = await ctx.newPage();
    const errores = [];
    const rotos = [];
    page.on("pageerror", (e) => errores.push(e.message));
    page.on("console", (m) => m.type() === "error" && errores.push(m.text()));
    page.on("response", (r) => r.url().startsWith(BASE) && r.status() >= 400 && !r.url().includes("/api/events") && rotos.push(`${r.status()} ${r.url()}`));

    await caso(`${perfil}: carga sin errores ni recursos rotos`, async () => {
      const r = await page.goto(URL_FERIA, { waitUntil: "networkidle" });
      assert.equal(r.status(), 200);
      assert.equal(await page.title(), "Gran Feria Empresarial Latina — Próximamente | El Podcast del Migrante");
      assert.deepEqual(errores, []);
      assert.deepEqual(rotos, []);
    });

    await caso(`${perfil}: logotipo oficial cargado completo, en formato moderno y del tamaño adecuado`, async () => {
      const l = await page.$eval("main .fe-logo__img", (img) => {
        const b = img.getBoundingClientRect();
        return { ok: img.complete && img.naturalWidth > 0, src: img.currentSrc, nw: img.naturalWidth, nh: img.naturalHeight, w: b.width, h: b.height, left: b.left, right: b.right, vw: window.innerWidth, dpr: devicePixelRatio };
      });
      assert.ok(l.ok, "imagen cargada");
      assert.match(l.src, /logo-gran-feria-(768|1152|1536)\.avif$/, `formato AVIF (${l.src})`);
      assert.ok(Math.abs(l.w / l.h - 1.5) < 0.01, "proporción 3:2 respetada");
      assert.ok(l.left >= 0 && l.right <= l.vw + 0.5, "dentro de la pantalla");
      assert.ok(l.w >= Math.min(l.vw - 48, 640), `ocupa el ancho disponible (${Math.round(l.w)} px de ${l.vw})`);
      const archivo = Number(l.src.match(/-(\d+)\.avif$/)[1]);
      assert.ok(archivo >= Math.min(1536, l.w * Math.min(l.dpr, 2) * 0.95), `resolución suficiente (archivo de ${archivo} px para ${Math.round(l.w)} px × ${l.dpr})`);
    });

    await caso(`${perfil}: sin desbordamiento horizontal`, async () => {
      const { sw, cw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
      assert.ok(sw <= cw, `scrollWidth ${sw} > ${cw}`);
      const anchos = await page.$$eval("main .fe-pack article, main .fe-step, main .fe-eight, main .fe-closed", (els) => els.map((e) => e.getBoundingClientRect()).filter((b) => b.left < 0 || b.right > window.innerWidth + 0.5).length);
      assert.equal(anchos, 0, "tarjetas fuera de la pantalla");
    });

    await caso(`${perfil}: portada, cuatro paquetes y avisos de convocatoria cerrada visibles`, async () => {
      await assert.doesNotReject(page.getByRole("heading", { level: 1, name: /Gran Feria\s*Empresarial Latina/ }).waitFor({ state: "visible", timeout: 2000 }));
      const nombres = await page.$$eval("main .fe-pack__name", (els) => els.map((e) => e.textContent.trim()));
      assert.deepEqual(nombres, ["Diamante", "Gold", "Silver", "Aliado estratégico anual"]);
      const avisos = await page.$$eval("main .fe-closed__title", (els) => els.map((e) => e.textContent.trim()));
      assert.deepEqual(avisos, ["Inscripción empresarial: la convocatoria todavía no está abierta", "Patrocinios: la contratación todavía no está abierta"]);
      assert.equal(await page.locator("main form, main input, main textarea, main select, main button").count(), 0);
    });

    await caso(`${perfil}: anclas de la portada llevan a su sección`, async () => {
      for (const [texto, id] of [["Cómo participar", "participa"], ["Paquetes de patrocinio", "patrocinio"]]) {
        await page.goto(URL_FERIA);
        await page.getByRole("link", { name: texto, exact: true }).first().click();
        await page.waitForFunction((i) => location.hash === "#" + i, id);
        /* El sitio usa desplazamiento suave: se espera a que la sección llegue arriba */
        const llego = await page.waitForFunction((i) => { const t = document.getElementById(i).getBoundingClientRect().top; return t < 300 && t > -5; }, id, { timeout: 4000 }).then(() => true, () => false);
        const top = await page.$eval(`#${id}`, (e) => e.getBoundingClientRect().top);
        assert.ok(llego, `#${id} en pantalla (top ${Math.round(top)})`);
      }
    });

    if (perfil === "computador") {
      await caso(`${perfil}: navegación por teclado con foco visible`, async () => {
        await page.goto(URL_FERIA, { waitUntil: "networkidle" });
        await page.keyboard.press("Tab");
        assert.equal(await page.evaluate(() => document.activeElement.textContent.trim()), "Saltar al contenido");
        let llegado = false;
        for (let k = 0; k < 40 && !llegado; k++) {
          await page.keyboard.press("Tab");
          llegado = await page.evaluate(() => document.activeElement.matches(".fe-btn--primary"));
        }
        assert.ok(llegado, "el botón «Cómo participar» recibe el foco con el teclado");
        const contorno = await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle);
        assert.notEqual(contorno, "none", "foco visible");
        await page.keyboard.press("Enter");
        await page.waitForFunction(() => location.hash === "#participa");
      });

      await caso(`${perfil}: prelanzamiento sin indexar y metadatos para redes sociales`, async () => {
        await page.goto(URL_FERIA);
        assert.equal(await page.getAttribute('meta[name="robots"]', "content"), "noindex, follow");
        const og = await page.$$eval('meta[property^="og:"], meta[name^="twitter:"]', (ms) => Object.fromEntries(ms.map((m) => [m.getAttribute("property") || m.getAttribute("name"), m.content])));
        assert.equal(og["og:image:width"], "1200");
        assert.equal(og["og:image:height"], "630");
        assert.equal(og["twitter:card"], "summary_large_image");
        const r = await fetch(`${BASE}${new URL(og["og:image"]).pathname}`);
        assert.equal(r.status, 200, "la imagen social existe en el sitio");
        assert.equal(r.headers.get("content-type"), "image/jpeg");
        const sm = await (await fetch(`${BASE}/sitemap.xml`)).text();
        assert.ok(!sm.includes("feria-empresarial"), "fuera del sitemap");
      });

      await caso(`${perfil}: rendimiento (LCP y peso de la página)`, async () => {
        const cdp = await ctx.newCDPSession(page);
        await cdp.send("Network.enable");
        let bytes = 0;
        cdp.on("Network.loadingFinished", (e) => (bytes += e.encodedDataLength));
        await page.goto(URL_FERIA, { waitUntil: "networkidle" });
        const lcp = await page.evaluate(() => new Promise((res) => new PerformanceObserver((l) => { const e = l.getEntries(); res({ t: e[e.length - 1].startTime, el: e[e.length - 1].element && e[e.length - 1].element.className }); }).observe({ type: "largest-contentful-paint", buffered: true })));
        assert.ok(lcp.t < 2500, `LCP ${Math.round(lcp.t)} ms`);
        assert.ok(bytes < 1.2 * 1024 * 1024, `peso total ${Math.round(bytes / 1024)} KB`);
        console.log(`      LCP ${Math.round(lcp.t)} ms (${lcp.el || "-"}) · ${Math.round(bytes / 1024)} KB transferidos`);
      });

      await caso(`${perfil}: enlaces internos de la página responden 200`, async () => {
        await page.goto(URL_FERIA);
        const hrefs = await page.$$eval("main a[href]", (as) => [...new Set(as.map((a) => a.href))]);
        for (const h of hrefs.filter((x) => x.startsWith(BASE) && !new URL(x).hash)) {
          const r = await fetch(h);
          assert.equal(r.status, 200, h);
        }
        assert.ok(hrefs.some((h) => h.endsWith("/planes-directorio")));
        assert.ok(hrefs.some((h) => h.endsWith("/desafio-100-empresas/")));
      });
    }

    if (SHOTS) await page.goto(URL_FERIA, { waitUntil: "networkidle" }).then(() => page.screenshot({ path: path.join(SHOTS, `feria-${perfil}.png`), fullPage: true }));
    await ctx.close();
  }

  /* Sin JavaScript: el contenido está en el HTML */
  await caso("sin JavaScript: contenido completo visible", async () => {
    const ctx = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage();
    await page.goto(URL_FERIA);
    const t = (await page.locator("main").textContent()).replace(/\s+/g, " ");
    for (const s of ["Próximamente · Fecha por anunciar", "$750", "$350", "$150", "Cotización personalizada", "la convocatoria todavía no está abierta", "Fecha y horario por anunciar."]) assert.ok(t.includes(s), s);
    assert.ok(await page.locator("main .fe-pack").first().isVisible());
    assert.ok(await page.$eval("main .fe-logo__img", (i) => i.complete && i.naturalWidth > 0), "logotipo visible sin JavaScript");
    await ctx.close();
  });

  await browser.close();
  console.log(fallos ? `\n${fallos} caso(s) con fallas` : "\nTodo correcto");
  process.exit(fallos ? 1 : 0);
})();

function browser_() {
  return chromium.launch();
}
