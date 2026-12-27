/*
  article.js — Plantilla maestra de artículo (Fase 2)
  ======================================================================
  Arma articulo-<slug>.html (y articulo.html?slug=...) a partir de un
  objeto de js/articles.js.
  Ningún módulo opcional se dibuja si el dato correspondiente no existe
  — ver la regla de oro en articles.js.

  NOTA SOBRE canonicalPath (IMPORTANTE): `article.seo.canonicalPath`
  (ej. /migracion/mi-titulo/) es ÚNICAMENTE documentación de la ruta
  limpia prevista para el día en que exista dominio y enrutamiento
  real — esa ruta NO existe como página en este sitio estático. NUNCA
  debe usarse como URL pública/canonical/Open Graph/compartir: GitHub
  Pages no puede reescribirla, así que compartir esa ruta rompe la
  página (CSS/JS/imágenes se resuelven mal porque el navegador calcula
  las rutas relativas desde una carpeta que no existe).

  URL PÚBLICA DE CADA ARTÍCULO: articulo-<slug>.html, una página
  estática generada por scripts/build-article-pages.mjs con su titular,
  descripción y fotografía ya escritos en el HTML (WhatsApp, Facebook,
  LinkedIn y X no ejecutan JavaScript). Su URL pública es
  https://podcastdelmigrante.com/articulo-<slug> (sin .html) y es la que
  se usa en canonical, Open Graph y los botones de compartir/copiar.
  Los enlaces antiguos /articulo?slug=... los redirige Cloudflare a esa
  URL (functions/_middleware.js) y, si no, la barra de direcciones pasa
  a la URL pública. Ver canonicalUrl() más abajo.
========================================================================= */

(function () {
  "use strict";

  const { el } = window.PDM;
  const SITE_ORIGIN = "https://podcastdelmigrante.com";
  const CONTENT_TYPE_SCHEMA = {
    "Noticia": "NewsArticle",
    "Reportaje": "NewsArticle",
    "Entrevista": "NewsArticle",
    "Opinión": "OpinionNewsArticle",
    "Guía": "Article",
    "Historia de migrante": "Article",
    "Columna": "Article",
    "Contenido patrocinado": "Article",
  };

  function getParam(name) {
    return new URLSearchParams(window.location.search).get(name);
  }

  function findArticle(slug) {
    /* Si js/articles.js no cargó (fallo de red o de recursos), no hay
       catálogo: la página generada conserva su contenido (ver más abajo). */
    if (typeof ARTICLES === "undefined") return null;
    return ARTICLES.find((a) => a.slug === slug) || null;
  }

  /* Enlaces internos a la URL definitiva (sin .html ni redirecciones):
     /articulo-<slug> si la noticia está publicada; si es borrador, la
     plantilla /articulo?slug=…. Igual que PDM.urlArticulo (nav.js), que
     aquí no se usa porque scripts/build-article-pages.mjs ejecuta este
     archivo sin nav.js. */
  function urlArticulo(slug) {
    const a = findArticle(slug);
    return (a && !a.draft ? "articulo-" : "articulo?slug=") + encodeURIComponent(slug);
  }

  /* Enlaces internos escritos con .html dentro del texto (por ejemplo, los
     de los recuadros de patrocinio a perfil-<slug>.html): misma página, sin
     la redirección 308 de Cloudflare Pages. No cambia el texto ni los
     enlaces externos. */
  function enlacesDefinitivos(html) {
    return String(html || "").replace(/href="(perfil-[a-z0-9-]+)\.html(?=[?#"])/g, 'href="$1');
  }

  /* URL pública SIN .html: Cloudflare Pages redirige x.html → /x y
     GitHub Pages también sirve /x; así no hay redirecciones al compartir. */
  function articlePath(article) {
    return "articulo-" + article.slug;
  }

  function canonicalUrl(article) {
    // URL pública REAL y funcional: la página estática del artículo
    // (scripts/build-article-pages.mjs). article.seo.canonicalPath (si
    // existe) es solo documentación de una ruta limpia futura (ver nota
    // arriba) — NUNCA debe usarse aquí.
    return SITE_ORIGIN + "/" + articlePath(article);
  }

  /* Enlaces antiguos (articulo.html?slug=...): la barra de direcciones
     pasa a la URL pública del artículo, para que "Compartir" del
     navegador o del teléfono comparta la página con su foto. Se
     conservan los demás parámetros (UTM) y el ancla. */
  function adoptArticleUrl(article) {
    /* /articulo.html (GitHub Pages) o /articulo (Cloudflare Pages) */
    if (!/\/articulo(\.html)?\/?$/.test(window.location.pathname) || !window.history.replaceState) return;
    const params = new URLSearchParams(window.location.search);
    params.delete("slug");
    const query = params.toString();
    try {
      window.history.replaceState(null, "", articlePath(article) + (query ? "?" + query : "") + window.location.hash);
    } catch (e) {
      /* si el navegador no lo permite, el artículo se muestra igual */
    }
  }

  function heroImageUrl(article) {
    const bg = article.heroImage && article.heroImage.background;
    if (bg) {
      const match = bg.match(/url\(['"]?([^'")]+)['"]?\)/);
      if (match) {
        return SITE_ORIGIN + "/" + match[1].replace(/^\//, "");
      }
    }
    return SITE_ORIGIN + "/assets/logo.png";
  }

  function estimateReadingTime(html) {
    const text = html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
    const words = text ? text.split(" ").length : 0;
    return Math.max(1, Math.ceil(words / 200));
  }

  /* Textos de la interfaz según el idioma del artículo (`lang`). El
     contenido (título, cuerpo, fuentes) siempre es el del propio artículo. */
  const UI = {
    es: { locale: "es-CA", edicion: "Edición ", actualizado: "Actualizado el ", lectura: " min de lectura", videoHeading: "Esta historia también puedes verla en video", videoNote: "Al reproducirlo, el video se carga desde YouTube.", tiktokNote: "Al reproducirlo, el video se carga desde TikTok.", tiktokLink: "Ver video en TikTok", fuentes: "Fuentes consultadas", importante: "Información importante", correccion: "Corrección:", compartir: "Compartir", porWhatsApp: "Compartir por WhatsApp", enFacebook: "Compartir en Facebook", enX: "Compartir en X", copiar: "Copiar enlace", relacionadas: "Noticias relacionadas" },
    en: { locale: "en-CA", edicion: "", actualizado: "Updated ", lectura: " min read", videoHeading: "You can also watch this story", videoNote: "When you play it, the video loads from YouTube.", tiktokNote: "When you play it, the video loads from TikTok.", tiktokLink: "Watch on TikTok", fuentes: "Sources", importante: "Important information", correccion: "Correction:", compartir: "Share", porWhatsApp: "Share on WhatsApp", enFacebook: "Share on Facebook", enX: "Share on X", copiar: "Copy link", relacionadas: "Related stories" },
  };
  const ui = (article) => UI[article && article.lang === "en" ? "en" : "es"];

  function formatDate(iso, article) {
    if (!iso) return "";
    const d = new Date(iso);
    return new Intl.DateTimeFormat(ui(article).locale, { day: "numeric", month: "long", year: "numeric" }).format(d);
  }

  function renderLocation(loc) {
    if (!loc) return "";
    const parts = [loc.city, loc.province, loc.country].filter(Boolean);
    return parts.join(", ");
  }

  function renderAuthorHtml(author) {
    if (author.mode === "colaborador") {
      const contributor =
        author.authorId && typeof CONTRIBUTORS !== "undefined"
          ? CONTRIBUTORS.find((c) => c.id === author.authorId)
          : null;
      /* Perfil del autor en su URL definitiva: la página estática
         colaborador-<id> (CONTRIBUTORS.link) en lugar de
         colaborador.html?id=…, que pasa por una redirección. */
      const profileHref = !author.profileHref
        ? ""
        : contributor && /^colaborador-[a-z0-9-]+$/.test(contributor.link || "")
          ? contributor.link
          : author.profileHref.replace(/^colaborador\.html\?/, "colaborador?");
      const link = profileHref
        ? `<a href="${profileHref}">${author.name}</a>`
        : author.name;
      const logo =
        contributor && contributor.brandLogo
          ? `<img class="article-byline__logo" src="${contributor.brandLogo.src}" alt="${contributor.brandLogo.alt}">`
          : "";
      const profileLink = profileHref
        ? `<a class="article-byline__profile-link" href="${profileHref}">Conoce al autor →</a>`
        : "";
      return `<span class="article-byline__name">${link}</span>${
        author.specialty ? `<span class="article-byline__specialty"> — ${author.specialty}</span>` : ""
      }${logo}<br>${profileLink}`;
    }
    return `<span class="article-byline__name">${author.name}</span>`;
  }

  function getRelated(article) {
    let related = [];
    if (article.relatedSlugs && article.relatedSlugs.length) {
      related = article.relatedSlugs.map((s) => findArticle(s)).filter((a) => a && !a.draft);
    } else {
      related = ARTICLES.filter((a) => !a.draft && a.slug !== article.slug && a.category === article.category);
    }
    return related.slice(0, 3);
  }

  /* ---------- Bloques opcionales (devuelven "" si no aplican) ---------- */

  function sponsoredBadgeHtml(article) {
    if (!article.sponsored) return "";
    return `<div class="article-sponsored-badge">Contenido patrocinado</div>`;
  }

  function contentTypeHtml(article) {
    const isOpinion = article.contentType === "Opinión";
    return `
      <div class="article-eyebrow-row">
        <span class="tag">${article.category}</span>
        <span class="article-type${isOpinion ? " article-type--opinion" : ""}">${article.contentType}</span>
      </div>
      ${isOpinion ? `<p class="article-opinion-note">Opinión — este contenido refleja el punto de vista personal del autor, no una postura editorial del medio.</p>` : ""}
    `;
  }

  function columnBadgeHtml(article) {
    if (!article.columnName) return "";
    const column = typeof COLUMNS !== "undefined" ? COLUMNS.find((c) => c.title === article.columnName) : null;
    if (column) {
      return `<a class="article-column-badge" href="columna?slug=${encodeURIComponent(column.slug)}">${article.columnName}</a>`;
    }
    return `<span class="article-column-badge">${article.columnName}</span>`;
  }

  function guideModuleHtml(article) {
    if (!article.freeGuide) return "";
    const guide = article.freeGuide;
    if (guide.fileHref) {
      return `
        <section class="article-guide article-guide--ready">
          <div class="article-guide__cover">
            <img src="${guide.coverImage}" alt="Portada de la guía: ${guide.title}">
          </div>
          <div class="article-guide__info">
            <span class="article-guide__kicker">Guía práctica gratuita</span>
            <h2 class="article-guide__title">${guide.title}</h2>
            <p class="article-guide__desc">${guide.description}</p>
            <a class="btn article-guide__btn" href="${guide.fileHref}" download="${guide.fileHref.split("/").pop()}">${guide.buttonLabel || "Descargar guía gratis"}</a>
            <p class="article-guide__fallback">¿Se abrió el PDF en una pestaña en vez de descargarse? Usa el ícono de compartir o descargar de tu navegador para guardarlo en tu dispositivo.</p>
          </div>
        </section>
      `;
    }
    return `
      <section class="article-guide">
        <span class="article-guide__kicker">Guía práctica gratuita</span>
        <h2 class="article-guide__title">${guide.title}</h2>
        <p class="article-guide__desc">${guide.description}</p>
        <span class="article-guide__status">Disponible próximamente</span>
      </section>
    `;
  }

  /* Contador público de visualizaciones: noticias y guías publicadas (misma
     regla que scripts/build-article-pages.mjs). Aquí solo se deja el hueco,
     oculto; js/vistas.js lo completa si el servicio responde. */
  const TIPOS_CON_CONTADOR = ["Noticia", "Guía"];
  function tieneContador(article) {
    return TIPOS_CON_CONTADOR.includes(article.contentType) && !article.draft && article.demo !== true;
  }

  function viewsSlotHtml(article) {
    if (!tieneContador(article)) return "";
    return `<span class="article-views" data-vistas-id="${article.id}" data-publicado="${article.publishedAt || ""}" hidden></span>`;
  }

  function metaLineHtml(article) {
    const parts = [];
    const t = ui(article);
    if (article.edition) parts.push(t.edicion + article.edition);
    parts.push(formatDate(article.publishedAt, article) + viewsSlotHtml(article));
    if (article.updatedAt) parts.push(t.actualizado + formatDate(article.updatedAt, article));
    const minutes = article.readingTimeOverride || estimateReadingTime(article.bodyHtml);
    parts.push(minutes + t.lectura);
    return parts.join(" · ");
  }

  function locationHtml(article) {
    const text = renderLocation(article.location);
    if (!text) return "";
    return `<p class="article-location">${text}</p>`;
  }

  function heroImageHtml(article) {
    if (!article.heroImage) return "";
    const credit = article.heroImage.credit
      ? `<p class="article-hero-credit">${article.heroImage.credit}</p>`
      : "";
    const mediaStyle = `background-image:${article.heroImage.background};${
      article.heroImage.aspectRatio ? `aspect-ratio:${article.heroImage.aspectRatio};` : ""
    }`;
    const mediaA11y = article.heroImage.alt ? ` role="img" aria-label="${article.heroImage.alt}"` : "";
    const mediaBadge = article.demo === false ? "" : `<span class="demo-badge">Demo</span>`;
    return `
      <div class="article-hero-media" style="${mediaStyle}"${mediaA11y}>
        ${mediaBadge}
      </div>
      ${credit}
    `;
  }

  /* Video vertical de TikTok (propio). Al abrir la página no se contacta a
     TikTok: se muestra una portada local con «Reproducir» y el reproductor
     oficial (tiktok.com/player/v1) solo se crea cuando la persona lo pulsa.
     El enlace «Ver video en TikTok» queda siempre visible por si el
     reproductor no carga. Con video.position = "intro" se coloca antes del
     primer subtítulo del cuerpo; con video.position = "antes-de" y
     video.beforeHeading = "<texto de un subtítulo h2>", justo antes de ese
     subtítulo (si no se encuentra, antes del primer subtítulo). */
  function tiktokBlockHtml(article) {
    const v = article.video;
    const url = `https://www.tiktok.com/@${v.tiktokUser}/video/${v.tiktokId}`;
    const portada = v.cover ? ` style="background-image:url('${v.cover}')"` : "";
    return `
      <section class="article-video article-video--tiktok" aria-labelledby="videoTiktokTitulo">
        <h2 class="article-video__heading" id="videoTiktokTitulo">${v.heading || ui(article).videoHeading}</h2>
        <div class="article-tiktok" data-tiktok-id="${v.tiktokId}" data-tiktok-title="${v.title.replace(/"/g, "&quot;")}">
          <button type="button" class="article-tiktok__play"${portada}>
            <span class="article-video__play-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="26" height="26"><polygon points="7,4 20,12 7,20" fill="currentColor"/></svg>
            </span>
            <span class="article-video__play-label">Reproducir video</span>
            <span class="sr-only">: ${v.title}</span>
          </button>
        </div>
        <p class="article-video__note">${ui(article).tiktokNote} <a class="article-tiktok__link" href="${url}" target="_blank" rel="noopener">${ui(article).tiktokLink}</a></p>
      </section>
    `;
  }

  function bindTiktok(root) {
    root.querySelectorAll(".article-tiktok[data-tiktok-id]").forEach((box) => {
      const btn = box.querySelector(".article-tiktok__play");
      if (!btn) return;
      btn.addEventListener("click", () => {
        const iframe = document.createElement("iframe");
        iframe.src = `https://www.tiktok.com/player/v1/${box.dataset.tiktokId}?autoplay=1&rel=0&description=1&music_info=1`;
        iframe.title = box.dataset.tiktokTitle;
        iframe.allow = "autoplay; encrypted-media; fullscreen; picture-in-picture";
        iframe.allowFullscreen = true;
        iframe.referrerPolicy = "strict-origin-when-cross-origin";
        box.replaceChildren(iframe);
        box.classList.add("article-tiktok--activo");
        iframe.focus();
      });
    });
  }

  const videoEnCuerpo = (v) => !!(v && v.tiktokId && (v.position === "intro" || v.position === "antes-de"));

  function bodyWithVideoHtml(article) {
    const v = article.video;
    if (!videoEnCuerpo(v)) return article.bodyHtml;
    let i = -1;
    if (v.position === "antes-de" && v.beforeHeading) i = article.bodyHtml.indexOf("<h2>" + v.beforeHeading + "</h2>");
    if (i < 0) i = article.bodyHtml.indexOf("<h2");
    if (i < 0) return article.bodyHtml + tiktokBlockHtml(article);
    return article.bodyHtml.slice(0, i) + tiktokBlockHtml(article) + article.bodyHtml.slice(i);
  }

  /* Módulo «Lee o escucha» (video.position = "escucha"): va después de la
     cabecera y antes del primer párrafo. Opcional para cualquier artículo o
     columna; sin un identificador de YouTube válido no se dibuja nada. El
     reproductor se crea al pulsar (js/video-cover.js) y el enlace a YouTube
     queda siempre visible por si no se puede reproducir aquí. */
  const esEscucha = (v) => !!(v && v.position === "escucha");
  const youtubeValido = (v) => !!(v && /^[A-Za-z0-9_-]{11}$/.test(v.youtubeId || ""));

  function listenBlockHtml(article) {
    const v = article.video;
    if (!esEscucha(v) || !youtubeValido(v)) return "";
    const en = article.lang === "en";
    return `
      <section class="article-listen" aria-labelledby="escuchaTitulo">
        <div class="article-listen__info">
          <h2 class="article-listen__heading" id="escuchaTitulo">${v.heading || (en ? "🎧 Listen to this story" : "🎧 Escucha este artículo")}</h2>
          ${v.text ? `<p class="article-listen__text">${v.text}</p>` : ""}
          <div class="article-listen__actions">
            <a class="article-listen__btn" href="https://youtu.be/${v.youtubeId}" target="_blank" rel="noopener">${en ? "Listen on YouTube" : "Escuchar en YouTube"}<span class="sr-only"> ${en ? "(opens in a new tab)" : "(se abre en una pestaña nueva)"}</span></a>
            <a class="article-listen__btn" href="${articlePath(article)}#leer-articulo">${en ? "Read the full article" : "Leer artículo completo"}</a>
          </div>
        </div>
        ${VideoCover.html({ id: v.youtubeId, title: v.title, lang: article.lang, playLabel: en ? "Listen now" : "Escuchar ahora" })}
      </section>
      <div class="article-listen__anchor" id="leer-articulo" tabindex="-1"></div>
    `;
  }

  function videoBlockHtml(article) {
    if (!article.video || esEscucha(article.video)) return "";
    if (article.video.tiktokId) return videoEnCuerpo(article.video) ? "" : tiktokBlockHtml(article);
    if (article.video.youtubeId) {
      /* El video de YouTube solo se carga cuando la persona pulsa
         «Reproducir» (antes se cargaba al llegar a la sección). */
      return `
        <section class="article-video">
          <h2 class="article-video__heading">${article.video.heading || ui(article).videoHeading}</h2>
          ${VideoCover.html({ id: article.video.youtubeId, title: article.video.title, lang: article.lang })}
          <p class="article-video__note">${ui(article).videoNote}</p>
        </section>
      `;
    }
    return `
      <section class="article-video">
        <h2 class="article-video__heading">Esta historia también puedes verla en video</h2>
        <div class="article-video__placeholder">
          <span class="video-card__play" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="22" height="22"><polygon points="6,4 20,12 6,20" fill="currentColor"/></svg>
          </span>
          <span class="demo-badge demo-badge--sm">Demo</span>
        </div>
        <p class="article-video__title">${article.video.title}</p>
      </section>
    `;
  }

  function sourcesHtml(article) {
    if (!article.sources || !article.sources.length) return "";
    const items = article.sources
      .map(
        (s) =>
          s.href
            ? `
        <li class="article-sources__item">
          <a href="${s.href}" target="_blank" rel="noopener">
            <svg class="article-sources__icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><path d="M15 3h6v6"/><path d="M10 14 21 3"/></svg>
            <span>${s.label}</span>
          </a>
        </li>
      `
            : `
        <li class="article-sources__item article-sources__item--text">
          <span>${s.label}</span>
        </li>
      `
      )
      .join("");
    return `
      <section class="article-sources">
        <h2 class="article-sources__heading">${ui(article).fuentes}</h2>
        <ul class="article-sources__list">${items}</ul>
      </section>
    `;
  }

  function correctionHtml(article) {
    if (!article.correctionNote) return "";
    return `<div class="article-correction"><strong>${ui(article).correccion}</strong> ${article.correctionNote}</div>`;
  }

  function disclaimerHtml(article) {
    if (!article.disclaimerCategory) return "";
    const text = DISCLAIMERS[article.disclaimerCategory];
    if (!text) return "";
    return `
      <div class="article-disclaimer">
        <h2 class="article-disclaimer__heading">${ui(article).importante}</h2>
        <p class="article-disclaimer__text">${text}</p>
      </div>
    `;
  }

  function shareHtml(article) {
    const url = canonicalUrl(article);
    const encodedUrl = encodeURIComponent(url);
    const encodedTitle = encodeURIComponent(article.title);
    return `
      <div class="article-share">
        <span class="article-share__label">${ui(article).compartir}</span>
        <div class="article-share__buttons">
          <a class="article-share__btn" href="https://api.whatsapp.com/send?text=${encodedTitle}%20${encodedUrl}" target="_blank" rel="noopener" aria-label="${ui(article).porWhatsApp}">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M17.5 14.4c-.3-.1-1.7-.8-2-.9-.3-.1-.5-.1-.7.1-.2.3-.7.9-.9 1.1-.2.2-.3.2-.6.1-.3-.1-1.3-.5-2.4-1.5-.9-.8-1.5-1.8-1.7-2.1-.2-.3 0-.5.1-.6.1-.1.3-.3.4-.5.1-.1.2-.3.3-.4.1-.2 0-.4 0-.5C10 9 9.5 7.8 9.3 7.3c-.2-.5-.4-.4-.5-.4h-.5c-.2 0-.5.1-.7.3-.3.3-1 1-1 2.4s1 2.8 1.1 3c.1.2 2 3 4.8 4.3.7.3 1.2.5 1.6.6.7.2 1.3.2 1.8.1.5-.1 1.7-.7 1.9-1.4.2-.7.2-1.3.2-1.4-.1-.1-.3-.2-.5-.3z"/><path d="M12 2C6.5 2 2 6.5 2 12c0 1.9.5 3.7 1.5 5.3L2 22l4.8-1.5C8.4 21.5 10.2 22 12 22c5.5 0 10-4.5 10-10S17.5 2 12 2zm0 18c-1.6 0-3.2-.4-4.5-1.2l-.3-.2-3.1.9.9-3-.2-.3C4 14.9 3.6 13.5 3.6 12 3.6 7.4 7.4 3.6 12 3.6S20.4 7.4 20.4 12 16.6 20 12 20z"/></svg>
            WhatsApp
          </a>
          <a class="article-share__btn" href="https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}" target="_blank" rel="noopener" aria-label="${ui(article).enFacebook}">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M13.5 21v-7.5H16l.5-3.5h-3V7.8c0-1 .3-1.7 1.7-1.7H16.6V3.1C16.3 3 15.3 3 14.2 3c-2.4 0-4 1.5-4 4.2v2.8H7.7v3.5h2.5V21h3.3z"/></svg>
            Facebook
          </a>
          <a class="article-share__btn" href="https://twitter.com/intent/tweet?url=${encodedUrl}&text=${encodedTitle}" target="_blank" rel="noopener" aria-label="${ui(article).enX}">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M18.9 2H22l-7.6 8.7L23 22h-6.9l-5.4-6.6L4.4 22H1.3l8.1-9.3L1 2h7.1l4.9 6.1L18.9 2zm-1.2 18h1.9L7.4 4H5.4l12.3 16z"/></svg>
            X
          </a>
          <button type="button" class="article-share__btn article-share__btn--copy" id="copyLinkBtn" data-url="${url}">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
            <span id="copyLinkLabel">${ui(article).copiar}</span>
          </button>
        </div>
      </div>
    `;
  }

  function newsletterHtml(article) {
    if (!article.showNewsletter) return "";
    return `
      <section class="article-newsletter">
        <p class="article-newsletter__title">Recibe las historias y noticias útiles para la comunidad migrante.</p>
        <p class="article-newsletter__note" id="articleNewsletterNote">Aún no disponible — próximamente. Por ahora no recopilamos correos.</p>
        <form class="newsletter-form" id="articleNewsletterForm" aria-describedby="articleNewsletterNote">
          <input type="email" placeholder="tu@correo.com" aria-label="Correo electrónico" disabled>
          <button class="btn" type="submit" disabled>Próximamente</button>
        </form>
        <p class="newsletter-msg" id="articleNewsletterMsg"></p>
      </section>
    `;
  }

  function relatedHtml(article) {
    const related = getRelated(article);
    if (!related.length) return "";
    const cards = related
      .map(
        (a) => `
        <article class="related-card">
          <div class="related-card__media" style="background-image:${a.heroImage.background}">
            ${a.demo === false ? "" : `<span class="demo-badge demo-badge--sm">Demo</span>`}
          </div>
          <span class="tag tag--sm">${a.category}</span>
          <h3 class="related-card__title"><a href="${urlArticulo(a.slug)}">${a.title}</a></h3>
        </article>
      `
      )
      .join("");
    return `
      <section class="article-related">
        <h2 class="section-title">${ui(article).relacionadas}</h2>
        <div class="related-grid">${cards}</div>
      </section>
    `;
  }

  function langToggleHtml(article) {
    const esActive = article.lang === "es";
    const esNode = esActive
      ? `<span class="lang-pill is-active">ES</span>`
      : `<a class="lang-pill" href="${urlArticulo(article.translationSlug || article.slug)}">ES</a>`;
    let enNode;
    if (article.lang === "en") {
      enNode = `<span class="lang-pill is-active">EN</span>`;
    } else if (article.translationSlug && findArticle(article.translationSlug)) {
      enNode = `<a class="lang-pill" href="${urlArticulo(article.translationSlug)}">EN</a>`;
    } else {
      enNode = `<span class="lang-pill is-disabled" title="Traducción no disponible todavía">EN</span>`;
    }
    return `<div class="lang-toggle">${esNode}${enNode}</div>`;
  }

  /* ---------- SEO / metadatos por artículo ---------- */
  function setSEO(article) {
    const title = article.seo.fullTitle || (article.seo.title || article.title) + " — El Podcast del Migrante Magazine";
    document.title = title;
    document.getElementById("htmlRoot").setAttribute("lang", article.lang);

    const description = article.seo.description || article.excerpt;
    document.getElementById("metaDescription").setAttribute("content", description);
    document.getElementById("ogTitle").setAttribute("content", article.title);
    document.getElementById("ogDescription").setAttribute("content", description);
    document.getElementById("twitterTitle").setAttribute("content", article.title);
    document.getElementById("twitterDescription").setAttribute("content", description);
    document.getElementById("ogLocale").setAttribute("content", article.lang === "en" ? "en_CA" : "es_CA");

    const url = canonicalUrl(article);
    document.getElementById("canonicalLink").setAttribute("href", url);
    document.getElementById("ogUrl").setAttribute("content", url);

    const imageUrl = heroImageUrl(article);
    document.getElementById("ogImage").setAttribute("content", imageUrl);
    document.getElementById("twitterImage").setAttribute("content", imageUrl);

    /* Datos estructurados: la página generada puede traerlos ya en el HTML
       (<script id="articleJsonLd">, scripts/build-article-pages.mjs). */
    if (!document.getElementById("articleJsonLd")) {
      const script = document.createElement("script");
      script.type = "application/ld+json";
      script.id = "articleJsonLd";
      script.textContent = JSON.stringify(articleJsonLd(article));
      document.head.appendChild(script);
    }
  }

  /* NewsArticle / Article de cada artículo (mismo objeto en el navegador y en
     la página generada). */
  function articleJsonLd(article) {
    const description = article.seo.description || article.excerpt;
    const url = canonicalUrl(article);
    const imageUrl = heroImageUrl(article);
    const schemaType = CONTENT_TYPE_SCHEMA[article.contentType] || "Article";
    const authorNode =
      article.author.mode === "medio"
        ? { "@type": "Organization", name: article.author.name }
        : {
            "@type": "Person",
            name: article.author.name,
            ...(article.author.role ? { jobTitle: article.author.role, worksFor: { "@type": "Organization", name: "El Podcast del Migrante", url: SITE_ORIGIN + "/" } } : {}),
            ...(article.author.profilePath ? { url: SITE_ORIGIN + "/" + article.author.profilePath } : {}),
          };
    const v = article.video;
    /* VideoObject: solo con los datos verificados que exige (fecha de publicación) */
    const videoNode =
      esEscucha(v) && youtubeValido(v) && v.uploadDate
        ? {
            "@type": "VideoObject",
            name: v.title,
            description: description,
            thumbnailUrl: SITE_ORIGIN + VideoCover.thumb(v.youtubeId),
            uploadDate: v.uploadDate,
            ...(v.duration ? { duration: v.duration } : {}),
            ...(v.audioLang ? { inLanguage: v.audioLang } : {}),
            embedUrl: "https://www.youtube.com/embed/" + v.youtubeId,
            url: "https://www.youtube.com/watch?v=" + v.youtubeId,
          }
        : null;
    return {
      "@context": "https://schema.org",
      "@type": schemaType,
      headline: article.title,
      description: description,
      inLanguage: article.lang,
      datePublished: article.publishedAt,
      ...(article.updatedAt ? { dateModified: article.updatedAt } : {}),
      author: authorNode,
      publisher: {
        "@type": "Organization",
        name: "eRadio Global Corp.",
        logo: { "@type": "ImageObject", url: SITE_ORIGIN + "/assets/logo.png" },
      },
      mainEntityOfPage: { "@type": "WebPage", "@id": url },
      image: imageUrl,
      ...(article.partnerMedia
        ? {
            sourceOrganization: { "@type": "Organization", name: article.partnerMedia },
            isPartOf: { "@type": "CreativeWorkSeries", name: article.columnName },
          }
        : {}),
      ...(videoNode ? { video: videoNode } : {}),
    };
  }

  /* ---------- Ensamblado completo ---------- */
  /* ---------- Columna de autor (layout "columna-autor") ---------- */

  function findColumnFor(article) {
    return typeof COLUMNS !== "undefined" ? COLUMNS.find((c) => c.title === article.columnName) || null : null;
  }

  function authorColumnMastheadHtml(article) {
    const column = findColumnFor(article);
    const name = column
      ? `<a class="column-masthead__name" href="columna?slug=${encodeURIComponent(column.slug)}">${article.columnName}</a>`
      : `<span class="column-masthead__name">${article.columnName}</span>`;
    return `
      <div class="column-masthead">
        ${name}${article.chapter ? `<span class="column-masthead__chapter">Capítulo ${article.chapter}</span>` : ""}
        <span class="column-masthead__by">${article.lang === "en" ? "By" : "Por"} ${article.author.name}</span>${article.author.role ? `
        <span class="column-masthead__role">${article.author.role}</span>` : ""}
      </div>
    `;
  }

  /* Recuadro de patrocinio (article.sponsorBlock), separado del texto y
     con identificación visible. Sin logo oficial, el nombre va en texto. */
  function sponsorBlockHtml(article) {
    const s = article.sponsorBlock;
    if (!s || !s.href) return "";
    const esc = (t) => String(t == null ? "" : t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    const brand = s.logo && s.logo.src
      ? `<img class="article-sponsor__logo" src="${esc(s.logo.src)}" alt="${esc(s.logo.alt || s.sponsor)}" loading="lazy">`
      : `<p class="article-sponsor__brand">${esc(s.sponsor)}</p>`;
    return `
      <aside class="article-sponsor" aria-label="${esc(s.label)}">
        <p class="article-sponsor__label">${esc(s.label)}</p>
        ${brand}
        ${s.title ? `<p class="article-sponsor__title">${esc(s.title)}</p>` : ""}
        ${s.text ? `<p class="article-sponsor__text">${esc(s.text)}</p>` : ""}
        <a class="article-sponsor__cta" href="${esc(s.href)}">${esc(s.ctaLabel)}</a>
        ${s.note ? `<p class="article-sponsor__note">${esc(s.note)}</p>` : ""}
      </aside>
    `;
  }

  function originalNoteHtml(article) {
    if (!article.originalNote) return "";
    return `<p class="article-original-note">${article.originalNote}</p>`;
  }

  function authorCardHtml(article) {
    const column = findColumnFor(article);
    if (!column || !column.authorCard) return "";
    const en = article.lang === "en";
    const card = en && column.authorCard.en ? { ...column.authorCard, ...column.authorCard.en } : column.authorCard;
    return `
      <aside class="article-author-card">
        <span class="article-author-card__kicker">${en ? "About the author" : "Sobre el autor"}</span>
        <h2 class="article-author-card__name">${card.name}</h2>
        <p class="article-author-card__role">${card.role}</p>
        <p class="article-author-card__bio">${card.bio}</p>
        <a class="btn" href="columna?slug=${encodeURIComponent(column.slug)}">${card.ctaLabel}</a>
      </aside>
    `;
  }

  function renderComingSoon(article) {
    const column = findColumnFor(article);
    document.title = (article.columnName || "Columna") + " — próximamente — El Podcast del Migrante Magazine";
    document.getElementById("articleRoot").innerHTML = `
      <div class="article-not-found">
        ${article.columnName ? `<p class="column-masthead__name">${article.columnName}</p>` : ""}
        <h1>Próximamente</h1>
        <p>Estamos preparando esta entrega para publicarla completa. Muy pronto estará disponible en El Podcast del Migrante.</p>
        <a class="btn" href="${column ? "columna?slug=" + encodeURIComponent(column.slug) : "/"}">${column ? "Ver la columna" : "Volver al inicio"}</a>
      </div>
    `;
  }

  /* Contenido completo del artículo. El mismo HTML lo escribe
     scripts/build-article-pages.mjs en las páginas con «prerender: true»
     (legible sin JavaScript). */
  function articleContentHtml(article) {
    const isAuthorColumn = article.layout === "columna-autor";
    return `
      ${sponsoredBadgeHtml(article)}
      ${isAuthorColumn ? authorColumnMastheadHtml(article) : contentTypeHtml(article) + columnBadgeHtml(article)}
      <h1 class="article-title">${article.title}</h1>
      <p class="article-dek">${article.dek}</p>
      ${
        isAuthorColumn
          ? article.translationSlug && findArticle(article.translationSlug) ? langToggleHtml(article) : ""
          : `<div class="article-byline-row">
        <p class="byline article-byline">${renderAuthorHtml(article.author)}</p>
        ${langToggleHtml(article)}
      </div>`
      }
      <p class="article-meta">${metaLineHtml(article)}</p>
      ${locationHtml(article)}
      ${heroImageHtml(article)}${listenBlockHtml(article)}
      <div class="article-body">${enlacesDefinitivos(bodyWithVideoHtml(article))}</div>
      ${sponsorBlockHtml(article)}
      ${isAuthorColumn ? originalNoteHtml(article) + authorCardHtml(article) : ""}
      ${videoBlockHtml(article)}
      ${guideModuleHtml(article)}
      ${sourcesHtml(article)}
      ${correctionHtml(article)}
      ${disclaimerHtml(article)}
      ${shareHtml(article)}
      ${newsletterHtml(article)}
      ${relatedHtml(article)}
    `;
  }

  function renderArticle(article) {
    setSEO(article);
    const isAuthorColumn = article.layout === "columna-autor";

    const root = document.getElementById("articleRoot");
    root.classList.toggle("article-page--autor-columna", isAuthorColumn);
    root.innerHTML = articleContentHtml(article);
    activarArticulo(root);
  }

  /* Botones del artículo (video, TikTok, copiar enlace, boletín). Se activan
     tras dibujar el artículo o, si el catálogo no está disponible, sobre el
     contenido que ya trae el HTML generado. */
  function activarArticulo(root) {
    VideoCover.bind(root);
    bindTiktok(root);
    const copyBtn = document.getElementById("copyLinkBtn");
    if (copyBtn) {
      copyBtn.addEventListener("click", () => {
        const url = copyBtn.getAttribute("data-url");
        const label = document.getElementById("copyLinkLabel");
        const en = document.documentElement.lang === "en";
        const done = () => {
          label.textContent = en ? "Link copied!" : "¡Enlace copiado!";
          setTimeout(() => (label.textContent = en ? "Copy link" : "Copiar enlace"), 2000);
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(url).then(done).catch(() => fallbackCopy(url, done));
        } else {
          fallbackCopy(url, done);
        }
      });
    }

    const nlForm = document.getElementById("articleNewsletterForm");
    if (nlForm) {
      nlForm.addEventListener("submit", (e) => {
        e.preventDefault();
        document.getElementById("articleNewsletterMsg").textContent =
          "Gracias — el registro de boletín se activará próximamente.";
        nlForm.querySelector("input").value = "";
      });
    }
  }

  function fallbackCopy(text, done) {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
      done();
    } catch (err) {
      /* silencioso: si tampoco funciona el fallback, el enlace ya está
         visible en la barra de direcciones para copiar manualmente */
    }
  }

  /* La página ya trae su contenido en el HTML (generado). */
  const contenidoGenerado = () => document.getElementById("articleRoot").hasAttribute("data-prerendered");

  function renderNotFound() {
    /* Si la página ya trae su contenido en el HTML (generado), se conserva y
       se activan sus botones: puede que el navegador o Google tengan en caché
       una lista de artículos anterior, o que js/articles.js no haya cargado. */
    if (contenidoGenerado()) { activarArticulo(document.getElementById("articleRoot")); return; }
    document.title = "Artículo no encontrado — El Podcast del Migrante Magazine";
    document.getElementById("articleRoot").innerHTML = `
      <div class="article-not-found">
        <h1>No encontramos este artículo</h1>
        <p>Puede que el enlace esté incompleto o el contenido ya no esté disponible.</p>
        <a class="btn" href="/">Volver al inicio</a>
      </div>
    `;
  }

  document.addEventListener("DOMContentLoaded", () => {
    window.PDM.initSiteChrome();
    /* Página estática del artículo: <html data-article-slug="...">.
       Plantilla genérica: articulo.html?slug=... */
    const slug = document.documentElement.getAttribute("data-article-slug") || getParam("slug");
    const article = slug ? findArticle(slug) : null;
    if (article && article.draft && contenidoGenerado()) {
      /* Catálogo antiguo en caché que aún la tenía como borrador: la página
         publicada conserva su contenido. */
      activarArticulo(document.getElementById("articleRoot"));
    } else if (article && article.draft) {
      renderComingSoon(article);
    } else if (article) {
      adoptArticleUrl(article);
      renderArticle(article);
    } else {
      renderNotFound();
    }
  });

  /* Para scripts/build-article-pages.mjs (contenido y datos estructurados en el HTML) */
  window.PDMArticle = { articleContentHtml, articleJsonLd };
})();
