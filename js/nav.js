/*
  nav.js — Cabecera, navegación y footer compartidos
  ------------------------------------------------------------------------
  Usado por index.html y por la plantilla de artículo (articulo.html).
  Se agregó en la Fase 2 exclusivamente para no duplicar el header/menú/
  footer en dos archivos JS distintos — el comportamiento es idéntico
  al que ya existía en main.js, solo cambió de lugar.

  Requiere que NAV_PRIMARY y NAV_MORE (de data.js) estén cargados antes.
  Expone window.PDM con las utilidades compartidas con main.js/article.js.
*/

(function (global) {
  "use strict";

  const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function el(tag, className, html) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (html !== undefined) node.innerHTML = html;
    return node;
  }

  function initials(name) {
    return name
      .split(" ")
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0])
      .join("")
      .toUpperCase();
  }

  /* Ícono de trofeo (decorativo) para las opciones destacadas del menú */
  const TROFEO =
    '<svg class="nav-trofeo" width="18" height="18" aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4z"/><path d="M17 5h3v2a4 4 0 0 1-4 4M7 5H4v2a4 4 0 0 0 4 4"/></svg>';
  const etiqueta = (item) => (item.destacado ? TROFEO : "") + item.label;

  /* ---------- Idioma (ES | EN) ----------------------------------------
     Español es el idioma principal. Una página tiene versión en el otro
     idioma solo si su <head> declara <link rel="alternate" hreflang="…">
     (lo escriben los generadores y las páginas /en/). El selector lleva a
     esa página equivalente; si no existe, a la portada del otro idioma.
     Nunca hay redirección automática (no perjudica el SEO): con el
     navegador en inglés, o con la preferencia guardada, solo se SUGIERE la
     versión equivalente en una franja que se puede cerrar.
     La preferencia se guarda en localStorage («pdm_lang»), sin cookies. */
  const LANG_KEY = "pdm_lang";
  const pageLang = () => ((document.documentElement.lang || "es").toLowerCase().startsWith("en") ? "en" : "es");
  function readPref() {
    try { const v = localStorage.getItem(LANG_KEY); return v === "es" || v === "en" ? v : null; } catch { return null; }
  }
  function savePref(lang) {
    try { localStorage.setItem(LANG_KEY, lang); } catch {}
  }
  /* Ruta de la versión en `lang` declarada en el <head>, en el MISMO dominio
     (vista previa, www o local): las URL absolutas oficiales se convierten
     en rutas. */
  function alternatePath(lang) {
    const link = document.querySelector(`link[rel="alternate"][hreflang="${lang}"]`);
    if (!link) return null;
    try {
      const u = new URL(link.getAttribute("href"), location.href);
      return u.pathname + u.search + u.hash;
    } catch { return null; }
  }
  function browserPrefersEnglish() {
    const first = (navigator.languages && navigator.languages[0]) || navigator.language || "";
    return /^en\b/i.test(first);
  }
  function buildLangSwitch() {
    const actions = document.querySelector(".site-header .header-actions");
    if (!actions || actions.querySelector(".lang-switch")) return;
    const cur = pageLang();
    const target = { es: cur === "es" ? null : alternatePath("es") || "/", en: cur === "en" ? null : alternatePath("en") || "/en/" };
    const titles = {
      es: cur === "es" ? "" : alternatePath("es") ? "Leer esta página en español" : "Ir a la portada en español",
      en: cur === "en" ? "" : alternatePath("en") ? "Read this page in English" : "This page is only in Spanish: go to the English section",
    };
    const box = el("div", "lang-switch");
    box.setAttribute("role", "group");
    box.setAttribute("aria-label", cur === "en" ? "Language / Idioma" : "Idioma / Language");
    ["es", "en"].forEach((lang, i) => {
      if (i) box.appendChild(el("span", "lang-switch__sep", "|")).setAttribute("aria-hidden", "true");
      let node;
      if (lang === cur) {
        node = el("span", "lang-switch__opt is-active", lang.toUpperCase());
        node.setAttribute("aria-current", "true");
      } else {
        node = el("a", "lang-switch__opt", lang.toUpperCase());
        node.href = target[lang];
        node.hreflang = lang;
        node.title = titles[lang];
        const sinEquivalente = !alternatePath(lang);
        node.addEventListener("click", (ev) => {
          savePref(lang);
          /* Sin versión equivalente: avisar ANTES de llevarlo a otra sección */
          if (sinEquivalente) { ev.preventDefault(); avisoSinTraduccion(lang, target[lang], node); }
        });
      }
      node.lang = lang;
      node.setAttribute("aria-label", lang === "es" ? "Español" : "English");
      box.appendChild(node);
    });
    actions.insertBefore(box, actions.firstChild);
  }
  /* Diálogo bilingüe: la página actual no existe en el otro idioma. El
     visitante decide si va a la portada de ese idioma o se queda. */
  function avisoSinTraduccion(lang, href, origen) {
    const previo = document.querySelector(".lang-aviso");
    if (previo) previo.remove();
    const t = lang === "en"
      ? { titulo: "This page is not available in English yet", texto: "Esta página todavía no está disponible en inglés. You can go to the English section or stay on this page in Spanish.", ir: "Go to the English section", quedar: "Seguir en español" }
      : { titulo: "Esta página todavía no está disponible en español", texto: "This page is not available in Spanish yet. Puedes ir a la portada en español o quedarte en esta página.", ir: "Ir a la portada en español", quedar: "Stay in English" };
    const capa = el("div", "lang-aviso");
    capa.innerHTML = `<div class="lang-aviso__caja" role="dialog" aria-modal="true" aria-labelledby="langAvisoTitulo"><p class="lang-aviso__titulo" id="langAvisoTitulo"></p><p class="lang-aviso__texto"></p><div class="lang-aviso__acciones"><a class="lang-aviso__ir"></a><button type="button" class="lang-aviso__quedar"></button></div></div>`;
    capa.querySelector(".lang-aviso__titulo").textContent = t.titulo;
    capa.querySelector(".lang-aviso__texto").textContent = t.texto;
    const ir = capa.querySelector(".lang-aviso__ir");
    ir.textContent = t.ir;
    ir.href = href;
    ir.hreflang = lang;
    const quedar = capa.querySelector(".lang-aviso__quedar");
    quedar.textContent = t.quedar;
    const cerrar = () => { savePref(pageLang()); capa.remove(); document.removeEventListener("keydown", tecla); if (origen) origen.focus(); };
    const tecla = (e) => { if (e.key === "Escape") cerrar(); };
    quedar.addEventListener("click", cerrar);
    capa.addEventListener("click", (e) => { if (e.target === capa) cerrar(); });
    document.addEventListener("keydown", tecla);
    document.body.appendChild(capa);
    ir.focus();
  }

  /* Franja de sugerencia (sin redirigir): solo si existe la página
     equivalente en el otro idioma y la preferencia guardada, o el idioma
     del navegador (sin preferencia), apuntan a él. */
  function suggestLanguage() {
    const cur = pageLang();
    const other = cur === "es" ? "en" : "es";
    const path = alternatePath(other);
    if (!path || document.querySelector(".lang-suggest")) return;
    const pref = readPref();
    const wants = pref ? pref === other : other === "en" ? browserPrefersEnglish() : false;
    if (!wants) return;
    const txt = other === "en"
      ? { msg: "This page is also available in English.", go: "Read in English", close: "Continue in Spanish" }
      : { msg: "Esta página también está disponible en español.", go: "Leer en español", close: "Continue in English" };
    const bar = el("div", "lang-suggest");
    bar.setAttribute("role", "region");
    bar.setAttribute("aria-label", other === "en" ? "Language suggestion" : "Sugerencia de idioma");
    bar.lang = other;
    bar.innerHTML = `<div class="wrap lang-suggest__inner"><p class="lang-suggest__msg"></p><a class="lang-suggest__go"></a><button type="button" class="lang-suggest__close">×</button></div>`;
    bar.querySelector(".lang-suggest__msg").textContent = txt.msg;
    const go = bar.querySelector(".lang-suggest__go");
    go.textContent = txt.go;
    go.href = path;
    go.hreflang = other;
    go.addEventListener("click", () => savePref(other));
    const close = bar.querySelector(".lang-suggest__close");
    close.setAttribute("aria-label", txt.close);
    close.addEventListener("click", () => { savePref(cur); bar.remove(); updateHeaderOffset(); });
    const header = document.getElementById("siteHeader");
    if (header && header.parentNode) header.parentNode.insertBefore(bar, header.nextSibling);
  }

  function buildNav() {
    const visible = (item) => !item.pending; /* secciones sin página propia: ocultas */
    const EN = pageLang() === "en" && typeof NAV_PRIMARY_EN !== "undefined";
    const NAV_PRIMARY_L = EN ? NAV_PRIMARY_EN : NAV_PRIMARY;
    const NAV_MORE_L = EN ? NAV_MORE_EN : NAV_MORE;
    /* La página 404 puede mostrarse en cualquier ruta (p. ej. /a/b/c): allí
       los enlaces del menú se resuelven desde la raíz del sitio. */
    const link = (href) => (window.PDM_SITE_ROOT_LINKS ? new URL(href, location.origin + "/").href : href);
    const primary = document.getElementById("navPrimary");
    NAV_PRIMARY_L.filter(visible).forEach((item) => {
      const a = el("a", item.destacado ? "nav-link nav-link--destacado" : "nav-link", etiqueta(item));
      a.href = link(item.href);
      primary.appendChild(a);
    });

    const more = document.getElementById("navMoreMenu");
    NAV_MORE_L.filter(visible).forEach((item) => {
      const a = el("a", "nav-more-link", item.label);
      a.href = link(item.href);
      more.appendChild(a);
    });

    const mobileList = document.getElementById("mobileNavList");
    [...NAV_PRIMARY_L, ...NAV_MORE_L].filter(visible).forEach((item) => {
      const a = el("a", item.destacado ? "mobile-nav-link mobile-nav-link--destacado" : "mobile-nav-link", etiqueta(item));
      a.href = link(item.href);
      a.addEventListener("click", closeMobileMenu);
      mobileList.appendChild(a);
    });
  }

  function toggleMoreMenu() {
    const menu = document.getElementById("navMoreMenu");
    const btn = document.getElementById("navMoreBtn");
    const isOpen = menu.classList.toggle("is-open");
    btn.setAttribute("aria-expanded", String(isOpen));
  }

  function openMobileMenu() {
    document.getElementById("mobileNav").classList.add("is-open");
    document.getElementById("navToggle").setAttribute("aria-expanded", "true");
    document.body.classList.add("no-scroll");
  }

  function closeMobileMenu() {
    document.getElementById("mobileNav").classList.remove("is-open");
    document.getElementById("navToggle").setAttribute("aria-expanded", "false");
    document.body.classList.remove("no-scroll");
  }

  function toggleSearch() {
    const bar = document.getElementById("searchBar");
    const isOpen = bar.classList.toggle("is-open");
    document.getElementById("searchToggle").setAttribute("aria-expanded", String(isOpen));
    if (isOpen) bar.querySelector("input").focus();
    updateHeaderOffset();
  }

  function fillYear() {
    const node = document.getElementById("yearNow");
    if (node) node.textContent = new Date().getFullYear();
  }

  function bindHeaderScroll() {
    const header = document.getElementById("siteHeader");
    let lastState = false;
    window.addEventListener(
      "scroll",
      () => {
        const shouldShrink = window.scrollY > 12;
        if (shouldShrink !== lastState) {
          header.classList.toggle("is-scrolled", shouldShrink);
          lastState = shouldShrink;
        }
      },
      { passive: true }
    );
  }

  function updateHeaderOffset() {
    const header = document.getElementById("siteHeader");
    if (!header) return;
    // +1px de margen para que el borde inferior del header nunca quede pegado al título
    document.documentElement.style.setProperty("--header-offset", header.offsetHeight + 1 + "px");
  }

  function bindHeaderEvents() {
    document.getElementById("navMoreBtn").addEventListener("click", toggleMoreMenu);
    document.getElementById("navToggle").addEventListener("click", openMobileMenu);
    document.getElementById("mobileNavClose").addEventListener("click", closeMobileMenu);
    document.getElementById("searchToggle").addEventListener("click", toggleSearch);

    document.addEventListener("click", (e) => {
      const moreMenu = document.getElementById("navMoreMenu");
      const moreBtn = document.getElementById("navMoreBtn");
      if (moreMenu.classList.contains("is-open") && !moreMenu.contains(e.target) && e.target !== moreBtn) {
        moreMenu.classList.remove("is-open");
        moreBtn.setAttribute("aria-expanded", "false");
      }
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        closeMobileMenu();
        document.getElementById("navMoreMenu").classList.remove("is-open");
      }
    });
  }

  function scrollToHashOnLoad() {
    if (window.location.hash) {
      const target = document.querySelector(window.location.hash);
      if (target) target.scrollIntoView();
    }
  }

  /* Punto de entrada único: cabecera, menú, footer y offset de anchors.
     Cada página llama a esto y luego arma su propio contenido. */
  function initSiteChrome() {
    buildNav();
    buildLangSwitch();
    suggestLanguage();
    fillYear();
    bindHeaderScroll();
    bindHeaderEvents();
    updateHeaderOffset();
    window.addEventListener("resize", updateHeaderOffset);
    scrollToHashOnLoad();
  }

  /* URL definitiva de una noticia, sin pasar por redirecciones: la página
     estática /articulo-<slug> si está publicada (scripts/build-article-pages.mjs
     solo la escribe para artículos que no son borrador); si no, la plantilla
     /articulo?slug=… (borradores: «próximamente»). */
  function urlArticulo(slug) {
    const lista = typeof ARTICLES !== "undefined" ? ARTICLES : [];
    const a = lista.find((x) => x.slug === slug);
    return (a && !a.draft ? "articulo-" : "articulo?slug=") + encodeURIComponent(slug);
  }

  global.PDM = global.PDM || {};
  Object.assign(global.PDM, {
    el,
    urlArticulo,
    initials,
    prefersReducedMotion,
    updateHeaderOffset,
    initSiteChrome,
  });
})(window);
