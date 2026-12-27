/* =========================================================
   video-cover.js — Video de YouTube con portada (componente reutilizable)
   ---------------------------------------------------------
   Muestra la portada del video (16:9) con un botón de reproducción
   encima. Privacidad:
   - Al abrir la página NO se contacta a YouTube: la portada es una copia
     local de la miniatura (assets/yt/<id>.jpg, solo videos propios,
     registrados en LOCAL_THUMBS) o, si no la tenemos, una imagen local
     neutra (assets/yt/sin-miniatura.svg).
   - El reproductor (youtube-nocookie.com) solo se crea cuando la persona
     pulsa «Reproducir». El botón lleva un aviso breve: al reproducir se
     conecta con YouTube. No se guarda ninguna aceptación ni cookie.

   Uso:
     VideoCover.html({ id: "<youtubeId>", title: "Título" })  → HTML
     VideoCover.bind(contenedor)                              → activa los botones
     VideoCover.thumb(id)        → ruta local de la portada (o la neutra)
     VideoCover.noteHtml()       → aviso de privacidad para otros reproductores

   Para añadir la miniatura de un video PROPIO: guardar el archivo en
   assets/yt/<id>.jpg (scripts/descargar-miniaturas.py) y registrarlo en
   LOCAL_THUMBS con su ruta, ancho y alto reales.
========================================================= */
(function () {
  function esc(t) {
    return String(t == null ? "" : t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  /* Miniaturas propias alojadas en el sitio: id → [ruta, ancho, alto].
     La ruta completa permite que scripts/build-public.mjs compruebe que
     cada archivo existe antes de publicar. */
  const LOCAL_THUMBS = {
    /* Canal oficial @ElPodcastDelMigranteOficial (confirmado por Nelson,
       18 de octubre de 2026). Archivos originales sin modificar. */
    "LxTr1Zda3dg": ["/assets/yt/LxTr1Zda3dg.jpg", 1280, 720],
    "O5on_J9cRb4": ["/assets/yt/O5on_J9cRb4.jpg", 1280, 720],
    "AnAZeaE7LV4": ["/assets/yt/AnAZeaE7LV4.jpg", 1280, 720],
    "z2Ih590xSP4": ["/assets/yt/z2Ih590xSP4.jpg", 1280, 720],
    "3tOZfCwZWN8": ["/assets/yt/3tOZfCwZWN8.jpg", 1280, 720],
    "ENyFwvkj8W0": ["/assets/yt/ENyFwvkj8W0.jpg", 1280, 720],
    /* Entrevista en el Mosaic Theatre de Brooks (29-11-2026): miniatura original del canal. */
    "HiPFGj2VUeo": ["/assets/yt/HiPFGj2VUeo.jpg", 1280, 720],
    "jw0cYzjV35U": ["/assets/yt/jw0cYzjV35U.jpg", 1280, 720],
    "M7JFiyvPDT8": ["/assets/yt/M7JFiyvPDT8.jpg", 1280, 720],
    "0rFRBV7wYqM": ["/assets/yt/0rFRBV7wYqM.jpg", 1280, 720],
    "2RcMF0Uiz2Y": ["/assets/yt/2RcMF0Uiz2Y.jpg", 1280, 720],
    "xJaXI3r83sA": ["/assets/yt/xJaXI3r83sA.jpg", 1280, 720],
    "bDhX_XW2bE0": ["/assets/yt/bDhX_XW2bE0.jpg", 1280, 720],
    "UloNyWGYEXo": ["/assets/yt/UloNyWGYEXo.jpg", 1280, 720],
    "oqfNbzC_OLA": ["/assets/yt/oqfNbzC_OLA.jpg", 1280, 720],
    "6YdTsBzG2gs": ["/assets/yt/6YdTsBzG2gs.jpg", 1280, 720],
    "UsWWtkmnszw": ["/assets/yt/UsWWtkmnszw.jpg", 1280, 720],
    "ZlUEYjQpEpE": ["/assets/yt/ZlUEYjQpEpE.jpg", 1280, 720],
    "EEqjez0MuAY": ["/assets/yt/EEqjez0MuAY.jpg", 1280, 720],
    /* Entre dos mundos, «No cambies tu destino, recalcula tu ruta» (27-12-2026): miniatura original del canal. */
    "rRPH6yUV5n8": ["/assets/yt/rRPH6yUV5n8.jpg", 1280, 720],
    /* Desafío 100 Empresas: miniaturas oficiales del canal (23-10-2026). Los
       episodios cuya miniatura muestra a Sterna como patrocinador no se
       copian: el portal usa su propia portada editorial. */
    "8UYFajH0uPE": ["/assets/yt/8UYFajH0uPE.jpg", 1280, 720],
    "9qVEidoolTw": ["/assets/yt/9qVEidoolTw.jpg", 1280, 720],
    "IKbrXrukwFY": ["/assets/yt/IKbrXrukwFY.jpg", 1280, 720],
    "It-VuNDZI1o": ["/assets/yt/It-VuNDZI1o.jpg", 1280, 720],
    "Lfx5p_SLl-4": ["/assets/yt/Lfx5p_SLl-4.jpg", 1280, 720],
    "MnpUWRQYq_E": ["/assets/yt/MnpUWRQYq_E.jpg", 1280, 720],
    "PchTJA6UO-A": ["/assets/yt/PchTJA6UO-A.jpg", 1280, 720],
    "R9thQCujWNU": ["/assets/yt/R9thQCujWNU.jpg", 1280, 720],
    "TQ02VLtx9lU": ["/assets/yt/TQ02VLtx9lU.jpg", 1280, 720],
    "U43mi0VUrQQ": ["/assets/yt/U43mi0VUrQQ.jpg", 1280, 720],
    "V-63cO73c_M": ["/assets/yt/V-63cO73c_M.jpg", 1280, 720],
    "_yazppIXYVk": ["/assets/yt/_yazppIXYVk.jpg", 1280, 720],
    "ewVZd0D9J8E": ["/assets/yt/ewVZd0D9J8E.jpg", 1280, 720],
    "gwpQ2rkEdP8": ["/assets/yt/gwpQ2rkEdP8.jpg", 1280, 720],
    "ipgUwcu3BwA": ["/assets/yt/ipgUwcu3BwA.jpg", 1280, 720],
    "kS9Ff6J8i_s": ["/assets/yt/kS9Ff6J8i_s.jpg", 1280, 720],
    "m3gEVvWqwPc": ["/assets/yt/m3gEVvWqwPc.jpg", 1280, 720],
    "nwt8pWOOb0s": ["/assets/yt/nwt8pWOOb0s.jpg", 1280, 720],
    "t7aT3SD94Xg": ["/assets/yt/t7aT3SD94Xg.jpg", 1280, 720],
    "vuMEr5384LI": ["/assets/yt/vuMEr5384LI.jpg", 1280, 720],
    "xuQYHWBNQL0": ["/assets/yt/xuQYHWBNQL0.jpg", 1280, 720],
  };
  const PLACEHOLDER = "/assets/yt/sin-miniatura.svg";
  const NOTE = "Al reproducir, te conectas con YouTube, que puede usar cookies de seguimiento.";
  const NOTE_EN = "When you play it, you connect to YouTube, which may use tracking cookies.";

  function thumb(id) {
    return LOCAL_THUMBS[id] ? LOCAL_THUMBS[id][0] : PLACEHOLDER;
  }

  function noteHtml(lang) {
    return `<span class="video-privacy-note"${lang === "en" ? ' lang="en"' : ""}>${lang === "en" ? NOTE_EN : NOTE}</span>`;
  }

  function html(opts) {
    const id = opts.id;
    const title = opts.title || "Video";
    const playLabel = opts.playLabel || (opts.lang === "en" ? "Play video" : "Reproducir video");
    const size = LOCAL_THUMBS[id] ? LOCAL_THUMBS[id].slice(1) : [1280, 720];
    return `
      <div class="article-video__frame article-video__frame--cover" data-video-id="${esc(id)}" data-video-title="${esc(title)}">
        <img class="article-video__thumb" src="${thumb(id)}" alt="" loading="lazy" decoding="async" width="${size[0]}" height="${size[1]}">
        <button type="button" class="article-video__play" data-video-play>
          <span class="article-video__play-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="30" height="30"><polygon points="8,5 19,12 8,19" fill="currentColor"/></svg>
          </span>
          <span class="article-video__play-label">${esc(playLabel)}<span class="sr-only">: ${esc(title)}</span></span>
          ${noteHtml(opts.lang)}
        </button>
      </div>`;
  }

  function play(frame) {
    const iframe = document.createElement("iframe");
    iframe.src = "https://www.youtube-nocookie.com/embed/" + encodeURIComponent(frame.getAttribute("data-video-id")) + "?autoplay=1&rel=0";
    iframe.title = frame.getAttribute("data-video-title") || "Video";
    iframe.allow = "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture";
    iframe.allowFullscreen = true;
    frame.classList.remove("article-video__frame--cover");
    frame.replaceChildren(iframe);
    iframe.focus();
  }

  function bind(root) {
    root.querySelectorAll("[data-video-play]").forEach((btn) => {
      if (btn.dataset.videoBound) return;
      btn.dataset.videoBound = "1";
      btn.addEventListener("click", () => {
        const frame = btn.closest("[data-video-id]");
        if (frame) play(frame);
      });
    });
  }

  window.VideoCover = { html, bind, thumb, noteHtml, NOTE };
})();
