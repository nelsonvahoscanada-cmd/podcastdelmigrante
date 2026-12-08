/*
  Entorno de Cloudflare simulado para pruebas (sin red ni dependencias):
    - D1  → SQLite real de Node (node:sqlite) con el esquema de db/directorio
    - R2  → mapa en memoria
    - Resend y Turnstile → URLs falsas atendidas por un fetch simulado
*/
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

/* Aplica todas las migraciones de db/<base> (por defecto db/directorio) en
   orden (o solo hasta `upTo`, o todas menos las de `skip`, para simular una
   base a la que aún no se le aplicó una migración). */
/* latencia (ms o función): cada consulta espera como una llamada de red a D1
   real. Sin ella las consultas resuelven al instante y algunas carreras entre
   peticiones simultáneas no pueden aparecer en las pruebas. */
export function fakeD1({ upTo, skip = [], base = "directorio", latencia = 0 } = {}) {
  const espera = () => (latencia ? new Promise((r) => setTimeout(r, typeof latencia === "function" ? latencia() : latencia)) : null);
  const db = new DatabaseSync(":memory:");
  /* Como D1: un patrón LIKE de más de 50 bytes falla («LIKE or GLOB pattern
     too complex»). SQLite local permite 50 000, así que se impone aquí. */
  const likeD1 = (patron, valor, escape) => {
    if (patron == null || valor == null) return null;
    if (Buffer.byteLength(String(patron)) > 50) throw new Error("D1_ERROR: LIKE or GLOB pattern too complex: SQLITE_ERROR");
    let re = "";
    const p = String(patron);
    for (let i = 0; i < p.length; i++) {
      const c = p[i];
      if (escape && c === escape) { re += p[++i].replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); continue; }
      re += c === "%" ? "[\\s\\S]*" : c === "_" ? "[\\s\\S]" : c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }
    return new RegExp("^" + re + "$", "i").test(String(valor)) ? 1 : 0;
  };
  db.function("like", { deterministic: true }, (a, b) => likeD1(a, b));
  db.function("like", { deterministic: true }, (a, b, e) => likeD1(a, b, e));
  const dir = new URL(`../../db/${base}/`, import.meta.url);
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    if (upTo && f > upTo) break;
    if (skip.includes(f)) continue;
    db.exec(readFileSync(new URL(f, dir), "utf8"));
  }
  const wrap = (sql) => {
    let args = [];
    const stmt = {
      bind(...a) { args = a.map((v) => (v === undefined ? null : v)); return stmt; },
      async first() { await espera(); return db.prepare(sql).get(...args) || null; },
      async all() { await espera(); return { results: db.prepare(sql).all(...args) }; },
      async run() { await espera(); return stmt._run(); },
      _run() { const r = db.prepare(sql).run(...args); return { success: true, meta: { changes: r.changes } }; },
    };
    return stmt;
  };
  /* Como D1: batch() es una transacción (todo o nada). */
  async function batch(stmts) {
    await espera();
    db.exec("BEGIN");
    try {
      const out = stmts.map((s) => s._run());
      db.exec("COMMIT");
      return out;
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  return { prepare: wrap, batch, _db: db };
}

export function fakeR2() {
  const store = new Map();
  return {
    store,
    async put(key, value, opts = {}) { store.set(key, { bytes: new Uint8Array(value), httpMetadata: opts.httpMetadata || {}, customMetadata: opts.customMetadata || {} }); },
    async get(key) {
      const o = store.get(key);
      if (!o) return null;
      return { body: o.bytes, httpMetadata: o.httpMetadata, customMetadata: o.customMetadata, size: o.bytes.length, async arrayBuffer() { return o.bytes.buffer; } };
    },
    async delete(key) { for (const k of [].concat(key)) store.delete(k); },
    async list({ prefix = "" } = {}) { return { objects: [...store.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })), truncated: false }; },
  };
}

/* fetch simulado: registra los correos y responde a Turnstile */
export function installFetch({ turnstileOk = true, turnstileDown = false, resendFails = false, turnstileHostname = "podcastdelmigrante.com" } = {}) {
  const sent = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (u.startsWith("https://turnstile.test/")) {
      if (turnstileDown) throw new TypeError("fetch failed");
      const params = new URLSearchParams(String(init.body));
      /* Como siteverify: códigos de error de Cloudflare y el dominio donde se resolvió el desafío */
      if (/MAL/.test(params.get("secret") || "")) return new Response(JSON.stringify({ success: false, "error-codes": ["invalid-input-secret"] }), { status: 200 });
      if (params.get("response") === "token-vencido") return new Response(JSON.stringify({ success: false, "error-codes": ["timeout-or-duplicate"] }), { status: 200 });
      const success = turnstileOk && params.get("response") === "token-ok";
      return new Response(JSON.stringify(success ? { success, hostname: turnstileHostname } : { success, "error-codes": ["invalid-input-response"] }), { status: 200 });
    }
    if (u.startsWith("https://resend.test/")) {
      sent.push({ headers: init.headers, body: JSON.parse(init.body) });
      return resendFails ? new Response("rate limited", { status: 429 }) : new Response(JSON.stringify({ id: "email_" + sent.length }), { status: 200 });
    }
    throw new Error("Red no permitida en pruebas: " + u);
  };
  return { sent, restore: () => { globalThis.fetch = original; } };
}

export function fakeEnv(over = {}) {
  return Object.assign(
    {
      DIRECTORIO_DB: fakeD1(),
      SOLICITUDES: fakeR2(),
      RESEND_API_KEY: "re_test",
      RESEND_API_URL: "https://resend.test/emails",
      TURNSTILE_SECRET_KEY: "1x0000000000000000000000000000000AA", /* clave secreta de prueba de Cloudflare */
      TURNSTILE_SITE_KEY: "1x00000000000000000000AA", /* clave de prueba pública de Cloudflare */
      TURNSTILE_VERIFY_URL: "https://turnstile.test/siteverify",
      IP_HASH_SALT: "sal",
      MAIL_FROM: "El Podcast del Migrante <solicitudes@podcastdelmigrante.com>",
      MAIL_INTERNAL_TO: "podcastdelmigrante@gmail.com",
      PANEL_URL: "https://admin.podcastdelmigrante.com",
      REGISTRO_ABIERTO: "1",
    },
    over
  );
}
