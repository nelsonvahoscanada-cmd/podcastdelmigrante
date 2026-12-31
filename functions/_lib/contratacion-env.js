/*
  functions/_lib/contratacion-env.js — Interruptor de la contratación directa (CD-01)
  ======================================================================
  Plan Maestro de Implementación — Contratación Directa V1.0, sección 5.8.

  Variables de Pages (no son secretos):
    CONTRATACION_DIRECTA     (vacía) / "0"  apagada: todo funciona como hoy
                             "piloto"       solo clientes invitados (CD-08); la landing
                                            pública NO cambia
                             "1"            abierta al público
    CONTRATACION_DIRECTA_EN  "1" habilita la versión inglesa (requiere la revisión
                             jurídica de la traducción, decisión D-8)

  Además de la variable, la landing solo cambia si:
    - existe el destino (DESTINO_DISPONIBLE, que sigue en false hasta la activación;
      en pruebas, destinoPruebas): nunca habrá botones hacia un proceso inexistente;
    - las ventas están abiertas (PAGOS_ABIERTOS = "1"), igual que en /pagos/*.

  Vista previa de revisión (solo despliegues de prueba de Cloudflare Pages,
  nunca el dominio de producción): ?vista=contratacion-directa muestra los
  textos futuros con un aviso visible. No cambia nada más.
  Sin dependencias, sin claves, sin almacenamiento.

  CD-02 (formulario /contratar, ver functions/contratar/enviar.js):
    DESTINO_DISPONIBLE sigue en false: la activación real exige CD-03 (la
    aceptación con las tres casillas en /pago) y la revisión jurídica.
    En un ENTORNO DE PRUEBAS el destino se habilita con
      CONTRATACION_DIRECTA_PRUEBAS = "1"
    y solo si PAGOS_MODO = "test". Con PAGOS_MODO = "live" (producción) esa
    variable no tiene ningún efecto.
========================================================================= */

/* Destino público (/contratar). Sigue en false hasta la autorización de
   activación (requiere CD-03 y la revisión jurídica). */
export const DESTINO_DISPONIBLE = false;

/* ¿Entorno de pruebas con el destino habilitado? Nunca con pagos reales. */
export function destinoPruebas(env) {
  return !!env && String(env.CONTRATACION_DIRECTA_PRUEBAS || "").trim() === "1" && env.PAGOS_MODO === "test";
}

/* Destino disponible en este entorno: el público (DESTINO_DISPONIBLE) o el de pruebas. */
export function destinoDisponible(env) {
  return DESTINO_DISPONIBLE || destinoPruebas(env);
}

export const PARAM_VISTA = "vista";
export const VALOR_VISTA = "contratacion-directa";

/* Despliegues de prueba: <rama-o-hash>.podcastdelmigrante.pages.dev.
   El alias de producción (podcastdelmigrante.pages.dev) y el dominio
   podcastdelmigrante.com quedan fuera. */
const HOST_PRUEBA = /^[a-z0-9][a-z0-9-]{0,62}\.podcastdelmigrante\.pages\.dev$/;

export function contratacionStatus(env) {
  const v = String((env && env.CONTRATACION_DIRECTA) || "").trim();
  const modo = v === "1" ? "abierta" : v === "piloto" ? "piloto" : "apagada";
  const en = !!env && String(env.CONTRATACION_DIRECTA_EN || "").trim() === "1";
  const ventas = !!env && env.PAGOS_ABIERTOS === "1";
  return { modo, en, ventas, destino: destinoDisponible(env) };
}

/* ¿La landing pública de este idioma muestra la contratación directa? */
export function landingDirecta(env, lang, destino = destinoDisponible(env)) {
  const s = contratacionStatus(env);
  if (s.modo !== "abierta" || !destino || !s.ventas) return false;
  return lang === "en" ? s.en : true;
}

/* ¿Es una vista previa de revisión? Solo en hosts de prueba. */
export function vistaPrevia(url) {
  try {
    const u = url instanceof URL ? url : new URL(url);
    return HOST_PRUEBA.test(u.hostname) && u.searchParams.get(PARAM_VISTA) === VALOR_VISTA;
  } catch {
    return false;
  }
}
