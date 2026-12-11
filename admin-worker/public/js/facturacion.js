/*
  facturacion.js — Suscripciones y Facturación (panel privado). El modo (real o
  de prueba) lo decide el servidor (PAGOS_MODO) y solo lo escribe textoModo().
  Sin librerías ni estilos en línea (CSP del panel). El enlace de pago se
  muestra una sola vez y nunca se guarda en el navegador ni en la URL.
*/
(function () {
  "use strict";

  const $ = (s, r = document) => r.querySelector(s);
  const esc = (t) => String(t == null ? "" : t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const cad = (c) => (c == null ? "—" : new Intl.NumberFormat("es-CA", { style: "currency", currency: "CAD" }).format(c / 100));
  const fmtDate = (iso, time) => {
    if (!iso) return "—";
    try {
      return new Intl.DateTimeFormat("es-CA", Object.assign({ dateStyle: "medium", timeZone: "America/Edmonton" }, time ? { timeStyle: "short" } : {})).format(new Date(iso));
    } catch (e) {
      return iso;
    }
  };
  const FIN = { al_dia: "Al día", pendiente_pago: "Pendiente de pago", en_gracia: "En gracia", gracia_vencida: "Gracia vencida", cancela_al_final: "Cancela al final", cancelada: "Cancelada", sin_suscripcion: "Sin suscripción" };
  const SIT = { sin_enlace: "Sin enlace", enlace_enviado: "Enlace enviado", enlace_vencido: "Enlace vencido", pagado: "Pagado", revocado: "Revocado", vencido: "Vencido" };
  const EDIT = { en_revision: "En revisión", aprobada: "Aprobada", publicada: "Publicada", rechazada: "Rechazada", pendiente: "Pendiente" };
  const INV = { paid: "Pagada", open: "Abierta", draft: "Borrador", void: "Anulada", uncollectible: "Incobrable" };
  /* Texto del estado de una factura. Stripe la deja en «paid» aunque se devuelva
     (la devolución va sobre el cargo): se conserva ese estado y solo se precisa
     en pantalla cuando se devolvió el importe íntegro. */
  const estadoFactura = (i) => (i.status === "paid" && i.amount_paid > 0 && (i.amount_refunded || 0) >= i.amount_paid ? "Pagada · devuelta" : INV[i.status] || i.status);
  const textoModo = (real) => (real
    ? "MODO REAL · Stripe en modo real · las acciones mueven dinero real"
    : "MODO DE PRUEBA · Stripe simulado o en Test Mode · no se realizan cobros reales");
  let puedeGestionar = false;
  let ultimoResumen = null;

  async function api(path, opts) {
    const res = await fetch(path, Object.assign({ credentials: "same-origin", headers: { Accept: "application/json" } }, opts));
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || `Error ${res.status}`);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }
  const postJson = (path, data) => api(path, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(data) });

  function setStatus(msg, isError) {
    const s = $("#status");
    s.textContent = msg || "";
    s.className = "status" + (isError ? " status--error" : "");
  }

  function query() {
    const fd = new FormData($("#filters"));
    const p = new URLSearchParams();
    for (const [k, v] of fd) if (String(v).trim()) p.set(k, String(v).trim());
    return p;
  }

  const badge = (key, label) => `<span class="badge badge--${esc(key)}">${esc(label || key)}</span>`;
  const table = (head, rows, empty) =>
    rows.length
      ? `<div class="fac-table-wrap"><table class="table fac-table"><thead><tr>${head.map((h) => `<th${h.num ? ' class="num"' : ""}>${esc(h.t || h)}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table></div>`
      : `<p class="empty">${esc(empty)}</p>`;
  const btn = (attrs, label, cls) => `<button class="btn ${cls || "btn--outline"} btn--small" type="button" data-manage ${attrs}>${label}</button>`;

  /* ---------- Indicadores ---------- */
  function renderTiles(r) {
    const tile = (value, label, hint, cls) => `<div class="tile${cls ? " " + cls : ""}"><span class="tile__value">${value}</span><span class="tile__label">${esc(label)}</span>${hint ? `<span class="tile__hint">${esc(hint)}</span>` : ""}</div>`;
    const c = r.conteos;
    $("#tiles").innerHTML = [
      tile(cad(r.mrr.centavos), "MRR actual", `${r.mrr.suscripciones} suscripciones de pago vigentes`),
      tile(cad(r.cancelacion_programada.centavos), "Cancelaciones programadas", `${r.cancelacion_programada.suscripciones} terminan al final de su período`),
      tile(cad(r.mrr_futuro.centavos), "MRR futuro previsto", "MRR actual − cancelaciones programadas"),
      tile(cad(r.ingresos), "Ingresos brutos cobrados", `Sin impuestos, después de descuentos · ${r.facturas_pagadas - (r.facturas_cero || 0)} facturas cobradas`),
      tile(cad(r.impuestos), "Impuestos recaudados", "Se remiten: no son ingreso"),
      tile(cad(r.comisiones), "Comisiones de Stripe", "Comisión real de cada cobro"),
      tile(cad(r.neto_antes_devoluciones), "Neto antes de devoluciones", "Ingresos − comisiones"),
      tile(cad(r.devoluciones.total), "Devoluciones", `${r.devoluciones.cantidad} en el período · ${cad(r.devoluciones_sin_impuestos)} sin impuestos`),
      tile(cad(r.neto), "Neto después de devoluciones", "Ingresos − comisiones − devoluciones (sin impuestos)", "tile--neto"),
      tile(String(c.activas), "Suscripciones activas", `${c.cancela_al_final} cancelan al final del período`),
      tile(String(c.pendientes_pago), "Pendientes de pago", "Solicitudes aprobadas sin pagar"),
      tile(String(c.en_gracia), "En período de gracia", `Gracia: ${r.ajustes.grace_days} días`, c.en_gracia ? "tile--alerta" : ""),
      tile(String(c.gracia_vencida), "Gracia vencida", "Beneficios suspendibles; el perfil no se borra", c.gracia_vencida ? "tile--alerta" : ""),
      tile(String(c.pagos_rechazados_periodo), "Pagos rechazados", "En el período"),
      tile(String(c.canceladas_periodo), "Canceladas", "Suscripciones terminadas en el período"),
      tile(String(r.facturas_cero || 0), "Facturas de $0", `Mes 13 gratuito · ${cad(r.descuentos_fidelidad || 0)} en beneficios (no suman ingresos)`),
      ...(r.fidelidad ? [
        tile(String(r.fidelidad.concedidos), "Beneficios de fidelidad", `${r.fidelidad.aplicados} con la próxima mensualidad gratis · ${r.fidelidad.consumidos} disfrutados · ${r.fidelidad.anulados} anulados`),
        tile(String(r.fidelidad.proximos.length), "Próximos al mes 13", `Con ${r.fidelidad.requeridas - 2} o más mensualidades elegibles pagadas`),
      ] : []),
      tile(String(r.alertas_criticas || 0), "Alertas críticas", "Cobros o suscripciones duplicadas: revisión humana en la auditoría", r.alertas_criticas ? "tile--alerta" : ""),
      tile(String(r.alertas_cancelacion), "Alertas de cancelación", "Cancelaciones no pedidas: revisar en la auditoría", r.alertas_cancelacion ? "tile--alerta" : ""),
    ].join("");
    const note = $("#feeNote");
    note.hidden = !r.facturas_sin_comision;
    note.textContent = r.facturas_sin_comision ? `${r.facturas_sin_comision} factura(s) todavía sin comisión conciliada: el neto se completará en la próxima conciliación.` : "";
    $("#mode").textContent = `${textoModo(r.modo === "real")} · período ${r.periodo.desde} a ${r.periodo.hasta}`;
  }

  /* Fundadores: protegidos (con «Convertir a Premium de pago») y convertidos,
     que conservan su historial de fundador. */
  function fundadores(k) {
    const conv = k.conversiones || [];
    const pendiente = (biz) => conv.find((c) => c.business_id === biz && !c.confirmada);
    const items = k.fundadores.map((f) => {
      const p = pendiente(f.business_id);
      const nombre = `${esc(f.business_name || (p && p.business_name) || f.business_id)} <small>${esc(f.business_id)}</small>`;
      /* Mientras espera el primer pago sigue protegido y con todos sus beneficios */
      return p
        ? `<li>${nombre} <small>· sigue protegido · conversión pendiente de pago · enlace ${esc(p.enlace || "—")}${p.enlace_vence ? ` (vence ${esc(fmtDate(p.enlace_vence))})` : ""}</small>
      ${btn(`data-act="anular-conversion" data-biz="${esc(f.business_id)}" data-name="${esc(p.business_name)}"`, "Anular conversión")}</li>`
        : `<li>${nombre}
      ${btn(`data-act="convertir" data-biz="${esc(f.business_id)}"`, "Convertir a Premium de pago")}</li>`;
    });
    const convertidos = conv.filter((c) => c.confirmada).map((c) => `<li>${esc(c.business_name)} <small>${esc(c.business_id)} · Premium de pago desde ${esc(fmtDate(c.confirmada))} · antes fundador</small></li>`);
    return (items.length ? `<ul>${items.join("")}</ul>` : '<p class="empty">Ninguno</p>') + (convertidos.length ? `<p class="card__hint">Convertidos a Premium de pago</p><ul>${convertidos.join("")}</ul>` : "");
  }

  function renderCats(k) {
    const list = (items) => (items.length ? `<ul>${items.map((i) => `<li>${esc(i.business_name || i.business_id || i.membership_id)}${i.business_name && i.business_id ? ` <small>${esc(i.business_id)}</small>` : ""}</li>`).join("")}</ul>` : '<p class="empty">Ninguno</p>');
    $("#cats").innerHTML = [
      `<div class="fac-cat"><h3>Premium de pago</h3><span class="fac-cat__n">${k.pago}</span><p class="card__hint">Suscripciones vigentes con cobro mensual.${k.pago_canceladas ? ` Canceladas: ${k.pago_canceladas}.` : ""}</p></div>`,
      `<div class="fac-cat"><h3>Cortesías permanentes</h3><span class="fac-cat__n">${k.cortesias.length}</span>${list(k.cortesias)}</div>`,
      `<div class="fac-cat"><h3>Fundadores</h3><span class="fac-cat__n">${k.fundadores.length}</span>${fundadores(k)}</div>`,
      `<div class="fac-cat"><h3>Institucionales</h3><span class="fac-cat__n">${k.institucionales.length}</span>${list(k.institucionales)}</div>`,
    ].join("");
  }

  function renderRenovaciones(items) {
    $("#renovaciones").innerHTML = table(["Fecha", "Negocio", { t: "Importe sin impuestos", num: true }], items.map((s) => `<tr><td>${fmtDate(s.fecha)}</td><td>${esc(s.business_name)}<small>${esc(s.membership_id)}</small></td><td class="num">${cad(s.importe)}${s.mes_gratuito ? "<small>Mes 13 gratuito</small>" : ""}</td></tr>`), "Sin renovaciones en los próximos 30 días.");
  }

  const FID = { pendiente: "Concedido (aplicándose)", aplicado: "Próxima mensualidad gratis", consumido: "Mes 13 disfrutado", anulado: "Anulado" };
  function renderFidelidad(f) {
    const box = $("#fidelidad");
    if (!box) return;
    if (!f) {
      box.innerHTML = '<p class="empty">La migración 0008 (mes 13 gratuito) no está aplicada en esta base.</p>';
      return;
    }
    const sa = f.salud || {};
    const avisos = [];
    if (sa.lista && sa.ultima_revision == null) avisos.push("La revisión horaria del mes 13 todavía no se ha ejecutado en este panel (cron «47 * * * *»).");
    if (sa.revision_atrasada) avisos.push(`La revisión horaria del mes 13 no se ejecuta desde hace ${sa.horas_desde_revision} h: revisar el cron del panel.`);
    if (sa.pendientes_atascados) avisos.push(`${sa.pendientes_atascados} beneficio(s) del mes 13 pendientes desde hace más de 2 h sin ponerse en Stripe.`);
    if (sa.cobros_mes_gratuito) avisos.push(`${sa.cobros_mes_gratuito} mensualidad(es) cobradas en un mes que debía ser gratuito: ver la auditoría (alerta_critica_cobro_mes_gratuito). El mes gratuito pasa a la mensualidad siguiente; devolver es una decisión humana.`);
    const estado = sa.lista
      ? `<p class="fac-note${avisos.length ? " fac-note--alerta" : ""}">${avisos.length ? avisos.map(esc).join("<br>") : `Revisión horaria del mes 13 al día (última: ${esc(fmtDate(sa.ultima_revision))}).`}</p>`
      : "";
    box.innerHTML = estado + table(
      ["Negocio", { t: "Mensualidades elegibles", num: true }, "Beneficio", "Próxima factura"],
      f.proximos.map((p) => `<tr><td>${esc(p.business_name)}<small>${esc(p.membership_id)}</small></td><td class="num">${p.mensualidades} de ${p.requeridas}</td><td>${p.fidelidad ? badge(p.fidelidad === "aplicado" ? "al_dia" : "pendiente_pago", FID[p.fidelidad]) : "—"}</td><td>${fmtDate(p.proxima_factura)}</td></tr>`),
      "Nadie está a dos mensualidades o menos del mes gratuito."
    );
  }

  function renderPendientes(items) {
    $("#pendientes").innerHTML = table(
      ["Solicitud", "Estado editorial", "Pago", "Enlace vence", "Acciones"],
      items.map((p) => {
        const abierto = p.situacion === "enlace_enviado";
        return `<tr><td><strong>${esc(p.name)}</strong><small>${esc(p.application_id)}${p.membership_id ? " · " + esc(p.membership_id) : ""}</small></td>
          <td>${badge(p.editorial, EDIT[p.editorial])}</td><td>${badge(p.situacion, SIT[p.situacion])}</td><td>${abierto ? fmtDate(p.enlace_vence, true) : "—"}</td>
          <td class="fac-actions">${btn(`data-act="enlace" data-sol="${esc(p.application_id)}" data-name="${esc(p.name)}"`, abierto ? "Nuevo enlace" : "Generar enlace de pago", "btn--primary")}${abierto && p.enlace_id ? btn(`data-act="revocar" data-link="${esc(p.enlace_id)}" data-name="${esc(p.name)}"`, "Revocar enlace") : ""}</td></tr>`;
      }),
      "No hay solicitudes pendientes de pago."
    );
  }

  function renderSuscripciones(items) {
    $("#suscripciones").innerHTML = table(
      ["Negocio", "Editorial", "Financiero", "Próximo cobro", "Último pago", { t: "Mensualidades", num: true }, { t: "Precio", num: true }, "Acciones"],
      items.map((s) => {
        const vigente = s.stripe_subscription_id && !["canceled", "incomplete_expired"].includes(s.status);
        const gracia = s.financiero === "en_gracia" ? ` <small>${s.dias_restantes} día(s) de gracia</small>` : s.beneficios_suspendibles ? " <small>Beneficios suspendibles</small>" : "";
        const acciones = [
          `<button class="btn btn--outline btn--small" type="button" data-act="detalle" data-mem="${esc(s.membership_id)}">Detalle</button>`,
          vigente && !s.cancel_at_period_end ? btn(`data-act="cancelar" data-mem="${esc(s.membership_id)}" data-name="${esc(s.business_name)}"`, "Cancelar al final del período") : "",
          vigente && s.cancel_at_period_end ? btn(`data-act="reactivar" data-mem="${esc(s.membership_id)}" data-name="${esc(s.business_name)}"`, "Anular cancelación", "btn--primary") : "",
          s.devolucion_disponible ? btn(`data-act="devolver" data-mem="${esc(s.membership_id)}" data-name="${esc(s.business_name)}"`, "Devolver primer pago", "btn--danger") : "",
        ].join("");
        return `<tr><td><strong>${esc(s.business_name)}</strong><small>${esc(s.membership_id)}${s.business_id ? " · " + esc(s.business_id) : ""}</small></td>
          <td>${badge(s.editorial || "pendiente", EDIT[s.editorial] || "—")}</td><td>${badge(s.financiero, FIN[s.financiero])}${gracia}</td>
          <td>${s.status === "canceled" ? "—" : fmtDate(s.current_period_end)}</td><td>${fmtDate(s.ultimo_pago)}</td><td class="num">${s.mensualidades == null ? "—" : `${s.mensualidades}${s.requeridas ? ` / ${s.requeridas}` : ""}`}${s.fidelidad ? `<small>${esc(FID[s.fidelidad] || s.fidelidad)}</small>` : ""}</td><td class="num">${cad(s.amount)}</td><td class="fac-actions">${acciones}</td></tr>`;
      }),
      "No hay suscripciones con estos filtros."
    );
  }

  function renderFacturas(items) {
    $("#facturas").innerHTML = table(
      ["Factura", "Fecha", "Negocio", "Estado", "Prov.", { t: "Sin impuestos", num: true }, { t: "Impuestos", num: true }, { t: "Total", num: true }, { t: "Devuelto", num: true }, { t: "Comisión", num: true }, { t: "Neto antes de dev.", num: true }, { t: "Neto después de dev.", num: true }],
      items.map((i) => `<tr><td>${i.hosted_invoice_url && /^https:\/\//.test(i.hosted_invoice_url) ? `<a href="${esc(i.hosted_invoice_url)}" target="_blank" rel="noopener noreferrer">${esc(i.number || i.stripe_invoice_id)}</a>` : esc(i.number || i.stripe_invoice_id)}</td>
        <td>${fmtDate(i.paid_at || i.created_at)}</td><td>${esc(i.business_name || "—")}</td><td>${badge(estadoFactura(i) === "Pagada · devuelta" ? "sin_suscripcion" : i.status === "paid" ? "al_dia" : i.status === "open" ? "pendiente_pago" : "sin_suscripcion", estadoFactura(i))}</td><td>${esc(i.customer_province || "—")}</td>
        <td class="num">${cad(i.subtotal)}</td><td class="num">${cad(i.tax)}</td><td class="num">${cad(i.total)}</td><td class="num">${i.amount_refunded ? cad(i.amount_refunded) : "—"}</td>
        <td class="num">${i.stripe_fee == null ? (i.status === "paid" && !i.amount_paid ? "—" : "pendiente") : cad(i.stripe_fee)}</td>${(() => {
          if (i.status === "paid" && !i.total && !i.amount_paid) return '<td class="num">0.00 $</td><td class="num">0.00 $</td>'; /* mes 13 gratuito */
          if (i.status !== "paid" || i.stripe_fee == null) return '<td class="num">—</td><td class="num">—</td>';
          const base = (i.total || 0) - (i.tax || 0);
          const antes = base - i.stripe_fee;
          const dev = i.total > 0 ? Math.round(((i.amount_refunded || 0) * base) / i.total) : i.amount_refunded || 0;
          return `<td class="num">${cad(antes)}</td><td class="num">${cad(antes - dev)}</td>`;
        })()}</tr>`),
      "No hay facturas con estos filtros."
    );
  }

  function renderAuditoria(items) {
    $("#auditoria").innerHTML = table(
      ["Fecha", "Quién", "Acción", "Negocio", "Detalle"],
      items.slice(0, 200).map((a) => `<tr><td>${fmtDate(a.at, true)}</td><td>${esc(a.actor)}</td><td>${esc(a.action)}</td><td>${esc(a.business_name || a.membership_id || "—")}</td><td>${esc(a.detail || "")}${a.object_id ? `<small>${esc(a.object_id)}</small>` : ""}</td></tr>`),
      "Sin movimientos en el período."
    );
  }

  async function showDetalle(memId) {
    const d = await api(`/api/facturacion/membresias/${encodeURIComponent(memId)}`);
    const m = d.membresia;
    const s = d.suscripcion;
    $("#detTitle").textContent = `Detalle · ${m.business_name}`;
    $("#detalle").innerHTML = `
      <p><strong>${esc(m.id)}</strong>${m.business_id ? " · " + esc(m.business_id) : ""} · membresía ${esc(m.status)}${s ? ` · suscripción ${esc(s.status)}${s.cancel_at_period_end ? " (cancela al final del período)" : ""}` : ""}</p>
      <h3>Facturas</h3>${table(["Factura", "Estado", { t: "Total", num: true }, { t: "Comisión", num: true }, "Pagada"], d.facturas.map((i) => `<tr><td>${esc(i.number || i.stripe_invoice_id)}</td><td>${esc(estadoFactura(i))}</td><td class="num">${cad(i.total)}</td><td class="num">${i.stripe_fee == null ? "pendiente" : cad(i.stripe_fee)}</td><td>${fmtDate(i.paid_at)}</td></tr>`), "Sin facturas.")}
      ${d.fidelidad && d.fidelidad.length ? `<h3>Mes 13 gratuito</h3>${table(["Suscripción", "Estado", { t: "Elegibles", num: true }, "Concedido", "Factura de $0", "Anulación"], d.fidelidad.map((l) => `<tr><td>${esc(l.stripe_subscription_id)}</td><td>${esc(FID[l.status] || l.status)}</td><td class="num">${l.eligible_count}</td><td>${fmtDate(l.granted_at)}</td><td>${esc(l.free_invoice_id || "—")}</td><td>${esc(l.void_reason || "—")}</td></tr>`), "")}` : ""}
      ${d.disputas && d.disputas.length ? `<h3>Disputas</h3>${table(["Disputa", "Factura", { t: "Importe", num: true }, "Estado"], d.disputas.map((x) => `<tr><td>${esc(x.stripe_dispute_id)}</td><td>${esc(x.stripe_invoice_id || "—")}</td><td class="num">${cad(x.amount)}</td><td>${esc(x.status)}</td></tr>`), "")}` : ""}
      <h3>Devoluciones</h3>${table(["Fecha", { t: "Importe", num: true }, "Motivo", "Solicitada por"], d.devoluciones.map((r) => `<tr><td>${fmtDate(r.created_at)}</td><td class="num">${cad(r.amount)}</td><td>${esc(r.reason)}</td><td>${esc(r.requested_by)}</td></tr>`), "Sin devoluciones.")}
      <h3>Historia editorial y financiera</h3>${table(["Fecha", "Tipo", "Quién", "Acción", "Detalle"], d.eventos.map((e) => `<tr><td>${fmtDate(e.at, true)}</td><td>${esc(e.tipo)}</td><td>${esc(e.actor)}</td><td>${esc(e.action)}</td><td>${esc(e.detail || "")}</td></tr>`), "Sin eventos.")}`;
    $("#detalleCard").hidden = false;
    $("#detalleCard").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  /* ---------- Carga ---------- */
  let modoReal = false;
  async function load(msg) {
    setStatus("Cargando…");
    const q = query().toString();
    const qs = q ? "?" + q : "";
    try {
      const [r, s, p, f, a] = await Promise.all([
        api("/api/facturacion/resumen" + qs),
        api("/api/facturacion/suscripciones" + qs),
        api("/api/facturacion/pendientes"),
        api("/api/facturacion/facturas" + qs),
        api("/api/facturacion/auditoria" + qs),
      ]);
      $("#app").hidden = false;
      $("#off").hidden = true;
      puedeGestionar = !!r.puedeGestionar;
      ultimoResumen = r;
      modoReal = r.modo === "real";
      $("#mode").textContent = textoModo(modoReal);
      $("#mode").classList.toggle("fac-mode--real", modoReal);
      renderTiles(r);
      renderCats(r.clasificacion);
      renderRenovaciones(r.proximas_renovaciones);
      renderFidelidad(r.fidelidad);
      renderPendientes(p.pendientes);
      renderSuscripciones(s.suscripciones);
      renderFacturas(f.facturas);
      renderAuditoria(a.auditoria);
      const form = $("#settings");
      for (const k of ["delivery_business_days", "grace_days", "link_ttl_days"]) form.elements[k].value = r.ajustes[k];
      document.querySelectorAll("[data-manage]").forEach((b) => {
        b.disabled = !puedeGestionar;
        if (!puedeGestionar) b.title = "Tu correo no está en BILLING_ADMIN_EMAILS";
      });
      setStatus(msg || (puedeGestionar ? "" : "Solo lectura: las acciones financieras requieren permiso de facturación."));
    } catch (e) {
      if (e.status === 503) {
        $("#app").hidden = true;
        $("#off").hidden = false;
        $("#offList").textContent = e.data && e.data.faltan ? "Falta: " + e.data.faltan.join(", ") : "";
        setStatus("");
        return;
      }
      setStatus(e.message, true);
    }
  }

  /* ---------- Acciones (todas con confirmación) ---------- */
  function showLink(title, link) {
    $("#linkTitle").textContent = title;
    $("#linkValue").value = link;
    $("#linkResult").hidden = false;
    $("#linkValue").focus();
    $("#linkValue").select();
  }

  async function act(el) {
    const a = el.dataset.act;
    const name = el.dataset.name || "";
    try {
      if (a === "detalle") return await showDetalle(el.dataset.mem);
      if (a === "enlace") {
        const dias = ultimoResumen ? ultimoResumen.ajustes.link_ttl_days : 7;
        if (!window.confirm(`¿Generar un enlace de pago individual para «${name}»?\n\nVence en ${dias} días. Si había otro enlace pendiente, deja de funcionar.`)) return;
        const out = await postJson("/api/facturacion/enlaces", { applicationId: el.dataset.sol, confirm: true });
        showLink(`Enlace de pago de ${name} · vence ${fmtDate(out.expiresAt, true)}`, out.url);
        return await load("Enlace generado. Cópialo y envíalo tú mismo: el panel no envía nada.");
      } else if (a === "convertir") {
        const biz = el.dataset.biz;
        if (!window.confirm(`Convertir el perfil fundador ${biz} a Premium de pago ($24.99 CAD al mes).\n\nRequiere la autorización individual de la Dirección y el consentimiento del empresario. La miniweb publicada no cambia y la protección de fundador sigue intacta hasta el primer pago. Se genera un enlace individual de un solo uso; mientras no haya pago, la conversión puede anularse.`)) return;
        const businessName = window.prompt("Nombre del negocio tal como se verá en la página de pago:");
        if (businessName == null) return;
        const email = window.prompt("Correo del empresario (recibirá los recibos de Stripe):");
        if (email == null) return;
        const consentimiento = window.prompt("Referencia del consentimiento del empresario (p. ej., «correo del 12-12-2026»):");
        if (consentimiento == null) return;
        const autorizacion = window.prompt("Referencia de la autorización de la Dirección:");
        if (autorizacion == null) return;
        const conf = window.prompt(`Para confirmar, escribe el BIZ-id: ${biz}`);
        if (conf == null) return;
        const out = await postJson(`/api/facturacion/fundadores/${encodeURIComponent(biz)}/convertir`, { confirm: true, confirmText: conf.trim(), businessName, email, consentimiento, autorizacion });
        showLink(`Enlace de pago de ${businessName} (${biz}) · vence ${fmtDate(out.expiresAt, true)}`, out.url);
        return await load("Conversión iniciada. Copia el enlace y envíalo tú mismo: el panel no envía nada.");
      } else if (a === "anular-conversion") {
        const biz = el.dataset.biz;
        const motivo = window.prompt(`Anular la conversión de «${name}» (${biz}). El enlace deja de funcionar; la protección de fundador nunca se retiró. Solo es posible si todavía no hay ningún pago.\n\nMotivo:`);
        if (motivo == null) return;
        const conf = window.prompt(`Para confirmar, escribe el BIZ-id: ${biz}`);
        if (conf == null) return;
        await postJson(`/api/facturacion/fundadores/${encodeURIComponent(biz)}/anular`, { confirm: true, confirmText: conf.trim(), motivo });
        return await load("Conversión anulada: el enlace ya no funciona y el perfil sigue protegido como fundador.");
      } else if (a === "revocar") {
        if (!window.confirm(`¿Revocar el enlace de pago pendiente de «${name}»? Dejará de funcionar de inmediato.`)) return;
        await postJson(`/api/facturacion/enlaces/${encodeURIComponent(el.dataset.link)}/revocar`, { confirm: true });
        return await load("Enlace revocado.");
      } else if (a === "cancelar" || a === "reactivar") {
        const q = a === "cancelar"
          ? `¿Programar la cancelación de «${name}» al final del período pagado?\n\nNo se cobrará la siguiente renovación. El perfil no se borra ni se despublica.`
          : `¿Anular la cancelación programada de «${name}»? La suscripción seguirá renovándose cada mes.`;
        if (!window.confirm(q)) return;
        await postJson(`/api/facturacion/membresias/${encodeURIComponent(el.dataset.mem)}/${a}`, { confirm: true });
        return await load(a === "cancelar" ? "Cancelación programada al final del período." : "Cancelación anulada.");
      } else if (a === "devolver") {
        const mem = el.dataset.mem;
        const motivo = window.prompt(`Devolución del 100 % del primer pago de «${name}» (solo dentro de 30 días, si el negocio no pudo aprobarse). También cancela la suscripción de inmediato.\n\nMotivo:`);
        if (motivo == null) return;
        const conf = window.prompt(`Para confirmar, escribe el identificador de la membresía: ${mem}`);
        if (conf == null) return;
        await postJson(`/api/facturacion/membresias/${encodeURIComponent(mem)}/devolver`, { confirm: true, confirmText: conf.trim(), motivo });
        return await load("Devolución solicitada a Stripe y suscripción cancelada.");
      }
      await load();
    } catch (e) {
      setStatus(e.message, true);
    }
  }

  function exportar(tipo) {
    const p = query();
    p.set("tipo", tipo);
    window.location.href = "/api/facturacion/exportar?" + p.toString();
  }

  document.addEventListener("click", (ev) => {
    const el = ev.target.closest("[data-act]");
    if (el) return act(el);
    const ex = ev.target.closest("[data-export]");
    if (ex) {
      ev.preventDefault();
      exportar(ex.dataset.export);
    }
  });
  $("#filters").addEventListener("submit", (ev) => {
    ev.preventDefault();
    load();
  });
  $("#filters").addEventListener("reset", () => setTimeout(() => load(), 0));
  $("#copyLink").addEventListener("click", async () => {
    const input = $("#linkValue");
    try {
      await navigator.clipboard.writeText(input.value);
      setStatus("Enlace copiado.");
    } catch (e) {
      input.select();
      setStatus("Selecciona el enlace y cópialo con Ctrl+C / Cmd+C.");
    }
  });
  $("#hideLink").addEventListener("click", () => {
    $("#linkValue").value = "";
    $("#linkResult").hidden = true;
  });
  $("#closeDet").addEventListener("click", () => {
    $("#detalleCard").hidden = true;
  });
  $("#settings").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const form = ev.target;
    const cambios = ["delivery_business_days", "grace_days", "link_ttl_days"].filter((k) => ultimoResumen && Number(form.elements[k].value) !== Number(ultimoResumen.ajustes[k]));
    if (!cambios.length) return setStatus("No hay cambios.");
    if (!window.confirm(`¿Guardar ${cambios.map((k) => `${form.elements[k].parentElement.firstChild.textContent.trim()}: ${ultimoResumen.ajustes[k]} → ${form.elements[k].value}`).join("; ")}?`)) return;
    try {
      for (const k of cambios) await postJson("/api/facturacion/ajustes", { key: k, value: Number(form.elements[k].value), confirm: true });
      await load("Parámetros guardados.");
    } catch (e) {
      setStatus(e.message, true);
    }
  });
  $("#reconcile").addEventListener("click", async () => {
    if (!window.confirm(modoReal ? "¿Conciliar ahora con Stripe (modo REAL)? Solo lee de Stripe y corrige la base de datos." : "¿Conciliar ahora con Stripe (modo de prueba)? Solo lee de Stripe y corrige la base de pruebas.")) return;
    try {
      const out = await postJson("/api/facturacion/conciliar", { confirm: true });
      const r = out.resultado || {};
      await load(`Conciliación terminada: ${r.revisadas || 0} revisadas, ${r.corregidas || 0} corregidas, ${r.comisiones || 0} comisiones completadas, ${r.alertas || 0} alertas.`);
    } catch (e) {
      setStatus(e.message, true);
    }
  });

  load();
})();
