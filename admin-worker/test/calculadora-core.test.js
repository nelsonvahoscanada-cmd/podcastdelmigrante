/*
  Calculadora Comercial (OT-005, Fase C2.2) — núcleo de cálculo
  (public/js/calculadora-core.js). Valores esperados calculados a mano; son
  los mismos verificados en el prototipo C2.1 aprobado por Dirección.
  Decisiones: D-1 20 % sobre $24.99 cobrados y elegibles; D-2 redondeo de la
  liquidación mensual; D-3 mes 13 sin comisión; D-7 escenarios.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import * as C from "../public/js/calculadora-core.js";

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);

/* ---------------- Parámetros ---------------- */
test("P-01 parámetros: $24.99 (sin impuestos), mes 13, 20 %, Canadá", () => {
  assert.equal(C.PARAMS.priceCents, 2499);
  assert.equal(C.PARAMS.freeMonthIndex, 13);
  assert.equal(C.PARAMS.commissionRate, 0.2);
  assert.equal(C.PARAMS.country, "CA");
  assert.equal(C.PARAMS.currency, "CAD");
  assert.ok(Object.isFrozen(C.PARAMS));
});

test("P-02 redondeo al centavo mitad hacia arriba", () => {
  assert.equal(C.roundCents(499.8), 500);
  assert.equal(C.roundCents(499.5), 500);
  assert.equal(C.roundCents(499.49), 499);
  assert.equal(C.roundCents(-499.5), -500);
  assert.equal(C.roundCents(0.5000000001), 1);
});

/* ---------------- Módulo A ---------------- */
test("A-01 inversión por períodos estándar", () => {
  const exp = { 1: [1, 2499], 3: [3, 7497], 6: [6, 14994], 12: [12, 29988], 13: [12, 29988], 24: [23, 57477] };
  for (const [m, [paid, total]] of Object.entries(exp)) {
    const i = C.investment(Number(m));
    assert.equal(i.paidMonths, paid, `pagadas ${m}`);
    assert.equal(i.totalCents, total, `total ${m}`);
    assert.equal(i.freeMonths, Number(m) >= 13 ? 1 : 0);
  }
});

test("A-02 el mes 13 es gratis UNA sola vez (25 y 26 meses)", () => {
  assert.equal(C.investment(25).paidMonths, 24);
  assert.equal(C.investment(26).paidMonths, 25);
  assert.equal(C.investment(26).freeMonths, 1);
});

test("A-03 costo diario promedio (365/12 días por mes)", () => {
  assert.equal(C.investment(1).dailyCents, 82);   // 2499 / 30.4167 = 82.16
  assert.equal(C.investment(12).dailyCents, 82);  // 29988 / 365 = 82.16
  assert.equal(C.investment(13).dailyCents, 76);  // 29988 / 395.42 = 75.84
  assert.equal(C.investment(24).dailyCents, 79);  // 57477 / 730 = 78.74
  assert.equal(C.investment(12).days, 365);
});

test("A-04 promedio mensual", () => {
  assert.equal(C.investment(12).avgMonthlyCents, 2499);
  assert.equal(C.investment(13).avgMonthlyCents, 2307);  // 29988/13 = 2306.77
  assert.equal(C.investment(24).avgMonthlyCents, 2395);  // 57477/24 = 2394.88
});

test("A-05 entradas fuera de rango se acotan, no fallan", () => {
  assert.equal(C.investment(0).months, 1);
  assert.equal(C.investment(-5).months, 1);
  assert.equal(C.investment("abc").months, 12);
  assert.equal(C.investment(500).months, 120);
  assert.equal(C.investment(12.6).months, 13);
});

test("A-06 ganancia por cliente = venta × margen", () => {
  assert.equal(C.profitPerClient({ ticket: 80, marginPct: 30 }), 2400);
  assert.equal(C.profitPerClient({ ticket: "80,50", marginPct: 10 }), 805);
  assert.equal(C.profitPerClient({ ticket: 80, marginPct: 150 }), 8000); // margen acotado a 100 %
  assert.equal(C.profitPerClient({ directProfit: 12.345 }), 1235);
});

test("A-07 clientes para cubrir la mensualidad (redondeo hacia arriba)", () => {
  assert.equal(C.clientsToCover(2400), 2);
  assert.equal(C.clientsToCover(2499), 1);
  assert.equal(C.clientsToCover(2498), 2);
  assert.equal(C.clientsToCover(1), 2499);
  assert.equal(C.clientsToCover(0), null);
});

test("A-08 recuperación: el mes 13 no tiene costo", () => {
  const r = C.recovery({ profitCents: 1000, extraClientsPerMonth: 1, months: 24 });
  assert.equal(r.rows[12].costCents, 0);
  assert.equal(r.rows[11].cumCostCents, 29988);
  assert.equal(r.rows[12].cumCostCents, 29988);
  assert.equal(r.totalCostCents, 57477);
  assert.equal(r.totalGainCents, 24000);
  assert.equal(r.breakEvenMonth, null);           // 10 $/mes nunca cubre 24.99
});

test("A-09 recuperación: mes de equilibrio", () => {
  // 1 cliente × 12.50 $ → mes 1: −12.49; ... acumulado ≥ 0 nunca en 12 meses
  // 2 clientes × 12.50 $ = 25.00 ≥ 24.99 → mes 1
  assert.equal(C.recovery({ profitCents: 1250, extraClientsPerMonth: 2, months: 12 }).breakEvenMonth, 1);
  // 0.5 clientes × 24 $ = 12 $/mes; en el mes 13 el costo es 0:
  // acumulado: costo 12×24.99=299.88 en 12 meses vs ganancia 144 → nunca en 24 meses
  assert.equal(C.recovery({ profitCents: 2400, extraClientsPerMonth: 0.5, months: 24 }).breakEvenMonth, null);
  // Sin ganancia: nunca hay equilibrio (aunque el neto sea 0 en un período de costo 0)
  assert.equal(C.recovery({ profitCents: 0, extraClientsPerMonth: 5, months: 13 }).breakEvenMonth, null);
});

/* ---------------- Módulo B ---------------- */
const base = { hoursPerDay: 3, prospectsPerDay: 15, salesPerDay: 1, activeDays: 20, retentionPct: 90 };

test("B-01 clientes nuevos, horas y tasa de cierre", () => {
  const s = C.simulate({ ...base, months: 12 });
  assert.equal(s.newPerMonth, 20);
  assert.equal(s.hoursPerMonth, 60);
  close(s.closeRate, 1 / 15);
  close(s.prospectsPerSale, 15);
});

test("B-02 comisión del mes 1 = 20 clientes × 24.99 × 20 % = 99.96", () => {
  const s = C.simulate({ ...base, months: 3 });
  assert.equal(s.rows[0].commissionCents, 9996);
});

test("B-03 cartera con retención = n·(1−r^t)/(1−r)", () => {
  const s = C.simulate({ ...base, months: 24 });
  for (const r of s.rows) close(r.active, (20 * (1 - Math.pow(0.9, r.month))) / 0.1, 1e-9);
});

test("B-04 mes 13: la cohorte del mes 1 no paga ni genera comisión", () => {
  const s = C.simulate({ ...base, months: 24 });
  const m13 = s.rows[12];
  close(m13.inFreeMonth, 20 * Math.pow(0.9, 12));
  close(m13.paying, m13.active - 20 * Math.pow(0.9, 12));
  assert.equal(m13.commissionCents, C.roundCents(m13.paying * 2499 * 0.2));
  // Antes del mes 13 nadie está en su mes gratuito
  for (const r of s.rows.slice(0, 12)) assert.equal(r.inFreeMonth, 0);
});

test("B-05 retención 100 %: valores exactos", () => {
  const s = C.simulate({ ...base, salesPerDay: 0.5, retentionPct: 100, months: 24 }); // n = 10
  assert.equal(s.rows[11].active, 120);
  assert.equal(s.rows[11].paying, 120);
  assert.equal(s.rows[12].active, 130);
  assert.equal(s.rows[12].paying, 120);           // cohorte 1 en su mes 13
  assert.equal(s.rows[12].commissionCents, 59976); // 120 × 24.99 × 0.2
  assert.equal(s.rows[13].paying, 130);           // cohorte 1 paga otra vez; cohorte 2 en mes 13
  // Total de pagos en 24 meses = n·(1+…+24) − n·12 = 10·(300 − 12) = 2880
  const pagos = s.rows.reduce((a, r) => a + r.paying, 0);
  assert.equal(pagos, 2880);
});

test("B-06 redondeo: comisión unitaria 4.998 y redondeo mensual", () => {
  const s = C.simulate({ ...base, salesPerDay: 0.05, activeDays: 20, retentionPct: 100, months: 12 }); // n = 1
  close(s.commissionPerPaymentExact, 4.998);
  assert.equal(s.rows[0].commissionCents, 500);   // 4.998 → 5.00 (ejemplo D-2)
  assert.equal(s.rows[1].commissionCents, 1000);  // 9.996 → 10.00
  // Acumulado = suma de meses ya redondeados (documentado; difiere del exacto)
  const exacto = [...Array(12)].reduce((a, _, i) => a + (i + 1) * 499.8, 0); // 38 984.4
  assert.equal(s.cumCommissionCents, s.rows.reduce((a, r) => a + r.commissionCents, 0));
  assert.ok(Math.abs(s.cumCommissionCents - exacto) <= 12 * 0.5 + 1e-9);
});

test("B-07 acumulado = suma de las comisiones mensuales", () => {
  const s = C.simulate({ ...base, months: 24 });
  let cum = 0;
  for (const r of s.rows) { cum += r.commissionCents; assert.equal(r.cumCommissionCents, cum); }
  assert.equal(s.cumCommissionCents, cum);
});

test("B-08 escenarios aprobados D-7: valores de entrada exactos", () => {
  const exp = {
    conservador: [2, 3, 0.2, 20, 95, 4], moderado: [3, 4, 0.5, 20, 95, 10],
    activo: [3, 6, 1, 20, 95, 20], intensivo: [4, 10, 2, 20, 95, 40],
  };
  assert.deepEqual([...C.SCENARIO_KEYS], ["conservador", "moderado", "activo", "intensivo"]);
  for (const [k, [h, p, v, d, r, n]] of Object.entries(exp)) {
    const sc = C.SCENARIOS[k];
    assert.deepEqual([sc.hoursPerDay, sc.prospectsPerDay, sc.salesPerDay, sc.activeDays, sc.retentionPct], [h, p, v, d, r], k);
    assert.equal(C.simulate({ ...sc, months: 12 }).newPerMonth, n, k + " nuevos/mes");
  }
});

test("B-08b escenario Moderado (12 meses, 95 %): 459.46 / 3,265.53 / ≈ 92", () => {
  const s = C.simulate({ ...C.SCENARIOS.moderado, months: 12 });
  close(s.activeEnd, 10 * (1 - Math.pow(0.95, 12)) / 0.05, 1e-9);   // 91.928
  assert.equal(s.monthlyCommissionEndCents, 45946);
  assert.equal(s.cumCommissionCents, 326553);
  assert.equal(C.clients(s.activeEnd), 92);
  close(s.closeRate, 0.125);
});

test("B-08c escenarios personalizados: 3 ventas diarias y retención distinta", () => {
  const s = C.simulate({ hoursPerDay: 5, prospectsPerDay: 15, salesPerDay: 3, activeDays: 20, retentionPct: 80, months: 6 });
  assert.deepEqual(s.errors, []);
  assert.equal(s.newPerMonth, 60);
  close(s.activeEnd, 60 * (1 - Math.pow(0.8, 6)) / 0.2, 1e-9);
});

test("D-2 liquidación mensual: 1 → 5.00, 10 → 49.98, 100 → 499.80, 1 000 → 4,998.00", () => {
  assert.equal(C.settlementCents(1), 500);
  assert.equal(C.settlementCents(10), 4998);
  assert.equal(C.settlementCents(100), 49980);
  assert.equal(C.settlementCents(1000), 499800);
  // El simulador usa la misma regla: n = 10 pagos elegibles en el mes 1
  const s = C.simulate({ hoursPerDay: 1, prospectsPerDay: 1, salesPerDay: 0.5, activeDays: 20, retentionPct: 95, months: 3 });
  assert.equal(s.rows[0].commissionCents, C.settlementCents(10));
});

test("D-2 la precisión se conserva hasta la liquidación (no se redondea por pago)", () => {
  // 3 pagos: 3 × 4.998 = 14.994 → 14.99 (y no 3 × 5.00 = 15.00)
  assert.equal(C.settlementCents(3), 1499);
});

test("D-3 el mes 13 no genera comisión", () => {
  const s = C.simulate({ hoursPerDay: 1, prospectsPerDay: 1, salesPerDay: 0.05, activeDays: 20, retentionPct: 100, months: 24 }); // n = 1
  // Mes 13: 13 activos, 12 pagando (cohorte 1 en su mes gratuito)
  assert.equal(s.rows[12].active, 13);
  assert.equal(s.rows[12].paying, 12);
  assert.equal(s.rows[12].commissionCents, C.settlementCents(12));
});

test("B-09 sin ventas no hay comisiones", () => {
  const s = C.simulate({ ...base, salesPerDay: 0, months: 24 });
  assert.equal(s.cumCommissionCents, 0);
  assert.equal(s.closeRate, 0);
  assert.equal(s.prospectsPerSale, null);
});

test("B-10 bajas: captados − bajas = cartera final", () => {
  const s = C.simulate({ ...base, months: 24 });
  close(s.totalNew - s.totalChurn, s.activeEnd, 1e-6);
});

test("B-11 períodos admitidos 3, 6, 12, 24 (otro valor → 12)", () => {
  for (const m of [3, 6, 12, 24]) assert.equal(C.simulate({ ...base, months: m }).rows.length, m);
  assert.equal(C.simulate({ ...base, months: 7 }).months, 12);
});

test("B-12 validaciones", () => {
  assert.deepEqual(C.validateSim(base), []);
  assert.ok(C.validateSim({ ...base, salesPerDay: 20 }).includes("salesGtProspects"));
  assert.ok(C.validateSim({ ...base, retentionPct: 40 }).includes("retention"));
  assert.ok(C.validateSim({ ...base, hoursPerDay: 0 }).includes("hours"));
  assert.ok(C.validateSim({ ...base, activeDays: 0 }).includes("days"));
});

test("B-13 períodos de proyección largos: el mes 13 sigue siendo único por cohorte", () => {
  const s = C.simulate({ ...base, retentionPct: 100, months: 24 });
  for (const r of s.rows) close(r.inFreeMonth, r.month >= 13 ? 20 : 0);
});

/* ---------------- Formato ---------------- */
test("F-01 formato de dinero como la landing ($24.99) en ES y EN", () => {
  assert.equal(C.money(2499, "es"), "$24.99");
  assert.equal(C.money(2499, "en"), "$24.99");
  assert.equal(C.money(123456, "es"), "$1,234.56");
  assert.equal(C.money(-1234, "es"), "−$12.34");
});

/* ---------------- Escenarios aprobados: 12 y 24 meses ---------------- */
test("E-01 resultados de los cuatro escenarios a 12 y 24 meses (informe C2.1)", () => {
  /* [comisión mes 12, acumulado 12 meses, comisión mes 24, acumulado 24 meses] en centavos */
  const exp = {
    conservador: [18378, 130621, 27229, 408780],
    moderado:    [45946, 326553, 68072, 1021949],
    activo:      [91891, 653107, 136144, 2043896],
    intensivo:   [183782, 1306213, 272288, 4087793],
  };
  for (const [k, [m12, c12, m24, c24]] of Object.entries(exp)) {
    const a = C.simulate({ ...C.SCENARIOS[k], months: 12 }), b = C.simulate({ ...C.SCENARIOS[k], months: 24 });
    assert.equal(a.monthlyCommissionEndCents, m12, k + " comisión mes 12");
    assert.equal(a.cumCommissionCents, c12, k + " acumulado 12");
    assert.equal(b.monthlyCommissionEndCents, m24, k + " comisión mes 24");
    assert.equal(b.cumCommissionCents, c24, k + " acumulado 24");
  }
});

test("E-02 escenario sin ventas (cero): sin clientes ni comisiones, sin errores", () => {
  const s = C.simulate({ ...C.SCENARIOS.moderado, salesPerDay: 0, months: 24 });
  assert.deepEqual(s.errors, []);
  assert.equal(s.newPerMonth, 0);
  assert.equal(s.activeEnd, 0);
  assert.equal(s.cumCommissionCents, 0);
  assert.ok(s.rows.every((r) => r.commissionCents === 0 && r.collectedCents === 0));
});

test("E-03 proyección hasta 24 meses; sin datos reales: misma entrada, misma salida", () => {
  const p = { ...C.SCENARIOS.activo, months: 24 };
  assert.deepEqual(C.simulate(p), C.simulate(p));
  assert.equal(C.simulate(p).rows.length, 24);
  assert.equal(C.investment(24).totalCents, 57477);
  assert.ok(Object.isFrozen(C.SCENARIOS) && C.SCENARIO_KEYS.every((k) => Object.isFrozen(C.SCENARIOS[k])), "escenarios oficiales de solo lectura");
});
