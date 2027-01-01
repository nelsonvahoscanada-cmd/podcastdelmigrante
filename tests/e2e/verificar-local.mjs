/*
  Verificador financiero (scripts/pagos-test/verificador.mjs, sin cambios) sobre
  la base D1 LOCAL de la demostración de CD-03 (solo SELECT) y el Stripe
  SIMULADO de tests/e2e/stripe-local.mjs (solo GET). Nunca toca Stripe real.
  Uso (desde la carpeta del wrangler.toml local):
    node tests/e2e/verificar-local.mjs <worktree> <carpeta --persist-to>
*/
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
const [, , W, STATE] = process.argv;
const { verificar } = await import(pathToFileURL(`${W}/scripts/pagos-test/verificador.mjs`).href);
const WR = process.env.WRANGLER || "wrangler"; /* binario de wrangler (o su ruta) */
const lit = (v) => (v === null || v === undefined ? "NULL" : typeof v === "number" ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
const d1 = async (sql, params = []) => {
  if (!/^\s*(SELECT|WITH)\b/i.test(sql)) throw new Error("solo lectura");
  let i = 0;
  const q = sql.replace(/\?/g, () => lit(params[i++]));
  const out = execFileSync(WR, ["d1", "execute", "pdm-local", "--local", "--persist-to", STATE, "--json", "--command", q], { cwd: process.cwd(), stdio: ["ignore", "pipe", "ignore"], env: { ...process.env, WRANGLER_SEND_METRICS: "false" } }).toString();
  return JSON.parse(out)[0].results;
};
const stripe = async (method, path, params = {}) => { try { /* un reintento si se cae la conexión reutilizada */ return await stripe0(method, path, params).catch((e) => (e.status ? Promise.reject(e) : stripe0(method, path, params))); } catch (e) { if (process.env.DEPURAR) console.error("stripe", path, e.message); throw e; } };
const stripe0 = async (method, path, params = {}) => {
  if (method !== "GET") throw new Error("solo GET");
  const r = await fetch(`http://127.0.0.1:9998${path}?${new URLSearchParams(Object.entries(params).flatMap(([k, v]) => (v && typeof v === "object" ? Object.entries(v).map(([k2, v2]) => [`${k}[${k2}]`, v2]) : [[k, v]])))}`, { headers: { Authorization: "Bearer rk_test_local", "Stripe-Version": "2025-01-27.acacia" } });
  const j = await r.json();
  if (!r.ok) throw Object.assign(new Error(j.error?.message), { status: r.status, code: j.error?.code });
  return j;
};
const res = await verificar({ d1, stripe }); const h = Array.isArray(res) ? res : res.hallazgos;
const cuenta = h.reduce((a, x) => ((a[x.nivel] = (a[x.nivel] || 0) + 1), a), {});
console.log(JSON.stringify(cuenta));
for (const x of h) console.log(`${x.nivel.padEnd(7)} ${x.area}: ${x.detalle}`);
