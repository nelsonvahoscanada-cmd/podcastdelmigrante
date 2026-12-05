-- =====================================================================
-- 0008_fidelidad_mes13.sql — Beneficio de fidelidad «mes 13 gratuito» y
-- registro de disputas. Base «podcastdelmigrante-directorio».
--
-- ESTADO: solo para la base de PRUEBAS. NO aplicar en producción sin
-- autorización expresa y sin respaldo previo (docs/pagos-migracion-produccion.md).
--
-- Migración NO destructiva: solo CREATE TABLE / INDEX / TRIGGER IF NOT EXISTS
-- y un valor inicial con INSERT OR IGNORE. No modifica ni borra ninguna tabla
-- ni fila existente. Repetirla no tiene efecto. Requiere 0006 (y 0007).
--
-- Regla comercial (decisión de la dirección, 05-12-2026):
--   Perfil Empresarial Premium, $24.99 CAD al mes, cobro inmediato al
--   contratar. Meses 1 a 12 pagados; el mes 13 es gratuito una sola vez por
--   contratación (suscripción de Stripe) después de 12 mensualidades
--   ELEGIBLES pagadas. Sin prueba gratuita inicial ni factura inicial de $0.
-- =====================================================================

-- Mensualidades pagadas necesarias para el beneficio (configurable; 12).
INSERT OR IGNORE INTO billing_settings (key, value, updated_at, updated_by) VALUES
  ('loyalty_required_payments', '12', '2026-12-05T00:00:00Z', 'migracion-0008');

-- Un beneficio como máximo por contratación (stripe_subscription_id único).
--   pendiente  decidido en D1; falta aplicarlo en Stripe (se reintenta)
--   aplicado   cupón del 100 % («una vez») puesto en la suscripción: la
--              próxima factura mensual será de $0
--   consumido  la factura de $0 del mes gratuito se emitió (comprobante)
--   anulado    retirado ANTES de consumirse (p. ej. una mensualidad dejó de
--              ser elegible por devolución o disputa); puede volver a
--              concederse en la misma fila si se completan 12 de nuevo
CREATE TABLE IF NOT EXISTS billing_loyalty (
  stripe_subscription_id  TEXT PRIMARY KEY,
  membership_id           TEXT NOT NULL,
  status                  TEXT NOT NULL CHECK (status IN ('pendiente','aplicado','consumido','anulado')),
  eligible_count          INTEGER NOT NULL,
  eligible_invoices       TEXT,            -- JSON: facturas que justificaron la concesión
  coupon_id               TEXT,
  granted_at              TEXT NOT NULL,
  applied_at              TEXT,
  free_invoice_id         TEXT,            -- factura de $0 del mes gratuito
  consumed_at             TEXT,
  voided_at               TEXT,
  void_reason             TEXT,
  livemode                INTEGER NOT NULL DEFAULT 0 CHECK (livemode IN (0, 1)),
  created_at              TEXT NOT NULL,
  updated_at              TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_billing_loyalty_membership ON billing_loyalty (membership_id);

-- Disputas (contracargos): una mensualidad con disputa abierta o perdida no
-- es elegible; con disputa ganada vuelve a serlo.
CREATE TABLE IF NOT EXISTS billing_disputes (
  stripe_dispute_id   TEXT PRIMARY KEY,
  charge_id           TEXT,
  stripe_invoice_id   TEXT,
  membership_id       TEXT,
  amount              INTEGER,
  currency            TEXT,
  status              TEXT,                -- warning_needs_response, needs_response, under_review, won, lost…
  reason              TEXT,
  livemode            INTEGER NOT NULL DEFAULT 0 CHECK (livemode IN (0, 1)),
  stripe_created      INTEGER,
  created_at          TEXT NOT NULL,
  updated_at          TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_billing_disputes_invoice ON billing_disputes (stripe_invoice_id);
CREATE INDEX IF NOT EXISTS idx_billing_disputes_charge ON billing_disputes (charge_id);

-- Protección: el beneficio solo existe para membresías Premium de PAGO, nunca
-- para cortesías, fundadores ni perfiles institucionales (mismas reglas que
-- los triggers de 0006).
CREATE TRIGGER IF NOT EXISTS trg_billing_loyalty_guard
BEFORE INSERT ON billing_loyalty
BEGIN
  SELECT RAISE(ABORT, 'beneficio no permitido: la membresia no es Premium de pago')
  WHERE NOT EXISTS (SELECT 1 FROM business_memberships m WHERE m.id = NEW.membership_id AND m.plan = 'PREMIUM_PAID');
  SELECT RAISE(ABORT, 'beneficio no permitido: perfil protegido')
  WHERE EXISTS (SELECT 1 FROM business_memberships m JOIN billing_protected p ON p.business_id = m.business_id
                WHERE m.id = NEW.membership_id);
END;

-- Reversión (solo antes de conceder beneficios reales; borra su registro):
--   DROP TRIGGER IF EXISTS trg_billing_loyalty_guard;
--   DROP TABLE IF EXISTS billing_disputes;
--   DROP TABLE IF EXISTS billing_loyalty;
--   DELETE FROM billing_settings WHERE key = 'loyalty_required_payments';
