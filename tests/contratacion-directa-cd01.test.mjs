/*
  CD-01 — Embudo comercial bilingüe (orden de Dirección del 29-12-2026)
  - Con la contratación directa apagada (valor por defecto), /miniweb,
    /en/miniweb y /planes-directorio se sirven exactamente como el archivo
    estático: mismos botones (formulario actual) y mismos textos.
  - La landing solo cambia con CONTRATACION_DIRECTA=1, ventas abiertas y el
    destino /contratar publicado (CD-02). «piloto» no cambia la landing.
  - Vista previa de revisión solo en despliegues de prueba de Pages.
  - Textos nuevos sin «precio final» y sin condiciones nuevas.
  Solo lee archivos; no hay red ni base de datos.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { contratacionStatus, landingDirecta, vistaPrevia, DESTINO_DISPONIBLE } from "../functions/_lib/contratacion-env.js";
import { transformar, landingContratacion, TEXTOS, RUTAS } from "../functions/_lib/contratacion-landing.js";
import { onRequest } from "../functions/_middleware.js";
import { enlaceDemo } from "../js/miniweb-demo.js";
import { parseDemo, TPL } from "../js/demo-premium-core.js";

const ROOT = new URL("../", import.meta.url);
const read = (p) => readFileSync(new URL(p, ROOT), "utf8");
const ES = read("miniweb.html"), EN = read("en/miniweb.html"), PL = read("planes-directorio.html");
const TODO = { CONTRATACION_DIRECTA: "1", CONTRATACION_DIRECTA_EN: "1", PAGOS_ABIERTOS: "1" };
const PROD = "https://podcastdelmigrante.com";
const PRUEBA = "https://claude-cd01-embudo-bilingue.podcastdelmigrante.pages.dev";
const VISTA = "?vista=contratacion-directa";

function ctx(url, env = {}, html = ES, init = {}) {
  const res = new Response(html, { status: init.status || 200, headers: { "Content-Type": init.type || "text/html; charset=utf-8", "Cache-Control": "public, max-age=0, must-revalidate", ETag: '"x"' } });
  return { request: new Request(url, { method: init.method || "GET" }), env, next: async () => res, res };
}

test("interruptor: apagado por defecto; «piloto» no cambia la landing; el destino aún no existe", () => {
  assert.equal(DESTINO_DISPONIBLE, false, "CD-02 lo activará al publicar /contratar");
  assert.equal(contratacionStatus({}).modo, "apagada");
  assert.equal(contratacionStatus({ CONTRATACION_DIRECTA: "0" }).modo, "apagada");
  assert.equal(contratacionStatus({ CONTRATACION_DIRECTA: "si" }).modo, "apagada");
  assert.equal(contratacionStatus({ CONTRATACION_DIRECTA: "piloto" }).modo, "piloto");
  for (const lang of ["es", "en"]) {
    assert.equal(landingDirecta({}, lang), false);
    assert.equal(landingDirecta(TODO, lang), false, `${lang}: sin destino no hay botones nuevos`);
    assert.equal(landingDirecta({ ...TODO, CONTRATACION_DIRECTA: "piloto" }, lang, true), false, `${lang}: piloto`);
    assert.equal(landingDirecta({ ...TODO, PAGOS_ABIERTOS: "piloto" }, lang, true), false, `${lang}: ventas cerradas`);
    assert.equal(landingDirecta({ ...TODO, PAGOS_ABIERTOS: undefined }, lang, true), false);
  }
  assert.equal(landingDirecta(TODO, "es", true), true);
  assert.equal(landingDirecta(TODO, "en", true), true);
  assert.equal(landingDirecta({ ...TODO, CONTRATACION_DIRECTA_EN: undefined }, "en", true), false, "inglés solo con su propio interruptor (D-8)");
  assert.equal(landingDirecta({ ...TODO, CONTRATACION_DIRECTA_EN: undefined }, "es", true), true);
});

test("vista previa: solo en despliegues de prueba de Pages, nunca en producción", () => {
  assert.equal(vistaPrevia(new URL(PRUEBA + "/miniweb" + VISTA)), true);
  assert.equal(vistaPrevia(new URL("https://0a1b2c3d.podcastdelmigrante.pages.dev/en/miniweb" + VISTA)), true);
  for (const u of [PROD + "/miniweb" + VISTA, "https://www.podcastdelmigrante.com/miniweb" + VISTA, "https://podcastdelmigrante.pages.dev/miniweb" + VISTA,
    "https://x.podcastdelmigrante.pages.dev.ejemplo.com/miniweb" + VISTA, "https://x.otro.pages.dev/miniweb" + VISTA, PRUEBA + "/miniweb", PRUEBA + "/miniweb?vista=otra"]) {
    assert.equal(vistaPrevia(new URL(u)), false, u);
  }
});

test("apagada: la función devuelve la MISMA respuesta estática (byte a byte, sin leerla)", async () => {
  for (const [ruta, html] of [["/miniweb", ES], ["/en/miniweb", EN], ["/planes-directorio", PL]]) {
    for (const env of [{}, TODO, { ...TODO, CONTRATACION_DIRECTA: "piloto" }]) {
      const c = ctx(PROD + ruta + VISTA, env, html);
      const r = await onRequest(c);
      assert.equal(r, c.res, `${ruta}: misma respuesta`);
      assert.equal(await r.text(), html);
    }
    const c = ctx(PRUEBA + ruta, TODO, html);
    assert.equal(await onRequest(c), c.res, `${ruta}: prueba sin el parámetro`);
  }
  assert.deepEqual([...RUTAS.keys()], ["/miniweb", "/en/miniweb", "/planes-directorio"]);
});

test("sin el interruptor, los botones llevan al formulario actual y los textos explican el proceso actual", () => {
  for (const h of [ES, EN]) {
    const ctas = [...h.matchAll(/<a [^>]*data-cd="cta(?:-barra)?"[^>]*>/g)].map((m) => m[0]);
    assert.equal(ctas.length, 5);
    for (const a of ctas) assert.match(a, /href="\/registra-tu-empresa\?plan=premium"/);
    assert.doesNotMatch(h, /\/contratar|Contratar ahora|Subscribe now/, "ningún botón hacia un proceso inexistente");
  }
  assert.match(ES, /Enviar el formulario es una solicitud, no un pago\./);
  assert.match(EN, /Submitting the form is a request, not a payment\./);
  assert.equal((PL.match(/data-cd="cta" href="registra-tu-empresa\?plan=premium#solicitud"/g) || []).length, 3);
  assert.doesNotMatch(PL, /\/contratar/);
});

test("vista previa de revisión: textos futuros, aviso visible, sin indexar, sin enlaces a procesos inexistentes", async () => {
  for (const [ruta, html, lang] of [["/miniweb", ES, "es"], ["/en/miniweb", EN, "en"], ["/planes-directorio", PL, "es"]]) {
    const r = await onRequest(ctx(PRUEBA + ruta + VISTA, {}, html));
    const out = await r.text();
    assert.equal(r.headers.get("Cache-Control"), "no-store");
    assert.match(r.headers.get("X-Robots-Tag"), /noindex/);
    assert.equal(r.headers.get("ETag"), null);
    assert.match(out, /<div id="cd01-vista-previa" role="note"/);
    assert.match(out, /<meta name="robots" content="noindex, nofollow">/);
    /* CD-02: en la vista previa, los botones abren el formulario en modo de revisión (no guarda ni cobra) */
    const destino = lang === "en" ? "/en/contratar?vista=contratacion-directa" : "/contratar?vista=contratacion-directa";
    const hrefs = [...out.matchAll(/data-cd="cta(?:-barra)?" href="([^"]*)"/g)].map((m) => m[1]);
    assert.ok(hrefs.length >= 3, ruta);
    for (const h of hrefs) assert.equal(h, destino, `${ruta}: los botones abren el formulario de revisión`);
    if (lang === "en") assert.doesNotMatch(out, /data-cd="cta"[^>]*hreflang="es"/);
  }
  const c = ctx(PRUEBA + "/miniweb" + VISTA, {}, ES, { method: "POST" });
  assert.equal(await onRequest(c), c.res, "POST: sin cambios");
  const h = ctx(PRUEBA + "/miniweb" + VISTA, {}, ES, { method: "HEAD" });
  assert.equal(await onRequest(h), h.res, "HEAD: sin cambios");
  const n = ctx(PRUEBA + "/miniweb" + VISTA, {}, "x", { status: 404 });
  assert.equal(await landingContratacion(n, new URL(PRUEBA + "/miniweb" + VISTA)), n.res, "404: sin cambios");
  const t = ctx(PRUEBA + "/miniweb" + VISTA, {}, "{}", { type: "application/json" });
  assert.equal(await landingContratacion(t, new URL(PRUEBA + "/miniweb" + VISTA)), t.res, "no HTML: sin cambios");
});

test("activada (simulada): botones a /contratar, pasos, avisos y pregunta «¿Cuándo pago?» coherentes", () => {
  const es = transformar(ES, "es"), en = transformar(EN, "en"), pl = transformar(PL, "es");
  assert.equal((es.match(/data-cd="cta" href="\/contratar"[^>]*>(?:<svg[\s\S]*?<\/svg>)?Contratar ahora<\/a>/g) || []).length, 4);
  assert.match(es, /data-cd="cta-barra" href="\/contratar"[^>]*>Contratar ahora<\/a>/);
  assert.equal((en.match(/data-cd="cta" href="\/en\/contratar"[^>]*>(?:<svg[\s\S]*?<\/svg>)?Subscribe now<\/a>/g) || []).length, 4);
  assert.doesNotMatch(en, /data-cd="cta[^"]*"[^>]*hreflang="es"/, "en: el destino está en inglés");
  assert.equal((pl.match(/data-cd="cta" href="\/contratar">Contratar ahora<\/a>/g) || []).length, 3);
  for (const [h, x] of [[es, /solicitud, no un pago|no implica ningún pago|Envía tu solicitud|enlace individual/], [en, /request, not a payment|involves no payment|Send your request|personal link to pay|registration form/], [pl, /Enviar el formulario (Premium )?es una (<strong>)?solicitud/]]) {
    const main = h.slice(h.indexOf("<main"), h.indexOf("</main>"));
    assert.doesNotMatch(main, x, "sin mensajes del proceso anterior");
  }
  assert.match(es, /<ol class="lp-steps" data-cd="pasos"><li><b aria-hidden="true">01<\/b><h3>Contrata en línea<\/h3>/);
  assert.match(en, /<li><b aria-hidden="true">04<\/b><h3>You approve, we publish<\/h3>/);
  assert.match(en, /<p class="lp-note" data-cd="aviso-es">The plans page is currently available in Spanish only\.<\/p>/);
  /* El resto de la página no cambia */
  const fuera = (h) => h.replace(/<([a-z0-9]+)(?:\s[^>]*)?\sdata-cd="[a-z-]+"[^>]*>[\s\S]*?<\/\1>/g, "");
  assert.equal(fuera(es), fuera(ES));
  assert.equal(fuera(en), fuera(EN));
  assert.equal(fuera(pl), fuera(PL));
});

test("textos nuevos: sin «precio final», sin precios ni condiciones distintas de las vigentes", () => {
  const todo = JSON.stringify(TEXTOS);
  assert.doesNotMatch(todo, /precio final|final price/i, "P-1");
  assert.doesNotMatch(todo, /\$\s?\d|\bCAD\b/, "ni precios");
  assert.doesNotMatch(todo, /prueba gratis|free trial|cr[eé]dito|\bcredit|prorrat|prorat|aplaza|defer/i, "ni créditos, prorrateos ni aplazamientos (D-15)");
  /* Precisiones de la tabla 1 aprobadas por Dirección (P-5, CD-02) */
  assert.match(TEXTOS.es.pasos[0][1], /Tu suscripción empieza el día en que se confirma tu primer pago\./, "D-5");
  assert.match(TEXTOS.en.pasos[0][1], /Your subscription starts on the day your first payment is confirmed\./);
  assert.match(TEXTOS.es.pasos[2][1], /plazo máximo de 10 días hábiles, contados a partir de la confirmación del primer pago y de la recepción completa de todos los materiales necesarios/, "condición vigente de entrega");
  assert.match(TEXTOS.es.aviso, /te devolvemos el 100 % del primer pago/);
  assert.match(TEXTOS.en.aviso, /we refund 100% of the first payment/);
  for (const lang of ["es", "en"]) assert.equal(TEXTOS[lang].pasos.length, 4);
  /* La transformación no añade «precio final» (planes ya la contiene: no se toca) */
  const cuenta = (h) => (h.match(/precio final/gi) || []).length;
  assert.equal(cuenta(transformar(PL, "es")), cuenta(PL));
  assert.equal(cuenta(transformar(ES, "es")), 0);
});

test("demostración real: capturas del producto y enlace válido para cada actividad, en los dos idiomas", () => {
  for (const [lang, h] of [["es", ES], ["en", EN]]) {
    const imgs = [...h.matchAll(/<img src="(\/assets\/directorio\/demo\/[a-z]+-[a-z]+\.webp)" width="480" height="960" alt="([^"]+)" loading="lazy"/g)];
    assert.equal(imgs.length, 4, lang);
    for (const [, src, alt] of imgs) {
      assert.ok(src.includes(`/${lang}-`), `${lang}: captura del idioma`);
      assert.ok(existsSync(new URL("." + src, ROOT)), src);
      assert.ok(readFileSync(new URL("." + src, ROOT)).length < 60 * 1024, `${src}: liviana`);
      assert.match(alt, /ficticio|fictional/);
    }
    assert.match(h, /<div class="lp-try" data-demo hidden>/, `${lang}: sin JavaScript no aparece el botón`);
    assert.equal((h.match(/<option value="([a-z]+)">/g) || []).length, TPL.length);
    for (const t of TPL) {
      assert.match(h, new RegExp(`<option value="${t.id}">`));
      const url = enlaceDemo(lang, t.id, Date.UTC(2026, 11, 29));
      assert.ok(url.startsWith(lang === "en" ? "/en/demo-premium#" : "/demo-premium#"), url);
      const r = parseDemo(url.slice(url.indexOf("#")), Date.UTC(2026, 11, 29));
      assert.equal(r.status, "ok", `${lang} ${t.id}: ${r.reason}`);
    }
    for (const id of ["demostracion", "precio", "preguntas", "para-quien"]) assert.match(h, new RegExp(`id="${id}"`));
    assert.equal((h.match(/<nav class="lp-jump"/g) || []).length, 1);
    assert.match(h, /<script type="module" src="\/js\/miniweb-demo\.js\?v=\d+"><\/script>/);
  }
  const t0 = Date.UTC(2026, 11, 29);
  assert.equal(parseDemo(enlaceDemo("es", "rest", t0).split("#")[1], t0 + 7 * 86400000 + 1000).status, "expired", "caduca a los 7 días, como las demás");
});

test("para quién es: empresas, profesionales e independientes en los dos idiomas", () => {
  assert.match(ES, /<h2>Para empresas, profesionales e independientes<\/h2>/);
  for (const x of ["Empresas y comercios", "Profesionales", "Independientes y emprendedores"]) assert.match(ES, new RegExp(`<h3>${x}</h3>`));
  assert.match(EN, /<h2>For businesses, professionals and independent workers<\/h2>/);
  for (const x of ["Businesses and shops", "Professionals", "Independent workers and entrepreneurs"]) assert.match(EN, new RegExp(`<h3>${x}</h3>`));
});

test("sin cambios fuera del alcance: pagos, registro, Stripe y facturación no se importan ni se tocan", () => {
  for (const f of ["functions/_lib/contratacion-env.js", "functions/_lib/contratacion-landing.js", "js/miniweb-demo.js"]) {
    const s = read(f);
    assert.doesNotMatch(s, /import[^;]*(pagos|stripe|fidelidad|registro|correos)/, `${f}: no importa componentes financieros`);
    assert.doesNotMatch(s, /env\.(STRIPE|RESEND|TURNSTILE)|DIRECTORIO_DB|PAGOS_DB|\bfetch\(/, `${f}: ni claves, ni bases de datos, ni red`);
  }
});
