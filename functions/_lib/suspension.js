/*
  suspension.js — Suspensión automática del Perfil Premium por impago
  ====================================================================
  Condición comercial n.º 12 (aprobada preliminarmente el 06-12-2026):
  al vencer los días de gracia sin pago se desactivan los beneficios Premium
  (membresía «activa» → «suspendida») y la empresa conserva su ficha básica.
  Al regularizarse el pago, la membresía vuelve sola a «activa», salvo que
  exista un bloqueo manual, editorial o de seguridad.

  Lo ejecuta la revisión horaria del panel (cron «47 * * * *»), junto con la
  del mes 13. NO llama a Stripe: trabaja solo con D1 (que el webhook mantiene
  al día) y envía correos con Resend.

  Reglas de seguridad:
  - Interruptor `suspension_automatica` (billing_settings) APAGADO por
    defecto. Apagado: no avisa ni suspende. Las reactivaciones de
    suspensiones ya hechas por este sistema siguen funcionando siempre.
  - Nunca toca fundadores, cortesías ni institucionales (billing_protected,
    PREMIUM_GIFT) ni membresías que no sean Premium de pago «activa».
  - Nunca suspende sin aviso previo: si al llegar el día de suspender no se
    había avisado (cron detenido, interruptor encendido tarde), avisa ahora y
    suspende como pronto AVISO_MIN_HORAS después.
  - Un episodio de impago = (suscripción, first_failed_at). Clave primaria de
    billing_suspensions: un solo aviso, una sola suspensión y una sola
    reactivación por episodio, aunque dos revisiones coincidan.
  - Toda transición de estado es una sentencia condicionada dentro de un
    batch (transacción): si otra persona cambió la membresía a la vez, no se
    pisa su cambio.
  - Reactivación automática solo si: la suscripción volvió a «active» sin
    impago, la membresía sigue «suspendida» por ESTE sistema (ningún cambio
    posterior en membership_events), sigue siendo Premium de pago y no hay
    ningún bloqueo activo en membership_holds.
  - Nunca borra datos. Nunca devuelve ni cobra dinero.
*/
import { settings, puedeCobrar as puedeCobrarDefecto } from "./pagos.js";

export const ACTOR = "sistema:impago";
export const AVISO_MIN_HORAS = 24;
const DIA = 86400000;
const HOLD_KINDS = ["manual", "editorial", "seguridad"];
const MEM_RE = /^MEM-\d{8}-[A-Z2-9]{6}$/;
const cambios = (r) => Number((r && r.meta && r.meta.changes) || 0);

export async function tablasSuspension(db) {
  try {
    const r = await db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name IN ('billing_suspensions','membership_holds')").first();
    return !!r && r.n === 2;
  } catch {
    return false;
  }
}

async function auditar(db, action, membershipId, objectId, detail, at) {
  /* Idempotente por (acción, objeto): el objeto es «suscripción@episodio». */
  await db
    .prepare("INSERT INTO billing_audit (at, actor, action, membership_id, object_id, detail) SELECT ?, ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM billing_audit WHERE action = ? AND object_id IS ?)")
    .bind(at, ACTOR, action, membershipId, objectId, detail, action, objectId)
    .run();
}

async function bloqueosActivos(db, membershipId) {
  const { results } = await db.prepare("SELECT kind, reason FROM membership_holds WHERE membership_id = ? AND released_at IS NULL").bind(membershipId).all();
  return results || [];
}

/* ¿Es una membresía que este sistema puede suspender? Devuelve un motivo si no. */
async function motivoExclusion(db, m, puedeCobrar) {
  if (m.plan !== "PREMIUM_PAID") return "no_es_premium_de_pago";
  if (m.status !== "activa") return "membresia_no_activa";
  const r = await puedeCobrar(db, m.id);
  if (!r.ok) return r.motivo === "cortesia" || r.motivo === "perfil_protegido" ? "protegida" : r.motivo;
  return null;
}

/* ---------- Correos al empresario (Resend) ---------- */
const esc = (t) => String(t == null ? "" : t).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
const fecha = (iso) => new Date(iso).toLocaleDateString("es-CA", { day: "numeric", month: "long", year: "numeric", timeZone: "America/Edmonton" });
const fechaEn = (iso) => new Date(iso).toLocaleDateString("en-CA", { day: "numeric", month: "long", year: "numeric", timeZone: "America/Edmonton" });

export function textoCorreo(tipo, { negocio, limite, portal }) {
  const p = portal ? `<p>Portal seguro de Stripe / Stripe secure portal: <a href="${esc(portal)}">${esc(portal)}</a></p>` : "";
  const pie = `<p style="color:#555;font-size:13px">El Podcast del Migrante · eRadio Global Corp. · podcastdelmigrante@gmail.com</p>`;
  if (tipo === "aviso") {
    return {
      subject: "Aviso: tu Perfil Premium se suspenderá si no se regulariza el pago / Payment reminder",
      html: `<div style="font-family:Arial,sans-serif;color:#111;max-width:560px"><h2>No pudimos cobrar tu mensualidad</h2>
<p>No hemos podido cobrar la mensualidad del <strong>Perfil Empresarial Premium</strong> de <strong>${esc(negocio)}</strong>.</p>
<p>Si el pago no se regulariza antes del <strong>${esc(fecha(limite))}</strong>, se desactivarán los beneficios Premium y tu empresa conservará su ficha básica en el Directorio. No se borra ningún dato.</p>
<p>Para evitarlo, actualiza tu tarjeta en el portal seguro de Stripe.</p>
<hr><p lang="en">We could not collect the monthly payment for <strong>${esc(negocio)}</strong>'s Premium Business Profile. If it is not settled by <strong>${esc(fechaEn(limite))}</strong>, Premium features will be deactivated and your business will keep its basic listing. No data is deleted. Please update your card in the Stripe secure portal.</p>
${p}${pie}</div>`,
    };
  }
  if (tipo === "suspension") {
    return {
      subject: "Tu Perfil Premium fue suspendido por falta de pago / Premium Profile suspended",
      html: `<div style="font-family:Arial,sans-serif;color:#111;max-width:560px"><h2>Perfil Premium suspendido</h2>
<p>Terminó el período de gracia sin que se regularizara el pago del <strong>Perfil Empresarial Premium</strong> de <strong>${esc(negocio)}</strong>. Desactivamos los beneficios Premium; tu empresa <strong>conserva su ficha básica</strong> en el Directorio y no se borra ningún dato.</p>
<p>Si regularizas el pago desde el portal seguro de Stripe mientras la suscripción siga vigente, el Perfil Premium se reactiva automáticamente.</p>
<p>Si prefieres que eliminemos tu información, escríbenos a podcastdelmigrante@gmail.com.</p>
<hr><p lang="en">The grace period ended without payment for <strong>${esc(negocio)}</strong>'s Premium Business Profile. Premium features are now deactivated; your business keeps its basic listing and no data is deleted. If you settle the payment in the Stripe portal while the subscription is still active, the Premium Profile is reactivated automatically. To request deletion of your information, write to podcastdelmigrante@gmail.com.</p>
${p}${pie}</div>`,
    };
  }
  return {
    subject: "Tu Perfil Premium está activo de nuevo / Premium Profile reactivated",
    html: `<div style="font-family:Arial,sans-serif;color:#111;max-width:560px"><h2>¡Gracias! Perfil Premium reactivado</h2>
<p>Recibimos el pago pendiente del <strong>Perfil Empresarial Premium</strong> de <strong>${esc(negocio)}</strong> y reactivamos sus beneficios Premium.</p>
<hr><p lang="en">We received the outstanding payment for <strong>${esc(negocio)}</strong>'s Premium Business Profile and its Premium features are active again.</p>
${p}${pie}</div>`,
  };
}

async function enviarCorreo(env, db, membershipId, tipo, clave, datos) {
  if (!env.RESEND_API_KEY || !env.MAIL_FROM) return "sin_correo_configurado";
  const link = await db.prepare("SELECT email, business_name FROM billing_payment_links WHERE membership_id = ? AND email IS NOT NULL ORDER BY created_at DESC LIMIT 1").bind(membershipId).first();
  if (!link || !link.email) return "sin_destinatario";
  const t = textoCorreo(tipo, { negocio: link.business_name, portal: env.STRIPE_PORTAL_LOGIN_URL, ...datos });
  const r = await fetch(env.RESEND_API_URL || "https://api.resend.com/emails", {
    method: "POST",
    /* La misma clave nunca envía dos veces el mismo correo (reintentos, dos revisiones). */
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json", "Idempotency-Key": clave },
    body: JSON.stringify({ from: env.MAIL_FROM, to: [link.email], reply_to: env.MAIL_REPLY_TO || undefined, subject: t.subject, html: t.html }),
  });
  if (!r.ok) throw new Error("Resend " + r.status);
  return "enviado";
}

async function correo(env, db, membershipId, tipo, clave, datos, objeto, at) {
  try {
    const r = await enviarCorreo(env, db, membershipId, tipo, clave, datos);
    if (r !== "enviado") await auditar(db, `correo_${tipo}_no_enviado`, membershipId, objeto, r, at);
    return r;
  } catch (e) {
    /* El cambio de estado ya quedó hecho; el fallo del correo queda auditado. */
    await auditar(db, `correo_${tipo}_no_enviado`, membershipId, objeto, String((e && e.message) || "error").slice(0, 80), at);
    return "error";
  }
}

/* ---------- Revisión (cada hora) ---------- */
export async function revisionGracia(env, db, { ahora = new Date(), puedeCobrar = puedeCobrarDefecto } = {}) {
  const out = { activa: false, avisos: 0, suspendidas: 0, reactivadas: 0, cerradas: 0, omitidas: 0, bloqueadas: 0 };
  if (!(await tablasSuspension(db))) return { ...out, omitida: "sin_migracion_0009" };
  const cfg = await settings(db);
  out.activa = cfg.suspension_automatica === 1;
  const at = ahora.toISOString();
  const gracia = cfg.grace_days;
  const avisoDia = Math.max(0, gracia - cfg.suspension_aviso_dias);

  /* 1. Avisos y suspensiones (solo con el interruptor encendido) */
  if (out.activa) {
    const { results } = await db
      .prepare(
        `SELECT s.stripe_subscription_id AS sub, s.first_failed_at AS episodio, s.status AS sub_status, m.id, m.plan, m.status, m.business_id
         FROM billing_subscriptions s JOIN business_memberships m ON m.id = s.membership_id
         WHERE s.first_failed_at IS NOT NULL AND s.status IN ('past_due', 'unpaid')`
      )
      .all();
    for (const c of results || []) {
      const objeto = `${c.sub}@${c.episodio}`;
      try {
        const dias = (ahora - new Date(c.episodio)) / DIA;
        if (dias < avisoDia) continue;
        const previo = await db.prepare("SELECT status FROM billing_suspensions WHERE stripe_subscription_id = ? AND episode = ?").bind(c.sub, c.episodio).first();
        if (previo && previo.status !== "avisada") continue; /* episodio ya suspendido o cerrado */
        const exclusion = await motivoExclusion(db, c, puedeCobrar);
        if (exclusion) {
          out.omitidas++;
          await auditar(db, "suspension_omitida", c.id, objeto, exclusion, at);
          continue;
        }
        const limite = new Date(new Date(c.episodio).getTime() + gracia * DIA).toISOString();
        /* Aviso previo (una sola vez por episodio) */
        const ins = await db
          .prepare("INSERT OR IGNORE INTO billing_suspensions (stripe_subscription_id, episode, membership_id, status, notice_sent_at, created_at, updated_at) VALUES (?, ?, ?, 'avisada', ?, ?, ?)")
          .bind(c.sub, c.episodio, c.id, at, at, at)
          .run();
        if (cambios(ins)) {
          out.avisos++;
          await auditar(db, "aviso_suspension_impago", c.id, objeto, `Gracia hasta ${limite.slice(0, 10)}`, at);
          /* Fecha que se comunica: nunca antes del fin de la gracia ni del margen mínimo tras el aviso. */
          const minimo = new Date(ahora.getTime() + AVISO_MIN_HORAS * 3600000).toISOString();
          await correo(env, db, c.id, "aviso", `suspension-aviso-${objeto}`, { limite: limite > minimo ? limite : minimo }, objeto, at);
          continue; /* nunca se suspende en la misma revisión que avisa */
        }
        if (dias < gracia) continue;
        const fila = await db.prepare("SELECT status, notice_sent_at FROM billing_suspensions WHERE stripe_subscription_id = ? AND episode = ?").bind(c.sub, c.episodio).first();
        if (!fila || fila.status !== "avisada") continue;
        /* Nunca sin aviso previo: al menos AVISO_MIN_HORAS entre el aviso y la suspensión. */
        if (ahora - new Date(fila.notice_sent_at) < AVISO_MIN_HORAS * 3600000) continue;
        const detalleS = `Impago: gracia de ${gracia} días vencida (${objeto}). Ficha básica conservada.`;
        /* Transición atómica: membresía activa → suspendida y episodio avisada → suspendida */
        const r = await db.batch([
          db
            .prepare(
              `UPDATE business_memberships SET status = 'suspendida', updated_at = ?, updated_by = ? WHERE id = ? AND status = 'activa' AND plan = 'PREMIUM_PAID'
               AND EXISTS (SELECT 1 FROM billing_suspensions WHERE stripe_subscription_id = ? AND episode = ? AND status = 'avisada')`
            )
            .bind(at, ACTOR, c.id, c.sub, c.episodio),
          db
            .prepare("UPDATE billing_suspensions SET status = 'suspendida', suspended_at = ?, updated_at = ? WHERE stripe_subscription_id = ? AND episode = ? AND status = 'avisada' AND EXISTS (SELECT 1 FROM business_memberships WHERE id = ? AND status = 'suspendida' AND updated_by = ? AND updated_at = ?)")
            .bind(at, at, c.sub, c.episodio, c.id, ACTOR, at),
          db
            .prepare("INSERT INTO membership_events (membership_id, at, actor, action, from_status, to_status, detail) SELECT ?, ?, ?, 'suspension_automatica_impago', 'activa', 'suspendida', ? WHERE EXISTS (SELECT 1 FROM billing_suspensions WHERE stripe_subscription_id = ? AND episode = ? AND status = 'suspendida' AND suspended_at = ?) AND NOT EXISTS (SELECT 1 FROM membership_events WHERE membership_id = ? AND action = 'suspension_automatica_impago' AND detail = ?)")
            .bind(c.id, at, ACTOR, detalleS, c.sub, c.episodio, at, c.id, detalleS),
        ]);
        if (!cambios(r[1])) continue;
        out.suspendidas++;
        await auditar(db, "suspension_automatica_impago", c.id, objeto, `Gracia de ${gracia} días vencida; beneficios Premium desactivados, ficha básica conservada`, at);
        await correo(env, db, c.id, "suspension", `suspension-aplicada-${objeto}`, {}, objeto, at);
      } catch (err) {
        /* Un fallo (p. ej. la barrera de la base ante un perfil protegido) no detiene la revisión de las demás. */
        out.omitidas++;
        await auditar(db, "suspension_error", c.id, objeto, String((err && err.message) || "error").slice(0, 120), at);
      }
    }
  }

  /* 2. Seguimiento de episodios abiertos (siempre, con el interruptor apagado también) */
  const { results: abiertos } = await db
    .prepare(
      `SELECT b.stripe_subscription_id AS sub, b.episode, b.membership_id, b.status AS b_status, b.suspended_at,
              s.status AS sub_status, s.first_failed_at, m.status AS m_status, m.plan
       FROM billing_suspensions b
       LEFT JOIN billing_subscriptions s ON s.stripe_subscription_id = b.stripe_subscription_id
       LEFT JOIN business_memberships m ON m.id = b.membership_id
       WHERE b.status IN ('avisada', 'suspendida')`
    )
    .all();
  for (const e of abiertos || []) {
    const objeto = `${e.sub}@${e.episode}`;
    const cerrar = async (motivo) => {
      const r = await db.prepare("UPDATE billing_suspensions SET status = 'cerrada', closed_at = ?, closed_reason = ?, updated_at = ? WHERE stripe_subscription_id = ? AND episode = ? AND status = ?").bind(at, motivo, at, e.sub, e.episode, e.b_status).run();
      if (cambios(r)) {
        out.cerradas++;
        await auditar(db, e.b_status === "suspendida" ? "suspension_cerrada" : "aviso_cerrado", e.membership_id, objeto, motivo, at);
      }
    };
    const pagado = e.sub_status === "active" && !e.first_failed_at;
    const otroEpisodio = e.first_failed_at && e.first_failed_at !== e.episode;
    if (e.b_status === "avisada") {
      if (pagado || otroEpisodio) await cerrar("pago_regularizado_antes_de_suspender");
      else if (["canceled", "incomplete_expired"].includes(e.sub_status)) await cerrar("suscripcion_cancelada");
      continue;
    }
    /* suspendida */
    if (e.m_status === "retirada") { await cerrar("membresia_retirada"); continue; }
    if (["canceled", "incomplete_expired"].includes(e.sub_status)) { await cerrar("suscripcion_cancelada: proponer retirar a ficha gratuita"); continue; }
    if (!pagado) continue;
    /* ¿Alguien tocó la membresía después de la suspensión automática? */
    /* Cuenta cualquier cambio de estado o anotación humana posterior; las notas
       automáticas («sistema», «stripe», p. ej. del mes 13) no cuentan. */
    const susp = await db.prepare("SELECT id FROM membership_events WHERE membership_id = ? AND action = 'suspension_automatica_impago' AND actor = ? ORDER BY id DESC LIMIT 1").bind(e.membership_id, ACTOR).first();
    const posteriores = susp
      ? await db.prepare("SELECT COUNT(*) AS n FROM membership_events WHERE membership_id = ? AND id > ? AND (to_status IS NOT NULL OR actor NOT IN ('sistema', 'stripe', ?))").bind(e.membership_id, susp.id, ACTOR).first()
      : null;
    const tocadaAMano = e.m_status !== "suspendida" || !susp || (posteriores && posteriores.n > 0);
    if (tocadaAMano) { await cerrar("membresia_cambiada_a_mano: sin reactivacion automatica"); continue; }
    if (e.plan !== "PREMIUM_PAID") { await cerrar("plan_cambiado"); continue; }
    const holds = await bloqueosActivos(db, e.membership_id);
    if (holds.length) {
      out.bloqueadas++;
      await auditar(db, "reactivacion_bloqueada", e.membership_id, objeto, holds.map((h) => h.kind).join(", "), at);
      continue; /* se reactivará cuando se levante el bloqueo */
    }
    const detalleR = `Pago regularizado (${objeto}). Beneficios Premium reactivados.`;
    const r = await db.batch([
      db
        .prepare(
          `UPDATE business_memberships SET status = 'activa', updated_at = ?, updated_by = ? WHERE id = ? AND status = 'suspendida' AND plan = 'PREMIUM_PAID'
           AND EXISTS (SELECT 1 FROM billing_suspensions WHERE stripe_subscription_id = ? AND episode = ? AND status = 'suspendida')
           AND NOT EXISTS (SELECT 1 FROM membership_holds WHERE membership_id = ? AND released_at IS NULL)`
        )
        .bind(at, ACTOR, e.membership_id, e.sub, e.episode, e.membership_id),
      db
        .prepare("UPDATE billing_suspensions SET status = 'reactivada', reactivated_at = ?, updated_at = ? WHERE stripe_subscription_id = ? AND episode = ? AND status = 'suspendida' AND EXISTS (SELECT 1 FROM business_memberships WHERE id = ? AND status = 'activa' AND updated_by = ? AND updated_at = ?)")
        .bind(at, at, e.sub, e.episode, e.membership_id, ACTOR, at),
      db
        .prepare("INSERT INTO membership_events (membership_id, at, actor, action, from_status, to_status, detail) SELECT ?, ?, ?, 'reactivacion_automatica_pago', 'suspendida', 'activa', ? WHERE EXISTS (SELECT 1 FROM billing_suspensions WHERE stripe_subscription_id = ? AND episode = ? AND status = 'reactivada' AND reactivated_at = ?) AND NOT EXISTS (SELECT 1 FROM membership_events WHERE membership_id = ? AND action = 'reactivacion_automatica_pago' AND detail = ?)")
        .bind(e.membership_id, at, ACTOR, detalleR, e.sub, e.episode, at, e.membership_id, detalleR),
    ]);
    if (!cambios(r[1])) continue;
    out.reactivadas++;
    await auditar(db, "reactivacion_automatica_pago", e.membership_id, objeto, "Pago regularizado; beneficios Premium reactivados", at);
    await correo(env, db, e.membership_id, "reactivacion", `suspension-reactivada-${objeto}`, {}, objeto, at);
  }
  return out;
}

/* ---------- Bloqueos (panel; requiere permiso de facturación) ---------- */
export async function crearBloqueo(db, { membershipId, kind, reason, actor, now = new Date() }) {
  if (!MEM_RE.test(String(membershipId || ""))) throw Object.assign(new Error("no_existe"), { code: "no_existe" });
  if (!HOLD_KINDS.includes(kind)) throw Object.assign(new Error("tipo_bloqueo"), { code: "tipo_bloqueo" });
  const motivo = String(reason || "").trim().slice(0, 300);
  if (motivo.length < 5) throw Object.assign(new Error("motivo"), { code: "motivo" });
  const m = await db.prepare("SELECT id FROM business_memberships WHERE id = ?").bind(membershipId).first();
  if (!m) throw Object.assign(new Error("no_existe"), { code: "no_existe" });
  const at = now.toISOString();
  const r = await db.prepare("INSERT OR IGNORE INTO membership_holds (membership_id, kind, reason, created_at, created_by) VALUES (?, ?, ?, ?, ?)").bind(membershipId, kind, motivo, at, actor).run();
  if (!cambios(r)) throw Object.assign(new Error("ya_bloqueada"), { code: "ya_bloqueada" });
  await db.prepare("INSERT INTO billing_audit (at, actor, action, membership_id, object_id, detail) VALUES (?, ?, 'bloqueo_creado', ?, ?, ?)").bind(at, actor, membershipId, kind, motivo).run();
  return { ok: true };
}
export async function levantarBloqueo(db, { membershipId, kind, actor, now = new Date() }) {
  if (!HOLD_KINDS.includes(kind)) throw Object.assign(new Error("tipo_bloqueo"), { code: "tipo_bloqueo" });
  const at = now.toISOString();
  const r = await db.prepare("UPDATE membership_holds SET released_at = ?, released_by = ? WHERE membership_id = ? AND kind = ? AND released_at IS NULL").bind(at, actor, membershipId, kind).run();
  if (!cambios(r)) throw Object.assign(new Error("sin_bloqueo"), { code: "sin_bloqueo" });
  await db.prepare("INSERT INTO billing_audit (at, actor, action, membership_id, object_id, detail) VALUES (?, ?, 'bloqueo_levantado', ?, ?, NULL)").bind(at, actor, membershipId, kind).run();
  return { ok: true };
}

/* ---------- Resumen para el panel ---------- */
export async function resumenSuspension(db) {
  if (!(await tablasSuspension(db))) return null;
  const cfg = await settings(db);
  const q = (sql) => db.prepare(sql).all().then((r) => r.results || []);
  return {
    activa: cfg.suspension_automatica === 1,
    aviso_dias: cfg.suspension_aviso_dias,
    episodios: await q(
      `SELECT b.stripe_subscription_id, b.episode, b.membership_id, m.business_name, b.status, b.notice_sent_at, b.suspended_at, b.reactivated_at, b.closed_at, b.closed_reason,
              (SELECT GROUP_CONCAT(kind) FROM membership_holds h WHERE h.membership_id = b.membership_id AND h.released_at IS NULL) AS bloqueos
       FROM billing_suspensions b LEFT JOIN business_memberships m ON m.id = b.membership_id
       ORDER BY b.updated_at DESC LIMIT 50`
    ),
    bloqueos: await q("SELECT h.membership_id, m.business_name, h.kind, h.reason, h.created_at, h.created_by FROM membership_holds h LEFT JOIN business_memberships m ON m.id = h.membership_id WHERE h.released_at IS NULL ORDER BY h.created_at DESC"),
  };
}
