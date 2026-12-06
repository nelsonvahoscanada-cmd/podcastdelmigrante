-- =====================================================================
-- 0009_suspension_impago.sql — Suspensión automática del Perfil Premium por
-- impago (después del período de gracia) y bloqueos administrativos que
-- impiden la reactivación automática. Base «podcastdelmigrante-directorio».
--
-- ESTADO: solo para la base de PRUEBAS. NO aplicar en producción sin
-- autorización expresa y sin respaldo previo (docs/pagos-migracion-produccion.md).
--
-- Migración NO destructiva: solo CREATE TABLE / INDEX IF NOT EXISTS y valores
-- iniciales con INSERT OR IGNORE. No modifica ni borra ninguna tabla ni fila
-- existente. Repetirla no tiene efecto. Requiere 0005 a 0008.
--
-- Regla comercial (condición n.º 12, aprobada preliminarmente el 06-12-2026):
--   al vencer los días de gracia sin pago se desactivan los beneficios
--   Premium (membresía «suspendida») y la empresa conserva su ficha básica;
--   al regularizar el pago se reactiva sola, salvo bloqueo manual, editorial o
--   de seguridad. Nunca a fundadores, cortesías ni institucionales.
-- =====================================================================

-- Interruptor administrativo: DESACTIVADO por defecto (0 = apagado, 1 = encendido).
-- Días antes del fin de la gracia en que se avisa al empresario (2 por defecto).
INSERT OR IGNORE INTO billing_settings (key, value, updated_at, updated_by) VALUES
  ('suspension_automatica', '0', '2026-12-06T00:00:00Z', 'migracion-0009'),
  ('suspension_aviso_dias', '2', '2026-12-06T00:00:00Z', 'migracion-0009');

-- Un registro por EPISODIO de impago (suscripción + inicio de la gracia):
-- impide avisos, suspensiones o reactivaciones duplicadas.
--   avisada     aviso previo enviado (o intentado); aún dentro de la gracia
--   suspendida  membresía pasada de «activa» a «suspendida» por este sistema
--   reactivada  pago regularizado: membresía devuelta a «activa» por este sistema
--   cerrada     episodio terminado sin reactivación automática (pago regularizado
--               antes de suspender, suscripción cancelada, membresía retirada o
--               cambiada a mano)
CREATE TABLE IF NOT EXISTS billing_suspensions (
  stripe_subscription_id  TEXT NOT NULL,
  episode                 TEXT NOT NULL,     -- billing_subscriptions.first_failed_at del impago
  membership_id           TEXT NOT NULL,
  status                  TEXT NOT NULL CHECK (status IN ('avisada','suspendida','reactivada','cerrada')),
  notice_sent_at          TEXT,
  suspended_at            TEXT,
  reactivated_at          TEXT,
  closed_at               TEXT,
  closed_reason           TEXT,
  created_at              TEXT NOT NULL,
  updated_at              TEXT NOT NULL,
  PRIMARY KEY (stripe_subscription_id, episode)
);
CREATE INDEX IF NOT EXISTS idx_billing_suspensions_membership ON billing_suspensions (membership_id, status);

-- Bloqueos que impiden la REACTIVACIÓN automática (no suspenden por sí solos).
-- Se levantan, nunca se borran: released_at conserva la trazabilidad.
CREATE TABLE IF NOT EXISTS membership_holds (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  membership_id  TEXT NOT NULL,
  kind           TEXT NOT NULL CHECK (kind IN ('manual','editorial','seguridad')),
  reason         TEXT NOT NULL,
  created_at     TEXT NOT NULL,
  created_by     TEXT NOT NULL,
  released_at    TEXT,
  released_by    TEXT
);
CREATE INDEX IF NOT EXISTS idx_membership_holds_active ON membership_holds (membership_id, released_at);
-- Como máximo un bloqueo activo de cada tipo por membresía
CREATE UNIQUE INDEX IF NOT EXISTS idx_membership_holds_one_active ON membership_holds (membership_id, kind) WHERE released_at IS NULL;

-- Protección absoluta (además de la del código): nunca un episodio de
-- suspensión ni una suspensión automática para fundadores, cortesías,
-- institucionales o membresías que no sean Premium de pago.
CREATE TRIGGER IF NOT EXISTS trg_billing_suspension_guard
BEFORE INSERT ON billing_suspensions
BEGIN
  SELECT RAISE(ABORT, 'suspension no permitida: la membresia no es Premium de pago')
  WHERE NOT EXISTS (SELECT 1 FROM business_memberships m WHERE m.id = NEW.membership_id AND m.plan = 'PREMIUM_PAID');
  SELECT RAISE(ABORT, 'suspension no permitida: perfil protegido')
  WHERE EXISTS (SELECT 1 FROM business_memberships m JOIN billing_protected p ON p.business_id = m.business_id WHERE m.id = NEW.membership_id)
     OR EXISTS (SELECT 1 FROM business_memberships m JOIN business_memberships g
                  ON g.plan = 'PREMIUM_GIFT' AND g.status <> 'retirada'
                 AND ((m.application_id IS NOT NULL AND g.application_id = m.application_id) OR (m.business_id IS NOT NULL AND g.business_id = m.business_id))
                WHERE m.id = NEW.membership_id);
END;

CREATE TRIGGER IF NOT EXISTS trg_membership_auto_suspension_guard
BEFORE UPDATE OF status ON business_memberships
WHEN NEW.updated_by = 'sistema:impago' AND NEW.status = 'suspendida'
BEGIN
  SELECT RAISE(ABORT, 'suspension no permitida: perfil protegido')
  WHERE OLD.plan <> 'PREMIUM_PAID'
     OR EXISTS (SELECT 1 FROM billing_protected p WHERE p.business_id = OLD.business_id)
     OR EXISTS (SELECT 1 FROM business_memberships g WHERE g.plan = 'PREMIUM_GIFT' AND g.status <> 'retirada'
                  AND ((OLD.application_id IS NOT NULL AND g.application_id = OLD.application_id) OR (OLD.business_id IS NOT NULL AND g.business_id = OLD.business_id)));
END;
