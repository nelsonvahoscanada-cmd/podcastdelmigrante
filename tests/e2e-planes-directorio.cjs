/*
  Prueba de extremo a extremo de la página comercial del Directorio
  Empresarial (solo Premium: el Gratuito se cerró a nuevas inscripciones el 14-12-2026) en computador, tableta y celular:
  contenido y precios, botones hacia el formulario con el plan elegido,
  navegación desde la portada y el directorio, formulario adaptado al plan,
  y que las miniwebs Premium existentes sigan abriendo. Solo lee páginas
  (no envía el formulario: eso lo cubre tests/e2e-registro.cjs).

  1. node scripts/build-public.mjs --out=/tmp/dist
  2. npx wrangler pages dev /tmp/dist --port 8890
  3. node tests/e2e-planes-directorio.cjs   (BASE=http://127.0.0.1:8890, SHOTS=<carpeta> opcional)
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
const FAKE_TURNSTILE = "window.turnstile={render(){return 'w1';},getResponse(){return '';},isExpired(){return false;},reset(){}};";

async function abrir(browser, perfil, ruta) {
  const ctx = await browser.newContext({ ...PERFILES[perfil], locale: "es-CA", timezoneId: "America/Edmonton" });
  await ctx.route("https://challenges.cloudflare.com/**", (r) => r.fulfill({ contentType: "text/javascript", body: FAKE_TURNSTILE }));
  await ctx.route("**/registro/config", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ ready: true, turnstileSiteKey: "1x00000000000000000000AA" }) }));
  const page = await ctx.newPage();
  const errores = [];
  page.on("pageerror", (e) => errores.push(e.message));
  page.on("response", (r) => r.status() >= 400 && r.url().startsWith(BASE) && !/\/registro\/config$/.test(r.url()) && errores.push(`${r.status()} ${r.url()}`));
  await page.goto(BASE + ruta, { waitUntil: "networkidle" });
  return { ctx, page, errores };
}
async function sinDesborde(page, ruta) {
  const [sw, cw] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
  assert.ok(sw <= cw + 1, `${ruta}: desplazamiento horizontal ${sw} > ${cw}`);
}

(async () => {
  const browser = await chromium.launch();
  for (const perfil of Object.keys(PERFILES)) {
    /* ---------- Página de planes ---------- */
    let { ctx, page, errores } = await abrir(browser, perfil, "/planes-directorio");
    assert.equal((await page.locator("h1").textContent()).trim(), "Haz crecer tu negocio en Canadá");
    assert.match(await page.locator(".reg-hero__lead").textContent(), /destaca tu negocio con un Perfil Empresarial Premium\./);
    /* Plan gratuito cerrado a nuevas inscripciones (14-12-2026): una sola tarjeta */
    const tarjetas = page.locator(".pl-card");
    assert.equal(await tarjetas.count(), 1);
    assert.equal((await page.locator("#planesTitle").textContent()).trim(), "Haz visible tu negocio en Canadá");
    assert.match((await tarjetas.nth(0).textContent()).replace(/\s+/g, " "), /Premium.*\$24\.99.*Precio final · mes 13 gratis/);
    assert.match(await tarjetas.nth(0).textContent(), /una solicitud, no un pago/);
    assert.doesNotMatch(await page.locator("main").textContent(), /Registrar mi empresa GRATIS|\$0 CAD/);
    assert.equal(await page.locator('a[href*="plan=gratuito"]').count(), 0);
    assert.equal(await page.locator("table.pl-table tbody tr").count(), 14);
    assert.equal(await page.locator("table.pl-table thead th").count(), 2, "tabla de dos columnas (concepto y Premium)");
    /* Preguntas frecuentes: se abren y cierran; la primera explica el cierre del Gratuito */
    const faq = page.locator(".pl-faq__item").first();
    await faq.locator("summary").click();
    assert.equal(await faq.evaluate((d) => d.open), true);
    assert.match(await faq.textContent(), /no aceptamos nuevas inscripciones del plan Gratuito/);
    assert.equal(await page.locator(".pl-faq__item").count(), 5);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `planes-${perfil}.png`), fullPage: true });
    await sinDesborde(page, "/planes-directorio");
    assert.deepEqual(errores, []);

    /* Botón de la tarjeta Premium → formulario con Premium elegido y todos los campos */
    await tarjetas.nth(0).locator("a.pl-card__cta").click();
    await page.waitForURL(/registra-tu-empresa\?plan=premium#solicitud$/);
    await page.waitForFunction(() => document.querySelector("[name=plan][value=premium]").checked);
    assert.equal(await page.locator("[name=plan][value=gratuito]").count(), 0, "sin opción gratuita");
    for (const id of ["#fRepresentative", "#fServices", "#fWhatsapp", "#fExtraImages", "#fNotes"]) assert.ok(await page.isVisible(id), `${id} visible en Premium`);
    assert.equal(await page.getAttribute("#fSummary", "maxlength"), "300");
    assert.match(await page.locator("[data-plan-text=premium].intake-hint").first().textContent(), /enviarla no realiza ningún cobro.*enlace individual y seguro/);
    assert.ok(await page.isHidden("#planRetiredNote"));
    await sinDesborde(page, "/registra-tu-empresa");
    await ctx.close();

    /* Enlace antiguo ?plan=gratuito (correos, QR o marcadores): aviso y Premium */
    ({ ctx, page, errores } = await abrir(browser, perfil, "/registra-tu-empresa?plan=gratuito#solicitud"));
    await page.waitForSelector("#planRetiredNote", { state: "visible" });
    assert.match(await page.locator("#planRetiredNote").textContent(), /El plan gratuito ya no está disponible para nuevas inscripciones\./);
    assert.ok(await page.isChecked("[name=plan][value=premium]"));
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `formulario-enlace-gratuito-${perfil}.png`), fullPage: false });
    assert.deepEqual(errores, []);
    await ctx.close();

    /* Botón Premium → formulario con Premium elegido */
    ({ ctx, page, errores } = await abrir(browser, perfil, "/planes-directorio"));
    await page.locator(".reg-hero a[href*=\"plan=premium\"]").click();
    await page.waitForURL(/registra-tu-empresa\?plan=premium#solicitud$/);
    await page.waitForFunction(() => document.querySelector("[name=plan][value=premium]").checked);
    await ctx.close();

    /* Formulario sin parámetro: Premium ya viene elegido */
    ({ ctx, page, errores } = await abrir(browser, perfil, "/registra-tu-empresa"));
    assert.ok(await page.isChecked("[name=plan][value=premium]"));
    await ctx.close();

    /* ---------- Navegación ---------- */
    ({ ctx, page, errores } = await abrir(browser, perfil, "/"));
    /* Portada (módulo V2): Premium va directo al formulario; sin enlace gratuito */
    assert.equal(await page.locator('#quien-puede-ayudarte a[href="registra-tu-empresa?plan=premium#solicitud"]').count(), 1, "la portada enlaza al formulario Premium");
    assert.equal(await page.locator('a[href*="plan=gratuito"]').count(), 0, "la portada no enlaza al plan gratuito");
    await ctx.close();
    ({ ctx, page, errores } = await abrir(browser, perfil, "/quien-puede-ayudarte"));
    assert.ok((await page.locator('a[href="planes-directorio"]').count()) >= 2, "el directorio enlaza a los planes");
    assert.ok((await page.locator(".biz-card").count()) >= 2, "los perfiles publicados siguen en el directorio");
    assert.equal(await page.locator(".biz-card--free").count(), 0, "todavía no hay fichas gratuitas publicadas");
    assert.doesNotMatch(await page.locator("main").textContent(), /Regístrala gratis|comienza gratis/);
    await sinDesborde(page, "/quien-puede-ayudarte");
    assert.deepEqual(errores, []);
    await ctx.close();

    /* ---------- Miniwebs Premium existentes intactas ---------- */
    for (const p of ["perfil-tomas-velazquez", "perfil-carlos-d-castillo"]) {
      ({ ctx, page, errores } = await abrir(browser, perfil, `/${p}`));
      assert.ok((await page.locator("h1").count()) >= 1, p);
      assert.doesNotMatch(await page.locator("main").textContent(), /No encontramos/, p);
      await ctx.close();
    }
    console.log(`ok ${perfil}`);
  }
  await browser.close();
  console.log("OK planes del Directorio: página, botones, formulario por plan, navegación y miniwebs");
})().catch((e) => { console.error(e); process.exit(1); });
