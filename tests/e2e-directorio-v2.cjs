/*
  Prueba de extremo a extremo: módulo «Directorio empresarial» V2 de la
  portada (/ y /en/) en computador, tableta y celulares, con y sin JavaScript.
  - Textos y precio visibles; sin desbordes horizontales; foco visible.
  - «Quiero mi miniweb» → formulario con el plan Premium elegido.
  - «Registra tu empresa gratis» → formulario con el plan Gratuito.
  - «Explorar empresas» → directorio (ES) o Business directory (EN).
  - El selector ES/EN lleva de una portada a la otra y el módulo cambia de idioma.
  - Sin superposiciones internas entre textos e iconos (16 anchos, ES/EN).
  - Cada idioma carga su propia imagen de los dispositivos.
  - El módulo no pide nada a /pagos/*.
  Las estadísticas no se tocan: /api/* y sendBeacon se responden localmente.
  1. node scripts/build-public.mjs --out=/tmp/dist
  2. npx wrangler pages dev /tmp/dist --port 8890
  3. node tests/e2e-directorio-v2.cjs   (BASE=http://127.0.0.1:8890, SHOTS=<carpeta> opcional)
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
  "celular pequeño": { ...devices["iPhone SE"] },
};
const IDIOMAS = {
  es: { url: "/", planes: "Ver planes y condiciones", cta: "Quiero mi miniweb", alt: "Explorar empresas", free: "Registra tu empresa gratis", explora: /\/quien-puede-ayudarte$/, precio: "$24.99" },
  en: { url: "/en/", planes: "View plans and terms", cta: "Get my mini website", alt: "Explore businesses", free: "Register your business for free", explora: /\/en\/business-directory$/, precio: "$24.99" },
};

async function abrir(browser, perfil, js, url) {
  const ctx = await browser.newContext({ ...PERFILES[perfil], locale: "es-CA", timezoneId: "America/Edmonton", javaScriptEnabled: js, reducedMotion: "reduce" });
  await ctx.route((u) => !u.href.startsWith(BASE), (r) => r.abort());
  await ctx.route(/\/api\//, (r) => r.fulfill({ status: 204, body: "" }));
  if (js) await ctx.addInitScript(() => { navigator.sendBeacon = () => true; });
  const page = await ctx.newPage();
  const errores = [];
  const pedidos = [];
  page.on("pageerror", (e) => errores.push(e.message));
  page.on("request", (r) => pedidos.push(r.url()));
  page.on("response", (r) => r.status() >= 400 && r.url().startsWith(BASE) && errores.push(`${r.status()} ${r.url()}`));
  const res = await page.goto(BASE + url, { waitUntil: js ? "networkidle" : "load" });
  assert.equal(res.status(), 200);
  return { ctx, page, errores, pedidos };
}

(async () => {
  const browser = await chromium.launch();
  for (const perfil of Object.keys(PERFILES)) {
    for (const js of [false, true]) {
      for (const [lang, t] of Object.entries(IDIOMAS)) {
        const donde = `${perfil} ${lang} ${js ? "con" : "sin"} JavaScript`;
        let { ctx, page, errores, pedidos } = await abrir(browser, perfil, js, t.url);
        const mod = page.locator(".dir-promo");
        await mod.scrollIntoViewIfNeeded();
        assert.equal(await mod.getAttribute("lang"), lang, donde);
        for (const sel of [".dir-promo__logo", ".dir-promo__badge", ".dir-promo__title", ".dir-promo__eco-list", ".dir-promo__price", ".dir-promo__plans", ".dir-promo__cta", ".dir-promo__alt", ".dir-promo__free", ".dir-promo__img", ".dir-promo__benefits", ".dir-promo__eco-more summary"]) {
          assert.ok(await page.locator(sel).isVisible(), `${donde}: ${sel} visible`);
        }
        assert.match(await page.locator(".dir-promo__price").innerText(), new RegExp(t.precio.replace(/[$.]/g, "\\$&")));
        /* La imagen de los dispositivos carga (WebP) y conserva su proporción */
        await page.waitForFunction(() => { const i = document.querySelector(".dir-promo__img"); return i.complete && i.naturalWidth > 0; });
        const prop = await page.locator(".dir-promo__img").evaluate((i) => i.getBoundingClientRect().width / i.getBoundingClientRect().height);
        assert.ok(Math.abs(prop - 878 / 381) < 0.05, `${donde}: proporción de la imagen ${prop}`);
        const alto = await mod.evaluate((e) => Math.round(e.getBoundingClientRect().height));
        /* El aviso completo de marcas queda cerrado y se abre con el teclado */
        const det = page.locator(".dir-promo__eco-more");
        assert.equal(await page.locator(".dir-promo__eco-note").isVisible(), false, `${donde}: aviso completo plegado`);
        await det.locator("summary").focus();
        await page.keyboard.press("Enter");
        assert.ok(await page.locator(".dir-promo__eco-note").isVisible(), `${donde}: aviso completo desplegado`);
        assert.match(await page.locator(".dir-promo__eco-note").innerText(), /Google LLC/);
        /* Sin desbordes: ni la página ni el módulo */
        const desborde = await page.evaluate(() => {
          const m = document.querySelector(".dir-promo");
          /* Nada invade el margen interior del módulo (salvo los dispositivos y el horizonte decorativos) */
          const c = m.getBoundingClientRect();
          const pd = parseFloat(getComputedStyle(m).paddingRight);
          const fuera = [...m.querySelectorAll("*")].filter((e) => {
            if (e.closest(".dir-promo__devices, .dir-promo__skyline")) return false;
            const r = e.getBoundingClientRect();
            return r.width && (r.right > c.right - pd + 1 || r.left < c.left + pd - 1);
          }).map((e) => (e.className && e.className.baseVal !== undefined ? e.className.baseVal : e.className) || e.tagName);
          /* La imagen sí debe quedar dentro del módulo */
          const d = m.querySelector(".dir-promo__img").getBoundingClientRect();
          if (d.right > c.right || d.left < c.left) fuera.push("imagen fuera del módulo");
          return { pagina: document.documentElement.scrollWidth - innerWidth, fuera };
        });
        assert.equal(desborde.pagina, 0, `${donde}: desborde horizontal`);
        assert.deepEqual(desborde.fuera, [], `${donde}: elementos fuera del módulo`);
        /* Botón principal grande y con foco visible por teclado */
        const cta = page.locator(".dir-promo__cta");
        const caja = await cta.boundingBox();
        assert.ok(caja.height >= 48, `${donde}: botón principal ≥ 48 px`);
        await cta.focus();
        const foco = await cta.evaluate((e) => getComputedStyle(e).outlineStyle);
        assert.notEqual(foco, "none", `${donde}: foco visible`);
        /* En celular, el precio y el botón llegan sin recorrer todo el módulo */
        if (perfil.startsWith("celular")) {
          const arriba = await page.evaluate(() => {
            const m = document.querySelector(".dir-promo").getBoundingClientRect().top;
            return Math.round(document.querySelector(".dir-promo__cta").getBoundingClientRect().bottom - m);
          });
          assert.ok(arriba < 720, `${donde}: botón principal a ${arriba} px del inicio del módulo`);
          /* Ajustes V3: módulo compacto en celular (antes ≈ 1715–1899 px), medido con el aviso plegado */
          assert.ok(alto <= 1250, `${donde}: alto del módulo ${alto} px`);
        }
        if (SHOTS && js && (perfil === "computador" || perfil === "celular")) {
          await page.addStyleTag({ content: "header, .site-header, .main-nav { position: static !important; }" });
          await mod.screenshot({ path: path.join(SHOTS, `directorio-v2-${lang}-${perfil === "computador" ? "escritorio" : "movil"}.png`) });
        }
        /* Ninguna llamada al sistema de pagos desde el módulo */
        assert.equal(pedidos.filter((u) => /\/pagos\//.test(u)).length, 0, `${donde}: sin /pagos/`);
        assert.deepEqual(errores, [], donde);

        /* Enlace a planes y condiciones → página existente */
        await page.locator(".dir-promo__plans", { hasText: t.planes }).click();
        await page.waitForURL(/\/planes-directorio$/);
        await page.goto(BASE + t.url, { waitUntil: "load" });
        /* Botones → rutas existentes */
        await page.locator(".dir-promo__cta", { hasText: t.cta }).click();
        await page.waitForURL(/\/registra-tu-empresa/);
        if (js) {
          await page.waitForSelector("#solicitud");
          assert.equal(await page.locator('input[name="plan"]:checked').getAttribute("value"), "premium", `${donde}: plan Premium elegido`);
        } else {
          assert.match(page.url(), /plan=premium#solicitud$/);
        }
        await page.goto(BASE + t.url, { waitUntil: "load" });
        await page.locator(".dir-promo__free", { hasText: t.free }).click();
        await page.waitForURL(/\/registra-tu-empresa/);
        if (js) {
          await page.waitForSelector("#solicitud");
          assert.equal(await page.locator('input[name="plan"]:checked').getAttribute("value"), "gratuito", `${donde}: plan Gratuito elegido`);
        } else {
          assert.match(page.url(), /plan=gratuito#solicitud$/);
        }
        await page.goto(BASE + t.url, { waitUntil: "load" });
        await page.locator(".dir-promo__alt", { hasText: t.alt }).click();
        await page.waitForURL(t.explora);
        await ctx.close();
      }
    }
    console.log(`ok  ${perfil}`);
  }

  /* Sin superposiciones internas (no solo desbordes): ninguna línea de texto
     ni icono del módulo pisa a otra, en 16 anchos de pantalla, en ES y EN,
     con la tipografía del sitio y con una tipografía más ancha de reserva
     (simula fuentes del sistema o una carga tardía de las fuentes web).
     Caso detectado en un iPhone: «Perfil Empresarial» encima de «$24.99». */
  const solapes = () => {
    const m = document.querySelector(".dir-promo");
    const cajas = [];
    const tw = document.createTreeWalker(m, NodeFilter.SHOW_TEXT);
    for (let n; (n = tw.nextNode());) {
      if (!n.textContent.trim()) continue;
      if (n.parentElement.closest(".sr-only, details:not([open]) > p")) continue;
      const rg = document.createRange();
      rg.selectNodeContents(n);
      for (const r of rg.getClientRects()) if (r.width > 1) cajas.push({ t: n.textContent.trim().slice(0, 24), r });
    }
    for (const s of m.querySelectorAll("svg:not(.dir-promo__skyline)")) {
      const r = s.getBoundingClientRect();
      if (r.width) cajas.push({ t: `[${s.getAttribute("class")}]`, r });
    }
    /* Se recorta el interlineado (18 % arriba y abajo) para no contar como solape el espacio de las letras */
    const caja = (r) => ({ l: r.left + 1, d: r.right - 1, a: r.top + r.height * 0.18, b: r.bottom - r.height * 0.18 });
    const pisa = (x, y) => Math.min(x.d, y.d) - Math.max(x.l, y.l) > 1 && Math.min(x.b, y.b) - Math.max(x.a, y.a) > 1;
    const out = [];
    for (let i = 0; i < cajas.length; i++) for (let j = i + 1; j < cajas.length; j++) {
      if (pisa(caja(cajas[i].r), caja(cajas[j].r))) out.push(`«${cajas[i].t}» × «${cajas[j].t}»`);
    }
    return out;
  };
  {
    const ctx = await browser.newContext({ reducedMotion: "reduce" });
    await ctx.route((u) => !u.href.startsWith(BASE), (r) => r.abort());
    const page = await ctx.newPage();
    for (const fuente of ["sitio", "ancha"]) {
      for (const ancho of [320, 360, 375, 390, 414, 430, 480, 540, 600, 680, 740, 768, 820, 1024, 1280, 1440]) {
        await page.setViewportSize({ width: ancho, height: 900 });
        for (const url of ["/", "/en/"]) {
          await page.goto(BASE + url, { waitUntil: "load" });
          if (fuente === "ancha") await page.addStyleTag({ content: '.dir-promo, .dir-promo * { font-family: "DejaVu Sans", Verdana, sans-serif !important; }' });
          const s = await page.evaluate(solapes);
          assert.deepEqual(s, [], `${ancho} px ${url} (tipografía ${fuente}): elementos superpuestos`);
        }
      }
    }
    /* Celular: el nombre del producto queda encima del precio */
    await page.setViewportSize({ width: 390, height: 900 });
    for (const url of ["/", "/en/"]) {
      await page.goto(BASE + url, { waitUntil: "load" });
      const [plan, precio] = await page.evaluate(() => [".dir-promo__plan", ".dir-promo__price"].map((s) => document.querySelector(s).getBoundingClientRect()));
      assert.ok(plan.bottom <= precio.top + 1, `${url}: el nombre del producto va encima del precio en celular`);
    }
    /* Imagen independiente por idioma */
    for (const [url, re] of [["/", /\/miniweb-dispositivos-(560|878)\.webp$/], ["/en/", /\/miniweb-dispositivos-en-(560|878)\.webp$/]]) {
      await page.goto(BASE + url, { waitUntil: "load" });
      await page.locator(".dir-promo__img").scrollIntoViewIfNeeded();
      await page.waitForFunction(() => document.querySelector(".dir-promo__img").currentSrc);
      assert.match(await page.locator(".dir-promo__img").evaluate((i) => i.currentSrc), re, url);
    }
    await ctx.close();
    console.log("ok  sin superposiciones internas (16 anchos × ES/EN × 2 tipografías) e imagen por idioma");
  }

  /* Selector de idioma: de la portada en español a la inglesa y vuelta */
  const { ctx, page } = await abrir(browser, "computador", true, "/");
  await page.locator(".site-header .lang-switch a.lang-switch__opt", { hasText: "EN" }).click();
  await page.waitForURL(/\/en\/$/);
  assert.equal(await page.locator(".dir-promo").getAttribute("lang"), "en");
  await page.locator(".site-header .lang-switch a.lang-switch__opt", { hasText: "ES" }).click();
  await page.waitForURL((u) => new URL(u).pathname === "/");
  assert.equal(await page.locator(".dir-promo").getAttribute("lang"), "es");
  await ctx.close();
  console.log("ok  selector ES/EN");

  await browser.close();
  console.log("e2e-directorio-v2: todo correcto");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
