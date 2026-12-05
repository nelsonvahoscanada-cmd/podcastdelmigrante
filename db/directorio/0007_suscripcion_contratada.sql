-- 0007 — Una sola suscripción CONTRATADA por membresía (no cuenta los intentos)
-- ===========================================================================
-- Motivo (prueba de extremo a extremo DEMTS3, 28-11-2026): cuando el primer
-- cobro falla, Stripe Checkout deja la suscripción en «incomplete». El índice
-- de 0006 la contaba como vigente e impedía registrar una contratación nueva
-- y pagada en otra sesión de Checkout.
--
-- Solo cambia un ÍNDICE: no borra ni modifica ninguna fila, no toca los
-- triggers de protección (cortesías, fundadores, BIZ-001 a BIZ-005).
--
-- Sin ventana desprotegida y sin transacción explícita (D1 no admite BEGIN):
--   1) se CREA primero el índice nuevo (más permisivo, pero cubre todos los
--      estados contratados), con OTRO nombre,
--   2) después se ELIMINA el antiguo.
-- En todo momento existe al menos un índice que impide dos suscripciones
-- contratadas para la misma membresía. Repetible: IF NOT EXISTS / IF EXISTS.
-- Si se interrumpe entre 1 y 2, ambos índices conviven (comportamiento
-- antiguo, seguro), basta con volver a ejecutar el archivo.
--
-- Instalaciones nuevas: 0006 y después 0007 (mismo resultado). La 0006 no se
-- modifica: ya está aplicada en la base de pruebas.
CREATE UNIQUE INDEX IF NOT EXISTS idx_billing_subs_one_contracted ON billing_subscriptions (membership_id)
  WHERE status IN ('trialing','active','past_due','unpaid','paused');
DROP INDEX IF EXISTS idx_billing_subs_one_live;

-- Reversión (solo si ninguna membresía tiene a la vez un intento «incomplete»
-- y una suscripción contratada, si la tiene, CREATE falla sin cambiar nada y
-- se mantiene el índice nuevo):
--   CREATE UNIQUE INDEX IF NOT EXISTS idx_billing_subs_one_live ON billing_subscriptions (membership_id)
--     WHERE status IN ('incomplete','trialing','active','past_due','unpaid','paused');
--   DROP INDEX IF EXISTS idx_billing_subs_one_contracted;
