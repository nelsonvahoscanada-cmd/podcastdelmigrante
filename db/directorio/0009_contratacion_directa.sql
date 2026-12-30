-- =====================================================================
-- 0009 · Contratación directa de Miniweb Premium (CD-02)
-- Plan Maestro V1.0, sección 5.5. Migración ADITIVA:
--   solo ALTER TABLE … ADD COLUMN (nullable) y CREATE INDEX IF NOT EXISTS.
--   Sin UPDATE, DELETE ni DROP; no toca filas existentes ni tablas billing_*.
--
-- ESTADO: preparada y probada SOLO en local (D1 en memoria de las pruebas y
-- `wrangler d1 execute --local`). NO se ha ejecutado en ninguna base remota.
-- Ejecutarla en «directorio-test» o en producción requiere autorización
-- expresa de Dirección, con exportación previa de D1 y punto de time travel.
--
-- Mientras no esté aplicada, /contratar/enviar responde 503 («no disponible»)
-- sin escribir nada: la falta de estas columnas es un cierre seguro.
-- =====================================================================

-- Canal de la solicitud: 'directo' (contratación en línea). NULL = histórico
-- (formulario de solicitud y venta asistida), que sigue igual.
ALTER TABLE business_applications ADD COLUMN canal TEXT;
-- Idioma del formulario: 'es' | 'en'
ALTER TABLE business_applications ADD COLUMN lang TEXT;
-- Tipo de contratante: 'empresa' | 'profesional' | 'independiente' | 'persona'
ALTER TABLE business_applications ADD COLUMN contratante_tipo TEXT;
-- Versión del texto de la declaración de admisión aceptada (según el tipo)
ALTER TABLE business_applications ADD COLUMN admission_version TEXT;
-- Recepción completa de materiales (CD-04). Mientras sea NULL, una solicitud
-- directa NO puede aprobarse ni publicarse (bloqueo del panel).
ALTER TABLE business_applications ADD COLUMN materials_received_at TEXT;
-- RESERVADO para la futura atribución comercial a representantes (D-16).
-- Ningún código lo escribe ni lo lee en CD-02: sin cuentas, códigos ni comisiones.
ALTER TABLE business_applications ADD COLUMN ref_code TEXT;

CREATE INDEX IF NOT EXISTS idx_applications_canal ON business_applications (canal, status, created_at);

-- Una sola contratación directa ABIERTA por correo y negocio: dos envíos
-- simultáneos con claves distintas no pueden crear dos solicitudes (ni, por
-- tanto, dos membresías ni dos enlaces). Las solicitudes históricas (canal
-- NULL) no se ven afectadas.
CREATE UNIQUE INDEX IF NOT EXISTS idx_applications_directa_abierta
  ON business_applications (email, lower(name))
  WHERE canal = 'directo' AND status IN ('pendiente', 'en_revision', 'aprobada');
