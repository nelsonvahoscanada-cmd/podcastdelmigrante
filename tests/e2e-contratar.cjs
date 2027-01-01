/*
  Prueba de extremo a extremo (navegador) de la contratación directa (CD-02).
  NUNCA cobra ni envía correos reales: no se llama a Stripe (el recorrido se
  detiene en /pago, que solo lee la base local) y Resend y Turnstile se simulan.

  1. Simuladores:   node tests/e2e/simuladores.mjs /tmp/correos.jsonl
  2. Sitio local (wrangler.toml de prueba, como tests/e2e-registro.cjs, más):
       PAGOS_MODO = "test"  PAGOS_ABIERTOS = "1"  STRIPE_PRICE_ID = "price_…"
       CONTRATACION_DIRECTA = "1"  CONTRATACION_DIRECTA_EN = "1"  CONTRATACION_DIRECTA_PRUEBAS = "1"
     y en .dev.vars una clave restringida de PRUEBA ficticia y un whsec_ ficticio.
     Migraciones 0001 a 0009 con «wrangler d1 execute <db> --local».
     npx wrangler pages dev <dist> --port 8788
  3. node tests/e2e-contratar.cjs   (BASE, SHOTS=<carpeta> y DB_CMD opcionales)
*/
const { chromium, devices } = require("playwright");
const assert = require("node:assert/strict");
const { execSync } = require("node:child_process");

const BASE = process.env.BASE || "http://127.0.0.1:8788";
const SHOTS = process.env.SHOTS || "";
/* Consulta de solo lectura a la base LOCAL (opcional): DB_CMD="wrangler d1 execute pdm-local --local --json --command" */
const DB_CMD = process.env.DB_CMD || "";
const FAKE_TURNSTILE = `window.turnstile={o:null,t:'',render(box,o){this.o=o;setTimeout(()=>this.ok(),50);return 'w1';},ok(){this.t='token-ok';this.o.callback&&this.o.callback(this.t);},getResponse(){return this.t;},isExpired(){return false;},reset(){this.t='';setTimeout(()=>this.ok(),50);}};`;
const PERFILES = { escritorio: { viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 }, movil: devices["iPhone 13"] };
const sql = (q) => (DB_CMD ? JSON.parse(execSync(`${DB_CMD} "${q}"`, { cwd: process.env.DB_CWD || process.cwd(), stdio: ["ignore", "pipe", "ignore"] }).toString())[0].results : null);
const run = Date.now().toString(36);

async function abrir(browser, perfil, ruta) {
  const ctx = await browser.newContext(PERFILES[perfil]);
  const pg = await ctx.newPage();
  pg.errores = [];
  pg.on("pageerror", (e) => pg.errores.push(e.message));
  pg.on("console", (m) => m.type() === "error" && !/cloudflareinsights|favicon/.test(m.text()) && pg.errores.push(m.text()));
  await pg.route("https://challenges.cloudflare.com/**", (r) => r.fulfill({ contentType: "text/javascript", body: FAKE_TURNSTILE }));
  await pg.goto(BASE + ruta);
  return { ctx, pg };
}
const foto = async (pg, nombre, full = true) => SHOTS && pg.screenshot({ path: `${SHOTS}/${nombre}.png`, fullPage: full });

async function llenar(pg, d) {
  await pg.check(`input[name=tipo][value=${d.tipo}]`);
  await pg.fill("#ctName", d.name);
  await pg.fill("#ctRep", d.rep);
  await pg.fill("#ctEmail", d.email);
  await pg.selectOption("#ctProvince", "Alberta");
  await pg.fill("#ctCity", "Calgary");
  await pg.selectOption("#ctCategory", d.category || "eventos-celebraciones");
  if (d.categoryOther) await pg.fill("#ctOther", d.categoryOther);
  await pg.check("input[name=declaracion]");
  await pg.check("input[name=consentData]");
  await pg.check("input[name=autorizaCobros]"); /* CD-03: autorización de cobros recurrentes (P-4) */
}

(async () => {
  const browser = await chromium.launch();
  const resultados = [];
  const ok = (t) => { resultados.push(t); console.log("✓", t); };

  /* 1. Los 13 botones llevan al formulario correcto, que se abre */
  let total = 0;
  for (const [ruta, destino, n] of [["/miniweb", "/contratar", 5], ["/en/miniweb", "/en/contratar", 5], ["/planes-directorio", "/contratar", 3]]) {
    const { ctx, pg } = await abrir(browser, "escritorio", ruta);
    const hrefs = await pg.$$eval('[data-cd="cta"], [data-cd="cta-barra"]', (as) => as.map((a) => a.getAttribute("href")));
    assert.equal(hrefs.length, n, ruta);
    for (const h of hrefs) assert.equal(h, destino, ruta);
    total += hrefs.length;
    const visible = pg.locator('[data-cd="cta"]').first();
    await visible.scrollIntoViewIfNeeded();
    await Promise.all([pg.waitForURL(BASE + destino), visible.click()]);
    await pg.waitForSelector("#ctForm:not([hidden])");
    assert.deepEqual(pg.errores, [], ruta);
    await ctx.close();
  }
  assert.equal(total, 13);
  ok("los 13 botones (5 + 5 + 3) llevan a /contratar o /en/contratar y el formulario se abre");

  /* 2. Recorrido completo en escritorio y móvil, ES y EN */
  for (const lang of ["es", "en"]) {
    for (const perfil of ["escritorio", "movil"]) {
      const ruta = lang === "en" ? "/en/contratar" : "/contratar";
      const { ctx, pg } = await abrir(browser, perfil, ruta);
      await pg.waitForSelector("#ctForm:not([hidden])");
      assert.equal(await pg.getAttribute("html", "lang"), lang);
      await foto(pg, `${lang}-${perfil}-1-formulario`);
      /* Errores en el idioma del formulario, foco en el primero */
      await pg.click("#ctSubmit");
      await pg.waitForSelector("#ctStatus:not([hidden])");
      assert.equal(await pg.evaluate(() => document.activeElement.id), "ctName");
      const err = await pg.textContent('[data-err="name"]');
      assert.equal(err, lang === "en" ? "Enter the name." : "Escribe el nombre.");
      await foto(pg, `${lang}-${perfil}-2-errores`);
      /* El tipo de contratante cambia la etiqueta y la declaración */
      await pg.check("input[name=tipo][value=persona]");
      assert.match(await pg.textContent("#ctNameLabel"), lang === "en" ? /Name you want to present/ : /Nombre con el que quieres presentarte/);
      assert.match(await pg.textContent("#ctDeclText"), lang === "en" ? /personal capacity/ : /a título personal/);
      await pg.selectOption("#ctCategory", "otra");
      assert.ok(await pg.isVisible("#ctOther"));
      const tipo = perfil === "movil" ? "persona" : "empresa";
      await llenar(pg, { tipo, name: `Prueba ${lang} ${perfil} ${run}`, rep: "Ana Pérez", email: `e2e-${lang}-${perfil}-${run}@example.com`, category: "otra", categoryOther: tipo === "persona" ? "Presencia personal" : "Comida" });
      assert.equal(await pg.locator(".ct-err:not([hidden])").count(), 0, "los errores corregidos desaparecen");
      assert.ok(await pg.isHidden("#ctStatus"));
      await foto(pg, `${lang}-${perfil}-3-completo`);
      /* Doble clic: un solo envío */
      const peticiones = [];
      pg.on("request", (r) => r.url().endsWith("/contratar/enviar") && peticiones.push(r));
      await Promise.all([pg.waitForURL(/\/pago#t=[A-Za-z0-9_-]{32}$/), pg.dblclick("#ctSubmit")]);
      assert.equal(peticiones.length, 1, "un solo envío");
      await pg.waitForSelector('[data-state="valido"]:not([hidden])');
      assert.match(await pg.textContent("[data-for]"), new RegExp(`Prueba ${lang} ${perfil}`));
      assert.ok(await pg.isVisible("#pagoTerms"));
      assert.ok(await pg.isVisible("#pagoTest"), "modo de prueba visible");
      assert.ok(await pg.isDisabled("#pagoGo"), "el pago no empieza sin aceptar las condiciones");
      await foto(pg, `${lang}-${perfil}-4-pago`);
      assert.deepEqual(pg.errores, [], `${lang} ${perfil}`);
      if (DB_CMD) {
        const r = sql(`SELECT COUNT(*) AS n, MAX(canal) AS canal, MAX(lang) AS lang, MAX(contratante_tipo) AS tipo, MAX(ref_code) AS ref FROM business_applications WHERE email = 'e2e-${lang}-${perfil}-${run}@example.com'`)[0];
        assert.deepEqual([r.n, r.canal, r.lang, r.tipo, r.ref], [1, "directo", lang, tipo, null]);
        const l = sql(`SELECT COUNT(*) AS n FROM billing_payment_links l JOIN business_applications a ON a.id = l.application_id WHERE a.email = 'e2e-${lang}-${perfil}-${run}@example.com' AND l.status = 'pendiente'`)[0];
        assert.equal(l.n, 1);
      }
      ok(`${lang} · ${perfil}: formulario, errores, tipo de contratante, doble clic → 1 envío, /pago con las condiciones (sin Stripe)`);
      await ctx.close();
    }
  }

  /* 3. Volver a empezar con el mismo correo y negocio (otro navegador): pantalla neutral */
  {
    const { ctx, pg } = await abrir(browser, "escritorio", "/contratar");
    await pg.waitForSelector("#ctForm:not([hidden])");
    await llenar(pg, { tipo: "empresa", name: `Prueba es escritorio ${run}`, rep: "Ana Pérez", email: `e2e-es-escritorio-${run}@example.com`, category: "otra", categoryOther: "Comida" });
    await pg.click("#ctSubmit");
    await pg.waitForSelector("#ctForm", { state: "hidden" });
    assert.match(await pg.textContent("#ctStatus"), /Revisa tu correo/);
    assert.equal(new URL(pg.url()).pathname, "/contratar", "sin enlace en pantalla");
    assert.ok(await pg.locator("#ctStatus").evaluate((el) => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }), "el mensaje queda a la vista");
    await foto(pg, "es-escritorio-5-revisa-tu-correo");
    if (DB_CMD) assert.equal(sql(`SELECT COUNT(*) AS n FROM business_applications WHERE email = 'e2e-es-escritorio-${run}@example.com'`)[0].n, 1);
    ok("mismo correo y negocio desde otro navegador: «revisa tu correo», sin enlace en pantalla ni solicitud nueva");
    await ctx.close();
  }

  /* 4. Venta asistida intacta: el formulario actual sigue abierto */
  {
    const { ctx, pg } = await abrir(browser, "escritorio", "/registra-tu-empresa?plan=premium");
    await pg.waitForFunction(() => !document.querySelector("#intakeForm [type=submit]").disabled);
    ok("venta asistida: /registra-tu-empresa sigue operativo");
    await ctx.close();
  }
  await browser.close();
  console.log(`\n${resultados.length} comprobaciones de extremo a extremo superadas.`);
})().catch((e) => { console.error(e); process.exit(1); });
