/* =========================================================================
  calculadora-core.js — Núcleo de cálculo de la Calculadora Comercial
  (OT-005, Fase C2.2). Herramienta PRIVADA del panel:
  admin.podcastdelmigrante.com/herramientas/calculadora

  Módulo puro y reutilizable (p. ej., en el futuro portal privado de
  representantes): misma entrada → misma salida. Sin DOM, sin red, sin
  almacenamiento y SIN acceso a registros financieros reales: es un
  simulador independiente. Todo el dinero se calcula en CENTAVOS enteros
  (CAD); solo se redondea donde las decisiones lo indican.

  Condiciones oficiales (landing vigente y functions/_lib/fidelidad.js):
    · $24.99 CAD al mes (importe de la suscripción sin impuestos; el
      tratamiento fiscal está pendiente de confirmación: no se usa la
      expresión «precio final»).
    · Sin permanencia mínima.
    · Mes 13 gratuito UNA sola vez por contratación, después de 12
      mensualidades elegibles pagadas.
  Comisión del representante (decisiones de Dirección, 20-12-2026):
    D-1  20 % recurrente sobre el importe de la suscripción efectivamente
         cobrado y elegible, sin impuestos y SIN descontar las comisiones de
         Stripe. Base mensual ordinaria: $24.99 CAD.
    D-2  Precisión completa durante el cálculo; se redondea a 2 decimales el
         TOTAL de la liquidación mensual (1 → $5.00, 10 → $49.98,
         100 → $499.80, 1 000 → $4,998.00).
    D-3  El mes 13 gratuito no genera comisión (no hay cobro).
    D-4  Devoluciones (reversión proporcional), disputas (elegibilidad
         suspendida hasta su resolución) e impagos (sin comisión): reservado
         a la fase del sistema de representantes; el simulador NO los modela.
    D-5  Comisión indefinida y sin tope mientras el cliente mantenga
         mensualidades elegibles pagadas y el representante permanezca
         vinculado y cumpla sus responsabilidades comerciales. El simulador
         supone que el representante sigue vinculado todo el período.
    D-6  Los clientes pertenecen a eRadio Global Corp. Si el representante se
         retira voluntariamente conserva las comisiones ya devengadas y deja
         de generar nuevas. (No se modela: solo se documenta.)
    D-7  Cuatro escenarios hipotéticos editables (SCENARIOS) y escenarios
         personalizados. No son metas ni sustituyen las metas oficiales.
  Operación inicial exclusiva en Canadá (PARAMS.country = "CA").
========================================================================= */

/* ---------- Parámetros oficiales (solo lectura) ---------- */
export const PARAMS = Object.freeze({
  country: "CA",            // operación inicial exclusiva en Canadá
  currency: "CAD",
  priceCents: 2499,         // $24.99 CAD / mes, importe de la suscripción sin impuestos
  freeMonthIndex: 13,       // mes 13 gratuito, una sola vez por contratación
  eligibleBeforeFree: 12,   // 12 mensualidades elegibles pagadas
  commissionRate: 0.20,     // 20 % (base: decisión D-1)
  daysPerYear: 365,
  monthsPerYear: 12,
});
export const DAYS_PER_MONTH = PARAMS.daysPerYear / PARAMS.monthsPerYear; // 30,4167

/* Redondeo comercial al centavo: mitad hacia arriba (half-up), simétrico. */
export function roundCents(x) {
  const s = x < 0 ? -1 : 1;
  return s * Math.floor(Math.abs(x) + 0.5 + 1e-9);
}

function num(v, min, max, def) {
  const n = typeof v === "number" ? v : parseFloat(String(v).replace(",", "."));
  if (!Number.isFinite(n)) return def;
  return Math.min(max, Math.max(min, n));
}

/* ¿El mes «edad» (1 = mes de contratación) se cobra? Solo el 13 es gratis. */
export function isPaidAge(age) {
  return age >= 1 && age !== PARAMS.freeMonthIndex;
}

/* =====================================================================
   MÓDULO A · Calculadora de inversión
   ===================================================================== */

/* Inversión acumulada de una contratación continua de «meses» meses.
   Supuesto: cada mensualidad se paga y es elegible (sin devoluciones ni
   disputas), de modo que el mes 13 resulta gratuito. */
export function investment(monthsIn) {
  const months = Math.round(num(monthsIn, 1, 120, 12));
  let paid = 0, free = 0;
  for (let a = 1; a <= months; a++) (isPaidAge(a) ? paid++ : free++);
  const totalCents = paid * PARAMS.priceCents;
  const days = months * DAYS_PER_MONTH;
  return {
    months, paidMonths: paid, freeMonths: free,
    totalCents,
    avgMonthlyCents: roundCents(totalCents / months),
    days: Math.round(days),
    dailyCents: roundCents(totalCents / days),
    /* Ahorro del mes 13 frente a pagar todos los meses. */
    savingCents: free * PARAMS.priceCents,
  };
}

/* Tabla de períodos estándar para comparación de escenarios. */
export const STANDARD_PERIODS = Object.freeze([1, 3, 6, 12, 13, 24]);
export function investmentTable(periods = STANDARD_PERIODS) {
  return periods.map(investment);
}

/* Ganancia estimada por cliente adicional = venta promedio × margen.
   Devuelve centavos. Si se indica ganancia directa, se usa esa. */
export function profitPerClient({ ticket, marginPct, directProfit } = {}) {
  if (directProfit !== undefined && directProfit !== null && directProfit !== "") {
    return roundCents(num(directProfit, 0, 1e7, 0) * 100);
  }
  const t = num(ticket, 0, 1e7, 0);
  const m = num(marginPct, 0, 100, 0);
  return roundCents(t * 100 * (m / 100));
}

/* Clientes adicionales necesarios para cubrir UNA mensualidad.
   ceil(precio / ganancia por cliente). null si la ganancia es 0. */
export function clientsToCover(profitCents, costCents = PARAMS.priceCents) {
  if (!(profitCents > 0)) return null;
  return Math.ceil(costCents / profitCents - 1e-12);
}

/* Simulación OPCIONAL de recuperación de la inversión.
   extraClientsPerMonth: clientes adicionales estimados por mes (decimal).
   Mes a mes: ganancia estimada − costo del mes (0 en el mes 13). */
export function recovery({ profitCents, extraClientsPerMonth, months }) {
  const T = Math.round(num(months, 1, 120, 12));
  const c = num(extraClientsPerMonth, 0, 1e4, 0);
  const g = Math.max(0, Math.round(profitCents || 0));
  const rows = [];
  let cumCost = 0, cumGain = 0, breakEvenMonth = null;
  for (let t = 1; t <= T; t++) {
    const cost = isPaidAge(t) ? PARAMS.priceCents : 0;
    const gain = roundCents(c * g);
    cumCost += cost; cumGain += gain;
    const cumNet = cumGain - cumCost;
    if (breakEvenMonth === null && cumNet >= 0 && cumGain > 0) breakEvenMonth = t;
    rows.push({ month: t, costCents: cost, gainCents: gain, netCents: gain - cost, cumCostCents: cumCost, cumGainCents: cumGain, cumNetCents: cumNet });
  }
  return {
    months: T, profitCents: g, extraClientsPerMonth: c,
    clientsToCover: clientsToCover(g),
    breakEvenMonth, rows,
    totalCostCents: cumCost, totalGainCents: cumGain, totalNetCents: cumGain - cumCost,
  };
}

/* =====================================================================
   MÓDULO B · Simulador de ingresos comerciales (representantes)
   Modelo de cohortes con valor esperado:
     n   = ventas diarias × días de actividad     (clientes nuevos/mes)
     r   = retención mensual (0..1)
     La cohorte captada en el mes m sigue activa en el mes t con
     probabilidad r^(t−m). Su «edad» en el mes t es a = t − m + 1.
     Cada cohorte paga en todas las edades excepto a = 13 (mes gratuito).
     Activos(t)  = Σ_{m=1..t} n · r^(t−m)
     Pagando(t)  = Σ_{m=1..t, a≠13} n · r^(t−m)
     Cobrado(t)  = Pagando(t) × $24.99            (centavos, sin redondear)
     Comisión(t) = redondeo_centavo( Cobrado(t) × 20 % )
     Acumulado(T)= Σ Comisión(t)   (suma de valores ya redondeados)
   ===================================================================== */
export function validateSim(p) {
  const errors = [];
  const hours = num(p.hoursPerDay, 0, 24, NaN);
  const prospects = num(p.prospectsPerDay, 0, 1000, NaN);
  const sales = num(p.salesPerDay, 0, 1000, NaN);
  const days = num(p.activeDays, 0, 31, NaN);
  const ret = num(p.retentionPct, 0, 100, NaN);
  if (!(hours > 0 && hours <= 16)) errors.push("hours");
  if (!(prospects > 0)) errors.push("prospects");
  if (!(sales >= 0)) errors.push("sales");
  if (sales > prospects) errors.push("salesGtProspects");
  if (!(days >= 1 && days <= 31)) errors.push("days");
  if (!(ret >= 50 && ret <= 100)) errors.push("retention");
  return errors;
}

export function simulate(p) {
  const T = [3, 6, 12, 24].includes(Number(p.months)) ? Number(p.months) : 12;
  const hours = num(p.hoursPerDay, 0, 16, 0);
  const prospects = num(p.prospectsPerDay, 0, 1000, 0);
  const sales = num(p.salesPerDay, 0, 1000, 0);
  const days = Math.round(num(p.activeDays, 0, 31, 0));
  const r = num(p.retentionPct, 0, 100, 100) / 100;
  const rate = PARAMS.commissionRate;

  const newPerMonth = sales * days;
  const rows = [];
  let cum = 0, active = 0, prevActive = 0, cumNew = 0, cumChurn = 0;
  for (let t = 1; t <= T; t++) {
    active = 0; let paying = 0, inFree = 0;
    for (let m = 1; m <= t; m++) {
      const alive = newPerMonth * Math.pow(r, t - m);
      active += alive;
      if (isPaidAge(t - m + 1)) paying += alive; else inFree += alive;
    }
    const churn = prevActive * (1 - r);
    const collected = paying * PARAMS.priceCents;       // centavos, sin redondear
    const commission = roundCents(collected * rate);     // D-2: redondeo de la liquidación mensual
    cum += commission; cumNew += newPerMonth; cumChurn += churn;
    rows.push({
      month: t, newClients: newPerMonth, churn, active, paying, inFreeMonth: inFree,
      collectedCents: roundCents(collected), commissionCents: commission, cumCommissionCents: cum,
    });
    prevActive = active;
  }
  const last = rows[rows.length - 1];
  return {
    months: T,
    inputs: { hoursPerDay: hours, prospectsPerDay: prospects, salesPerDay: sales, activeDays: days, retentionPct: r * 100 },
    newPerMonth,
    hoursPerMonth: hours * days,
    closeRate: prospects > 0 ? sales / prospects : null,          // ventas / prospectos
    prospectsPerSale: sales > 0 ? prospects / sales : null,
    salesPerHour: hours > 0 ? sales / hours : null,
    commissionPerPaymentExact: PARAMS.priceCents * rate / 100,   // 4,998 $
    activeEnd: last.active, payingEnd: last.paying,
    monthlyCommissionEndCents: last.commissionCents,
    cumCommissionCents: cum,
    totalNew: cumNew, totalChurn: cumChurn,
    /* Retención efectiva: clientes activos al final / clientes captados. */
    survivalShare: cumNew > 0 ? last.active / cumNew : null,
    rows,
    errors: validateSim(p),
  };
}

/* Escenarios hipotéticos aprobados por Dirección (D-7, 20-12-2026). Editables;
   NO son metas, cuotas ni promesas, ni sustituyen las metas comerciales oficiales. */
export const SCENARIOS = Object.freeze({
  conservador: Object.freeze({ hoursPerDay: 2, prospectsPerDay: 3,  salesPerDay: 0.2, activeDays: 20, retentionPct: 95 }),
  moderado:    Object.freeze({ hoursPerDay: 3, prospectsPerDay: 4,  salesPerDay: 0.5, activeDays: 20, retentionPct: 95 }),
  activo:      Object.freeze({ hoursPerDay: 3, prospectsPerDay: 6,  salesPerDay: 1,   activeDays: 20, retentionPct: 95 }),
  intensivo:   Object.freeze({ hoursPerDay: 4, prospectsPerDay: 10, salesPerDay: 2,   activeDays: 20, retentionPct: 95 }),
});
export const SCENARIO_KEYS = Object.freeze(["conservador", "moderado", "activo", "intensivo"]);

/* D-2: liquidación mensual = redondeo al centavo de (pagos elegibles × 24.99 × 20 %). */
export function settlementCents(eligiblePayments) {
  return roundCents(eligiblePayments * PARAMS.priceCents * PARAMS.commissionRate);
}


/* ---------- Formato ---------- */
/* La landing usa «$24.99» también en español: se usa en-CA en ambos idiomas. */
export function money(cents, lang = "es", { decimals = 2 } = {}) {
  const v = (cents || 0) / 100;
  const s = new Intl.NumberFormat("en-CA", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(v);
  return (v < 0 ? "−$" + s.replace("-", "") : "$" + s);
}
export function number(v, lang = "es", decimals = 0) {
  /* Mismo formato que la landing en ambos idiomas: $24.99, 1,234. */
  return new Intl.NumberFormat("en-CA", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(v || 0);
}
/* Clientes: valor esperado redondeado al entero más cercano para mostrar. */
export function clients(v) { return Math.round(v || 0); }
