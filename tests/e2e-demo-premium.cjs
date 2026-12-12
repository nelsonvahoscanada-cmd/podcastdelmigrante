/*
  Prueba de extremo a extremo: demostración pública de Miniweb Premium
  (/demo-premium y /en/demo-premium, OT-004 Fase 2) en computador, tableta y
  celulares, en español e inglés.
  - Enlace válido: miniweb con el nombre comercial, banda y marca de agua de
    demostración permanentes, botones de contacto desactivados (no navegan),
    vCard FICTICIA descargada en el dispositivo, galería ampliable, video
    ilustrativo, botón «Quiero mi Miniweb Premium» / «I want my Premium mini
    website» hacia la landing del idioma con los UTM aprobados.
  - Enlace caducado, no válido (incluido código inyectado) y sin datos.
  - Privacidad: ninguna petición fuera del sitio, el fragmento (#…) nunca
    aparece en una petición ni en el Referer, sin cookies ni almacenamiento.
  - Cabeceras: noindex y CSP en las rutas de la demostración, y NINGUNA de
    esas cabeceras en otras páginas (portada, /miniweb).
  - Sin desbordes horizontales; accesibilidad con axe-core si está instalado.
  1. node scripts/build-public.mjs --out=/tmp/dist
  2. npx wrangler pages dev /tmp/dist --port 8890
  3. node tests/e2e-demo-premium.cjs   (BASE=http://127.0.0.1:8890, SHOTS=<carpeta> opcional)
*/
const { chromium, devices } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const BASE = process.env.BASE || "http://127.0.0.1:8890";
const SHOTS = process.env.SHOTS || "";
let AXE = null;
try { AXE = fs.readFileSync(require.resolve("axe-core/axe.min.js"), "utf8"); } catch { /* axe-core opcional */ }

const PERFILES = {
  computador: { viewport: { width: 1440, height: 900 } },
  tableta: { ...devices["iPad Mini"] },
  celular: { ...devices["iPhone 13"] },
  android: { ...devices["Pixel 7"] },
  "celular pequeño": { ...devices["iPhone SE"] },
};
const IDIOMAS = {
  es: { ruta: "/demo-premium", otra: "/en/demo-premium", cta: "Quiero mi Miniweb Premium", landing: "https://podcastdelmigrante.com/miniweb", banda: "DEMOSTRACIÓN", caducada: "Esta demostración ha caducado", invalido: "Enlace de demostración no válido", vacio: "Demostración de Miniweb Premium", aviso: "Botón de demostración" },
  en: { ruta: "/en/demo-premium", otra: "/demo-premium", cta: "I want my Premium mini website", landing: "https://podcastdelmigrante.com/en/miniweb", banda: "DEMO", caducada: "This demo has expired", invalido: "Invalid demo link", vacio: "Premium mini website demo", aviso: "Demo button" },
};
const UTM = "?utm_source=demo_comercial&utm_medium=qr_segundo_dispositivo&utm_campaign=premium_sales_center&utm_content=v3";
const NOMBRE = "Peña & Hijos Construcción";
let fallos = 0;
const prueba = async (nombre, fn) => {
  try { await fn(); console.log("OK  ", nombre); } catch (e) { fallos++; console.log("FAIL", nombre, "—", e.message.split("\n")[0]); }
};

async function abrir(browser, perfil, url) {
  const ctx = await browser.newContext({ ...PERFILES[perfil], locale: "es-CA", timezoneId: "America/Edmonton", reducedMotion: "reduce", acceptDownloads: true });
  const fuera = [], peticiones = [];
  ctx.on("request", (r) => { peticiones.push({ url: r.url(), referer: r.headers().referer || "" }); if (!r.url().startsWith(BASE) && !r.url().startsWith("data:") && !r.url().startsWith("blob:")) fuera.push(r.url()); });
  await ctx.route((u) => !u.href.startsWith(BASE), (r) => r.abort());
  const page = await ctx.newPage();
  const errores = [];
  page.on("pageerror", (e) => errores.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errores.push(m.text()); });
  await page.goto(BASE + url, { waitUntil: "networkidle" });
  return { ctx, page, errores, fuera, peticiones };
}
const desborda = (page) => page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
async function axe(page) {
  if (!AXE) return [];
  if (!(await page.evaluate(() => !!window.axe))) await page.evaluate(AXE); /* evaluate: no lo bloquea la CSP de la página */
  return page.evaluate(async () => (await axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"], preload: false })).violations.map((v) => v.id + " (" + v.nodes.map((n) => n.target.join(" ")).slice(0, 2).join("; ") + ")"));
}

(async () => {
  const core = await import(path.join(__dirname, "../js/demo-premium-core.js"));
  const ahora = Date.now();
  const valido = core.encodeDemo({ tpl: "build", name: NOMBRE, cat: "build-remodelacion", city: "brooks", p: "#1f3a5f", s: "#f2a900", services: [0, 2, 3], expires: core.expiryFrom(ahora) });
  const caducado = core.encodeDemo({ tpl: "build", name: NOMBRE, cat: "build-remodelacion", city: "brooks", p: "#1f3a5f", s: "#f2a900", services: [0], expires: ahora - 60000 });
  const inyectado = "v=1&t=rest&n=" + encodeURIComponent('<img src=x onerror="window.__pwned=1">') + "&a=rest-latina&c=cgy&p=7a1f1f&s=f2b134&sv=0&x=" + Math.floor(core.expiryFrom(ahora) / 1000);
  const browser = await chromium.launch();

  for (const [lang, L] of Object.entries(IDIOMAS)) {
    for (const perfil of Object.keys(PERFILES)) {
      const tag = `${perfil} ${lang}`;
      const { ctx, page, errores, fuera, peticiones } = await abrir(browser, perfil, `${L.ruta}#${valido}`);
      await prueba(`${tag}: miniweb con el nombre comercial y datos predefinidos`, async () => {
        assert.equal(await page.getAttribute("body", "data-state"), "ok");
        assert.equal((await page.textContent("h1")).trim(), NOMBRE);
        assert.match(await page.title(), /^Demo · /);
        const txt = await page.textContent("main");
        assert.match(txt, /Brooks/);
        assert.match(txt, lang === "es" ? /Remodelación de cocinas/ : /Kitchen renovations/);
      });
      await prueba(`${tag}: banda y marca de agua de demostración permanentes`, async () => {
        assert.equal((await page.textContent(".dp-banner strong")).trim(), L.banda);
        await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
        await page.waitForTimeout(100);
        const top = await page.evaluate(() => document.querySelector(".dp-banner").getBoundingClientRect().top);
        assert.ok(Math.abs(top) < 1, "la banda sigue visible arriba al desplazarse: " + top);
        assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector(".dp-wm"), "::before").content), '"DEMO"');
        assert.equal(await page.locator(".dp-banner button, .dp-banner [aria-label*='errar']").count(), 0, "la banda no se puede cerrar");
      });
      await prueba(`${tag}: botones de contacto desactivados (no navegan)`, async () => {
        const botones = page.locator('.mw .b[aria-disabled="true"]');
        assert.equal(await botones.count(), 3);
        const antes = page.url();
        await botones.first().click({ force: true }); /* aria-disabled: Playwright no hace clic sin force; una persona sí puede tocarlo */
        assert.match(await page.textContent("#dp-toast"), new RegExp(L.aviso));
        assert.equal(page.url(), antes);
        assert.equal(await page.locator('a[href^="tel:"], a[href^="mailto:"], a[href*="wa.me"]').count(), 0);
      });
      await prueba(`${tag}: botón de conversión hacia la landing oficial con UTM aprobados`, async () => {
        const ctas = page.locator("a.dp-btn");
        assert.ok((await ctas.count()) >= 1);
        for (const h of await ctas.evaluateAll((as) => as.map((a) => a.getAttribute("href")))) assert.equal(h, L.landing + UTM);
        assert.equal((await ctas.first().textContent()).trim(), L.cta);
        assert.ok(await page.locator(".dp-sticky a.dp-btn").isVisible(), "barra fija visible");
      });
      await prueba(`${tag}: vCard ficticia descargada en el dispositivo`, async () => {
        const [dl] = await Promise.all([page.waitForEvent("download"), page.click(".mw .b.a")]);
        const v = fs.readFileSync(await dl.path(), "utf8");
        assert.equal(dl.suggestedFilename(), "contacto-demo-build.vcf");
        assert.match(v, /^BEGIN:VCARD\r\nVERSION:3\.0\r\n/);
        assert.match(v, /FN:Andrés Salazar/);
        assert.match(v, /\+1 780 555 0102/);
        assert.match(v, /hola@construccionesroble\.example/);
        assert.doesNotMatch(v, /Peña/, "la vCard es la ficticia de la plantilla, no lleva el nombre del enlace");
      });
      await prueba(`${tag}: galería ampliable y video ilustrativo`, async () => {
        await page.locator(".mw .gal button").nth(1).click();
        assert.ok(await page.locator("dialog.dp-lb[open]").isVisible());
        await page.keyboard.press("ArrowRight");
        assert.match(await page.textContent("dialog.dp-lb .c"), /^3 /);
        await page.keyboard.press("Escape");
        await page.locator("dialog.dp-lb").waitFor({ state: "detached", timeout: 3000 });
        await page.click(".mw .vfac");
        assert.equal(await page.locator(".mw .sl img").count(), 4, "secuencia del video ilustrativo");
        await page.click(".mw .sl .pp");
        assert.ok(await page.evaluate(() => document.querySelector(".mw .sl").classList.contains("paused")));
      });
      await prueba(`${tag}: el cambio de idioma conserva la demostración`, async () => {
        assert.equal(await page.getAttribute(".dp-lang", "href"), `${L.otra}#${valido}`);
      });
      await prueba(`${tag}: sin desbordes horizontales`, async () => assert.equal(await desborda(page), false));
      if (SHOTS && ["computador", "celular", "tableta"].includes(perfil)) {
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.screenshot({ path: path.join(SHOTS, `demo-${perfil}-${lang}.png`), fullPage: true });
      }
      if (AXE) await prueba(`${tag}: accesibilidad (axe) sin infracciones`, async () => assert.deepEqual(await axe(page), []));
      await prueba(`${tag}: privacidad — sin peticiones externas, el fragmento nunca sale del navegador`, async () => {
        assert.deepEqual(fuera, []);
        for (const r of peticiones) {
          assert.ok(!r.url.includes("#") && !/Pe%C3%B1a|Peña|v=1&t=/.test(r.url), "petición con datos: " + r.url);
          assert.ok(!/#|Pe%C3%B1a|v=1/.test(r.referer), "Referer con datos: " + r.referer);
        }
        const alm = await page.evaluate(async () => ({ ls: localStorage.length, ss: sessionStorage.length, ck: document.cookie, idb: indexedDB.databases ? (await indexedDB.databases()).length : 0 }));
        assert.deepEqual(alm, { ls: 0, ss: 0, ck: "", idb: 0 });
        assert.deepEqual(await ctx.cookies(), []);
      });
      await prueba(`${tag}: sin errores de JavaScript ni de CSP`, async () => assert.deepEqual(errores, []));
      await ctx.close();
    }

    /* Estados: caducada, no válida (código inyectado), sin datos */
    for (const [estado, hash, titulo] of [["expired", caducado, L.caducada], ["invalid", inyectado, L.invalido], ["empty", "", L.vacio]]) {
      const { ctx, page, errores } = await abrir(browser, "celular", `${L.ruta}${hash ? "#" + hash : ""}`);
      await prueba(`${lang} ${estado}: aviso adecuado y botón de conversión`, async () => {
        assert.equal(await page.getAttribute("body", "data-state"), estado);
        assert.equal((await page.textContent(".dp-notice h1")).trim(), titulo);
        assert.equal(await page.getAttribute(".dp-cta a.dp-btn", "href"), L.landing + UTM);
        const txt = await page.textContent("body");
        assert.doesNotMatch(txt, /Peña/, "nunca muestra datos de un enlace caducado o no válido");
        assert.equal(await page.evaluate(() => window.__pwned), undefined, "el código inyectado no se ejecuta");
        assert.equal(await page.locator("main img[src='x']").count(), 0);
        assert.equal(await desborda(page), false);
        assert.deepEqual(errores, []);
      });
      if (AXE) await prueba(`${lang} ${estado}: accesibilidad (axe)`, async () => assert.deepEqual(await axe(page), []));
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `demo-celular-${lang}-${estado}.png`) });
      await ctx.close();
    }
  }

  /* Cabeceras: solo las rutas de la demostración */
  await prueba("cabeceras: noindex y CSP en la demostración; ninguna en otras páginas", async () => {
    const ctx = await browser.newContext();
    for (const r of ["/demo-premium", "/en/demo-premium"]) {
      const res = await ctx.request.get(BASE + r);
      assert.equal(res.status(), 200, r);
      const h = res.headers();
      assert.equal(h["x-robots-tag"], "noindex, nofollow, noarchive", r);
      assert.match(h["content-security-policy"] || "", /default-src 'none'.*connect-src 'none'.*frame-ancestors 'none'.*require-trusted-types-for 'script'/, r);
      assert.equal(h["referrer-policy"], "no-referrer", r);
      assert.match(await res.text(), /<meta name="robots" content="noindex, nofollow, noarchive">/);
    }
    for (const r of ["/", "/miniweb", "/en/miniweb", "/en/", "/registra-tu-empresa", "/js/demo-premium.js"]) {
      const h = (await ctx.request.get(BASE + r)).headers();
      assert.equal(h["x-robots-tag"], undefined, r + ": sin X-Robots-Tag");
      assert.ok(!/require-trusted-types-for|default-src 'none'/.test(h["content-security-policy"] || ""), r + ": sin la CSP de la demostración");
    }
    const sm = await (await ctx.request.get(BASE + "/sitemap.xml")).text();
    assert.doesNotMatch(sm, /demo-premium/);
    await ctx.close();
  });

  await browser.close();
  console.log(fallos ? `\n${fallos} prueba(s) fallaron` : "\nTodas las pruebas pasaron");
  process.exit(fallos ? 1 : 0);
})();
