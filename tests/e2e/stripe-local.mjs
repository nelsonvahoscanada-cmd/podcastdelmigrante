/*
  Stripe SIMULADO para la demostración local de CD-03 (nunca llama a Stripe).
  - API: atiende /v1/* con tests/helpers/fake-stripe.mjs (mismo simulador que
    las pruebas automáticas), en http://127.0.0.1:9998.
  - Página de pago simulada: GET /__checkout/<sesión> (la prueba de navegador
    la sirve en lugar de checkout.stripe.com). Botones: pagar, tarjeta
    rechazada, volver.
  - Al «pagar»: crea la suscripción y la factura en el simulador y envía al
    sitio local los eventos FIRMADOS que enviaría Stripe (webhook real del
    sitio, sin cambios), 1,5 s después de redirigir (como en la realidad, el
    webhook puede llegar después de que el cliente vea la confirmación).
  Uso: node tests/e2e/stripe-local.mjs <worktree> <base-del-sitio> <whsec-ficticio>
*/
import http from "node:http";
import { pathToFileURL } from "node:url";
const [, , W, BASE, WHSEC] = process.argv;
const { fakeStripe, event } = await import(pathToFileURL(`${W}/tests/helpers/fake-stripe.mjs`).href);
const { signPayload } = await import(pathToFileURL(`${W}/functions/_lib/stripe.js`).href);
const S = fakeStripe();
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

async function enviarEvento(ev) {
  const raw = JSON.stringify(ev);
  const r = await fetch(BASE + "/pagos/webhook", { method: "POST", headers: { "Content-Type": "application/json", "Stripe-Signature": await signPayload(raw, WHSEC) }, body: raw });
  log("webhook", ev.type, r.status);
}

function pagina(ses, aviso = "") {
  const p = ses.params || {};
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Pago simulado</title>
<style>body{margin:0;font:16px/1.45 system-ui,sans-serif;background:#f6f9fc;color:#1a1f36}.band{background:#b00020;color:#fff;padding:10px 16px;font-weight:700;text-align:center}
main{max-width:460px;margin:24px auto;background:#fff;border-radius:10px;box-shadow:0 2px 10px rgba(0,0,0,.08);padding:24px}h1{font-size:20px;margin:0 0 4px}.p{font-size:30px;font-weight:700;margin:8px 0}
.f{display:block;border:1px solid #ccd;border-radius:6px;padding:10px;margin:8px 0;color:#667}button{display:block;width:100%;padding:12px;border:0;border-radius:6px;font:600 16px system-ui;margin-top:10px;cursor:pointer}
.pay{background:#635bff;color:#fff}.dec{background:#fff;border:1px solid #b00020;color:#b00020}.back{background:none;color:#635bff}.err{background:#fdecea;color:#b00020;padding:10px;border-radius:6px}small{color:#667}</style></head>
<body><div class="band">SIMULACIÓN LOCAL DE STRIPE — no es Stripe, no hay tarjeta ni cobro real</div><main>
<p><small>${esc(p.customer_email || "")}</small></p><h1>Suscríbete a Miniweb Premium</h1><p class="p">$24.99 <small>CAD al mes</small></p>
<p><small>${esc(p["custom_text[submit][message]"] || "")}</small></p>
<span class="f">Tarjeta: 4242 4242 4242 4242 (simulada)</span><span class="f">Dirección de facturación: simulada</span>
${aviso ? `<p class="err" id="aviso">${esc(aviso)}</p>` : ""}
<form method="post" action="http://127.0.0.1:9998/__pagar"><input type="hidden" name="s" value="${esc(ses.id)}"><button class="pay" id="pagar">Suscribirse (simulado)</button></form>
<form method="post" action="http://127.0.0.1:9998/__rechazar"><input type="hidden" name="s" value="${esc(ses.id)}"><button class="dec" id="rechazar">Simular tarjeta rechazada</button></form>
<form method="post" action="http://127.0.0.1:9998/__volver"><input type="hidden" name="s" value="${esc(ses.id)}"><button class="back" id="volver">← Volver al sitio</button></form>
</main></body></html>`;
}

http.createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", async () => {
    try {
      const u = new URL(req.url, "http://127.0.0.1:9998");
      if (u.pathname.startsWith("/v1/")) {
        const r = await S.handle("https://stripe.test" + req.url, { method: req.method, headers: { Authorization: req.headers.authorization, "Stripe-Version": req.headers["stripe-version"], "Idempotency-Key": req.headers["idempotency-key"], "Content-Type": req.headers["content-type"] }, body: body || undefined });
        let txt = await r.text();
        if (req.method === "POST" && u.pathname === "/v1/checkout/sessions" && r.ok) {
          const j = JSON.parse(txt);
          const ses = S.sessions.get(j.id);
          ses.url = `https://checkout.stripe.com/c/pay/${j.id}`;
          txt = JSON.stringify(ses);
          log("sesión de Checkout creada", j.id.slice(0, 20));
        }
        res.writeHead(r.status, Object.fromEntries([...r.headers].filter(([k]) => k !== "content-length")));
        return res.end(txt);
      }
      const id = u.pathname.startsWith("/__checkout/") ? decodeURIComponent(u.pathname.slice(12)) : new URLSearchParams(body).get("s");
      const ses = id && S.sessions.get(id);
      if (!ses) { res.statusCode = 404; return res.end("sesión desconocida"); }
      if (u.pathname.startsWith("/__checkout/")) { res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }); return res.end(pagina(ses)); }
      if (u.pathname === "/__rechazar") {
        log("tarjeta rechazada (simulada): la sesión sigue abierta, sin eventos");
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        return res.end(pagina(ses, "Tu tarjeta fue rechazada (simulación). No se realizó ningún cobro. Prueba con otra tarjeta."));
      }
      if (u.pathname === "/__volver") { res.writeHead(303, { Location: ses.params.cancel_url }); return res.end(); }
      if (u.pathname === "/__pagar") {
        const m = ses.metadata.membership_id;
        const sub = S.addSubscription({ metadata: { membership_id: m } });
        const inv = S.addInvoice({ subscription: sub.id, customer: sub.customer, tax: 0, total: 2499, amount_paid: 2499, total_tax_amounts: [] });
        Object.assign(ses, { status: "complete", payment_status: "paid", subscription: sub.id, customer: sub.customer });
        res.writeHead(303, { Location: ses.params.success_url.replace("{CHECKOUT_SESSION_ID}", ses.id) });
        res.end();
        setTimeout(async () => {
          await enviarEvento(event("checkout.session.completed", { id: ses.id, object: "checkout.session", mode: "subscription", payment_status: "paid", status: "complete", client_reference_id: m, customer: sub.customer, subscription: sub.id, metadata: ses.metadata }));
          await enviarEvento(event("customer.subscription.created", { id: sub.id, object: "subscription" }));
          await enviarEvento(event("invoice.finalized", { id: inv.id, object: "invoice", subscription: sub.id }));
          await enviarEvento(event("invoice.paid", { id: inv.id, object: "invoice", subscription: sub.id }));
          /* Notificación duplicada (Stripe puede repetir): no debe cambiar nada */
          await enviarEvento(event("invoice.paid", { id: inv.id, object: "invoice", subscription: sub.id }));
        }, 1500);
        return;
      }
      res.statusCode = 404;
      res.end();
    } catch (e) {
      log("error", e.message);
      res.statusCode = 500;
      res.end(JSON.stringify({ error: { message: e.message } }));
    }
  });
}).listen(9998, "127.0.0.1", () => log("Stripe simulado listo en :9998"));
