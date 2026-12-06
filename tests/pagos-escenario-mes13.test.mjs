/*
  Ensayo SIN RED del escenario real del mes 13 (scripts/pagos-test/escenario-mes13.mjs).
  Extiende el Stripe simulado con lo que el escenario usa de la API real:
  precios por lookup_key, relojes de prueba (Test Clocks), clientes,
  creación de suscripciones con primer cobro inmediato, lista de cargos y
  devoluciones completas. Así la ejecución con la clave TEST temporal no
  descubre errores del propio script.
*/
import test from "node:test";
import assert from "node:assert/strict";
import { fakeStripe, installStripeFetch } from "./helpers/fake-stripe.mjs";
import { ejecutar } from "../scripts/pagos-test/escenario-mes13.mjs";

function stripeConRelojes() {
  const S = fakeStripe();
  const base = S.handle;
  const relojes = new Map();
  const clienteReloj = new Map();
  let n = 0;
  const PRICE = { id: "price_TEST2499CAD", object: "price", livemode: false, unit_amount: 2499, currency: "cad", recurring: { interval: "month", interval_count: 1 }, tax_behavior: "unspecified", lookup_key: "premium_mensual_cad" };
  const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
  const vistos = new Map();
  S.handle = async (url, init = {}) => {
    const u = new URL(url);
    const method = init.method || "GET";
    const body = new URLSearchParams(init.body || "");
    const idem = init.headers && init.headers["Idempotency-Key"];
    if (idem && vistos.has(idem)) return json(vistos.get(idem));
    const guardar = (o) => { if (idem) vistos.set(idem, o); return json(o); };
    const p = u.pathname;
    if (method === "GET" && p === "/v1/prices") return json({ object: "list", data: [PRICE] });
    if (method === "POST" && p === "/v1/test_helpers/test_clocks") {
      const c = { id: `clock_${++n}SIM`, object: "test_helpers.test_clock", livemode: false, status: "ready", frozen_time: Number(body.get("frozen_time")), name: body.get("name") };
      relojes.set(c.id, c);
      return guardar(c);
    }
    let m = /^\/v1\/test_helpers\/test_clocks\/([^/]+)(\/advance)?$/.exec(p);
    if (m) {
      const c = relojes.get(m[1]);
      if (!c) return json({ error: { message: "No such test clock" } }, 404);
      if (method === "DELETE") { relojes.delete(c.id); c.deleted = true; return json({ id: c.id, deleted: true }); }
      if (method === "POST" && m[2]) {
        c.frozen_time = Number(body.get("frozen_time"));
        for (const s of S.subscriptions.values()) {
          if (clienteReloj.get(s.customer) !== c.id) continue;
          while (s.status === "active" && s.current_period_end <= c.frozen_time) S.renovar(s.id);
        }
      }
      return json(c);
    }
    if (method === "POST" && p === "/v1/customers") {
      const cus = { id: `cus_${++n}SIM`, object: "customer", livemode: false, test_clock: body.get("test_clock") };
      clienteReloj.set(cus.id, cus.test_clock);
      return guardar(cus);
    }
    if (method === "POST" && p === "/v1/subscriptions") {
      const meta = {};
      for (const [k, v] of body) { const r = /^metadata\[(\w+)\]$/.exec(k); if (r) meta[r[1]] = v; }
      const reloj = relojes.get(clienteReloj.get(body.get("customer")));
      const t = reloj.frozen_time;
      const s = S.addSubscription({ customer: body.get("customer"), metadata: meta, created: t, current_period_start: t, current_period_end: t + 30 * 86400, trial_end: null, discounts: [] });
      s.items.data[0].current_period_start = t;
      s.items.data[0].current_period_end = t + 30 * 86400;
      S.addInvoice({ subscription: s.id, customer: s.customer, billing_reason: "subscription_create", subtotal: 2499, tax: 0, total: 2499, amount_paid: 2499, total_tax_amounts: [], created: t, status_transitions: { paid_at: t }, lines: { data: [{ period: { start: t, end: t + 30 * 86400 } }] } });
      return guardar(s);
    }
    if (method === "GET" && p === "/v1/charges") {
      const cus = u.searchParams.get("customer");
      const data = [...S.invoices.values()].filter((i) => i.customer === cus && i.charge).map((i) => ({ id: i.charge, object: "charge", amount: i.amount_paid, currency: "cad", paid: true, status: "succeeded", invoice: i.id }));
      return json({ object: "list", data });
    }
    if (method === "POST" && p === "/v1/refunds" && !body.has("amount")) {
      const inv = [...S.invoices.values()].find((i) => i.charge === body.get("charge"));
      const re = { id: `re_${++n}SIM`, object: "refund", amount: inv.amount_paid, currency: "cad", status: "succeeded", charge: inv.charge, payment_intent: inv.payment_intent, created: S.ahora() };
      S.refunds.push(re);
      return guardar(re);
    }
    return base(url, init);
  };
  return { S, relojes };
}

async function ensayo(opciones) {
  const { S, relojes } = stripeConRelojes();
  const restaurar = installStripeFetch(S);
  const log = console.log;
  const lineas = [];
  console.log = (t) => lineas.push(String(t));
  try {
    const r = await ejecutar({ apiBase: "https://stripe.test", esperaMs: 0, ...opciones });
    return { r, S, relojes, lineas };
  } finally {
    console.log = log;
    restaurar();
  }
}

test("escenario mes 13 (ensayo sin red): 12 cobros, mes 13 a $0, mes 14 normal, $299.88, relojes borrados", async () => {
  const { r, S, relojes, lineas } = await ensayo({});
  assert.equal(r.fallos, 0, lineas.filter((l) => l.startsWith("✖")).join("\n"));
  assert.equal(r.r1.total13, 29988);
  for (const paso of ["0. ", "1. ", "2. ", "3. ", "4. ", "5. ", "6. ", "8. "]) assert.ok(lineas.some((l) => l.includes(paso)), "falta el paso " + paso);
  if (process.env.VER_ESCENARIO) console.error(lineas.join("\n"));
  assert.equal(relojes.size, 0, "los relojes se borran al terminar");
  assert.equal(S.rejected.length, 0, JSON.stringify(S.rejected));
  const cupones = S.calls.filter((c) => c.method === "POST" && /\/v1\/subscriptions\/[^/]+$/.test(c.path));
  assert.ok(cupones.length >= 1 && cupones.every((c) => c.idem), "el cupón se pone con clave idempotente");
});

test("escenario mes 13 (ensayo sin red) con --devolucion: la devolución retrasa el mes gratis al 14", async () => {
  const { r, relojes, lineas } = await ensayo({ devolucion: true });
  assert.equal(r.fallos, 0, lineas.filter((l) => l.startsWith("✖")).join("\n"));
  assert.ok(r.r2 && r.r2.suscripcion);
  assert.equal(lineas.filter((l) => l.startsWith("✔ 7.")).length, 5);
  if (process.env.VER_ESCENARIO) console.error(lineas.join("\n"));
  assert.equal(relojes.size, 0);
});
