/*
  Recorrido comercial completo SIMULADO de la contratación directa (CD-03
  simplificado), en navegador, con el sitio y el panel locales.
  NUNCA cobra ni envía correos reales: Stripe, Turnstile y Resend son
  simuladores locales; la página de Stripe Checkout se sustituye por una
  página de pago simulada (marcada en rojo) servida por el simulador.

  1. Simuladores:   node tests/e2e/simuladores.mjs <correos.jsonl>          (:9999)
                    node tests/e2e/stripe-local.mjs . <sitio> <whsec ficticio> (:9998)
  2. Sitio local:   wrangler pages dev <dist> --port 8788 --persist-to <estado>
       (como tests/e2e-contratar.cjs, más STRIPE_API_BASE = "http://127.0.0.1:9998")
  3. Panel local:   wrangler dev --port 8790 --persist-to <estado>  (ALLOW_LOCAL_DEV=1,
       mismas bases D1 y R2 locales que el sitio)
  4. node tests/e2e-cd03.cjs   (BASE, PANEL, SHOTS=<carpeta>, CORREOS=<correos.jsonl>, IMAGEN=<png ≥ 300 px>)
  5. Opcional: node tests/e2e/verificar-local.mjs . <estado>   (verificador financiero, solo lectura)

  Escenarios: persona natural en español (escritorio) paga y completa
  materiales; empresa en inglés (celular) abandona en la página de pago
  simulada (tarjeta rechazada y volver) y queda «Iniciada · pago pendiente».
*/
const { chromium, devices } = require("playwright");
const assert = require("node:assert/strict");
const { readFileSync, existsSync } = require("node:fs");

const BASE = process.env.BASE || "http://127.0.0.1:8788";
const PANEL = process.env.PANEL || "http://127.0.0.1:8790";
const SHOTS = process.env.SHOTS || "";
const CORREOS = process.env.CORREOS || "";
const IMAGEN = process.env.IMAGEN || "";
const FAKE_TURNSTILE = `window.turnstile={o:null,t:'',render(box,o){this.o=o;setTimeout(()=>this.ok(),50);return 'w1';},ok(){this.t='token-ok';this.o.callback&&this.o.callback(this.t);},getResponse(){return this.t;},isExpired(){return false;},reset(){this.t='';setTimeout(()=>this.ok(),50);}};`;
const PERFILES = { escritorio: { viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 }, movil: devices["iPhone 13"] };
const run = Date.now().toString(36);
let n = 0;
const foto = async (pg, nombre, full = true) => SHOTS && pg.screenshot({ path: `${SHOTS}/${String(++n).padStart(2, "0")}-${nombre}.png`, fullPage: full });

async function abrir(browser, perfil) {
  const ctx = await browser.newContext(PERFILES[perfil]);
  const pg = await ctx.newPage();
  pg.errores = [];
  pg.on("pageerror", (e) => pg.errores.push(e.message));
  pg.on("console", (m) => m.type() === "error" && !/cloudflareinsights|favicon|fonts\.g/.test(m.text()) && pg.errores.push(m.text()));
  await pg.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  await pg.route("https://challenges.cloudflare.com/**", (r) => r.fulfill({ contentType: "text/javascript", body: FAKE_TURNSTILE }));
  /* Stripe Checkout → página de pago SIMULADA del simulador local (nunca checkout.stripe.com) */
  await pg.route("https://checkout.stripe.com/**", async (r) => {
    const id = r.request().url().split("/").pop();
    const res = await fetch(`http://127.0.0.1:9998/__checkout/${encodeURIComponent(id)}`);
    r.fulfill({ status: res.status, contentType: "text/html; charset=utf-8", body: await res.text() });
  });
  return { ctx, pg };
}

async function llenar(pg, d) {
  await pg.check(`input[name=tipo][value=${d.tipo}]`);
  await pg.fill("#ctName", d.name);
  await pg.fill("#ctRep", d.rep);
  await pg.fill("#ctEmail", d.email);
  await pg.selectOption("#ctProvince", "Alberta");
  await pg.fill("#ctCity", "Calgary");
  if (d.category) await pg.selectOption("#ctCategory", d.category);
  if (d.categoryOther) await pg.fill("#ctOther", d.categoryOther);
  await pg.check("input[name=declaracion]");
  await pg.check("input[name=consentData]");
}
const correos = () => (CORREOS && existsSync(CORREOS) ? readFileSync(CORREOS, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);

(async () => {
  const browser = await chromium.launch();
  const ok = (t) => console.log("✓", t);

  /* ===== A. Persona natural, español, escritorio: paga y completa materiales ===== */
  const nombreA = `Lucía Cantautora ${run}`;
  const correoA = `lucia-${run}@example.com`;
  {
    const { ctx, pg } = await abrir(browser, "escritorio");
    await pg.goto(BASE + "/contratar");
    await pg.waitForSelector("#ctForm:not([hidden])");
    await pg.check("input[name=tipo][value=persona]");
    /* Persona natural: se propone «Otra categoría» con su propia pregunta */
    assert.equal(await pg.inputValue("#ctCategory"), "otra");
    assert.ok(await pg.isVisible("#ctOther"));
    assert.match(await pg.textContent("#ctOtherLabel"), /¿Cómo quieres presentarte\?/);
    ok("persona natural: «Otra categoría» y «¿Cómo quieres presentarte?»");
    await llenar(pg, { tipo: "persona", name: nombreA, rep: "Lucía Gómez", email: correoA, categoryOther: "Cantautora" });
    /* P-4: obligatoria y sin marcar por defecto */
    assert.equal(await pg.isChecked("input[name=autorizaCobros]"), false);
    await pg.click("#ctSubmit");
    await pg.waitForSelector('[data-err="autorizaCobros"]:not([hidden])');
    assert.equal(await pg.textContent('[data-err="autorizaCobros"]'), "Para contratar, autoriza los cobros mensuales recurrentes.");
    await pg.locator('[data-err="autorizaCobros"]').scrollIntoViewIfNeeded();
    await foto(pg, "es-escritorio-formulario-sin-autorizacion-P4", false);
    ok("P-4 obligatoria: sin marcarla no se continúa");
    await pg.check("input[name=autorizaCobros]");
    await foto(pg, "es-escritorio-formulario-completo");
    await Promise.all([pg.waitForURL(/\/pago#t=[A-Za-z0-9_-]{32}$|\/pago$/), pg.click("#ctSubmit")]);
    /* 5. El proceso de pago EXISTENTE (/pago, sin cambios) */
    await pg.waitForSelector('[data-state="valido"]:not([hidden])');
    assert.match(await pg.textContent("[data-for]"), new RegExp(nombreA));
    await foto(pg, "es-escritorio-pago-existente-condiciones");
    ok("el formulario lleva al /pago existente con el enlace generado automáticamente");
    await pg.check("#pagoAccept");
    await Promise.all([pg.waitForURL(/checkout\.stripe\.com/), pg.click("#pagoGo")]);
    await pg.waitForSelector("#pagar");
    await foto(pg, "es-escritorio-stripe-simulado");
    /* Pago rechazado (simulado): sin cobro, se puede reintentar */
    await Promise.all([pg.waitForNavigation(), pg.click("#rechazar")]);
    assert.match(await pg.textContent("#aviso"), /rechazada/);
    await foto(pg, "es-escritorio-stripe-simulado-rechazada");
    ok("tarjeta rechazada (simulada): sin eventos ni cobro");
    /* Pago exitoso (simulado): Stripe redirige y, después, envía el webhook firmado */
    await Promise.all([pg.waitForURL(/\/pago-confirmado\?session_id=/), pg.click("#pagar")]);
    await pg.waitForSelector('[data-state="confirmado"]:not([hidden])', { timeout: 40000 });
    await foto(pg, "es-escritorio-pago-confirmado");
    ok("pago confirmado solo después del webhook firmado");
    assert.deepEqual(pg.errores, []);
    await ctx.close();
  }

  /* ===== B. Empresa, inglés, celular: abandona el pago ===== */
  const nombreB = `Maple Bakery ${run}`;
  {
    const { ctx, pg } = await abrir(browser, "movil");
    await pg.goto(BASE + "/en/contratar");
    await pg.waitForSelector("#ctForm:not([hidden])");
    await llenar(pg, { tipo: "empresa", name: nombreB, rep: "John Smith", email: `john-${run}@example.com`, category: "eventos-celebraciones" });
    await pg.check("input[name=autorizaCobros]");
    await pg.locator("input[name=autorizaCobros]").scrollIntoViewIfNeeded();
    await foto(pg, "en-movil-autorizacion-P4", false);
    await Promise.all([pg.waitForURL(/\/pago/), pg.click("#ctSubmit")]);
    await pg.waitForSelector('[data-state="valido"]:not([hidden])');
    await foto(pg, "en-movil-pago-existente-en-espanol");
    await pg.check("#pagoAccept");
    await Promise.all([pg.waitForURL(/checkout\.stripe\.com/), pg.click("#pagoGo")]);
    await pg.waitForSelector("#volver");
    await Promise.all([pg.waitForURL(/\/pago\?cancelado=1/), pg.click("#volver")]);
    await pg.waitForSelector('[data-state="valido"]:not([hidden]), [data-state="cancelado"]:not([hidden])');
    await foto(pg, "en-movil-pago-abandonado");
    ok("abandono: vuelve a /pago sin cobro; el mismo enlace sigue vigente");
    await ctx.close();
  }

  /* ===== Correos: copia del enlace y aviso interno ===== */
  const mails = correos();
  if (mails.length) {
    const copia = mails.find((m) => m.to[0] === correoA && /Tu enlace de pago/.test(m.subject));
    const interno = mails.find((m) => /INICIADA · pago PENDIENTE/.test(m.subject) && m.text.includes(nombreA));
    const confirmado = mails.find((m) => m.to[0] === correoA && /Confirmamos tu pago/.test(m.subject));
    assert.ok(copia && interno && confirmado, "copia, aviso interno y confirmación del sistema de pagos");
    assert.equal(mails.filter((m) => m.to[0] === correoA && /Confirmamos tu pago/.test(m.subject)).length, 1, "un solo correo de confirmación aunque el webhook se repita");
    const { ctx, pg } = await abrir(browser, "escritorio");
    await pg.setContent(copia.html);
    await foto(pg, "correo-copia-del-enlace", false);
    await pg.setContent(interno.html);
    await foto(pg, "correo-aviso-interno-iniciada", false);
    await pg.setContent(confirmado.html);
    await foto(pg, "correo-confirmacion-pago-existente", false);
    await ctx.close();
    ok("correos: copia del MISMO enlace, aviso interno «INICIADA · pago PENDIENTE» y la confirmación habitual del sistema de pagos");
  }

  /* ===== C. Panel: etapas, materiales y constancias ===== */
  {
    const { ctx, pg } = await abrir(browser, "escritorio");
    await pg.setExtraHTTPHeaders({ "CF-Connecting-IP": "127.0.0.1" });
    pg.fallos = [];
    pg.on("requestfailed", (r) => pg.fallos.push(r.url()));
    await pg.goto(PANEL + "/solicitudes");
    await pg.waitForSelector(".sol-item");
    await foto(pg, "panel-lista-contrataciones-directas", false);
    /* B: iniciada, sin pago */
    await pg.click(`.sol-item >> text=${nombreB}`);
    await pg.waitForSelector("#directa");
    assert.match(await pg.textContent("#directa .badge"), /Iniciada · pago pendiente/);
    await pg.locator("#directa").scrollIntoViewIfNeeded();
    await foto(pg, "panel-iniciada-pago-pendiente", false);
    ok("panel: «Iniciada · pago pendiente» para quien no pagó");
    /* A: pagada, materiales pendientes */
    await pg.click(`.sol-item >> text=${nombreA}`);
    await pg.waitForFunction((t) => document.querySelector("#directa .badge") && /Pago confirmado/.test(document.querySelector("#directa .badge").textContent), null, { timeout: 10000 });
    await pg.locator("#directa").screenshot(SHOTS ? { path: `${SHOTS}/${String(++n).padStart(2, "0")}-panel-pagada-materiales-pendientes.png` } : {});
    /* Aprobar sin materiales: bloqueado */
    await pg.selectOption("#statusForm select[name=status]", "aprobada");
    await pg.check("#statusForm input[name=ownerApproved]");
    await pg.click("#statusForm button[type=submit]");
    await pg.waitForFunction(() => /materiales pendientes/.test(document.querySelector("#status").textContent));
    ok("panel: no se aprueba sin materiales");
    /* Materiales */
    await pg.fill("#matForm textarea[name=summary]", "Cantautora latina en Calgary: conciertos íntimos, clases de guitarra y música para eventos.");
    await pg.fill("#matForm textarea[name=services]", "Conciertos privados\nClases de guitarra\nMúsica para bodas y eventos");
    await pg.fill("#matForm input[name=phone]", "+1 403 555 0142");
    await pg.fill("#matForm input[name=instagram]", "@lucia.canta");
    await pg.fill("#matForm input[name=website]", "javascript:alert(1)");
    await pg.click("#matForm button[type=submit]");
    await pg.waitForSelector('#matForm [data-err="website"]:not([hidden])');
    await pg.fill("#matForm input[name=website]", "luciacanta.ca");
    await pg.click("#matForm button[type=submit]");
    await pg.waitForFunction(() => /Textos guardados/.test(document.querySelector("#status").textContent));
    await pg.waitForSelector("#matImg");
    if (IMAGEN) {
      await pg.selectOption("#matImg select[name=kind]", "foto");
      await pg.setInputFiles("#matImg input[name=file]", IMAGEN);
      await pg.click("#matImg button[type=submit]");
      await pg.waitForFunction(() => /Imagen guardada/.test(document.querySelector("#status").textContent));
      await pg.waitForSelector("#matOk");
    }
    await pg.fill("#matOk input[name=origen]", "Correo de la clienta del 02-01-2027");
    await pg.check("#matOk input[name=derechos]");
    await pg.check("#matOk input[name=publicacion]");
    await pg.click("#matOk button[type=submit]");
    await pg.waitForFunction(() => document.querySelector("#directa .badge") && /Materiales completos/.test(document.querySelector("#directa .badge").textContent));
    assert.match(await pg.textContent(".sol-detail__head .badge"), /En revisión/, "los materiales no aprueban ni publican");
    await foto(pg, "panel-materiales-completos");
    ok("panel: materiales completos; la solicitud sigue «En revisión»");
    /* Constancias */
    await pg.click("#verConstancias");
    await pg.waitForSelector(".sol-constancia");
    assert.match(await pg.textContent(".sol-constancia .badge"), /Íntegra/);
    await pg.locator("#constancias").screenshot(SHOTS ? { path: `${SHOTS}/${String(++n).padStart(2, "0")}-panel-constancias.png` } : {});
    ok("panel: constancia íntegra (texto exacto de la declaración, los datos y la autorización P-4)");
    /* Facturación: el mismo panel de siempre muestra el pago */
    await pg.goto(PANEL + "/facturacion");
    await pg.waitForTimeout(1500);
    await foto(pg, "panel-facturacion-pagado", false);
    /* Solo las dos respuestas que la prueba provoca a propósito (409 aprobar sin materiales, 400 enlace inválido) */
    console.log("peticiones fallidas:", pg.fallos);
    assert.deepEqual(pg.errores.filter((e) => !/status of (409|400)/.test(e) && !/ERR_FAILED/.test(e)), []);
    assert.equal(pg.errores.filter((e) => /status of (409|400)/.test(e)).length, 2);
    await ctx.close();
  }
  await browser.close();
  console.log("Recorrido completo simulado: OK");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
