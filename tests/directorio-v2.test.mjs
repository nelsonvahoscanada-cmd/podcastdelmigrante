/*
  Módulo «Directorio empresarial» V2 de la portada (/ y /en/): textos
  oficiales de la orden de desarrollo, botones HTML reales hacia las rutas ya
  existentes, sin imágenes nuevas ni cambios en el sistema de pagos.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

const ROOT = new URL("../", import.meta.url);
const read = (p) => readFileSync(new URL(p, ROOT), "utf8");
const modulo = (html) => {
  const i = html.indexOf('<div class="dir-promo"');
  assert.ok(i > 0, "módulo presente");
  return html.slice(i, html.indexOf("\n  </section>", i));
};
const texto = (h) => h.replace(/<svg[\s\S]*?<\/svg>/g, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const ES = modulo(read("index.html"));
const EN = modulo(read("en/index.html"));

test("español: textos oficiales, en este orden", () => {
  const t = texto(ES);
  const orden = [
    "Directorio empresarial",
    "Tecnología de nueva generación",
    "Que tu negocio no solo exista. Que también lo encuentren.",
    "Creamos tu miniweb empresarial profesional para conectar tu negocio con nuestra comunidad en Canadá y facilitar su descubrimiento en la nueva era de las búsquedas digitales.",
    "Preparada para los motores de búsqueda tradicionales y la nueva generación de búsquedas impulsadas por inteligencia artificial.",
    "Presencia digital profesional", "Optimización SEO", "Preparación para búsquedas con inteligencia artificial", "Códigos QR y vCard", "Contacto directo", "Estadísticas de visitas",
    "Pensada para el ecosistema de búsqueda digital",
    "Google", "ChatGPT", "Gemini", "Microsoft Copilot", "Perplexity", "Bing",
    "no implica afiliación, integración, certificación, indexación comprobada ni posicionamiento garantizado",
    "Perfil Empresarial Premium", "$24.99",
    "Sin permanencia mínima.", "Mes 13 gratis después de completar 12 mensualidades elegibles.",
    "Ver planes y condiciones",
    "Quiero mi miniweb", "Explorar empresas", "Registra tu empresa gratis",
  ];
  let desde = 0;
  for (const s of orden) {
    const i = t.indexOf(s, desde);
    assert.ok(i >= 0, `falta o fuera de orden: «${s}»`);
    desde = i + s.length;
  }
  assert.match(ES, /<span aria-hidden="true">CAD \/ mes<\/span><span class="sr-only">dólares canadienses al mes<\/span>/);
});

test("inglés: textos oficiales, en este orden", () => {
  const t = texto(EN);
  const orden = [
    "Business directory",
    "Next-generation technology",
    "Don’t just put your business online. Make it easier to find.",
    "We create your professional business mini website to connect your business with our community in Canada and help people discover it in the new era of digital search.",
    "Built for traditional search engines and the next generation of AI-powered search.",
    "Professional digital presence", "SEO optimization", "AI-powered search readiness", "QR codes and vCard", "Direct contact", "Visitor analytics",
    "Designed for the digital search ecosystem",
    "Google", "ChatGPT", "Gemini", "Microsoft Copilot", "Perplexity", "Bing",
    "does not imply affiliation, integration, certification, verified indexing or guaranteed ranking",
    "Premium Business Profile", "$24.99",
    "No minimum commitment.", "Get your 13th month free after completing 12 eligible monthly payments.",
    "View plans and terms",
    "Get my mini website", "Explore businesses", "Register your business for free",
  ];
  let desde = 0;
  for (const s of orden) {
    const i = t.indexOf(s, desde);
    assert.ok(i >= 0, `falta o fuera de orden: «${s}»`);
    desde = i + s.length;
  }
  assert.match(EN, /<span aria-hidden="true">CAD \/ month<\/span><span class="sr-only">Canadian dollars per month<\/span>/);
  /* El formulario solo existe en español: se avisa y se marca hreflang */
  assert.match(t, /The plans page and the registration form are currently available in Spanish only\./);
});

test("botones: enlaces HTML reales hacia las rutas existentes (sin flujo de contratación nuevo)", () => {
  const enlaces = (h) => [...h.matchAll(/<a class="(dir-promo__[a-z]+)" href="([^"]+)"([^>]*)>/g)].map((m) => [m[1], m[2], m[3].trim()]);
  assert.deepEqual(enlaces(ES), [
    ["dir-promo__plans", "planes-directorio", ""],
    ["dir-promo__cta", "registra-tu-empresa?plan=premium#solicitud", ""],
    ["dir-promo__alt", "quien-puede-ayudarte", ""],
    ["dir-promo__free", "registra-tu-empresa?plan=gratuito#solicitud", ""],
  ]);
  assert.deepEqual(enlaces(EN), [
    ["dir-promo__plans", "/planes-directorio", 'hreflang="es"'],
    ["dir-promo__cta", "/registra-tu-empresa?plan=premium#solicitud", 'hreflang="es"'],
    ["dir-promo__alt", "/en/business-directory", ""],
    ["dir-promo__free", "/registra-tu-empresa?plan=gratuito#solicitud", 'hreflang="es"'],
  ]);
  /* Los destinos existen y el formulario acepta ?plan=premium|gratuito */
  for (const f of ["registra-tu-empresa.html", "quien-puede-ayudarte.html", "en/business-directory.html", "planes-directorio.html"]) assert.ok(read(f).length > 0, f);
  assert.match(read("js/directorio/solicitud-form.js"), /get\("plan"\)/);
  for (const h of [ES, EN]) {
    assert.doesNotMatch(h, /<button|onclick|\/pagos\/|stripe|checkout/i, "sin llamadas al sistema de pagos");
    assert.equal((h.match(/<a /g) || []).length, 4, "solo los cuatro enlaces del módulo");
  }
});

test("solo el logotipo oficial (ya cargado por el encabezado); plataformas solo en texto; dispositivos decorativos con descripción", () => {
  for (const [h, logo] of [[ES, "assets/logo.png"], [EN, "/assets/logo.png"]]) {
    assert.deepEqual([...h.matchAll(/<img [^>]*src="([^"]+)"/g)].map((m) => m[1]), [logo], "única imagen: el logotipo oficial");
    assert.doesNotMatch(h, /<picture|url\((?!#)/, "sin otras imágenes (solo degradados internos del SVG)");
    /* Plataformas: nombres en texto, sin logotipos ni enlaces, con el aviso de marcas */
    const eco = h.slice(h.indexOf('<div class="dir-promo__eco">'), h.indexOf('<div class="dir-promo__offer">'));
    assert.deepEqual([...eco.matchAll(/<li>([^<]+)<\/li>/g)].map((m) => m[1]), ["Google", "ChatGPT", "Gemini", "Microsoft Copilot", "Perplexity", "Bing"]);
    assert.doesNotMatch(eco, /<svg|<img|<a /, "sin logotipos ni enlaces a las plataformas");
    assert.match(eco, /Google LLC/);
    assert.match(eco, /Microsoft/);
    assert.doesNotMatch(h, /WhatsApp/);
    assert.match(h, /<figure class="dir-promo__devices" role="img" aria-label="[^"]{20,}">/);
    assert.equal((h.match(/<div class="dp-(laptop|phone)" aria-hidden="true">/g) || []).length, 2);
    assert.equal((h.match(/<h2 /g) || []).length, 1);
  }
  /* La vitrina anterior ya no se usa en ninguna portada */
  for (const f of ["index.html", "en/index.html", "css/styles.css"]) assert.doesNotMatch(read(f), /biz-showcase/, f);
});

test("portada: la sección conserva su ancla y el menú sigue llevando a ella", () => {
  assert.match(read("index.html"), /<section class="section wrap help-section" id="quien-puede-ayudarte">\n    <div class="dir-promo" lang="es">/);
  assert.match(read("en/index.html"), /<section class="section wrap help-section">\n    <div class="dir-promo" lang="en">/);
  assert.match(read("js/data.js"), /\{ label: "Directorio Empresarial", href: "\/#quien-puede-ayudarte" \}/);
});

test("hoja de estilos con versión en / y /en/ (no se mezcla HTML nuevo con una hoja anterior en caché)", () => {
  const v = createHash("sha256").update(readFileSync(new URL("css/styles.css", ROOT))).digest("hex").slice(0, 10);
  assert.ok(read("index.html").includes(`<link rel="stylesheet" href="css/styles.css?v=${v}">`));
  for (const f of ["en/index.html", "en/news.html"]) assert.ok(read(f).includes(`<link rel="stylesheet" href="/css/styles.css?v=${v}">`), f);
  const css = read("css/styles.css");
  assert.match(css, /\.dir-promo \{/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.doesNotMatch(css.slice(css.indexOf(".dir-promo {"), css.indexOf("/* .section { padding: 44px 0 }")), /@keyframes|animation:/, "sin animaciones");
});
