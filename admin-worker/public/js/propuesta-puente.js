/*
  propuesta-puente.js — Traspaso Miniweb Live Demo → Generador de Propuestas
  (OT-005, Fase C1, decisión D1 opción C aprobada por Dirección el 19-12-2026).

  Comunicación DIRECTA entre dos pestañas del panel, sin datos en la URL,
  sin almacenamiento, sin red y sin registros:

    1. La demo crea un código aleatorio de 128 bits (crypto.getRandomValues)
       y abre /herramientas/propuesta#k=<código>. El código no contiene
       ningún dato: solo empareja las dos pestañas.
    2. El Generador borra el código de la barra de direcciones y avisa
       «listo» SOLO a la pestaña que lo abrió (window.opener), con destino
       restringido al mismo origen.
    3. La demo acepta el aviso solo si: el origen es exactamente el del
       panel, el mensaje viene de la pestaña que ella abrió, el código
       coincide, no ha caducado (2 minutos) y no se ha usado antes.
       Entonces envía los datos UNA sola vez, como copia en memoria
       (structured clone; las imágenes viajan como Blob, nunca como URL).
    4. El Generador acepta los datos solo si llegan del mismo origen, desde
       la pestaña que lo abrió y con su código; después corta el vínculo
       (window.opener = null). Si no llega nada en 10 s, se abre vacío en
       modo independiente.

  No se modifica ninguna política de seguridad: postMessage y window.open no
  dependen de la CSP, ambas páginas son del mismo origen (Cloudflare Access
  ya autorizó al usuario en las dos) y el resto del panel sigue sin poder
  ser embebido (frame-ancestors 'none').
*/
export const PATH = "/herramientas/propuesta";
export const MSG_READY = "pdm-propuesta:listo";
export const MSG_DATA = "pdm-propuesta:datos";
export const CODE_TTL_MS = 2 * 60 * 1000;
export const WAIT_MS = 10 * 1000;
export const IMG_MAX_SIDE = 1600;

const CODE = /^[0-9a-f]{32}$/;
export const isCode = (c) => typeof c === "string" && CODE.test(c);
export function newCode(cr = globalThis.crypto) {
  const b = new Uint8Array(16);
  cr.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}
/* Solo «#k=<32 hex>»; cualquier otro fragmento se ignora. */
export function codeFromHash(hash) {
  const m = /^#k=([0-9a-f]{32})$/.exec(typeof hash === "string" ? hash : "");
  return m ? m[1] : null;
}

/* Reglas de aceptación (puras, para poder probarlas). */
export function acceptReady(ev, pending, origin, now) {
  return !!(pending && !pending.used && ev && ev.origin === origin && ev.source === pending.win
    && ev.data && typeof ev.data === "object" && ev.data.type === MSG_READY && isCode(ev.data.k)
    && ev.data.k === pending.k && now <= pending.exp);
}
export function acceptData(ev, expect) {
  return !!(expect && ev && ev.origin === expect.origin && expect.opener && ev.source === expect.opener
    && ev.data && typeof ev.data === "object" && ev.data.type === MSG_DATA && isCode(ev.data.k) && ev.data.k === expect.k);
}

/* Re-codifica una imagen (blob: o data:) en un lienzo: limita el tamaño y
   elimina los metadatos del archivo original (EXIF, ubicación GPS…).
   Devuelve un Blob o null. */
export function imageToBlob(src, { max = IMG_MAX_SIDE, type = "image/jpeg" } = {}) {
  return new Promise((resolve) => {
    if (!src) return resolve(null);
    const im = new Image();
    im.onload = () => {
      try {
        const w = im.naturalWidth, h = im.naturalHeight;
        if (!w || !h) return resolve(null);
        const s = Math.min(1, max / Math.max(w, h));
        const c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(w * s));
        c.height = Math.max(1, Math.round(h * s));
        const x = c.getContext("2d");
        if (type === "image/jpeg") { x.fillStyle = "#ffffff"; x.fillRect(0, 0, c.width, c.height); }
        x.drawImage(im, 0, 0, c.width, c.height);
        c.toBlob((b) => resolve(b || null), type, 0.9);
      } catch (_) { resolve(null); }
    };
    im.onerror = () => resolve(null);
    im.src = src;
  });
}

/* ---------- lado de la demo ---------- */
/* buildPayload() → Promise<{data, images}> se llama solo cuando el
   Generador confirma que está listo y es la pestaña correcta. */
export function openGenerator(buildPayload, { onBlocked } = {}) {
  const k = newCode();
  const win = window.open(`${PATH}#k=${k}`, "_blank"); // sin «noopener»: el Generador necesita window.opener para pedir los datos
  if (!win) { if (onBlocked) onBlocked(); return; }
  const pending = { k, win, exp: Date.now() + CODE_TTL_MS, used: false };
  const finish = () => { pending.used = true; window.removeEventListener("message", onMsg); clearTimeout(timer); };
  const onMsg = async (ev) => {
    if (!acceptReady(ev, pending, location.origin, Date.now())) return;
    finish();
    let payload = null;
    try { payload = await buildPayload(); } catch (_) { payload = null; }
    try { win.postMessage({ type: MSG_DATA, k, data: payload ? payload.data : null, images: payload ? payload.images : null }, location.origin); } catch (_) { /* pestaña cerrada o navegada a otro origen */ }
  };
  const timer = setTimeout(finish, CODE_TTL_MS);
  window.addEventListener("message", onMsg);
}

/* ---------- lado del Generador ---------- */
/* onData(msg) recibe {data, images} sin validar (los valida el Generador);
   onNone(motivo) abre el modo independiente. */
export function receiveFromDemo({ onData, onNone }) {
  const k = codeFromHash(location.hash);
  if (location.hash) history.replaceState(null, "", location.pathname + location.search);
  const op = window.opener;
  if (!k) { onNone(null); return; }
  if (!op) { onNone("sin-demo"); return; }
  let done = false;
  const cleanup = () => { window.removeEventListener("message", onMsg); clearTimeout(timer); try { window.opener = null; } catch (_) { /* sin efecto */ } };
  const onMsg = (ev) => {
    if (done || !acceptData(ev, { origin: location.origin, opener: op, k })) return;
    done = true; cleanup(); onData(ev.data);
  };
  window.addEventListener("message", onMsg);
  const timer = setTimeout(() => { if (done) return; done = true; cleanup(); onNone("sin-respuesta"); }, WAIT_MS);
  try { op.postMessage({ type: MSG_READY, k }, location.origin); } catch (_) { done = true; cleanup(); onNone("sin-demo"); }
}
