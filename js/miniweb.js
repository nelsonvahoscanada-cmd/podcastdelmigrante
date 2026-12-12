/*
  js/miniweb.js — Barra fija de contratación en celular (/miniweb y /en/miniweb)
  - Oculta al cargar: los botones de la portada ya están a la vista.
  - Aparece cuando esos botones salen de la pantalla por arriba.
  - Se oculta en el precio, el cierre y el pie ([data-sin-barra]), que ya tienen sus botones.
  - Mientras se ve, body.con-barra reserva su altura para que no tape contenido.
  - Oculta: fuera del orden de tabulación y de los lectores de pantalla.
  En pantallas de 700 px o más la barra no existe (css/miniweb.css).
  También rellena el año del pie de página.
*/
(function () {
  "use strict";
  /* Año del pie (en el resto del sitio lo pone js/nav.js, que esta página no carga) */
  var anio = document.getElementById("yearNow");
  if (anio) anio.textContent = String(new Date().getFullYear());

  var bar = document.querySelector(".lp-sticky");
  var hero = document.querySelector(".lp-hero .lp-ctas");
  if (!bar || !hero || !("IntersectionObserver" in window)) return;
  var link = bar.querySelector("a");
  var stops = Array.prototype.slice.call(document.querySelectorAll("[data-sin-barra]"));
  var pasado = false;
  var visibles = new Set();
  function actualizar() {
    var on = pasado && visibles.size === 0;
    bar.classList.toggle("is-on", on);
    bar.setAttribute("aria-hidden", on ? "false" : "true");
    if (link) link.tabIndex = on ? 0 : -1;
    document.body.classList.toggle("con-barra", on);
  }
  new IntersectionObserver(function (entradas) {
    var x = entradas[0];
    pasado = !x.isIntersecting && x.boundingClientRect.top < 0;
    actualizar();
  }).observe(hero);
  var obs = new IntersectionObserver(function (entradas) {
    entradas.forEach(function (x) { if (x.isIntersecting) visibles.add(x.target); else visibles.delete(x.target); });
    actualizar();
  });
  stops.forEach(function (s) { obs.observe(s); });
})();
