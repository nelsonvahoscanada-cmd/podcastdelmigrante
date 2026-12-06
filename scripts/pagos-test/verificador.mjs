/*
  Verificador del circuito financiero en el entorno de PRUEBAS (solo lectura).
  Compara la base D1 de pruebas con Stripe (modo de prueba) y devuelve
  hallazgos clasificados: OK, AVISO o CRITICO. No escribe nada en ningún lado.

  Recibe dos adaptadores (inyectables para las pruebas automáticas):
    d1(sql, params)              → filas (solo SELECT/WITH)
    stripe(method, path, params) → JSON de la API de Stripe (solo GET)
*/
export const BASE_PRUEBAS = { nombre: "podcastdelmigrante-directorio-test", id: "b5dc23a4-7c79-4e96-99a7-abf97456d92d" };
const CONTRATADA = ["trialing", "active", "past_due", "unpaid", "paused"];

export async function verificar({ d1, stripe, ahora = new Date(), diasAtras = 60 }) {
  const hallazgos = [];
  const ok = (area, detalle) => hallazgos.push({ nivel: "OK", area, detalle });
  const aviso = (area, detalle) => hallazgos.push({ nivel: "AVISO", area, detalle });
  const critico = (area, detalle) => hallazgos.push({ nivel: "CRITICO", area, detalle });
  const uno = async (sql, p = []) => (await d1(sql, p))[0] || {};
  /* Listados de Stripe: un permiso que falte se informa, no detiene la verificación */
  const lista = async (path, params, area) => {
    try {
      return (await stripe("GET", path, params)).data || [];
    } catch (e) {
      critico(area, `No se pudo listar ${path} en Stripe: ${e.status || "?"} ${e.code || ""}${e.code === "more_permissions_required" ? " (falta un permiso en la clave)" : ""}`);
      return null;
    }
  };
  const desde = Math.floor(ahora.getTime() / 1000) - diasAtras * 86400;

  /* 1. Stripe en modo de prueba (nunca real) */
  const bal = await stripe("GET", "/v1/balance", {});
  if (bal.livemode) {
    critico("aislamiento", "La clave de Stripe es de MODO REAL: verificación detenida.");
    return informe(hallazgos);
  }
  ok("aislamiento", "Stripe en modo de prueba.");

  /* 2. Estructura de la base de pruebas */
  const est = await uno(`SELECT
    (SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%') AS tablas,
    (SELECT COUNT(*) FROM sqlite_master WHERE type = 'trigger') AS triggers,
    (SELECT COUNT(*) FROM sqlite_master WHERE type = 'index' AND name = 'idx_billing_subs_one_contracted') AS nuevo,
    (SELECT COUNT(*) FROM sqlite_master WHERE type = 'index' AND name = 'idx_billing_subs_one_live') AS antiguo`);
  if (est.tablas === 19 && est.triggers === 6 && est.nuevo === 1 && est.antiguo === 0) ok("estructura", "19 tablas, 6 triggers: índice 0007, migración 0008 (mes 13) y 0009 (suspensión por impago) aplicados.");
  else if (est.tablas === 17 && est.triggers === 4 && est.nuevo === 1 && est.antiguo === 0) ok("estructura", "17 tablas, 4 triggers, índice 0007 y migración 0008 (mes 13) aplicados; la 0009 (suspensión por impago, opcional) no está aplicada.");
  else if (est.tablas === 15 && est.triggers === 3 && est.nuevo === 1 && est.antiguo === 0) aviso("estructura", "15 tablas, 3 triggers, índice 0007 aplicado; falta la migración 0008 (mes 13 gratuito).");
  else critico("estructura", `Estructura inesperada: ${JSON.stringify(est)}`);

  /* 3. Protección: fundadores, institucionales, cortesías sin cobros */
  const prot = await d1("SELECT business_id, reason FROM billing_protected ORDER BY business_id");
  const esperados = { "BIZ-001": "fundador", "BIZ-002": "fundador", "BIZ-003": "cortesia", "BIZ-004": "cortesia", "BIZ-005": "institucional" };
  if (prot.length === 5 && prot.every((p) => esperados[p.business_id] === p.reason)) ok("proteccion", "BIZ-001 a BIZ-005 con su clasificación.");
  else critico("proteccion", `Lista protegida alterada: ${JSON.stringify(prot)}`);
  const cobrosProt = await uno(`SELECT
    (SELECT COUNT(*) FROM billing_payment_links x JOIN business_memberships y ON y.id = x.membership_id WHERE y.business_id IN (SELECT business_id FROM billing_protected) OR y.plan <> 'PREMIUM_PAID')
    + (SELECT COUNT(*) FROM billing_subscriptions x JOIN business_memberships y ON y.id = x.membership_id WHERE y.business_id IN (SELECT business_id FROM billing_protected) OR y.plan <> 'PREMIUM_PAID')
    + (SELECT COUNT(*) FROM billing_customers x JOIN business_memberships y ON y.id = x.membership_id WHERE y.business_id IN (SELECT business_id FROM billing_protected) OR y.plan <> 'PREMIUM_PAID')
    + (SELECT COUNT(*) FROM billing_invoices x JOIN business_memberships y ON y.id = x.membership_id WHERE y.business_id IN (SELECT business_id FROM billing_protected) OR y.plan <> 'PREMIUM_PAID') AS n`);
  if (cobrosProt.n === 0) ok("proteccion", "Ningún enlace, cliente, suscripción ni factura de perfiles protegidos o cortesías.");
  else critico("proteccion", `${cobrosProt.n} registro(s) de cobro sobre perfiles protegidos o cortesías.`);

  /* 4. Suscripciones: D1 frente a Stripe */
  const subsD1 = await d1("SELECT stripe_subscription_id, membership_id, status, cancel_at_period_end, current_period_end, amount FROM billing_subscriptions");
  const porId = new Map(subsD1.map((s) => [s.stripe_subscription_id, s]));
  for (const s of subsD1) {
    const r = await stripe("GET", `/v1/subscriptions/${s.stripe_subscription_id}`, {}).catch((e) => ({ error: e }));
    if (r.error) { aviso("suscripciones", `${s.stripe_subscription_id}: no se pudo leer en Stripe (${r.error.status || "?"}).`); continue; }
    const difs = [];
    if (r.status !== s.status) difs.push(`estado D1 ${s.status} ≠ Stripe ${r.status}`);
    if (!!r.cancel_at_period_end !== !!s.cancel_at_period_end) difs.push("cancelación al final distinta");
    if (r.cancel_at && !r.cancel_at_period_end) difs.push(`Stripe tiene cancel_at ${new Date(r.cancel_at * 1000).toISOString().slice(0, 10)}`);
    if (difs.length) (CONTRATADA.includes(r.status) ? critico : aviso)("suscripciones", `${s.membership_id} · ${s.stripe_subscription_id}: ${difs.join("; ")}`);
  }
  if (subsD1.length) ok("suscripciones", `${subsD1.length} suscripción(es) de D1 comparadas con Stripe.`);
  const subsStripe = (await lista("/v1/subscriptions", { status: "all", limit: 100, created: { gte: desde } }, "suscripciones")) || [];
  for (const s of subsStripe) {
    const mid = s.metadata && s.metadata.membership_id;
    if (!mid || porId.has(s.id)) continue;
    const alerta = await uno("SELECT COUNT(*) AS n FROM billing_audit WHERE object_id = ? AND action LIKE 'alerta%'", [s.id]);
    if (CONTRATADA.includes(s.status) && !alerta.n) critico("suscripciones", `${mid}: suscripción ${s.id} (${s.status}) en Stripe SIN registro interno ni alerta.`);
    else if (CONTRATADA.includes(s.status)) aviso("suscripciones", `${mid}: suscripción ${s.id} (${s.status}) sin fila propia, con alerta para revisión humana.`);
  }

  /* 5. Facturas pagadas, comisiones y conciliación */
  const facD1 = await d1("SELECT stripe_invoice_id, membership_id, status, subtotal, tax, total, amount_paid, amount_refunded, stripe_fee, charge_id FROM billing_invoices WHERE status = 'paid'");
  const t = { ingresos: 0, impuestos: 0, cobrado: 0, comisiones: 0, devuelto: 0, difCobrado: 0, difComision: 0 };
  for (const f of facD1) {
    t.ingresos += (f.total || 0) - (f.tax || 0); /* después de descuentos: el mes 13 gratuito suma 0 */ t.impuestos += f.tax || 0; t.cobrado += f.amount_paid || 0; t.comisiones += f.stripe_fee || 0; t.devuelto += f.amount_refunded || 0;
    const inv = await stripe("GET", `/v1/invoices/${f.stripe_invoice_id}`, { expand: ["charge.balance_transaction"] }).catch((e) => ({ error: e }));
    if (inv.error) { aviso("facturas", `${f.stripe_invoice_id}: no se pudo leer en Stripe (${inv.error.status || "?"}).`); continue; }
    if (inv.status !== "paid" || inv.amount_paid !== f.amount_paid || (inv.tax ?? 0) !== (f.tax ?? 0)) {
      t.difCobrado += Math.abs((inv.amount_paid || 0) - (f.amount_paid || 0));
      critico("facturas", `${f.membership_id} · ${f.stripe_invoice_id}: D1 ${f.status} ${f.amount_paid} (imp. ${f.tax}) ≠ Stripe ${inv.status} ${inv.amount_paid} (imp. ${inv.tax})`);
    }
    const bt = inv.charge && typeof inv.charge === "object" && inv.charge.balance_transaction;
    const fee = bt && typeof bt === "object" ? bt.fee : null;
    if (f.stripe_fee == null && !(f.amount_paid > 0)) { /* factura de $0: sin cobro ni comisión */ }
    else if (f.stripe_fee == null) aviso("comisiones", `${f.stripe_invoice_id}: comisión pendiente en D1 (la conciliación la completa).`);
    else if (fee != null && fee !== f.stripe_fee) { t.difComision += Math.abs(fee - f.stripe_fee); critico("comisiones", `${f.stripe_invoice_id}: comisión D1 ${f.stripe_fee} ≠ Stripe ${fee}`); }
  }
  const pagadasStripe = (await lista("/v1/invoices", { status: "paid", limit: 100, created: { gte: desde } }, "facturas")) || [];
  const enD1 = new Set(facD1.map((f) => f.stripe_invoice_id));
  for (const inv of pagadasStripe) {
    const sub = typeof inv.subscription === "object" && inv.subscription ? inv.subscription.id : inv.subscription;
    if (!sub || enD1.has(inv.id)) continue;
    const conocida = porId.has(sub) || subsStripe.some((s) => s.id === sub && s.metadata && s.metadata.membership_id);
    if (conocida) critico("facturas", `Factura pagada ${inv.id} (${inv.amount_paid}) de la suscripción ${sub} SIN registro interno.`);
  }
  hallazgos.push({ nivel: t.difCobrado || t.difComision ? "CRITICO" : "OK", area: "conciliacion",
    detalle: `${facD1.length} factura(s) pagada(s) · ingresos ${cad(t.ingresos)} · impuestos ${cad(t.impuestos)} · cobrado ${cad(t.cobrado)} · comisiones ${cad(t.comisiones)} · devuelto ${cad(t.devuelto)} · neto antes de devoluciones ${cad(t.ingresos - t.comisiones)} · neto después de devoluciones ${cad(t.ingresos - t.comisiones - t.devuelto)} · diferencia con Stripe ${cad(t.difCobrado + t.difComision)}` });

  /* 5b. Detalle de devoluciones: el importe devuelto de cada factura debe tener sus filas */
  const sinDetalle = await d1("SELECT i.stripe_invoice_id, i.amount_refunded, (SELECT COALESCE(SUM(r.amount), 0) FROM billing_refunds r WHERE r.stripe_invoice_id = i.stripe_invoice_id AND COALESCE(r.status, '') NOT IN ('failed', 'canceled')) AS detallado FROM billing_invoices i WHERE COALESCE(i.amount_refunded, 0) > 0");
  for (const f of sinDetalle) if (f.detallado < f.amount_refunded) aviso("devoluciones", `Factura ${f.stripe_invoice_id}: devuelto ${f.amount_refunded} sin detalle completo (${f.detallado}); la conciliación lo completa.`);

  /* 5c. Facturas abiertas en D1 que Stripe ya cerró (la conciliación las actualiza) */
  for (const f of await d1("SELECT stripe_invoice_id, status FROM billing_invoices WHERE status IN ('draft', 'open')")) {
    const inv = await stripe("GET", `/v1/invoices/${f.stripe_invoice_id}`, {}).catch(() => null);
    if (inv && inv.status !== f.status) aviso("facturas", `Factura ${f.stripe_invoice_id}: ${f.status} en D1, ${inv.status} en Stripe; la conciliación la actualiza.`);
  }

  /* 5d. Mes 13 gratuito: coherencia del beneficio (si la migración 0008 existe) */
  const hayFidelidad = (await uno("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = 'billing_loyalty'")).n === 1;
  if (hayFidelidad) {
    const fid = await d1("SELECT l.stripe_subscription_id, l.membership_id, l.status, l.free_invoice_id, i.total AS total_gratuita, m.plan, m.business_id FROM billing_loyalty l LEFT JOIN billing_invoices i ON i.stripe_invoice_id = l.free_invoice_id LEFT JOIN business_memberships m ON m.id = l.membership_id");
    let malos = 0;
    for (const l of fid) {
      if (l.plan !== "PREMIUM_PAID" || prot.some((p) => p.business_id === l.business_id)) { malos++; critico("fidelidad", `${l.membership_id}: beneficio en un perfil protegido o que no es de pago.`); }
      if (l.status === "consumido" && l.total_gratuita !== 0) { malos++; critico("fidelidad", `${l.membership_id}: mes gratuito sin factura de $0 registrada (${l.free_invoice_id || "ninguna"}).`); }
      if (l.status === "aplicado") {
        const s = await stripe("GET", `/v1/subscriptions/${l.stripe_subscription_id}`, { expand: ["discounts"] }).catch(() => null);
        const tiene = s && (s.discounts || []).some((d) => d && typeof d === "object" && d.coupon && d.coupon.percent_off === 100 && d.coupon.duration === "once");
        if (s && !tiene && s.status === "active") aviso("fidelidad", `${l.membership_id}: beneficio aplicado en D1 sin descuento visible en Stripe; la conciliación lo revisa.`);
      }
    }
    const ceroSinBeneficio = await d1("SELECT i.stripe_invoice_id FROM billing_invoices i WHERE i.status = 'paid' AND COALESCE(i.total, 0) = 0 AND NOT EXISTS (SELECT 1 FROM billing_loyalty l WHERE l.free_invoice_id = i.stripe_invoice_id)");
    for (const f of ceroSinBeneficio) { malos++; critico("fidelidad", `Factura de $0 ${f.stripe_invoice_id} sin beneficio de fidelidad que la justifique.`); }
    /* Un beneficio que no llega a Stripe a tiempo puede cobrar el mes gratuito */
    const hace2h = new Date(ahora.getTime() - 2 * 3600 * 1000).toISOString();
    const atascadosF = await d1("SELECT stripe_subscription_id, membership_id FROM billing_loyalty WHERE status = 'pendiente' AND updated_at < ?", [hace2h]);
    for (const l of atascadosF) { malos++; critico("fidelidad", `${l.membership_id}: beneficio pendiente desde hace más de 2 h sin ponerse en Stripe (¿cron horario detenido?).`); }
    const cobrosMes13 = await d1("SELECT object_id, detail FROM billing_audit WHERE action = 'alerta_critica_cobro_mes_gratuito'");
    for (const c of cobrosMes13) { malos++; critico("fidelidad", `Mes gratuito cobrado: ${c.detail}`); }
    const lat = await d1("SELECT value FROM billing_settings WHERE key = 'fidelidad_revision_at'");
    if (fid.some((l) => ["pendiente", "aplicado"].includes(l.status))) {
      if (!lat.length) aviso("fidelidad", "La revisión horaria del mes 13 nunca se ha ejecutado (cron «47 * * * *» del panel).");
      else if (ahora.getTime() - Date.parse(lat[0].value) > 3 * 3600 * 1000) { malos++; critico("fidelidad", `La revisión horaria del mes 13 no se ejecuta desde ${lat[0].value}.`); }
    }
    if (!malos) ok("fidelidad", `${fid.length} beneficio(s) del mes 13 coherentes; ninguna factura de $0 sin justificar.`);
  }

  /* 6. Sesiones de Checkout: pagadas sin registro, huérfanas abiertas */
  const enlaces = await d1("SELECT id, membership_id, status, checkout_session_id FROM billing_payment_links");
  const enlacePorId = new Map(enlaces.map((l) => [l.id, l]));
  const sesiones = ((await lista("/v1/checkout/sessions", { limit: 100, created: { gte: desde } }, "checkout")) || []).filter((x) => x.metadata && enlacePorId.has(x.metadata.payment_link_id));
  for (const ses of sesiones) {
    const l = enlacePorId.get(ses.metadata.payment_link_id);
    if (ses.status === "complete") {
      const pagado = await uno("SELECT COUNT(*) AS n FROM billing_invoices WHERE membership_id = ? AND status = 'paid'", [l.membership_id]);
      if (!pagado.n) critico("checkout", `${l.id}: sesión ${ses.id} COMPLETADA en Stripe sin factura pagada en D1.`);
    } else if (ses.status === "open" && ses.id !== l.checkout_session_id) {
      aviso("checkout", `${l.id}: sesión ${ses.id} abierta en Stripe que el enlace no tiene guardada (nunca se entregó; vence ${new Date(ses.expires_at * 1000).toISOString().slice(11, 16)} UTC).`);
    }
  }
  ok("checkout", `${sesiones.length} sesión(es) de Checkout de nuestros enlaces revisadas.`);

  /* 7. Eventos y errores técnicos */
  const limite = new Date(ahora.getTime() - 5 * 60000).toISOString();
  const atascados = await d1("SELECT stripe_event_id, type, result FROM billing_events WHERE result IN ('error', 'procesando') AND COALESCE(processed_at, received_at) < ?", [limite]);
  if (atascados.length) critico("webhooks", `${atascados.length} evento(s) sin aplicar: ${atascados.map((e) => `${e.type}=${e.result}`).join(", ")}`);
  else ok("webhooks", "Ningún evento atascado en error o en proceso.");
  const errores = await d1("SELECT action, COUNT(*) AS n, MAX(at) AS ultimo FROM billing_audit WHERE action IN ('error_webhook', 'error_checkout', 'error_devolucion', 'error_cancelacion') GROUP BY action");
  for (const e of errores) aviso("errores", `${e.action}: ${e.n} registro(s), último ${e.ultimo}.`);
  const alertas = await d1("SELECT action, COUNT(*) AS n FROM billing_audit WHERE action LIKE 'alerta%' GROUP BY action");
  for (const a of alertas) (a.action.startsWith("alerta_critica") ? critico : aviso)("alertas", `${a.action}: ${a.n}`);

  /* 8. Separación editorial: el pago nunca publica */
  const pub = await uno(`SELECT COUNT(*) AS n FROM business_memberships m JOIN business_applications a ON a.id = m.application_id
    WHERE m.plan = 'PREMIUM_PAID' AND EXISTS (SELECT 1 FROM billing_invoices i WHERE i.membership_id = m.id AND i.status = 'paid')
      AND (a.status = 'publicada' OR a.owner_approved = 1 OR m.status = 'activa') AND m.id LIKE 'MEM-%-DEMTS%'`);
  if (pub.n) critico("editorial", `${pub.n} empresa(s) ficticia(s) pagada(s) figuran publicadas o activadas.`);
  else ok("editorial", "Ninguna empresa ficticia pagada quedó publicada ni activada por el pago.");

  return informe(hallazgos);
}

const cad = (c) => (Number(c || 0) / 100).toFixed(2) + " CAD";
function informe(hallazgos) {
  const cuenta = (n) => hallazgos.filter((h) => h.nivel === n).length;
  return { resultado: cuenta("CRITICO") ? "CRITICO" : cuenta("AVISO") ? "CON AVISOS" : "TODO OK", criticos: cuenta("CRITICO"), avisos: cuenta("AVISO"), hallazgos };
}

export function aMarkdown(r) {
  const icono = { OK: "✔", AVISO: "⚠", CRITICO: "✖" };
  return [`# Verificación del circuito financiero (TEST): ${r.resultado}`, "", `Críticos: ${r.criticos} · Avisos: ${r.avisos}`, "", ...r.hallazgos.map((h) => `- ${icono[h.nivel]} **${h.area}** — ${h.detalle}`)].join("\n");
}
