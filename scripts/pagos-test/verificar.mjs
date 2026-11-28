#!/usr/bin/env node
/*
  Verificación automática del circuito financiero en PRUEBAS (solo lectura).
    node scripts/pagos-test/verificar.mjs [informe.json]

  Credenciales: nunca en el código ni en el chat. Se toman de variables de
  entorno o las inyecta el proxy de red de la sesión:
    CF_API_TOKEN       token de Cloudflare con «D1: Read» (solo la cuenta)
    STRIPE_SECRET_KEY  clave restringida de PRUEBA con permisos de lectura
  Protecciones:
    - la base debe llamarse podcastdelmigrante-directorio-test (id fijo);
    - solo se envían consultas SELECT/WITH a D1 y solo GET a Stripe;
    - si Stripe responde en modo real, se detiene.
*/
import { writeFileSync } from "node:fs";
import { verificar, aMarkdown, BASE_PRUEBAS } from "./verificador.mjs";
import { sqlSoloLectura } from "./verificar-sql.mjs";
import { stripeRequest } from "../../functions/_lib/stripe.js";

const CUENTA = process.env.CF_ACCOUNT_ID || "995d68c07f2eeee21e3cf78b58bf6f89";
const CF = `https://api.cloudflare.com/client/v4/accounts/${CUENTA}/d1/database/${BASE_PRUEBAS.id}`;
const cfAuth = { Authorization: `Bearer ${process.env.CF_API_TOKEN || "inyectado-por-el-proxy"}`, "Content-Type": "application/json" };


async function d1(sql, params = []) {
  if (!sqlSoloLectura(sql)) throw new Error("Consulta no permitida (solo lectura)");
  const r = await fetch(`${CF}/query`, { method: "POST", headers: cfAuth, body: JSON.stringify({ sql, params }) });
  const j = await r.json();
  if (!j.success) throw new Error("D1: " + JSON.stringify(j.errors || j).slice(0, 200));
  return j.result[0].results;
}
const env = { STRIPE_SECRET_KEY: process.env.STRIPE_SECRET_KEY || "rk_test_InyectadaPorElProxyDeRed000000" };
async function stripe(method, path, params) {
  if (method !== "GET") throw new Error("Solo lectura en Stripe");
  return stripeRequest(env, "GET", path, params);
}

const info = await (await fetch(CF, { headers: cfAuth })).json();
if (!info.success || info.result.name !== BASE_PRUEBAS.nombre || info.result.uuid !== BASE_PRUEBAS.id) {
  console.error("Base no verificada como la de PRUEBAS: detenido.", info.success ? info.result.name : JSON.stringify(info.errors).slice(0, 200));
  process.exit(2);
}
const r = await verificar({ d1, stripe });
console.log(aMarkdown(r));
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(r, null, 2));
process.exit(r.criticos ? 1 : 0);
