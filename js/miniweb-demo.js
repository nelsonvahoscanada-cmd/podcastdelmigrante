/*
  js/miniweb-demo.js — Demostración interactiva desde la landing (CD-01)
  Construye, en el navegador, un enlace válido a /demo-premium (o /en/demo-premium)
  con la plantilla elegida y sus datos ficticios por defecto, usando el mismo
  formato y la misma caducidad que los enlaces de los representantes
  (js/demo-premium-core.js). Los datos van en el fragmento (#): nunca se envían
  al servidor. Sin JavaScript, el selector sigue oculto y no aparece ningún botón.
*/
import { tplById, cityIdFor, encodeDemo, expiryFrom } from "./demo-premium-core.js";

export function enlaceDemo(lang, id, now = Date.now()) {
  const t = tplById(id) || tplById("custom");
  const frag = encodeDemo({ tpl: t.id, name: t.biz, cat: t.cat[0].id, city: cityIdFor(t.city) || "ca", p: t.c[0], s: t.c[1], services: [0, 1, 2], expires: expiryFrom(now) });
  return `${lang === "en" ? "/en" : ""}/demo-premium#${frag}`;
}

if (typeof document !== "undefined") {
  const box = document.querySelector("[data-demo]");
  const sel = box && box.querySelector("select");
  const link = box && box.querySelector("[data-demo-link]");
  if (box && sel && link) {
    const lang = document.documentElement.lang === "en" ? "en" : "es";
    const actualizar = () => link.setAttribute("href", enlaceDemo(lang, sel.value));
    sel.addEventListener("change", actualizar);
    /* La caducidad se calcula al hacer clic, no al cargar la página */
    link.addEventListener("click", actualizar);
    actualizar();
    box.hidden = false;
  }
}
