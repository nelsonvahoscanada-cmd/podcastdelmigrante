/*
  Suspensión automática del Perfil Premium por impago (migración 0009,
  functions/_lib/suspension.js). Sin red: SQLite real con todas las
  migraciones y Resend simulado.
  node --test tests/pagos-suspension.test.mjs
*/
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { fakeD1 } from "./helpers/fake-cloudflare.mjs";
import { fakeStripe, installStripeFetch } from "./helpers/fake-stripe.mjs";
import * as P from "../functions/_lib/pagos.js";
import * as SU from "../functions/_lib/suspension.js";

const H = 3600000;
const D = 24 * H;
const T0 = new Date("2027-03-01T12:00:00.000Z"); /* inicio de la gracia (first_failed_at) */
const en = (dias, horas = 0) => new Date(T0.getTime() + dias * D + horas * H);
let S, restore, env, db;
const run = (sql, ...a) => db._db.prepare(sql).run(...a);
const row = (sql, ...a) => db._db.prepare(sql).get(...a);
const rows = (sql, ...a) => db._db.prepare(sql).all(...a);
const n = (sql, ...a) => row(sql, ...a).n;
const estado = (mid) => row("SELECT status FROM business_memberships WHERE id = ?", mid).status;
const correos = () => S.emails.map((e) => e.body.subject);

beforeEach(() => {
  S = fakeStripe();
  restore = installStripeFetch(S);
  db = fakeD1();
  env = { PAGOS_DB: db, RESEND_API_KEY: "re_prueba", MAIL_FROM: "Pagos <pagos@example.com>", RESEND_API_URL: "https://resend.test/emails", STRIPE_PORTAL_LOGIN_URL: "https://billing.stripe.com/p/login/test_x" };
  run("UPDATE billing_settings SET value = '1' WHERE key = 'suspension_automatica'");
});
afterEach(() => restore());

let seq = 0;
function premium({ businessId = null, status = "activa", subStatus = "past_due", failedAt = T0.toISOString(), email = "cliente@example.com" } = {}) {
  seq++;
  const mid = `MEM-20270101-SUSP${"ABCDEFGHJK"[seq % 10]}${"23456789"[seq % 8]}`;
  const app = `SOL-20270101-SUSP${String(seq).padStart(2, "0")}`;
  const sub = `sub_susp_${seq}`;
  const now = "2027-01-01T00:00:00.000Z";
  run("INSERT INTO business_memberships (id, plan, status, business_name, application_id, business_id, created_at, updated_at) VALUES (?, 'PREMIUM_PAID', 'en_revision', ?, ?, ?, ?, ?)", mid, `Negocio ${seq}`, app, businessId, now, now);
  run("INSERT INTO billing_payment_links (id, membership_id, application_id, business_name, email, token_sha256, status, created_at, created_by, expires_at) VALUES (?, ?, ?, ?, ?, ?, 'usado', ?, 'prueba', ?)", `PAY-20270101-SUS${"ABCDEFGHJK"[seq % 10]}${"23456789"[seq % 8]}${"ABCDEFGHJK"[(seq * 3) % 10]}`, mid, app, `Negocio ${seq}`, email, "h" + seq, now, now);
  run("INSERT INTO billing_subscriptions (stripe_subscription_id, membership_id, stripe_customer_id, status, first_failed_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)", sub, mid, "cus_" + seq, subStatus, failedAt, now, now);
  run("UPDATE business_memberships SET status = ? WHERE id = ?", status, mid);
  return { mid, sub };
}
const revisar = (ahora) => SU.revisionGracia(env, db, { ahora });
const pagar = (sub) => run("UPDATE billing_subscriptions SET status = 'active', first_failed_at = NULL WHERE stripe_subscription_id = ?", sub);

test("migración 0009: aditiva, interruptor APAGADO por defecto y ajustes con límites", async () => {
  const limpio = fakeD1();
  const cfg = await P.settings(limpio);
  assert.equal(cfg.suspension_automatica, 0);
  assert.equal(cfg.suspension_aviso_dias, 2);
  assert.ok(await SU.tablasSuspension(limpio));
  await assert.rejects(P.actualizarAjuste(limpio, { key: "suspension_automatica", value: 2, actor: "a@example.com" }), /fuera_de_rango/);
  await assert.rejects(P.actualizarAjuste(limpio, { key: "suspension_aviso_dias", value: 7, actor: "a@example.com" }), /fuera_de_rango/);
  const r = await P.actualizarAjuste(limpio, { key: "suspension_automatica", value: 1, actor: "a@example.com" });
  assert.equal(r.value, 1);
  assert.equal(limpio._db.prepare("SELECT COUNT(*) n FROM billing_audit WHERE action = 'ajuste' AND object_id = 'suspension_automatica'").get().n, 1);
});

test("interruptor apagado: ni avisa ni suspende", async () => {
  run("UPDATE billing_settings SET value = '0' WHERE key = 'suspension_automatica'");
  const { mid } = premium();
  const r = await revisar(en(10));
  assert.equal(r.activa, false);
  assert.equal(estado(mid), "activa");
  assert.equal(S.emails.length, 0);
  assert.equal(n("SELECT COUNT(*) n FROM billing_suspensions"), 0);
});

test("ciclo completo: aviso 2 días antes → suspensión al vencer los 7 días → reactivación al pagar; un correo de cada tipo", async () => {
  const { mid, sub } = premium();
  assert.deepEqual(await revisar(en(4, 23)), { activa: true, avisos: 0, suspendidas: 0, reactivadas: 0, cerradas: 0, omitidas: 0, bloqueadas: 0 });
  const r1 = await revisar(en(5, 1));
  assert.equal(r1.avisos, 1);
  assert.equal(estado(mid), "activa");
  assert.match(correos()[0], /^Aviso/);
  assert.match(S.emails[0].body.html, /8 de marzo de 2027/); /* fin de la gracia: 1 de marzo + 7 días */
  assert.equal(S.emails[0].headers["Idempotency-Key"], `suspension-aviso-${sub}@${T0.toISOString()}`);
  /* Repetir dentro de la gracia no hace nada */
  await revisar(en(6));
  await revisar(en(6, 12));
  assert.equal(S.emails.length, 1);
  assert.equal(estado(mid), "activa");
  /* Gracia vencida */
  const r2 = await revisar(en(7, 1));
  assert.equal(r2.suspendidas, 1);
  assert.equal(estado(mid), "suspendida");
  assert.match(correos()[1], /suspendido/);
  assert.equal(row("SELECT updated_by FROM business_memberships WHERE id = ?", mid).updated_by, SU.ACTOR);
  const ev = row("SELECT actor, action, from_status, to_status FROM membership_events WHERE membership_id = ? ORDER BY id DESC LIMIT 1", mid);
  assert.deepEqual({ ...ev }, { actor: SU.ACTOR, action: "suspension_automatica_impago", from_status: "activa", to_status: "suspendida" });
  /* Revisiones repetidas: nada duplicado */
  for (const h of [2, 3, 30]) await revisar(en(7, h));
  assert.equal(S.emails.length, 2);
  assert.equal(n("SELECT COUNT(*) n FROM membership_events WHERE membership_id = ? AND action = 'suspension_automatica_impago'", mid), 1);
  /* Pago regularizado (los reintentos de Stripe o una tarjeta nueva) */
  pagar(sub);
  const r3 = await revisar(en(9));
  assert.equal(r3.reactivadas, 1);
  assert.equal(estado(mid), "activa");
  assert.match(correos()[2], /activo de nuevo/);
  await revisar(en(9, 1));
  assert.equal(S.emails.length, 3);
  assert.equal(row("SELECT status FROM billing_suspensions WHERE stripe_subscription_id = ?", sub).status, "reactivada");
  const acciones = rows("SELECT action FROM billing_audit WHERE membership_id = ? ORDER BY id", mid).map((a) => a.action);
  assert.deepEqual(acciones, ["aviso_suspension_impago", "suspension_automatica_impago", "reactivacion_automatica_pago"]);
});

test("pago regularizado durante la gracia: no hay suspensión y el aviso se cierra", async () => {
  const { mid, sub } = premium();
  await revisar(en(5, 1));
  pagar(sub);
  const r = await revisar(en(7, 2));
  assert.equal(r.cerradas, 1);
  assert.equal(estado(mid), "activa");
  assert.equal(row("SELECT closed_reason FROM billing_suspensions WHERE stripe_subscription_id = ?", sub).closed_reason, "pago_regularizado_antes_de_suspender");
  assert.equal(S.emails.length, 1);
});

test("nunca sin aviso previo: si el aviso no salió a tiempo, se suspende al menos 24 h después", async () => {
  const { mid } = premium();
  const r1 = await revisar(en(9)); /* el cron o el interruptor llegaron tarde */
  assert.equal(r1.avisos, 1);
  assert.equal(estado(mid), "activa");
  assert.match(S.emails[0].body.html, /11 de marzo de 2027/); /* ahora + 24 h, no una fecha ya pasada */
  await revisar(en(9, 23));
  assert.equal(estado(mid), "activa");
  const r2 = await revisar(en(10, 1));
  assert.equal(r2.suspendidas, 1);
  assert.equal(estado(mid), "suspendida");
});

test("protección absoluta: fundador, cortesía, institucional y cortesía PREMIUM_GIFT nunca se suspenden", async () => {
  const casos = [];
  for (const [biz, reason] of [["BIZ-901", "fundador"], ["BIZ-902", "cortesia"], ["BIZ-903", "institucional"]]) {
    const p = premium({ businessId: biz });
    run("INSERT INTO billing_protected (business_id, reason, added_at, added_by) VALUES (?, ?, '2027-01-02T00:00:00Z', 'prueba')", biz, reason); /* protegido después de contratar */
    casos.push(p);
  }
  const g = premium({ businessId: "BIZ-904" });
  run("INSERT INTO business_memberships (id, plan, status, business_name, business_id, created_at, updated_at) VALUES ('MEM-20270101-GIFT22', 'PREMIUM_GIFT', 'activa', 'Regalo', 'BIZ-904', '2027-01-01', '2027-01-01')");
  casos.push(g);
  for (const h of [5, 8, 12]) await revisar(en(h, 1));
  for (const c of casos) assert.equal(estado(c.mid), "activa");
  assert.equal(n("SELECT COUNT(*) n FROM billing_suspensions"), 0);
  assert.equal(S.emails.length, 0);
  assert.equal(n("SELECT COUNT(*) n FROM billing_audit WHERE action = 'suspension_omitida' AND detail = 'protegida'"), 4);
  /* Barreras de la base de datos (aunque el código fallara) */
  assert.throws(() => run("INSERT INTO billing_suspensions (stripe_subscription_id, episode, membership_id, status, created_at, updated_at) VALUES (?, 'x', ?, 'avisada', 'x', 'x')", casos[0].sub, casos[0].mid), /perfil protegido/);
  assert.throws(() => run("UPDATE business_memberships SET status = 'suspendida', updated_by = 'sistema:impago' WHERE id = ?", casos[0].mid), /perfil protegido/);
  assert.throws(() => run("UPDATE business_memberships SET status = 'suspendida', updated_by = 'sistema:impago' WHERE id = ?", g.mid), /perfil protegido/);
  /* Un administrador sí puede suspender a mano (otra vía, otro actor) */
  run("UPDATE business_memberships SET status = 'suspendida', updated_by = 'admin@example.com' WHERE id = ?", casos[0].mid);
});

test("solo Premium de pago ACTIVA: en revisión o ya suspendida a mano no se toca", async () => {
  const a = premium({ status: "en_revision" });
  const b = premium({ status: "suspendida" });
  await revisar(en(5, 1));
  await revisar(en(8));
  assert.equal(estado(a.mid), "en_revision");
  assert.equal(estado(b.mid), "suspendida");
  assert.equal(n("SELECT COUNT(*) n FROM billing_suspensions"), 0);
  assert.equal(S.emails.length, 0);
});

test("bloqueo editorial o de seguridad: impide la reactivación automática hasta que se levanta", async () => {
  const { mid, sub } = premium();
  await revisar(en(5, 1));
  await revisar(en(7, 1));
  await SU.crearBloqueo(db, { membershipId: mid, kind: "seguridad", reason: "Revisión de contenido denunciado", actor: "admin@example.com" });
  await assert.rejects(SU.crearBloqueo(db, { membershipId: mid, kind: "seguridad", reason: "Otra vez lo mismo", actor: "admin@example.com" }), /ya_bloqueada/);
  pagar(sub);
  const r1 = await revisar(en(8));
  assert.equal(r1.bloqueadas, 1);
  assert.equal(estado(mid), "suspendida");
  await revisar(en(8, 1));
  assert.equal(n("SELECT COUNT(*) n FROM billing_audit WHERE action = 'reactivacion_bloqueada'"), 1);
  await SU.levantarBloqueo(db, { membershipId: mid, kind: "seguridad", actor: "admin@example.com" });
  const r2 = await revisar(en(8, 2));
  assert.equal(r2.reactivadas, 1);
  assert.equal(estado(mid), "activa");
  assert.equal(n("SELECT COUNT(*) n FROM membership_holds WHERE membership_id = ?", mid), 1, "el bloqueo se levanta, no se borra");
  assert.deepEqual(rows("SELECT action FROM billing_audit WHERE action LIKE 'bloqueo_%' ORDER BY id").map((x) => x.action), ["bloqueo_creado", "bloqueo_levantado"]);
});

test("suspensión cambiada a mano después: nunca se reactiva sola", async () => {
  const { mid, sub } = premium();
  await revisar(en(5, 1));
  await revisar(en(7, 1));
  /* Un administrador interviene (p. ej. reactiva y vuelve a suspender por otro motivo) */
  run("INSERT INTO membership_events (membership_id, at, actor, action, from_status, to_status, detail) VALUES (?, ?, 'admin@example.com', 'suspender', 'activa', 'suspendida', 'Motivo editorial')", mid, en(7, 5).toISOString());
  pagar(sub);
  const r = await revisar(en(8));
  assert.equal(r.cerradas, 1);
  assert.equal(estado(mid), "suspendida");
  assert.match(row("SELECT closed_reason FROM billing_suspensions WHERE stripe_subscription_id = ?", sub).closed_reason, /cambiada_a_mano/);
});

test("notas automáticas posteriores (p. ej. del mes 13) no bloquean la reactivación", async () => {
  const { mid, sub } = premium();
  await revisar(en(5, 1));
  await revisar(en(7, 1));
  run("INSERT INTO membership_events (membership_id, at, actor, action, detail) VALUES (?, ?, 'sistema', 'nota', 'Nota automática')", mid, en(7, 3).toISOString());
  pagar(sub);
  assert.equal((await revisar(en(8))).reactivadas, 1);
  assert.equal(estado(mid), "activa");
});

test("suscripción cancelada (reintentos agotados) o membresía retirada: queda suspendida y el episodio se cierra", async () => {
  const a = premium();
  const b = premium();
  await revisar(en(5, 1));
  await revisar(en(7, 1));
  run("UPDATE billing_subscriptions SET status = 'canceled' WHERE stripe_subscription_id = ?", a.sub);
  run("UPDATE business_memberships SET status = 'retirada', withdrawn_to = 'FREE' WHERE id = ?", b.mid);
  const r = await revisar(en(15));
  assert.equal(r.cerradas, 2);
  assert.equal(estado(a.mid), "suspendida");
  assert.equal(estado(b.mid), "retirada");
  assert.match(row("SELECT closed_reason FROM billing_suspensions WHERE stripe_subscription_id = ?", a.sub).closed_reason, /suscripcion_cancelada/);
});

test("apagar el interruptor no deja a nadie suspendido: la reactivación sigue funcionando", async () => {
  const { mid, sub } = premium();
  await revisar(en(5, 1));
  await revisar(en(7, 1));
  run("UPDATE billing_settings SET value = '0' WHERE key = 'suspension_automatica'");
  pagar(sub);
  assert.equal((await revisar(en(8))).reactivadas, 1);
  assert.equal(estado(mid), "activa");
});

test("un segundo impago es otro episodio: nuevo aviso y nueva suspensión, sin mezclarse con el anterior", async () => {
  const { mid, sub } = premium();
  await revisar(en(5, 1));
  await revisar(en(7, 1));
  pagar(sub);
  await revisar(en(8));
  const t2 = en(40).toISOString();
  run("UPDATE billing_subscriptions SET status = 'past_due', first_failed_at = ? WHERE stripe_subscription_id = ?", t2, sub);
  await revisar(en(45, 1));
  await revisar(en(47, 1));
  assert.equal(estado(mid), "suspendida");
  assert.equal(n("SELECT COUNT(*) n FROM billing_suspensions WHERE stripe_subscription_id = ?", sub), 2);
  assert.equal(S.emails.length, 5);
});

test("concurrencia: dos revisiones simultáneas producen una sola suspensión y un solo correo", async () => {
  const { mid } = premium();
  await revisar(en(5, 1));
  const [a, b] = await Promise.all([revisar(en(7, 1)), revisar(en(7, 1))]);
  assert.equal(a.suspendidas + b.suspendidas, 1);
  assert.equal(estado(mid), "suspendida");
  assert.equal(S.emails.filter((e) => /suspendido/.test(e.body.subject)).length, 1);
  assert.equal(n("SELECT COUNT(*) n FROM membership_events WHERE membership_id = ? AND action = 'suspension_automatica_impago'", mid), 1);
});

test("correo: sin Resend configurado el cambio se hace igual y queda auditado; nunca se borra ningún dato", async () => {
  delete env.RESEND_API_KEY;
  const { mid } = premium();
  const antes = n("SELECT COUNT(*) n FROM billing_payment_links") + n("SELECT COUNT(*) n FROM billing_subscriptions") + n("SELECT COUNT(*) n FROM business_memberships");
  await revisar(en(5, 1));
  await revisar(en(7, 1));
  assert.equal(estado(mid), "suspendida");
  assert.equal(n("SELECT COUNT(*) n FROM billing_audit WHERE action LIKE 'correo_%_no_enviado'"), 2);
  assert.equal(n("SELECT COUNT(*) n FROM billing_payment_links") + n("SELECT COUNT(*) n FROM billing_subscriptions") + n("SELECT COUNT(*) n FROM business_memberships"), antes);
});

test("sin la migración 0009 la revisión no hace nada", async () => {
  db._db.exec("DROP TABLE membership_holds");
  const r = await revisar(en(8));
  assert.equal(r.omitida, "sin_migracion_0009");
});

test("textos del correo: español e inglés, sin datos de tarjeta, con el portal", () => {
  for (const t of ["aviso", "suspension", "reactivacion"]) {
    const c = SU.textoCorreo(t, { negocio: "Café <b>Sol</b>", limite: "2027-03-08T12:00:00.000Z", portal: "https://billing.stripe.com/p/login/x" });
    assert.match(c.html, /lang="en"/);
    assert.match(c.html, /Café &lt;b&gt;Sol&lt;\/b&gt;/);
    assert.match(c.html, /billing\.stripe\.com/);
    assert.doesNotMatch(c.html, /4242|tarjeta terminada/);
  }
});
