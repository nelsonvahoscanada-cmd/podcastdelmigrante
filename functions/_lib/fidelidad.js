/*
  functions/_lib/fidelidad.js — Beneficio de fidelidad «mes 13 gratuito» del
  Perfil Empresarial Premium. Solo servidor. Tablas: billing_loyalty y
  billing_disputes (migración 0008).
  ===========================================================================
  Regla comercial (dirección, 05-12-2026): $24.99 CAD al mes, cobro inmediato
  al contratar, meses 1 a 12 pagados, mes 13 gratuito UNA sola vez por
  contratación (suscripción de Stripe) después de 12 mensualidades ELEGIBLES.
  Sin prueba gratuita inicial ni factura inicial de $0.

  Mecanismo (función oficial de Stripe, API 2025-01-27.acacia):
    Al completarse la 12.ª mensualidad elegible se pone en la suscripción un
    CUPÓN del 100 % con duración «once» (`discounts[0][coupon]`). Stripe lo
    aplica a la SIGUIENTE factura mensual, que sale por $0 y se marca pagada
    sin cobrar la tarjeta: esa factura es el comprobante del mes gratuito. La
    suscripción sigue «active» todo el mes (la membresía no se interrumpe) y
    el cupón desaparece solo después de usarse. No se usan pruebas gratuitas
    («trialing»), que cambiarían el estado y enviarían avisos de fin de prueba.

  Mensualidad ELEGIBLE (solo cuenta dinero realmente recibido y conservado):
    factura de la MISMA suscripción, pagada, motivo subscription_create o
    subscription_cycle, importe cobrado > 0 y sin impuestos ≥ $24.99, sin
    devoluciones y sin disputa abierta o perdida (una disputa ganada vuelve a
    contar). Una factura de $0, anulada, impagada o duplicada (mismo período)
    nunca cuenta.

  Idempotencia y seguridad:
    - Una fila por suscripción (clave primaria): el beneficio no puede
      concederse dos veces para la misma contratación.
    - La escritura en Stripe usa una clave idempotente estable.
    - Antes de aplicarlo se confirma en la API de Stripe que la suscripción
      sigue activa, sin cancelación programada y sin otros descuentos.
    - Si antes de emitirse la factura gratuita una mensualidad deja de ser
      elegible (devolución, disputa), el cupón se retira y el beneficio queda
      «anulado». Después de emitida, nada se revierte automáticamente: queda
      una alerta para revisión humana.
    - Todo queda en billing_audit y en el historial de la membresía.
*/
import { stripeRequest, EXPANSIONES_VALIDAS } from "./stripe.js";
import { PRICE_CENTS } from "./pagos.js";

export const LOYALTY_COUPON_DEFAULT = "pdm-fidelidad-mes-13";
export const COUPON_SPEC = { percent_off: 100, duration: "once", name: "Mes 13 gratis - beneficio de fidelidad" };
export const MOTIVOS_ELEGIBLES = ["subscription_create", "subscription_cycle"];
export const REQUERIDAS_DEFECTO = 12;

const nowIso = () => new Date().toISOString();
const cambios = (r) => Number((r && r.meta && r.meta.changes) || 0);
export const cuponId = (env) => String((env && env.STRIPE_LOYALTY_COUPON_ID) || LOYALTY_COUPON_DEFAULT);

async function audit(db, actor, action, membershipId, objectId, detail) {
  await db.prepare("INSERT INTO billing_audit (at, actor, action, membership_id, object_id, detail) VALUES (?, ?, ?, ?, ?, ?)").bind(nowIso(), actor, action, membershipId || null, objectId || null, detail || null).run();
}
async function auditUnaVez(db, action, membershipId, objectId, detail) {
  await db
    .prepare("INSERT INTO billing_audit (at, actor, action, membership_id, object_id, detail) SELECT ?, 'sistema', ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM billing_audit WHERE action = ? AND object_id IS ? AND detail IS ?)")
    .bind(nowIso(), action, membershipId || null, objectId || null, detail || null, action, objectId || null, detail || null)
    .run();
}
async function nota(db, membershipId, action, detail) {
  try {
    await db.prepare("INSERT INTO membership_events (membership_id, at, actor, action, detail) VALUES (?, ?, 'sistema', ?, ?)").bind(membershipId, nowIso(), action, detail).run();
  } catch (e) {
    console.error("Historial de membresía no registrado", membershipId, e && e.message);
  }
}

export async function tablasListas(db) {
  try {
    const r = await db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name IN ('billing_loyalty','billing_disputes')").first();
    return !!r && r.n === 2;
  } catch {
    return false;
  }
}

export async function requeridas(db) {
  try {
    const r = await db.prepare("SELECT value FROM billing_settings WHERE key = 'loyalty_required_payments'").first();
    const n = Number(r && r.value);
    return Number.isInteger(n) && n >= 1 ? n : REQUERIDAS_DEFECTO;
  } catch {
    return REQUERIDAS_DEFECTO;
  }
}

/* Mensualidades elegibles de UNA suscripción, en orden y sin repetir período. */
export async function mensualidadesElegibles(db, subscriptionId) {
  const { results } = await db
    .prepare(
      `SELECT i.stripe_invoice_id, i.number, i.period_start, i.paid_at
         FROM billing_invoices i
        WHERE i.stripe_subscription_id = ? AND i.status = 'paid'
          AND i.billing_reason IN (${MOTIVOS_ELEGIBLES.map(() => "?").join(",")})
          AND COALESCE(i.amount_paid, 0) > 0
          AND COALESCE(i.total, 0) - COALESCE(i.tax, 0) >= ?
          AND COALESCE(i.amount_refunded, 0) = 0
          AND NOT EXISTS (SELECT 1 FROM billing_disputes d
                           WHERE (d.stripe_invoice_id = i.stripe_invoice_id OR (d.charge_id IS NOT NULL AND d.charge_id = i.charge_id))
                             AND COALESCE(d.status, '') <> 'won')
        ORDER BY COALESCE(i.period_start, i.paid_at), i.stripe_created`
    )
    .bind(subscriptionId, ...MOTIVOS_ELEGIBLES, PRICE_CENTS)
    .all();
  const vistos = new Set();
  const out = [];
  for (const r of results || []) {
    const clave = r.period_start || r.stripe_invoice_id;
    if (vistos.has(clave)) continue; /* dos facturas del mismo período: cuenta una */
    vistos.add(clave);
    out.push(r);
  }
  return out;
}

/* El cupón del beneficio: se lee y, si no existe, se crea con un id fijo
   (idempotente). Si existe con otras condiciones, nunca se usa. */
export async function asegurarCupon(env, db) {
  const id = cuponId(env);
  let c = await stripeRequest(env, "GET", `/v1/coupons/${encodeURIComponent(id)}`, {}).catch((e) => {
    if (e && e.status === 404) return null;
    throw e;
  });
  if (!c) c = await stripeRequest(env, "POST", "/v1/coupons", { id, ...COUPON_SPEC, metadata: { uso: "fidelidad-mes-13" } }, { idempotencyKey: `cupon-${id}` });
  const ok = c && c.percent_off === 100 && !c.amount_off && c.duration === "once" && c.valid !== false;
  if (!ok) {
    await auditUnaVez(db, "alerta_critica_cupon_fidelidad", null, id, "El cupón del mes 13 no es del 100 % «once» o no es válido: no se aplica");
    throw Object.assign(new Error("cupon_invalido"), { code: "cupon_invalido" });
  }
  return c.id;
}

const idsDescuentos = (s) => (s && Array.isArray(s.discounts) ? s.discounts : []).map((d) => (typeof d === "object" && d ? d : { id: d }));
const cuponDe = (d) => (d && d.coupon ? (typeof d.coupon === "object" ? d.coupon.id : d.coupon) : null);

/* Factura de un ciclo emitida por $0 con el beneficio puesto: comprobante del
   mes gratuito. Se llama con cada factura pagada de la suscripción. */
export async function registrarFacturaGratuita(db, inv, subscriptionId) {
  if (!inv || inv.status !== "paid" || inv.billing_reason !== "subscription_cycle") return false;
  if (Number(inv.total || 0) !== 0 || Number(inv.amount_paid || 0) !== 0) return false;
  const l = await db.prepare("SELECT * FROM billing_loyalty WHERE stripe_subscription_id = ?").bind(subscriptionId).first();
  if (!l || !["pendiente", "aplicado"].includes(l.status)) {
    if (!l || l.status !== "consumido" || l.free_invoice_id !== inv.id) {
      const sub = await db.prepare("SELECT membership_id FROM billing_subscriptions WHERE stripe_subscription_id = ?").bind(subscriptionId).first();
      await auditUnaVez(db, "alerta_factura_cero_inesperada", sub && sub.membership_id, inv.id, `Factura ${inv.number || inv.id} de $0 sin beneficio de fidelidad pendiente`);
    }
    return false;
  }
  const r = await db
    .prepare("UPDATE billing_loyalty SET status = 'consumido', free_invoice_id = ?, consumed_at = ?, updated_at = ? WHERE stripe_subscription_id = ? AND status IN ('pendiente','aplicado')")
    .bind(inv.id, nowIso(), nowIso(), subscriptionId)
    .run();
  if (!cambios(r)) return false;
  await audit(db, "stripe", "fidelidad_mes_gratuito", l.membership_id, inv.id, `Factura ${inv.number || inv.id} por $0.00: mes 13 gratuito`);
  await nota(db, l.membership_id, "fidelidad_mes_gratuito", `Mes 13 gratuito: factura ${inv.number || inv.id} por $0.00. La membresía sigue activa.`);
  return true;
}

/* Revisa la suscripción y concede, aplica, mantiene o anula el beneficio.
   Idempotente: puede llamarse con cada evento y en la conciliación. */
/* `escribirEnStripe`: false en el webhook del SITIO cuando su clave es de solo
   lectura (permisos mínimos): el beneficio se decide y se registra en D1, y
   el panel (cron diario de conciliación, clave con Subscriptions/Coupons
   Write) lo pone o lo retira en Stripe. Ver fidelidadDesdeWebhook(). */
export async function evaluarFidelidad(env, db, subscriptionId, { puedeCobrar, escribirEnStripe = true } = {}) {
  if (!(await tablasListas(db))) return { estado: "sin_tablas" };
  const sub = await db.prepare("SELECT * FROM billing_subscriptions WHERE stripe_subscription_id = ?").bind(subscriptionId).first();
  if (!sub) return { estado: "sin_suscripcion" };
  const req = await requeridas(db);
  const eleg = await mensualidadesElegibles(db, subscriptionId);
  let l = await db.prepare("SELECT * FROM billing_loyalty WHERE stripe_subscription_id = ?").bind(subscriptionId).first();

  if (l && l.status === "consumido") {
    /* Ya disfrutado: nunca se revierte solo. Si una mensualidad que lo
       justificó dejó de ser elegible, revisión humana. */
    const justificadas = JSON.parse(l.eligible_invoices || "[]");
    const vigentes = new Set(eleg.map((e) => e.stripe_invoice_id));
    const perdidas = justificadas.filter((x) => !vigentes.has(x));
    if (perdidas.length) await auditUnaVez(db, "alerta_fidelidad_revision", l.membership_id, subscriptionId, `Mes gratuito ya disfrutado; dejaron de ser elegibles: ${perdidas.join(", ")}`);
    return { estado: "consumido", pagadas: eleg.length, requeridas: req };
  }

  if (["canceled", "incomplete_expired"].includes(sub.status)) {
    /* Contratación terminada antes del mes gratuito: el beneficio no se
       traslada a otra contratación (decisión comercial pendiente). */
    if (l && ["pendiente", "aplicado"].includes(l.status)) await anular(env, db, l, "Suscripción terminada antes del mes 13", { tocarStripe: false });
    return { estado: "cancelada", pagadas: eleg.length, requeridas: req };
  }

  if (eleg.length < req) {
    if (l && ["pendiente", "aplicado"].includes(l.status)) {
      if (l.status === "aplicado" && !escribirEnStripe) {
        /* Hay que retirar el cupón en Stripe: lo hace el panel. */
        await auditUnaVez(db, "fidelidad_retiro_pendiente", l.membership_id, l.stripe_subscription_id, `Mensualidades elegibles: ${eleg.length} de ${req}; el cupón se retira en la próxima conciliación`);
        return { estado: "retiro_pendiente", pagadas: eleg.length, requeridas: req };
      }
      await anular(env, db, l, `Mensualidades elegibles: ${eleg.length} de ${req}`);
    }
    return { estado: "en_curso", pagadas: eleg.length, requeridas: req, faltan: req - eleg.length };
  }

  /* Elegible. Solo se concede con la suscripción al día y sin cancelación
     programada (si no, no habría mes 13); se reevalúa cuando cambie. */
  if (sub.status !== "active" || sub.cancel_at_period_end) {
    if (l && l.status === "aplicado" && sub.cancel_at_period_end) return { estado: "aplicado", pagadas: eleg.length, requeridas: req };
    return { estado: "en_espera", pagadas: eleg.length, requeridas: req, motivo: sub.cancel_at_period_end ? "cancelacion_programada" : sub.status };
  }
  if (puedeCobrar) {
    const ok = await puedeCobrar(db, sub.membership_id);
    if (!ok.ok && ok.motivo !== "membresia_no_vigente") return { estado: "no_permitido", motivo: ok.motivo };
  }

  if (!l || l.status === "anulado") {
    const ahora = nowIso();
    const facturas = JSON.stringify(eleg.slice(0, req).map((e) => e.stripe_invoice_id));
    const r = await db
      .prepare(
        `INSERT INTO billing_loyalty (stripe_subscription_id, membership_id, status, eligible_count, eligible_invoices, granted_at, livemode, created_at, updated_at)
         VALUES (?, ?, 'pendiente', ?, ?, ?, ?, ?, ?)
         ON CONFLICT(stripe_subscription_id) DO UPDATE SET status = 'pendiente', eligible_count = excluded.eligible_count, eligible_invoices = excluded.eligible_invoices,
           granted_at = excluded.granted_at, applied_at = NULL, voided_at = NULL, void_reason = NULL, updated_at = excluded.updated_at
         WHERE billing_loyalty.status = 'anulado'`
      )
      .bind(subscriptionId, sub.membership_id, eleg.length, facturas, ahora, sub.livemode ? 1 : 0, ahora, ahora)
      .run();
    if (cambios(r)) {
      await audit(db, "sistema", "fidelidad_concedida", sub.membership_id, subscriptionId, `${eleg.length} mensualidades elegibles pagadas: la próxima mensualidad (mes 13) será gratuita`);
      await nota(db, sub.membership_id, "fidelidad_concedida", `Beneficio de fidelidad concedido: ${eleg.length} mensualidades pagadas. La próxima mensualidad (mes 13) será gratuita.`);
    }
    l = await db.prepare("SELECT * FROM billing_loyalty WHERE stripe_subscription_id = ?").bind(subscriptionId).first();
  }
  if (l.status === "pendiente") {
    if (!escribirEnStripe) return { estado: "pendiente", pagadas: eleg.length, requeridas: req, motivo: "se_aplica_en_la_conciliacion" };
    return aplicar(env, db, l, eleg.length, req);
  }
  return { estado: l.status, pagadas: eleg.length, requeridas: req };
}

/* Pone el cupón en la suscripción de Stripe (si sigue procediendo). */
async function aplicar(env, db, l, pagadas, req) {
  const id = await asegurarCupon(env, db);
  const s = await stripeRequest(env, "GET", `/v1/subscriptions/${l.stripe_subscription_id}`, { expand: EXPANSIONES_VALIDAS.subscription });
  if (s.status !== "active" || s.cancel_at_period_end) return { estado: "pendiente", pagadas, requeridas: req, motivo: "suscripcion_no_activa_en_stripe" };
  const descuentos = idsDescuentos(s);
  const ya = descuentos.some((d) => cuponDe(d) === id);
  if (!ya) {
    if (descuentos.length) {
      /* Nunca se reemplaza un descuento que no es el nuestro. */
      await auditUnaVez(db, "alerta_fidelidad_otro_descuento", l.membership_id, l.stripe_subscription_id, "La suscripción ya tiene otro descuento: el mes 13 no se aplicó");
      return { estado: "pendiente", pagadas, requeridas: req, motivo: "otro_descuento" };
    }
    /* Clave idempotente por APLICACIÓN: cuenta las aplicaciones ya hechas (cada
       una deja «fidelidad_aplicada»). Así un reintento de la misma aplicación
       reutiliza la clave, y una reposición (tras anularse, o si alguien quitó
       el cupón) usa una clave nueva: Stripe no devuelve la respuesta vieja. */
    const hechas = await db.prepare("SELECT COUNT(*) AS n FROM billing_audit WHERE object_id = ? AND action = 'fidelidad_aplicada'").bind(l.stripe_subscription_id).first();
    await stripeRequest(env, "POST", `/v1/subscriptions/${l.stripe_subscription_id}`, { discounts: [{ coupon: id }] }, { idempotencyKey: `fidelidad-mes13-${l.stripe_subscription_id}-${(hechas && hechas.n) || 0}` });
  }
  const r = await db.prepare("UPDATE billing_loyalty SET status = 'aplicado', coupon_id = ?, applied_at = ?, updated_at = ? WHERE stripe_subscription_id = ? AND status = 'pendiente'").bind(id, nowIso(), nowIso(), l.stripe_subscription_id).run();
  if (cambios(r)) await audit(db, "sistema", "fidelidad_aplicada", l.membership_id, l.stripe_subscription_id, `Cupón ${id} (100 %, una vez) puesto en la suscripción`);
  return { estado: "aplicado", pagadas, requeridas: req };
}

/* Retira el beneficio todavía no disfrutado. */
async function anular(env, db, l, motivo, { tocarStripe = true } = {}) {
  if (tocarStripe && l.status === "aplicado") {
    const s = await stripeRequest(env, "GET", `/v1/subscriptions/${l.stripe_subscription_id}`, { expand: EXPANSIONES_VALIDAS.subscription }).catch(() => null);
    const nuestro = s && idsDescuentos(s).some((d) => cuponDe(d) === (l.coupon_id || cuponId(env)));
    if (nuestro && !["canceled", "incomplete_expired"].includes(s.status)) await stripeRequest(env, "POST", `/v1/subscriptions/${l.stripe_subscription_id}`, { discounts: "" });
  }
  const r = await db.prepare("UPDATE billing_loyalty SET status = 'anulado', voided_at = ?, void_reason = ?, updated_at = ? WHERE stripe_subscription_id = ? AND status IN ('pendiente','aplicado')").bind(nowIso(), motivo, nowIso(), l.stripe_subscription_id).run();
  if (cambios(r)) {
    await audit(db, "sistema", "fidelidad_anulada", l.membership_id, l.stripe_subscription_id, motivo);
    await nota(db, l.membership_id, "fidelidad_anulada", `Beneficio de fidelidad retirado antes de usarse. ${motivo}`);
  }
}

/* Disputa (contracargo): se guarda su estado más reciente. */
export async function registrarDisputa(db, d, livemode = 0) {
  const inv = await db.prepare("SELECT stripe_invoice_id, membership_id, stripe_subscription_id FROM billing_invoices WHERE charge_id = ?").bind(d.charge || "").first();
  await db
    .prepare(
      `INSERT INTO billing_disputes (stripe_dispute_id, charge_id, stripe_invoice_id, membership_id, amount, currency, status, reason, livemode, stripe_created, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(stripe_dispute_id) DO UPDATE SET status = excluded.status, stripe_invoice_id = COALESCE(billing_disputes.stripe_invoice_id, excluded.stripe_invoice_id),
         membership_id = COALESCE(billing_disputes.membership_id, excluded.membership_id), updated_at = excluded.updated_at`
    )
    .bind(d.id, d.charge || null, inv ? inv.stripe_invoice_id : null, inv ? inv.membership_id : null, d.amount ?? null, d.currency || null, d.status || null, d.reason || null, livemode ? 1 : 0, d.created || null, nowIso(), nowIso())
    .run();
  return inv;
}

/* ¿Puede el webhook del sitio escribir en Stripe? Solo si su clave tiene
   Subscriptions y Coupons en escritura y se habilita expresamente. */
export const fidelidadDesdeWebhook = (env) => !!env && env.FIDELIDAD_STRIPE_DESDE_WEBHOOK === "1";

/* ------------------------------------------------------------------------
   Cobro indebido en el mes gratuito (detección y recuperación)
   ------------------------------------------------------------------------
   Una mensualidad de ciclo COBRADA cuyo período empieza después de las 12
   que justificaron el beneficio, mientras el beneficio sigue sin consumirse
   (pendiente o aplicado), es el mes 13 cobrado por error: el cupón no llegó a
   tiempo (cron detenido, borrador ya creado, Stripe no disponible…).
   - Alerta CRÍTICA única por factura, en la auditoría y en el historial.
   - Recuperación automática SIN devoluciones: el beneficio sigue pendiente y
     se aplica a la mensualidad siguiente (el cliente paga 13 de 14 en lugar
     de 12 de 13). Devolver esa factura en su lugar es una decisión humana
     desde el panel (política comercial pendiente). */
export async function detectarCobroMesGratuito(db, inv, subscriptionId) {
  if (!inv || inv.status !== "paid" || inv.billing_reason !== "subscription_cycle" || !(Number(inv.amount_paid || 0) > 0)) return false;
  const l = await db.prepare("SELECT * FROM billing_loyalty WHERE stripe_subscription_id = ?").bind(subscriptionId).first();
  if (!l || !["pendiente", "aplicado"].includes(l.status)) return false;
  const justificadas = JSON.parse(l.eligible_invoices || "[]");
  if (!justificadas.length || justificadas.includes(inv.id)) return false;
  const marcas = justificadas.map(() => "?").join(",");
  const ult = await db.prepare(`SELECT MAX(period_start) AS p FROM billing_invoices WHERE stripe_invoice_id IN (${marcas})`).bind(...justificadas).first();
  const esta = await db.prepare("SELECT period_start FROM billing_invoices WHERE stripe_invoice_id = ?").bind(inv.id).first();
  if (!ult || !ult.p || !esta || !esta.period_start || !(esta.period_start > ult.p)) return false;
  const importe = (Number(inv.amount_paid) / 100).toFixed(2);
  await auditUnaVez(db, "alerta_critica_cobro_mes_gratuito", l.membership_id, inv.id, `Factura ${inv.number || inv.id} cobrada ($${importe}) en el mes que debía ser gratuito (beneficio ${l.status}). Recuperación: el mes gratuito pasa a la mensualidad siguiente; revisar si procede devolver esta factura`);
  await nota(db, l.membership_id, "alerta_cobro_mes_gratuito", `Mensualidad ${inv.number || inv.id} cobrada en el mes 13: el mes gratuito se aplica a la siguiente mensualidad. Revisión pendiente.`);
  return true;
}

/* ------------------------------------------------------------------------
   Revisión frecuente del mes 13 (cron horario del PANEL, clave con escritura)
   ------------------------------------------------------------------------
   Evita depender de la conciliación diaria:
   1. beneficios PENDIENTES → se ponen en Stripe (como mucho ~1 h después de
      la 12.ª mensualidad);
   2. beneficios APLICADOS → se reevalúan (devoluciones o disputas recientes:
      se retiran) y se comprueba en Stripe que el cupón siga puesto; si se
      consumió sin aviso, se registra el comprobante; si desapareció, se pone
      otra vez y queda una alerta;
   3. suscripciones que renuevan en las próximas `horizonteHoras` → se
      evalúan aunque se haya perdido algún aviso;
   4. latido (`fidelidad_revision_at`) para detectar un cron detenido. */
export const LATIDO_CLAVE = "fidelidad_revision_at";
export const LATIDO_MAX_HORAS = 3;

export async function revisionFidelidad(env, db, { ahora = Date.now(), horizonteHoras = 72, puedeCobrar } = {}) {
  const res = { revisadas: 0, aplicadas: 0, retiradas: 0, reaplicadas: 0, comprobantes: 0, errores: 0 };
  if (!(await tablasListas(db))) return { ...res, estado: "sin_tablas" };
  const ids = new Set();
  const { results: activas } = await db.prepare("SELECT stripe_subscription_id FROM billing_loyalty WHERE status IN ('pendiente','aplicado')").all();
  for (const r of activas || []) ids.add(r.stripe_subscription_id);
  const limite = new Date(ahora + horizonteHoras * 3600 * 1000).toISOString();
  const { results: proximas } = await db
    .prepare("SELECT stripe_subscription_id FROM billing_subscriptions WHERE status = 'active' AND current_period_end IS NOT NULL AND current_period_end <= ? LIMIT 500")
    .bind(limite)
    .all();
  for (const r of proximas || []) ids.add(r.stripe_subscription_id);

  for (const id of ids) {
    res.revisadas++;
    try {
      const antes = await db.prepare("SELECT status FROM billing_loyalty WHERE stripe_subscription_id = ?").bind(id).first();
      const r = await evaluarFidelidad(env, db, id, { puedeCobrar, escribirEnStripe: true });
      const despues = await db.prepare("SELECT * FROM billing_loyalty WHERE stripe_subscription_id = ?").bind(id).first();
      if (despues && despues.status === "aplicado" && (!antes || antes.status !== "aplicado")) res.aplicadas++;
      if (despues && despues.status === "anulado" && antes && antes.status !== "anulado") res.retiradas++;
      if (despues && despues.status === "aplicado" && r.estado === "aplicado") {
        const v = await verificarCuponPuesto(env, db, despues);
        if (v === "comprobante") res.comprobantes++;
        if (v === "reaplicado") res.reaplicadas++;
      }
    } catch (e) {
      res.errores++;
      try {
        await db.prepare("INSERT INTO billing_audit (at, actor, action, membership_id, object_id, detail) VALUES (?, 'sistema', 'error_revision_fidelidad', NULL, ?, ?)").bind(nowIso(), id, String((e && (e.code || e.status || e.message)) || "error").slice(0, 200)).run();
      } catch {
        /* sin auditoría: el próximo ciclo lo reintenta */
      }
    }
  }
  await db
    .prepare("INSERT INTO billing_settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, 'cron') ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by")
    .bind(LATIDO_CLAVE, new Date(ahora).toISOString(), nowIso())
    .run();
  return res;
}

/* ¿Sigue el cupón en la suscripción? Devuelve "ok" | "comprobante" | "reaplicado" | "sin_cambios". */
async function verificarCuponPuesto(env, db, l) {
  const s = await stripeRequest(env, "GET", `/v1/subscriptions/${l.stripe_subscription_id}`, { expand: EXPANSIONES_VALIDAS.subscription_revision });
  const id = l.coupon_id || cuponId(env);
  if (idsDescuentos(s).some((d) => cuponDe(d) === id)) return "ok";
  const ult = s.latest_invoice && typeof s.latest_invoice === "object" ? s.latest_invoice : null;
  if (ult && ult.status === "paid" && ult.billing_reason === "subscription_cycle" && Number(ult.total || 0) === 0) {
    /* Se consumió y el aviso no llegó (o llegó antes de guardarse). */
    return (await registrarFacturaGratuita(db, ult, l.stripe_subscription_id)) ? "comprobante" : "sin_cambios";
  }
  if (s.status !== "active" || s.cancel_at_period_end) return "sin_cambios";
  /* Desapareció sin consumirse (alguien lo quitó en el Dashboard): se vuelve
     a poner y queda constancia. */
  const hechas = await db.prepare("SELECT COUNT(*) AS n FROM billing_audit WHERE object_id = ? AND action = 'fidelidad_aplicada'").bind(l.stripe_subscription_id).first();
  await auditUnaVez(db, "alerta_fidelidad_cupon_ausente", l.membership_id, l.stripe_subscription_id, `El cupón ${id} ya no estaba en la suscripción sin haberse usado (aplicación ${(hechas && hechas.n) || 0}): se vuelve a poner`);
  await db.prepare("UPDATE billing_loyalty SET status = 'pendiente', updated_at = ? WHERE stripe_subscription_id = ? AND status = 'aplicado'").bind(nowIso(), l.stripe_subscription_id).run();
  const l2 = await db.prepare("SELECT * FROM billing_loyalty WHERE stripe_subscription_id = ?").bind(l.stripe_subscription_id).first();
  const r = await aplicar(env, db, l2, l2.eligible_count, await requeridas(db));
  return r.estado === "aplicado" ? "reaplicado" : "sin_cambios";
}

/* Salud del mes 13 para el panel, el verificador y el webhook del sitio.
   `cronEsperado`: solo cuando el panel tiene el cron horario configurado. */
export async function saludFidelidad(db, { ahora = Date.now() } = {}) {
  if (!(await tablasListas(db))) return { lista: false };
  const lat = await db.prepare("SELECT value FROM billing_settings WHERE key = ?").bind(LATIDO_CLAVE).first();
  const ultima = lat && lat.value ? Date.parse(lat.value) : null;
  const horas = ultima ? (ahora - ultima) / 3600000 : null;
  const hace = new Date(ahora - 2 * 3600 * 1000).toISOString();
  const atascados = await db.prepare("SELECT COUNT(*) AS n FROM billing_loyalty WHERE status = 'pendiente' AND updated_at < ?").bind(hace).first();
  const cobros = await db.prepare("SELECT COUNT(*) AS n FROM billing_audit WHERE action = 'alerta_critica_cobro_mes_gratuito'").first();
  return {
    lista: true,
    ultima_revision: ultima ? new Date(ultima).toISOString() : null,
    horas_desde_revision: horas == null ? null : Math.round(horas * 10) / 10,
    revision_atrasada: horas == null ? null : horas > LATIDO_MAX_HORAS,
    pendientes_atascados: Number((atascados && atascados.n) || 0),
    cobros_mes_gratuito: Number((cobros && cobros.n) || 0),
  };
}

/* Desde el webhook del SITIO: si hay beneficios pendientes de más de 2 h,
   el cron del panel no los está aplicando → alerta (una por suscripción). */
export async function alertarPendientesAtascados(db, { ahora = Date.now() } = {}) {
  if (!(await tablasListas(db))) return 0;
  const hace = new Date(ahora - 2 * 3600 * 1000).toISOString();
  const { results } = await db.prepare("SELECT stripe_subscription_id, membership_id FROM billing_loyalty WHERE status = 'pendiente' AND updated_at < ? LIMIT 50").bind(hace).all();
  for (const r of results || []) await auditUnaVez(db, "alerta_fidelidad_sin_aplicar", r.membership_id, r.stripe_subscription_id, "Beneficio del mes 13 pendiente desde hace más de 2 horas: revisar el cron horario del panel");
  return (results || []).length;
}
