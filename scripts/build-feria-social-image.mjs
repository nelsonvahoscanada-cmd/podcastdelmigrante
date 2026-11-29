/*
  scripts/build-feria-social-image.mjs — Imagen para compartir de la Gran Feria
  Empresarial Latina (1200×630, JPEG), la que muestran WhatsApp, Facebook,
  LinkedIn y X al compartir /feria-empresarial.

  Se compone con HTML y las tipografías del sitio (sin fotos ni logotipos de
  terceros) y se captura con Playwright (Chromium ya instalado):

    node scripts/build-feria-social-image.mjs

  Cuando la dirección entregue el logotipo oficial, se sustituye el nombre en
  texto por el archivo y se vuelve a generar.
*/
import { createRequire } from "node:module";
import { readFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "assets/feria-empresarial/social-feria-empresarial.jpg");
const font = (f) => `data:font/woff2;base64,${readFileSync(join(ROOT, "assets/fonts", f)).toString("base64")}`;

const html = `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><style>
@font-face { font-family: F; src: url(${font("fraunces-latin-opsz-normal.woff2")}) format("woff2"); font-weight: 100 900; }
@font-face { font-family: P; src: url(${font("public-sans-latin-wght-normal.woff2")}) format("woff2"); font-weight: 100 900; }
html, body { margin: 0; width: 1200px; height: 630px; }
body { display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; color: #fff; font-family: P;
  background: radial-gradient(55% 60% at 82% 18%, rgba(43,217,107,.28), transparent 70%), radial-gradient(50% 65% at 10% 90%, rgba(217,180,90,.26), transparent 70%), #050505; position: relative; }
body::before, body::after { content: ""; position: absolute; left: 0; right: 0; height: 8px; background: linear-gradient(90deg, transparent, #d9b45a 20%, #2bd96b 50%, #d9b45a 80%, transparent); }
body::before { top: 0; } body::after { bottom: 0; }
.st { padding: 8px 20px; border: 1px solid rgba(217,180,90,.5); border-radius: 999px; color: #f1dc9c; font-weight: 700; font-size: 20px; letter-spacing: .18em; text-transform: uppercase; }
.top { margin-top: 34px; color: #d9b45a; font-weight: 800; font-size: 30px; letter-spacing: .42em; padding-left: .42em; text-transform: uppercase; }
.main { font-family: F; font-weight: 700; font-size: 104px; line-height: 1; letter-spacing: -.02em; margin-top: 8px; background: linear-gradient(180deg,#fff 55%,#f1dc9c); -webkit-background-clip: text; color: transparent; }
.rule { width: 260px; height: 3px; margin: 26px 0 20px; background: linear-gradient(90deg, transparent, #2bd96b, transparent); }
.slo { font-family: F; font-style: italic; font-size: 38px; color: #2bd96b; }
.org { margin-top: 30px; font-size: 22px; color: #c9c9c4; }
</style></head><body>
<div class="st">Próximamente</div>
<div class="top">Gran Feria</div>
<div class="main">Empresarial Latina</div>
<div class="rule"></div>
<div class="slo">Conectando negocios, creando oportunidades.</div>
<div class="org">Organiza El Podcast del Migrante · Una iniciativa de El Desafío 100 Empresas</div>
</body></html>`;

mkdirSync(dirname(OUT), { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
await page.setContent(html);
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: OUT, type: "jpeg", quality: 86 });
await browser.close();
console.log("Imagen generada:", OUT);
