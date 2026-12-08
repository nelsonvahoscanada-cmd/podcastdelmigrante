/*
  Stripe simulado para pruebas (sin red). Atiende en https://stripe.test las
  llamadas que usa functions/_lib/pagos.js y guarda el estado en memoria.
  Respeta Idempotency-Key como Stripe: la misma clave devuelve el mismo objeto.
*/
import { STRIPE_API_VERSION } from "../../functions/_lib/stripe.js";

let seq = 0;
/* Expansiones que Stripe acepta en 2025-01-27.acacia para cada recurso (las
   que no existen en esa versión, como «payments» en la factura, se rechazan
   con 400 igual que en Stripe). */
const ACACIA_EXPAND = {
  invoice: ["charge", "charge.balance_transaction", "payment_intent", "payment_intent.latest_charge", "subscription", "customer"],
  charge: ["balance_transaction", "payment_intent", "invoice", "customer", "refunds"],
  subscription: ["discounts", "customer", "latest_invoice", "default_payment_method"],
};
const id = (p) => `${p}_${String(++seq).padStart(6, "0")}TESTOBJ`;

export function fakeStripe({ livemode = false } = {}) {
  const S = { sessions: new Map(), subscriptions: new Map(), invoices: new Map(), refunds: [], coupons: new Map(), disputes: new Map(), idem: new Map(), calls: [], emails: [], rejected: [] };

  S.addSubscription = (over = {}) => {
    const now = Math.floor(Date.now() / 1000);
    const s = Object.assign({ id: id("sub"), object: "subscription", livemode, status: "active", cancel_at_period_end: false, customer: id("cus"), created: now, canceled_at: null, ended_at: null, metadata: {},
      current_period_start: now, current_period_end: now + 30 * 86400,
      items: { data: [{ current_period_start: now, current_period_end: now + 30 * 86400, price: { id: "price_TEST2499CAD", unit_amount: 2499, currency: "cad" } }] } }, over);
    S.subscriptions.set(s.id, s);
    return s;
  };
  S.addInvoice = (over = {}) => {
    const now = Math.floor(Date.now() / 1000);
    const inv = Object.assign({ id: id("in"), object: "invoice", livemode, status: "paid", number: "PDM-" + String(seq).padStart(4, "0"), billing_reason: "subscription_create", currency: "cad",
      subtotal: 2499, tax: 125, total: 2624, amount_paid: 2624, total_tax_amounts: [{ amount: 125, inclusive: false, taxable_amount: 2499, tax_rate: "txr_gst" }], customer_address: { state: "AB", country: "CA" },
      payment_intent: id("pi"), charge: id("ch"), hosted_invoice_url: "https://invoice.stripe.test/x", invoice_pdf: "https://invoice.stripe.test/x.pdf", created: now,
      status_transitions: { paid_at: now }, attempt_count: 1, next_payment_attempt: null, lines: { data: [{ period: { start: now, end: now + 30 * 86400 } }] } }, over);
    S.invoices.set(inv.id, inv);
    const sub = inv.subscription && S.subscriptions.get(inv.subscription);
    if (sub) sub.latest_invoice = inv.id;
    return inv;
  };

  /* Ciclo mensual como Stripe: genera la factura del siguiente período. Con un
     cupón del 100 % «once» la factura sale por $0, se marca pagada sin cargo
     y el descuento se retira de la suscripción. Sin cupón, cobra la tarjeta
     (o falla si `falla`). */
  S.renovar = (subId, { falla = false, tax = 0 } = {}) => {
    const s = S.subscriptions.get(subId);
    const start = s.current_period_end;
    const end = start + 30 * 86400;
    Object.assign(s, { current_period_start: start, current_period_end: end });
    s.items.data[0].current_period_start = start;
    s.items.data[0].current_period_end = end;
    const d = (s.discounts || [])[0];
    const gratis = !!(d && d.coupon && d.coupon.percent_off === 100);
    const base = { subscription: subId, customer: s.customer, billing_reason: "subscription_cycle", created: start, lines: { data: [{ period: { start, end } }] }, total_tax_amounts: [] };
    let inv;
    if (gratis) {
      inv = S.addInvoice({ ...base, subtotal: 2499, tax: 0, total: 0, amount_paid: 0, amount_due: 0, payment_intent: null, charge: null, total_discount_amounts: [{ amount: 2499, discount: d.id }], discounts: [d.id], status: "paid", status_transitions: { paid_at: start } });
      d.coupon.times_redeemed = (d.coupon.times_redeemed || 0) + 1;
      s.discounts = []; /* «once»: se usa una vez */
    } else if (falla) {
      inv = S.addInvoice({ ...base, subtotal: 2499, tax, total: 2499 + tax, amount_paid: 0, status: "open", charge: null, status_transitions: { paid_at: null }, next_payment_attempt: start + 3 * 86400 });
      s.status = "past_due";
    } else {
      inv = S.addInvoice({ ...base, subtotal: 2499, tax, total: 2499 + tax, amount_paid: 2499 + tax, status_transitions: { paid_at: start } });
    }
    return inv;
  };
  /* Cobro recuperado de una factura abierta (reintento o tarjeta nueva) */
  S.cobrar = (invId) => {
    const inv = S.invoices.get(invId);
    Object.assign(inv, { status: "paid", amount_paid: inv.total, charge: id("ch"), payment_intent: id("pi"), status_transitions: { paid_at: S.ahora() }, attempt_count: (inv.attempt_count || 1) + 1 });
    const s = S.subscriptions.get(inv.subscription);
    if (s && s.status === "past_due") s.status = "active";
    return inv;
  };
  S.disputar = (invId, status = "needs_response") => {
    const inv = S.invoices.get(invId);
    const d = { id: id("dp"), object: "dispute", charge: inv.charge, amount: inv.amount_paid, currency: "cad", status, reason: "fraudulent", created: S.ahora(), livemode };
    S.disputes.set(d.id, d);
    return d;
  };

  /* Cargo de una factura; la transacción de saldo (comisión real) solo viene
     expandida si se pide, como en Stripe. */
  const chargeOf = (inv, withBt, withRefunds) => {
    const txn = "txn_" + inv.charge;
    const bt = S.feesPending ? null : { id: txn, object: "balance_transaction", fee: Math.round(inv.amount_paid * 0.029) + 30 };
    const refunds = S.refunds.filter((r) => r.charge === inv.charge || (r.payment_intent && r.payment_intent === inv.payment_intent));
    return { id: inv.charge, object: "charge", amount: inv.amount_paid, amount_refunded: refunds.reduce((t, r) => t + r.amount, 0), ...(withRefunds ? { refunds: { object: "list", data: refunds } } : {}), payment_intent: inv.payment_intent, invoice: inv.id, balance_transaction: withBt ? bt : bt && txn };
  };
  /* Cada respuesta lleva su Request-Id, como Stripe */
  let reqSeq = 0;
  const json = (data, status = 200, extra = {}) => new Response(JSON.stringify(data), { status, headers: Object.assign({ "Content-Type": "application/json", "Request-Id": "req_" + String(++reqSeq).padStart(6, "0") + "SIMULADO" }, extra) });
  /* Reloj del simulador (segundos): por defecto el real; las pruebas pueden adelantarlo */
  S.ahora = () => Math.floor(Date.now() / 1000);
  const notFound = () => json({ error: { type: "invalid_request_error", code: "resource_missing", message: "No such object" } }, 404);

  /* Devuelve una función que libera la respuesta retenida. */
  S.retenerRespuesta = (metodo, ruta) => {
    let liberar;
    S.retener = { metodo, ruta, usada: false, hasta: new Promise((r) => (liberar = r)) };
    return () => liberar();
  };
  S.handle = async (url, init = {}) => {
    /* Latencia de red opcional (ms): con ella, varias llamadas simultáneas se
       solapan como en producción y aparecen las carreras reales. */
    if (S.latencia) await new Promise((r) => setTimeout(r, typeof S.latencia === "function" ? S.latencia() : S.latencia));
    const u = new URL(url);
    const method = init.method || "GET";
    const auth = (init.headers && (init.headers.Authorization || init.headers.authorization)) || "";
    const version = init.headers && init.headers["Stripe-Version"];
    S.calls.push({ method, path: u.pathname, idem: init.headers && init.headers["Idempotency-Key"], version });
    /* Una clave real solo se acepta si el simulador está en modo real. (Con
       livemode se admite también una de prueba: simula un entorno mal
       configurado que el verificador debe detectar.) */
    if (!(livemode ? /^Bearer (sk|rk)_(live|test)_/ : /^Bearer (sk|rk)_test_/).test(auth)) return json({ error: { type: "authentication_error", message: "bad key" } }, 401);
    const reject = (message, type = "invalid_request_error") => {
      S.rejected.push({ method, path: u.pathname, message, type });
      return json({ error: { type, message } }, 400);
    };
    if (version !== STRIPE_API_VERSION) return reject("Stripe-Version distinta de " + STRIPE_API_VERSION + ": " + version);
    const expand = [];
    for (const [k, v] of u.searchParams) if (/^expand\[\d*\]$/.test(k)) expand.push(v);
    const resource = /^\/v1\/invoices\//.test(u.pathname) ? "invoice" : /^\/v1\/charges\//.test(u.pathname) ? "charge" : /^\/v1\/subscriptions\/[^/]+$/.test(u.pathname) ? "subscription" : null;
    for (const e of expand) if (!resource || !ACACIA_EXPAND[resource].includes(e)) return reject("This property cannot be expanded (" + e + ").");
    /* Fallo provocado (p. ej. error 500 de la API) en las próximas N llamadas a una ruta */
    if (S.fallar && S.fallar.metodo === method && u.pathname.startsWith(S.fallar.ruta) && S.fallar.veces > 0) {
      S.fallar.veces--;
      return json({ error: { type: S.fallar.tipo || "api_error", code: S.fallar.code, message: S.fallar.mensaje || "fallo simulado" } }, S.fallar.status || 500);
    }
    const idem = init.headers && init.headers["Idempotency-Key"];
    const body = new URLSearchParams(init.body || "");
    /* Idempotencia ESTRICTA, como Stripe: la misma clave con otro método, ruta
       o parámetros es un error 400 (idempotency_error); con los mismos, se
       repite la respuesta guardada (cabecera Idempotent-Replayed). */
    if (idem && S.idem.has(idem)) {
      const prev = S.idem.get(idem);
      if (prev.firma !== `${method} ${u.pathname} ${init.body || ""}`) {
        return reject("Keys for idempotent requests can only be used with the same parameters they were first used with. Try using a key other than '" + idem + "' if you meant to execute a different request.", "idempotency_error");
      }
      return json(prev.out, 200, { "Idempotent-Replayed": "true" });
    }
    let out;
    if (method === "POST" && u.pathname === "/v1/checkout/sessions") {
      /* Validaciones reales de Stripe que afectan a la integración */
      const exp = Number(body.get("expires_at"));
      if (body.has("expires_at") && (!Number.isInteger(exp) || exp < S.ahora() + 1800 || exp > S.ahora() + 86400)) return reject("The `expires_at` timestamp must be between 30 minutes and 24 hours from Checkout Session creation.");
      if (body.get("customer") && body.get("customer_email")) return reject("You may only specify one of these parameters: customer, customer_email.");
      const meta = {};
      for (const [k, v] of body) { const m = /^metadata\[(\w+)\]$/.exec(k); if (m) meta[m[1]] = v; }
      out = { id: "cs_test_a1" + id("sess").replace(/[^A-Za-z0-9]/g, "").padEnd(56, "x"), /* largo real: 66 */ object: "checkout.session", livemode, status: "open", created: S.ahora(), metadata: meta, url: "https://checkout.stripe.com/c/pay/" + seq, expires_at: Number(body.get("expires_at")), mode: body.get("mode"),
        client_reference_id: body.get("client_reference_id"), customer: body.get("customer"), customer_email: body.get("customer_email"), params: Object.fromEntries(body) };
      S.sessions.set(out.id, out);
    } else if (method === "GET" && u.pathname === "/v1/balance") {
      out = { object: "balance", livemode, available: [{ amount: 0, currency: "cad" }] };
    } else if (method === "GET" && u.pathname === "/v1/checkout/sessions") {
      out = { object: "list", data: [...S.sessions.values()].reverse(), has_more: false };
    } else if (method === "GET" && u.pathname === "/v1/invoices") {
      const st = u.searchParams.get("status");
      const subQ = u.searchParams.get("subscription");
      out = { object: "list", data: [...S.invoices.values()].filter((i) => (!st || i.status === st) && (!subQ || i.subscription === subQ)).reverse(), has_more: false };
    } else if (method === "GET" && /^\/v1\/checkout\/sessions\/[^/]+$/.test(u.pathname)) {
      out = S.sessions.get(u.pathname.split("/").pop());
      if (!out) return notFound();
    } else if (method === "POST" && /^\/v1\/checkout\/sessions\/[^/]+\/expire$/.test(u.pathname)) {
      out = S.sessions.get(u.pathname.split("/")[4]);
      if (!out) return notFound();
      if (out.status !== "open") return json({ error: { type: "invalid_request_error", message: "Only open sessions can be expired" } }, 400);
      out.status = "expired";
    } else if (method === "GET" && /^\/v1\/subscriptions\/[^/]+$/.test(u.pathname)) {
      const sub = S.subscriptions.get(u.pathname.split("/").pop());
      if (!sub) return notFound();
      /* Como acacia: discounts son identificadores salvo que se expandan */
      out = sub.discounts && !expand.includes("discounts") ? { ...sub, discounts: sub.discounts.map((d) => (typeof d === "object" ? d.id : d)) } : sub;
      if (expand.includes("latest_invoice") && sub.latest_invoice) out = { ...out, latest_invoice: S.invoices.get(sub.latest_invoice) || sub.latest_invoice };
    } else if (method === "DELETE" && /^\/v1\/subscriptions\/[^/]+$/.test(u.pathname)) {
      out = S.subscriptions.get(u.pathname.split("/").pop());
      if (!out) return notFound();
      Object.assign(out, { status: "canceled", canceled_at: Math.floor(Date.now() / 1000), ended_at: Math.floor(Date.now() / 1000) });
    } else if (method === "POST" && /^\/v1\/subscriptions\/[^/]+$/.test(u.pathname)) {
      out = S.subscriptions.get(u.pathname.split("/").pop());
      if (!out) return notFound();
      if (body.has("cancel_at_period_end")) out.cancel_at_period_end = body.get("cancel_at_period_end") === "true";
      /* discounts[0][coupon]=… pone un descuento; discounts= (vacío) los quita, como en acacia */
      if (body.has("discounts")) {
        if (body.get("discounts") !== "") return reject("Invalid array");
        out.discounts = [];
      }
      if (body.has("discounts[0][coupon]")) {
        const c = S.coupons.get(body.get("discounts[0][coupon]"));
        if (!c) return reject("No such coupon: '" + body.get("discounts[0][coupon]") + "'");
        out.discounts = [{ id: id("di"), object: "discount", coupon: c }];
      }
    } else if (method === "GET" && /^\/v1\/charges\/[^/]+$/.test(u.pathname)) {
      const inv = [...S.invoices.values()].find((i) => i.charge === u.pathname.split("/").pop());
      if (!inv) return notFound();
      out = chargeOf(inv, expand.includes("balance_transaction"), expand.includes("refunds")); /* como acacia: refunds solo si se expande */
    } else if (method === "GET" && /^\/v1\/coupons\/[^/]+$/.test(u.pathname)) {
      out = S.coupons.get(decodeURIComponent(u.pathname.split("/").pop()));
      if (!out) return notFound();
    } else if (method === "POST" && u.pathname === "/v1/coupons") {
      if (S.coupons.has(body.get("id"))) return reject("Coupon already exists.");
      out = { id: body.get("id") || id("coupon"), object: "coupon", livemode, percent_off: body.has("percent_off") ? Number(body.get("percent_off")) : null, amount_off: body.has("amount_off") ? Number(body.get("amount_off")) : null, duration: body.get("duration"), name: body.get("name"), valid: true, times_redeemed: 0 };
      S.coupons.set(out.id, out);
    } else if (method === "GET" && u.pathname === "/v1/disputes") {
      out = { object: "list", data: [...S.disputes.values()].reverse(), has_more: false };
    } else if (method === "GET" && /^\/v1\/disputes\/[^/]+$/.test(u.pathname)) {
      out = S.disputes.get(u.pathname.split("/").pop());
      if (!out) return notFound();
    } else if (method === "GET" && u.pathname === "/v1/subscriptions") {
      out = { object: "list", data: [...S.subscriptions.values()], has_more: false };
    } else if (method === "GET" && /^\/v1\/invoices\/[^/]+$/.test(u.pathname)) {
      const inv = S.invoices.get(u.pathname.split("/").pop());
      if (!inv) return notFound();
      out = Object.assign({}, inv);
      if (inv.charge && (expand.includes("charge") || expand.includes("charge.balance_transaction"))) out.charge = chargeOf(inv, expand.includes("charge.balance_transaction"));
      if (inv.payment_intent && expand.includes("payment_intent")) out.payment_intent = { id: inv.payment_intent, object: "payment_intent", latest_charge: inv.charge || null };
    } else if (method === "POST" && u.pathname === "/v1/refunds") {
      out = { id: id("re"), object: "refund", amount: Number(body.get("amount")), currency: "cad", status: "succeeded", charge: body.get("charge") || null, payment_intent: body.get("payment_intent"), created: Math.floor(Date.now() / 1000) };
      S.refunds.push(out);
    } else {
      return notFound();
    }
    if (idem) S.idem.set(idem, { firma: `${method} ${u.pathname} ${init.body || ""}`, out });
    /* Retener una respuesta: la foto del objeto se toma AHORA y se entrega
       cuando la prueba lo libere (simula una lectura lenta de la API). */
    if (S.retener && S.retener.metodo === method && S.retener.ruta === u.pathname && !S.retener.usada) {
      S.retener.usada = true;
      const foto = JSON.parse(JSON.stringify(out));
      await S.retener.hasta;
      return json(foto);
    }
    return json(out);
  };
  return S;
}

/* Instala fetch: Stripe simulado + Resend simulado; cualquier otra red falla. */
export function installStripeFetch(S) {
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (u.startsWith("https://stripe.test/")) return S.handle(u, init);
    if (u.startsWith("https://resend.test/")) {
      S.emails.push({ headers: init.headers, body: JSON.parse(init.body) });
      return new Response(JSON.stringify({ id: "email" }), { status: 200 });
    }
    throw new Error("Red no permitida en pruebas: " + u);
  };
  return () => { globalThis.fetch = original; };
}

export function event(type, object, { created = Math.floor(Date.now() / 1000), livemode = false, eventId, apiVersion = STRIPE_API_VERSION } = {}) {
  return { id: eventId || "evt_" + id("e").replace(/[^A-Za-z0-9]/g, ""), object: "event", api_version: apiVersion, type, created, livemode, data: { object } };
}
