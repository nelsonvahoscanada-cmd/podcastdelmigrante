/*
  Landing comercial «Miniweb Premium» (/miniweb y /en/miniweb), diseño V2
  aprobado por Dirección (OT-003): textos y condiciones aprobados, los tres
  pilares, botones hacia el formulario existente con el plan elegido,
  metadatos (canonical, hreflang, Open Graph, JSON-LD), ejemplos y gráficos
  identificados como ilustrativos, y ninguna página existente modificada para
  enlazarla. Solo lee archivos.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";

const ROOT = new URL("../", import.meta.url);
const read = (p) => readFileSync(new URL(p, ROOT), "utf8");
const SITE = "https://podcastdelmigrante.com";
const ES = read("miniweb.html");
const EN = read("en/miniweb.html");
const PAGES = { es: ES, en: EN };
const texto = (h) => h.replace(/<script[\s\S]*?<\/script>/g, " ").replace(/<svg[\s\S]*?<\/svg>/g, " ").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
const cuerpo = (h) => texto(h.slice(h.indexOf("<main"), h.indexOf("</main>")));
const meta = (h, attr, name) => (h.match(new RegExp(`<meta ${attr}="${name}" content="([^"]*)">`)) || [])[1];

/* Dimensiones de un JPEG (marcador SOF) */
function jpegSize(path) {
  const b = readFileSync(new URL(path, ROOT));
  assert.equal(b.readUInt16BE(0), 0xffd8, `${path}: no es JPEG`);
  let i = 2;
  while (i < b.length) {
    const m = b.readUInt16BE(i);
    const len = b.readUInt16BE(i + 2);
    if (m >= 0xffc0 && m <= 0xffcf && ![0xffc4, 0xffc8, 0xffcc].includes(m)) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
    i += 2 + len;
  }
  throw new Error(`${path}: sin SOF`);
}

test("dos páginas: idioma, un único H1 y título propio", () => {
  for (const [l, h] of Object.entries(PAGES)) {
    assert.match(h, new RegExp(`^<!DOCTYPE html>\\n<html lang="${l}">`), l);
    assert.equal((h.match(/<h1\b/g) || []).length, 1, `${l}: un H1`);
    const title = (h.match(/<title>([^<]+)<\/title>/) || [])[1];
    assert.ok(title && title.length <= 80, `${l}: título`);
    const desc = meta(h, "name", "description");
    assert.ok(desc && desc.length >= 120 && desc.length <= 220, `${l}: descripción (${desc && desc.length})`);
  }
  assert.match(ES, /<h1 id="lp-h1">Tu negocio, listo <span>para que lo encuentren\.<\/span><\/h1>/);
  assert.match(EN, /<h1 id="lp-h1">Your business, <span>ready to be found\.<\/span><\/h1>/);
});

test("canonical propia y hreflang es / en / x-default recíprocos", () => {
  for (const [l, h] of Object.entries(PAGES)) {
    const head = h.split("</head>")[0];
    assert.match(head, new RegExp(`<link rel="canonical" href="${SITE}${l === "en" ? "/en" : ""}/miniweb">`), l);
    assert.match(head, new RegExp(`<link rel="alternate" hreflang="es" href="${SITE}/miniweb">`), l);
    assert.match(head, new RegExp(`<link rel="alternate" hreflang="en" href="${SITE}/en/miniweb">`), l);
    assert.match(head, new RegExp(`<link rel="alternate" hreflang="x-default" href="${SITE}/miniweb">`), l);
    assert.doesNotMatch(head, /canonical" href="[^"]*\?/, `${l}: la canónica no lleva parámetros (los utm_* no crean URL nuevas)`);
  }
});

test("Open Graph y Twitter con la imagen aprobada de cada idioma (JPEG 1200×630)", () => {
  for (const [l, h] of Object.entries(PAGES)) {
    const url = `${SITE}${l === "en" ? "/en" : ""}/miniweb`;
    const img = `${SITE}/assets/directorio/miniweb-og-${l}.jpg`;
    assert.equal(meta(h, "property", "og:type"), "website");
    assert.equal(meta(h, "property", "og:url"), url);
    assert.equal(meta(h, "property", "og:image"), img);
    assert.equal(meta(h, "property", "og:image:width"), "1200");
    assert.equal(meta(h, "property", "og:image:height"), "630");
    assert.ok(meta(h, "property", "og:image:alt").length > 40, `${l}: og:image:alt`);
    assert.equal(meta(h, "property", "og:locale"), l === "es" ? "es_CA" : "en_CA");
    assert.equal(meta(h, "property", "og:locale:alternate"), l === "es" ? "en_CA" : "es_CA");
    assert.equal(meta(h, "name", "twitter:card"), "summary_large_image");
    assert.equal(meta(h, "name", "twitter:image"), img);
    assert.equal(meta(h, "property", "og:description"), meta(h, "name", "description"));
    assert.deepEqual(jpegSize(`assets/directorio/miniweb-og-${l}.jpg`), [1200, 630]);
    assert.ok(readFileSync(new URL(`assets/directorio/miniweb-og-${l}.jpg`, ROOT)).length < 300 * 1024, `${l}: imagen OG liviana`);
  }
});

test("datos estructurados: Service con Offer de 24.99 CAD al mes, sin valoraciones", () => {
  for (const [l, h] of Object.entries(PAGES)) {
    const ld = JSON.parse(h.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
    assert.equal(ld["@type"], "Service");
    assert.equal(ld.inLanguage, l);
    assert.equal(ld.offers.price, "24.99");
    assert.equal(ld.offers.priceCurrency, "CAD");
    assert.equal(ld.offers.priceSpecification.unitText, "MONTH");
    assert.equal(ld.provider.name, "eRadio Global Corp.");
    assert.doesNotMatch(JSON.stringify(ld), /aggregateRating|review/i);
  }
});

test("precio y condiciones comerciales aprobadas, sin cambios", () => {
  const es = cuerpo(ES), en = cuerpo(EN);
  assert.match(es, /\$24\.99 CAD \/ mes/);
  assert.match(es, /Sin permanencia mínima/);
  assert.match(es, /Mes 13 gratis después de completar 12 mensualidades elegibles\./);
  assert.match(es, /Enviar el formulario es una solicitud, no un pago\./);
  assert.match(en, /\$24\.99 CAD \/ month/);
  assert.match(en, /No minimum commitment/);
  assert.match(en, /Get your 13th month free after completing 12 eligible monthly payments\./);
  assert.match(en, /Submitting the form is a request, not a payment\./);
  for (const h of [es, en]) assert.doesNotMatch(h, /\$(?!24\.99)\d+(\.\d+)? CAD/, "ningún otro precio");
});

test("los tres pilares comerciales, en orden: que te guarden, que te conozcan, que te encuentren", () => {
  const orden = (t, xs) => { let i = -1; for (const x of xs) { const j = t.indexOf(x, i + 1); assert.ok(j > i, `falta o fuera de orden: ${x}`); i = j; } };
  orden(cuerpo(ES), ["Identidad digital", "Presencia empresarial", "Visibilidad digital", "Que te guarden", "Que te conozcan", "Que te encuentren", "Las tres incluidas por $24.99 CAD / mes", "Solución 1 · Identidad digital", "Solución 2 · Presencia empresarial", "Solución 3 · Visibilidad digital", "Tres soluciones. Una sola suscripción mensual."]);
  orden(cuerpo(EN), ["Digital identity", "Business presence", "Digital visibility", "Get saved", "Get known", "Get found", "All three included for $24.99 CAD / month", "Solution 1 · Digital identity", "Solution 2 · Business presence", "Solution 3 · Digital visibility", "Three solutions. One monthly subscription."]);
});

test("botones de contratación: formulario existente con el plan Premium y medición (sin plan gratuito)", () => {
  for (const [l, h] of Object.entries(PAGES)) {
    const links = [...h.matchAll(/<a [^>]*href="\/registra-tu-empresa\?plan=([a-z]+)"[^>]*>/g)];
    assert.ok(links.every((m) => m[1] === "premium"), `${l}: solo Premium`);
    assert.deepEqual(links.map((m) => m[0].match(/data-track-target="([a-z]+)"/)[1]), ["portada", "demostracion", "precio", "cierre", "barra"], `${l}: Premium`);
    for (const m of links) assert.match(m[0], /data-track="miniweb_cta_premium"/);
    /* Plan gratuito cerrado a nuevas inscripciones desde el 14-12-2026 */
    assert.doesNotMatch(h, /plan=gratuito|miniweb_cta_gratis|lp-freebox/, `${l}: sin opción gratuita`);
    if (l === "en") for (const m of links) assert.match(m[0], /hreflang="es"/, "en: el formulario está en español");
    assert.equal((h.match(/href="\/planes-directorio"/g) || []).length, 2, `${l}: enlace a planes y condiciones`);
  }
  assert.match(cuerpo(PAGES.es), /¿Sigue disponible el plan gratuito\? No para nuevas inscripciones/);
  assert.match(cuerpo(PAGES.en), /Is the free plan still available\? Not for new sign-ups/);
  assert.ok(existsSync(new URL("registra-tu-empresa.html", ROOT)));
  assert.match(read("js/directorio/solicitud-form.js"), /get\("plan"\)/, "el formulario lee ?plan=");
});

test("inglés: aviso de que planes y formulario están solo en español", () => {
  assert.equal((EN.match(/The plans page and the registration form are currently available in Spanish only\./g) || []).length, 2);
  assert.doesNotMatch(cuerpo(EN), /\b(Quiero|Empezar|Solicitud|mensualidades|Preguntas|Ejemplo|Negocio)\b|[¿¡]/, "sin textos en español en el cuerpo");
});

test("ejemplos, gráfico y códigos QR identificados como ilustrativos", () => {
  assert.match(cuerpo(ES), /Ejemplos ilustrativos Negocios ficticios creados para esta presentación\. No corresponden a empresas ni personas reales\./);
  assert.match(cuerpo(EN), /Illustrative examples Fictional businesses created for this presentation\. They do not represent real companies or people\./);
  for (const n of ["Tu Panadería", "Tu Empresa de Remodelaciones", "Tu Estudio Profesional", "Tu Empresa de Limpieza"]) assert.match(cuerpo(ES), new RegExp(n));
  for (const n of ["Your Bakery", "Your Renovation Company", "Your Professional Studio", "Your Cleaning Company"]) assert.match(cuerpo(EN), new RegExp(n));
  assert.match(ES, /<figcaption class="lp-ilus">Ejemplo ilustrativo · Los códigos QR de esta imagen no son funcionales<\/figcaption>/);
  assert.match(EN, /<figcaption class="lp-ilus">Illustrative example · The QR codes in this image are not functional<\/figcaption>/);
  assert.match(ES, /<em>Ejemplo ilustrativo<\/em>/);
  assert.match(EN, /<em>Illustrative example<\/em>/);
  assert.match(ES, /Estadísticas de tu perfil/);
  assert.match(EN, /Your profile statistics/);
});

test("avisos de la plataforma: marcas, sin garantía de posiciones, estadísticas ≠ ventas", () => {
  assert.match(cuerpo(ES), /No implica afiliación ni posicionamiento garantizado\. No garantizamos posiciones en buscadores ni apariciones en herramientas de terceros\. Las estadísticas muestran visitas e interacciones registradas; no equivalen a ventas ni clientes obtenidos\./);
  assert.match(cuerpo(EN), /No affiliation or guaranteed search placement is implied\. We do not guarantee search rankings or appearances in third-party tools\. Statistics show recorded visits and interactions; they do not equal sales or customers gained\./);
  assert.match(ES, /<details class="lp-more"><summary>Aviso de marcas y limitaciones<\/summary>/);
  assert.match(EN, /<details class="lp-more"><summary>Trademark notice and limitations<\/summary>/);
});

test("nada que Dirección excluyó: precio final, comisiones, reporte mensual, PVC ni perfiles reales; NFC solo como complemento opcional", () => {
  for (const [l, h] of Object.entries(PAGES)) {
    const t = texto(h);
    assert.doesNotMatch(t, /precio final|final price|comisi[oó]n|commission|fee per lead|reporte mensual|monthly report|\bPVC\b|garantizad[oa]s? (resultados|ventas)|guaranteed results/i, l);
    /* CD-01 (29-12-2026): la demostración real y la tarjeta NFC como complemento
       opcional, sin precio ni disponibilidad (decisión D-12) */
    const nfc = [...t.matchAll(/[^.]*\bNFC\b[^.]*\./g)].map((m) => m[0]);
    assert.ok(nfc.length >= 1 && nfc.length <= 2, `${l}: NFC en un solo aviso`);
    assert.match(t, l === "es" ? /Complemento opcional: tarjeta NFC\. .* No está incluida en la suscripción/ : /Optional add-on: NFC card\. .* It is not included in the subscription/);
    for (const x of nfc) assert.doesNotMatch(x, /\$|CAD|disponible|available|stock/i, `${l}: NFC sin precio ni disponibilidad`);
    assert.doesNotMatch(h.slice(h.indexOf("<main"), h.indexOf("</main>")), /href="\/?perfil-|Tomás Velázquez|Carlos D\. Castillo|Santa Latino|1JuanRomero1|Sol Andino|Norte Verde|Estudio Aurora|Brillo Total/, `${l}: sin perfiles ni nombres reales o anteriores`);
  }
});

test("preguntas frecuentes nativas (<details>), siete por idioma", () => {
  for (const [l, h] of Object.entries(PAGES)) {
    const faq = h.slice(h.indexOf('<div class="lp-faq">'), h.indexOf("</div>", h.indexOf('<div class="lp-faq">')));
    assert.equal((faq.match(/<details(?: data-cd="faq-pago")?><summary>[^<]+<\/summary><p>[^<]+<\/p><\/details>/g) || []).length, 7, l);
  }
  assert.match(ES, /<summary>¿Qué incluye la suscripción\?<\/summary>/);
  assert.match(EN, /<summary>What does the subscription include\?<\/summary>/);
});

test("barra fija móvil: oculta y fuera del tabulador hasta que la activa js/miniweb.js", () => {
  for (const [l, h] of Object.entries(PAGES)) {
    assert.match(h, /<div class="lp-sticky" aria-hidden="true">.*tabindex="-1">/, l);
    for (const id of ["precio", "cierre"]) assert.match(h, new RegExp(`id="${id}" data-sin-barra`), `${l}: ${id}`);
    assert.match(h, /<footer class="site-footer" data-sin-barra/, `${l}: pie`);
    assert.match(h, /<script src="\/js\/miniweb\.js\?v=\d+" defer><\/script>/);
  }
  const js = read("js/miniweb.js");
  assert.match(js, /IntersectionObserver/);
  assert.match(js, /\[data-sin-barra\]/);
  assert.match(js, /con-barra/);
  assert.match(read("css/miniweb.css"), /body\.con-barra\{padding-bottom:72px\}/);
  assert.match(read("css/miniweb.css"), /@media \(min-width:700px\)\{[^}]*\}[^@]*\.lp-sticky\{display:none\}/);
});

test("medición: UTM con js/analytics.js, eventos data-track sin envío al Worker de perfiles", () => {
  for (const h of [ES, EN]) {
    assert.match(h, /window\.PDM_ANALYTICS = \{ endpoint: "" \};\n<\/script>\n<script src="\/js\/analytics\.js" defer><\/script>/);
  }
  assert.match(read("js/analytics.js"), /PDM_ANALYTICS\.endpoint && navigator\.sendBeacon/, "sin endpoint no se envía nada");
  assert.match(read("js/analytics.js"), /"pdm_utm"/);
});

test("recursos locales: todos los archivos enlazados existen", () => {
  for (const [l, h] of Object.entries(PAGES)) {
    const refs = new Set();
    for (const m of h.matchAll(/(?:href|src)="(\/(?:assets|css|js)\/[^"?#]+)/g)) refs.add(m[1]);
    for (const m of h.matchAll(/(?:srcset|imagesrcset)="([^"]+)"/g)) for (const p of m[1].split(",")) refs.add(p.trim().split(" ")[0]);
    assert.ok(refs.size >= 8, `${l}: referencias`);
    for (const r of refs) assert.ok(existsSync(new URL("." + r, ROOT)), `${l}: falta ${r}`);
  }
  assert.match(ES, /miniweb-dispositivos-878\.webp/);
  assert.match(EN, /miniweb-dispositivos-en-878\.webp/);
});

test("estilos aislados: css/miniweb.css solo usa clases lp- y no redefine variables globales", () => {
  const css = read("css/miniweb.css").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.doesNotMatch(css, /:root|^\*\{|(^|\})\s*(html|body|a|img|h[1-6]|p|ul|li|details|summary)\s*\{/m);
  const selectores = css.replace(/@media[^{]*\{/g, "").split("}").map((r) => r.split("{")[0].trim()).filter(Boolean);
  for (const s of selectores) for (const parte of s.split(",")) assert.match(parte.trim(), /^(body)?\.(lp|con-barra)/, `selector fuera de la landing: ${parte}`);
  assert.doesNotMatch(read("css/styles.css"), /\.lp-/, "styles.css no cambia");
});

test("páginas existentes intactas: ni portada, ni planes, ni formulario enlazan la landing todavía", () => {
  for (const f of ["index.html", "en/index.html", "planes-directorio.html", "registra-tu-empresa.html", "quien-puede-ayudarte.html", "en/business-directory.html", "terminos.html", "en/premium-terms.html"]) {
    assert.doesNotMatch(read(f), /\/miniweb(?![-\w])/, f);
  }
});

test("sitemap: las dos URL de la landing", () => {
  const s = read("sitemap.xml");
  assert.match(s, /<loc>https:\/\/podcastdelmigrante\.com\/miniweb<\/loc>/);
  assert.match(s, /<loc>https:\/\/podcastdelmigrante\.com\/en\/miniweb<\/loc>/);
});
