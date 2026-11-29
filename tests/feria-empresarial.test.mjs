/*
  Gran Feria Empresarial Latina — Fase 1: página pública estática
  «Próximamente» (/feria-empresarial).

  Comprueba lo que la dirección autorizó y lo que prohibió en esta fase:
  contenido y paquetes oficiales, convocatoria y patrocinio claramente
  cerrados, sin formularios, pagos, fechas, cuenta regresiva, participantes
  ni patrocinadores inventados; SEO (canónica, Open Graph, datos
  estructurados, sitemap); cabecera, pie y menú del sitio sin cambios.
*/
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";

const ROOT = new URL("../", import.meta.url);
const read = (p) => readFileSync(new URL(p, ROOT), "utf8");
const html = read("feria-empresarial.html");
const main = html.slice(html.indexOf("<main"), html.indexOf("</main>") + 7);
const css = read("css/feria.css");
const texto = (s) => s.replace(/<script[\s\S]*?<\/script>/g, "").replace(/<!--[\s\S]*?-->/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const mainTexto = texto(main);

const PAQUETES = {
  diamante: {
    nombre: "Diamante", precio: "$750", cupos: "1 cupo por edición",
    beneficios: ["Presencia de marca durante ocho horas.", "Ocho menciones comerciales.", "Cuatro reproducciones de video publicitario.", "Entrevista comercial de 15 minutos.", "Cuatro clips promocionales.", "Logotipo destacado en la web y material promocional.", "Enlace comercial."],
  },
  gold: {
    nombre: "Gold", precio: "$350", cupos: "3 cupos por edición",
    beneficios: ["Cuatro menciones comerciales.", "Logotipo rotativo.", "Dos reproducciones de video publicitario.", "Dos clips promocionales.", "Presencia en la web y material promocional.", "Enlace comercial."],
  },
  silver: {
    nombre: "Silver", precio: "$150", cupos: "4 cupos por edición",
    beneficios: ["Dos menciones comerciales.", "Logotipo rotativo.", "Presencia en la web.", "Enlace comercial.", "Agradecimiento al cierre del evento."],
  },
};

function paquete(id) {
  const m = main.match(new RegExp(`<li class="fe-pack fe-pack--${id}">([\\s\\S]*?)</article>\\s*</li>`));
  assert.ok(m, `paquete ${id}`);
  return m[1];
}

test("identidad oficial: nombre, eslogan, organizador e iniciativa", () => {
  assert.match(html, /<title>Gran Feria Empresarial Latina — Próximamente \| El Podcast del Migrante<\/title>/);
  assert.match(main, /<h1 id="fe-titulo" class="fe-logo__title">\s*<span class="fe-logo__top">Gran Feria<\/span>\s*<span class="fe-logo__main">Empresarial Latina<\/span>\s*<\/h1>/);
  assert.equal((html.match(/<h1\b/g) || []).length, 1, "un solo h1");
  assert.ok(mainTexto.includes("Conectando negocios, creando oportunidades."));
  assert.ok(mainTexto.includes("Organiza El Podcast del Migrante"));
  assert.ok(mainTexto.includes("Una iniciativa de El Desafío 100 Empresas"));
  assert.match(main, /data-feria-estado="proximamente"/);
  assert.ok(mainTexto.includes("Próximamente · Fecha por anunciar"));
});

test("contenido: presentación, 8·8·8, participación, TikTok LIVE, programación, patrocinio, alianzas y archivo", () => {
  for (const id of ["la-feria", "participa", "tiktok-live", "programacion", "patrocinio", "alianzas", "ediciones"]) {
    assert.match(main, new RegExp(`<section class="[^"]*" id="${id}"`), `sección #${id}`);
  }
  for (const t of ["Ocho horas", "Ocho empresarios", "Ocho historias"]) assert.ok(mainTexto.includes(t), t);
  assert.ok(mainTexto.includes("Los empresarios seleccionados participan sin costo."));
  assert.ok(mainTexto.includes("es obligatorio tener la empresa registrada en el Directorio Empresarial"));
  assert.ok(mainTexto.includes("Las empresas con Perfil Premium en el Directorio tienen prioridad en la selección."));
  assert.ok(mainTexto.includes("La inscripción no garantiza un cupo."));
  assert.ok(mainTexto.includes("En vivo por TikTok LIVE"));
  assert.ok(mainTexto.includes("Fecha y horario por anunciar."));
  assert.ok(mainTexto.includes("Alianzas estratégicas"));
  assert.ok(mainTexto.includes("Ediciones y grabaciones"));
});

test("paquetes comerciales: precios, cupos y beneficios aprobados, en ese orden", () => {
  const orden = [...main.matchAll(/<li class="fe-pack fe-pack--([a-z]+)">/g)].map((m) => m[1]);
  assert.deepEqual(orden, ["diamante", "gold", "silver", "aliado"]);
  for (const [id, p] of Object.entries(PAQUETES)) {
    const h = paquete(id);
    assert.match(h, new RegExp(`<h3 id="fe-pack-${id}" class="fe-pack__name">${p.nombre}</h3>`));
    assert.match(h, new RegExp(`<span class="fe-pack__amount">\\${p.precio}</span> CAD`));
    assert.match(h, new RegExp(`<p class="fe-pack__slots">${p.cupos}</p>`));
    const lista = [...h.matchAll(/<li>([^<]+)<\/li>/g)].map((m) => m[1]);
    assert.deepEqual(lista, p.beneficios, `beneficios de ${p.nombre}`);
  }
  const aliado = paquete("aliado");
  assert.match(aliado, /Aliado estratégico anual/);
  assert.match(aliado, /Cotización personalizada/);
  assert.doesNotMatch(aliado, /\$\d/, "el aliado no tiene precio público");
  assert.ok(mainTexto.includes("Pago único por edición."));
});

test("convocatoria y patrocinio: claramente cerrados, sin formularios ni pagos", () => {
  assert.ok(mainTexto.includes("Inscripción empresarial: la convocatoria todavía no está abierta"));
  assert.ok(mainTexto.includes("Patrocinios: la contratación todavía no está abierta"));
  assert.ok(mainTexto.includes("Por ahora no se aceptan solicitudes ni pagos."));
  assert.doesNotMatch(html, /<form\b(?![^>]*role="search")/i, "ningún formulario propio (solo el buscador del sitio)");
  assert.doesNotMatch(main, /<(form|input|textarea|select|button)\b/i, "sin controles de formulario en la página");
  assert.doesNotMatch(html, /stripe|checkout|\/pagos\/|\/api\/feria|\/registro\/enviar/i, "sin pagos ni envíos");
  assert.doesNotMatch(main, /\b(inscr[ií]bete|contratar ahora|comprar|pagar ahora)\b/i);
});

test("sin datos inventados: fechas, cuenta regresiva, participantes, patrocinadores ni enlace de TikTok", () => {
  assert.doesNotMatch(mainTexto, /\b20\d\d\b/, "ningún año ni fecha en la página");
  assert.doesNotMatch(mainTexto, /\b\d{1,2} de (enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)\b/i);
  assert.doesNotMatch(html, /cuenta regresiva|countdown|setInterval/i, "sin cuenta regresiva");
  assert.doesNotMatch(main, /<img\b/i, "sin logotipos de patrocinadores ni fotos de participantes");
  assert.doesNotMatch(main, /tiktok\.com/i, "el enlace oficial de TikTok LIVE se publicará cuando exista");
  assert.ok(mainTexto.includes("Los patrocinadores se anunciarán aquí una vez confirmados."));
  /* Los únicos scripts son los del sitio (cabecera, menú y pie) y los datos estructurados */
  const scripts = [...html.matchAll(/<script\b([^>]*)>/g)].map((m) => m[1].trim());
  assert.deepEqual(scripts, ['type="application/ld+json"', 'src="js/data.js"', 'src="js/nav.js"', ""]);
});

test("SEO: canónica, Open Graph, imagen social 1200×630, datos estructurados y sitemap", () => {
  const url = "https://podcastdelmigrante.com/feria-empresarial";
  assert.match(html, new RegExp(`<link rel="canonical" href="${url}">`));
  assert.match(html, new RegExp(`<meta property="og:url" content="${url}">`));
  assert.match(html, /<meta name="description" content="[^"]{120,320}">/);
  assert.doesNotMatch(html, /noindex/, "la página definitiva se puede indexar (las vistas previas de Pages llevan X-Robots-Tag: noindex)");
  const img = new URL("assets/feria-empresarial/social-feria-empresarial.jpg", ROOT);
  assert.ok(existsSync(img));
  const b = readFileSync(img);
  assert.equal(b.readUInt16BE(0), 0xffd8, "JPEG");
  let i = 2, dims = null;
  while (i < b.length) {
    const marker = b.readUInt16BE(i);
    if (marker >= 0xffc0 && marker <= 0xffc2) { dims = [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)]; break; }
    i += 2 + b.readUInt16BE(i + 2);
  }
  assert.deepEqual(dims, [1200, 630]);
  assert.ok(b.length < 200 * 1024, "imagen optimizada (< 200 KB)");
  const ld = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  assert.equal(ld["@type"], "WebPage");
  assert.equal(ld.url, url);
  assert.doesNotMatch(JSON.stringify(ld), /"Event"|startDate|"offers"/, "sin Event ni ofertas hasta confirmar fecha y contratación");
  assert.match(read("sitemap.xml"), /<loc>https:\/\/podcastdelmigrante\.com\/feria-empresarial<\/loc>/);
});

test("enlaces: anclas existentes y páginas internas que existen", () => {
  const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
  for (const [, href] of main.matchAll(/href="([^"]+)"/g)) {
    if (href.startsWith("#")) assert.ok(ids.has(href.slice(1)), `ancla ${href}`);
    else if (href.startsWith("mailto:")) assert.match(href, /^mailto:podcastdelmigrante@gmail\.com\?subject=/);
    else {
      assert.doesNotMatch(href, /^https?:|\.html/, `${href}: enlace interno sin .html`);
      const file = href.endsWith("/") ? href + "index.html" : href + ".html";
      assert.ok(existsSync(new URL(file, ROOT)), `${href} existe`);
    }
  }
});

test("cabecera, pie y menú del sitio: idénticos a las demás páginas y sin enlace nuevo", () => {
  const ref = read("planes-directorio.html");
  const chrome = (s) => [s.slice(s.indexOf("<body>"), s.indexOf("<main")), s.slice(s.indexOf("<!-- ================= FOOTER"))];
  assert.deepEqual(chrome(html), chrome(ref));
  for (const f of ["js/data.js", "js/nav.js", "index.html"]) assert.doesNotMatch(read(f), /feria-empresarial/, `${f}: el menú público no cambia en esta fase`);
});

test("accesibilidad: títulos en orden, secciones con nombre y estilos limitados a la página", () => {
  const niveles = [...main.matchAll(/<h([1-6])\b/g)].map((m) => Number(m[1]));
  for (let k = 1; k < niveles.length; k++) assert.ok(niveles[k] <= niveles[k - 1] + 1, `salto de h${niveles[k - 1]} a h${niveles[k]}`);
  for (const [, attrs] of main.matchAll(/<section\b([^>]*)>/g)) assert.match(attrs, /aria-label(ledby)?="/, "sección con nombre accesible");
  for (const [, ref] of main.matchAll(/aria-labelledby="([^"]+)"/g)) assert.match(main, new RegExp(`id="${ref}"`), ref);
  assert.match(css, /:focus-visible/);
  assert.match(css, /prefers-reduced-motion/);
  const selectores = css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/@media[^{]*\{/g, "").match(/(^|\})\s*([^{}@]+)\{/g) || [];
  for (const s of selectores) {
    for (const sel of s.replace(/^\}?\s*/, "").replace(/\{$/, "").split(",")) assert.match(sel.trim(), /^\.fe(\b|-)/, `selector fuera de la página: ${sel.trim()}`);
  }
});
