/*
  solicitudes.js — Revisión de solicitudes del Directorio Empresarial.
  Sin librerías ni estilos en línea (la CSP del panel no los permite).
*/
(function () {
  "use strict";

  const STATUS = {
    pendiente: "Pendiente",
    en_revision: "En revisión",
    aprobada: "Aprobada",
    publicada: "Publicada",
    rechazada: "Rechazada",
    duplicada: "Duplicada",
  };
  const MEDIO_APR = { correo: "Correo electrónico", whatsapp: "WhatsApp", telefono: "Teléfono", en_persona: "En persona", otro: "Otro" };
  const MAIL = { enviado: "Enviado", error: "Error", pendiente: "Pendiente" };
  const ACTION = { recibida: "Solicitud recibida", correos: "Correos", estado: "Cambio de estado", revision: "Revisión" };
  /* Contratación directa (CD-03): etapas. «Iniciada» NO es un pago. */
  const ETAPA = {
    iniciada: ["Iniciada · pago pendiente", "pendiente", "El cliente completó el formulario y recibió su enlace de pago. Todavía NO hay un pago confirmado: no prepares la miniweb."],
    pagada_materiales_pendientes: ["Pago confirmado · materiales pendientes", "en_revision", "El sistema de pagos confirmó el primer pago. Pide los materiales al cliente y regístralos aquí."],
    materiales_completos: ["Materiales completos", "aprobada", "Prepara la vista previa y envíasela al cliente. Aprobar y publicar siguen siendo pasos manuales."],
  };
  const RECONF = " La confirmación de materiales quedó sin efecto: vuelve a marcarlos como completos antes de aprobar.";
  const ENLACE = { pendiente: "Enlace de pago vigente", vencido: "Enlace de pago vencido", usado: "Enlace de pago usado", revocado: "Enlace de pago revocado", sin_enlace: "Sin enlace de pago" };
  const CAMPOS_MAT = [
    ["title", "Cargo o especialidad (opcional)", "text", 120],
    ["summary", "Reseña corta (máx. 300)", "area", 300],
    ["services", "Productos o servicios principales (máx. 500)", "area", 500],
    ["phone", "Teléfono", "tel", 40],
    ["whatsapp", "WhatsApp (con código de país)", "tel", 40],
    ["website", "Página web", "text", 300],
    ["address", "Dirección comercial (opcional)", "text", 200],
    ["instagram", "Instagram", "text", 300],
    ["facebook", "Facebook", "text", 300],
    ["tiktok", "TikTok", "text", 300],
    ["linkedin", "LinkedIn", "text", 300],
  ];
  const CHANNEL = { correo: "Correo electrónico", telefono: "Teléfono", whatsapp: "WhatsApp", otro: "Otro" };
  const DEL_STATUS = { programada: "Programada", cancelada: "Cancelada", ejecutada: "Ejecutada" };
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (t) => String(t == null ? "" : t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const fmtDate = (iso) => {
    try {
      return new Intl.DateTimeFormat("es-CA", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Edmonton" }).format(new Date(iso));
    } catch (e) {
      return iso;
    }
  };
  const safeUrl = (u) => (/^https:\/\//.test(u || "") ? u : "");

  const fmtDay = (d) => {
    try {
      return new Intl.DateTimeFormat("es-CA", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(d + "T00:00:00Z"));
    } catch (e) {
      return d;
    }
  };
  const todayEdmonton = () => {
    try {
      return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Edmonton" }).format(new Date());
    } catch (e) {
      return new Date().toISOString().slice(0, 10);
    }
  };
  const postJson = (path, data) =>
    api(path, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(data) });

  async function api(path, opts) {
    const res = await fetch(path, Object.assign({ credentials: "same-origin", headers: { Accept: "application/json" } }, opts));
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
    return data;
  }

  function setStatus(msg, isError) {
    const s = $("#status");
    s.textContent = msg || "";
    s.className = "status" + (isError ? " status--error" : "");
  }

  /* ---------- Lista ---------- */
  async function loadList(selectId) {
    const filter = $("#statusFilter").value;
    try {
      const { applications, counts } = await api("/api/solicitudes" + (filter ? `?status=${encodeURIComponent(filter)}` : ""));
      $("#counts").textContent = Object.keys(STATUS)
        .filter((k) => counts[k])
        .map((k) => `${STATUS[k]}: ${counts[k]}`)
        .join(" · ") || "Todavía no hay solicitudes.";
      $("#items").innerHTML = applications.length
        ? applications
            .map(
              (a) => `<li><button type="button" class="sol-item" data-id="${esc(a.id)}">
                <span class="sol-item__name">${esc(a.name)}</span>
                <span class="sol-item__meta">${esc(a.category_label)} · ${esc(a.city)}, ${esc(a.province)}</span>
                <span class="sol-item__meta">${esc(a.id)} · ${esc(fmtDate(a.created_at))}</span>
                <span class="badge badge--${esc(a.status)}">${esc(STATUS[a.status] || a.status)}</span>
                ${a.internal_email_status === "error" || a.confirmation_email_status === "error" ? '<span class="badge badge--error">Correo con error</span>' : ""}
                ${a.deletion_pending ? '<span class="badge badge--error">Eliminación programada</span>' : ""}
                ${a.canal === "directo" ? `<span class="badge badge--directo">Contratación directa</span>${a.materials_received_at ? "" : '<span class="badge badge--pendiente">Materiales pendientes</span>'}` : ""}
              </button></li>`
            )
            .join("")
        : '<li><p class="empty">Sin solicitudes en este estado.</p></li>';
      if (selectId) openDetail(selectId);
    } catch (e) {
      setStatus(e.message, true);
    }
  }

  /* ---------- Vista previa del perfil (según los datos disponibles) ---------- */
  function previewHtml(a) {
    const buttons = [
      a.whatsapp && "WhatsApp",
      a.phone && "Llamar",
      a.website && "Visitar sitio web",
      a.address && "Cómo llegar",
    ].filter(Boolean);
    const social = ["instagram", "facebook", "tiktok", "linkedin"].filter((k) => a[k]);
    return `<div class="preview">
      <div class="preview__media${a.image_kind === "logo" ? " preview__media--logo" : ""}">${Number(a.image_bytes) > 0 ? `<img src="/api/solicitudes/${esc(a.id)}/imagen?v=${esc(a.updated_at || "")}" alt="Imagen enviada">` : '<p class="preview__vacia">Imagen pendiente</p>'}</div>
      <div class="preview__body">
        <span class="preview__label">Perfil empresarial · vista previa</span>
        <h3 class="preview__name">${esc(a.image_kind === "foto" && a.representative && a.representative.toLowerCase() !== a.name.toLowerCase() ? a.representative : a.name)}</h3>
        ${a.title ? `<p class="preview__title">${esc(a.title)}</p>` : ""}
        ${a.image_kind === "foto" && a.representative.toLowerCase() !== a.name.toLowerCase() ? `<p class="preview__company">${esc(a.name)}</p>` : ""}
        <p class="preview__place">${esc(a.city)}, ${esc(a.province)}</p>
        <p class="preview__summary">${esc(a.summary || "Reseña pendiente.")}</p>
        <div class="preview__buttons">${buttons.map((b) => `<span class="preview__btn">${esc(b)}</span>`).join("")}</div>
        ${social.length ? `<p class="preview__social">Redes: ${social.map((k) => esc(k[0].toUpperCase() + k.slice(1))).join(" · ")}</p>` : ""}
        <p class="preview__qr">+ Código QR «Visita mi perfil» y «Guarda mi contacto» (se generan al publicar).</p>
      </div>
    </div>`;
  }

  function row(label, value, href) {
    if (!value) return "";
    const v = href ? `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(value)}</a>` : esc(value);
    return `<tr><th scope="row">${esc(label)}</th><td>${v}</td></tr>`;
  }

  function historyHtml(events) {
    if (events === null) {
      return '<p class="card__hint">Historial no disponible: falta aplicar la migración <code>db/directorio/0002_historial.sql</code> en D1.</p>';
    }
    if (!events.length) return '<p class="empty">Sin acciones registradas.</p>';
    return `<table class="table sol-table sol-history"><thead><tr><th scope="col">Fecha</th><th scope="col">Acción</th><th scope="col">Quién</th><th scope="col">Detalle</th></tr></thead><tbody>
      ${events
        .map((h) => {
          const move = h.action === "estado" ? `${STATUS[h.from_status] || h.from_status} → ${STATUS[h.to_status] || h.to_status}` : "";
          const detail = [move, h.detail].filter(Boolean).join(" · ");
          return `<tr><td>${esc(fmtDate(h.at))}</td><td>${esc(ACTION[h.action] || h.action)}</td><td>${esc(h.actor)}</td><td>${esc(detail)}</td></tr>`;
        })
        .join("")}
    </tbody></table>`;
  }

  /* ---------- Privacidad: pedido de eliminación ---------- */
  function deletionHtml(a, d) {
    if (!d || !d.available) {
      return `<div class="card"><h3>Eliminación de datos</h3>
        <p class="card__hint">No disponible: falta aplicar la migración <code>db/directorio/0003_eliminaciones.sql</code> en D1.</p></div>`;
    }
    const past = d.past.length
      ? `<ul class="sol-del-past">${d.past
          .map((p) => `<li>${esc(DEL_STATUS[p.status] || p.status)} · pedido del ${esc(fmtDay(p.requested_on))} (${esc(CHANNEL[p.channel] || p.channel)})${p.cancel_reason ? ` · motivo: ${esc(p.cancel_reason)}` : ""}</li>`)
          .join("")}</ul>`
      : "";
    if (!d.open) {
      return `<form class="card sol-form" id="delScheduleForm">
        <h3>Eliminación de datos</h3>
        <p class="card__hint">Paso 1 de 2. Registra aquí el pedido de la persona. Se puede cancelar; no borra nada todavía.</p>
        <div class="sol-form__row">
          <label>Fecha del pedido <input type="date" name="requestedOn" required max="${esc(todayEdmonton())}" value="${esc(todayEdmonton())}"></label>
          <label>Canal <select name="channel">${Object.entries(CHANNEL).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join("")}</select></label>
        </div>
        <label>Nota (sin correos ni teléfonos) <input name="notes" maxlength="300"></label>
        <div class="sol-form__actions"><button class="btn btn--outline" type="submit">Registrar pedido de eliminación</button></div>
        ${past}
      </form>`;
    }
    const o = d.open;
    const published = a.status === "publicada" || a.business_id;
    return `<div class="card sol-del">
      <h3>Eliminación de datos · pedido abierto</h3>
      <p>Pedido del <strong>${esc(fmtDay(o.requested_on))}</strong> por ${esc(CHANNEL[o.channel] || o.channel)} · registrado por ${esc(o.scheduled_by)}.
        Responder a más tardar el <strong>${esc(fmtDay(o.due_on))}</strong> (referencia interna de 45 días).</p>
      ${o.notes ? `<p class="card__hint">Nota: ${esc(o.notes)}</p>` : ""}
      <form class="sol-form" id="delExecuteForm">
        <p class="card__hint">Paso 2 de 2. Borra para siempre la solicitud, su historial y la imagen en R2. <strong>No se puede deshacer.</strong>
          Después, borra en Gmail los correos con el número ${esc(a.id)} y responde a la persona.</p>
        ${published ? `<label class="sol-check"><input type="checkbox" name="profileRemoved"> El perfil público ya se retiró del sitio (Pull Request fusionado)</label>` : ""}
        <label>Para confirmar, escribe el número de la solicitud <input name="confirm" autocomplete="off" spellcheck="false" placeholder="${esc(a.id)}"></label>
        <div class="sol-form__actions">
          <button class="btn btn--danger" type="submit">Eliminar definitivamente</button>
        </div>
      </form>
      <form class="sol-form" id="delCancelForm">
        <label>Motivo para cancelar el pedido <input name="reason" maxlength="300" required></label>
        <div class="sol-form__actions"><button class="btn btn--outline" type="submit">Cancelar pedido</button></div>
      </form>
      ${past}
    </div>`;
  }

  function bindDeletion(a) {
    const base = `/api/solicitudes/${encodeURIComponent(a.id)}/eliminacion`;
    const sched = $("#delScheduleForm");
    if (sched) {
      sched.addEventListener("submit", async (ev) => {
        ev.preventDefault();
        try {
          await postJson(base, { action: "programar", requestedOn: sched.requestedOn.value, channel: sched.channel.value, notes: sched.notes.value });
          setStatus("Pedido de eliminación registrado.");
          loadList(a.id);
          loadDeletions();
        } catch (e) {
          setStatus(e.message, true);
        }
      });
    }
    const exec = $("#delExecuteForm");
    if (exec) {
      exec.addEventListener("submit", async (ev) => {
        ev.preventDefault();
        if (exec.confirm.value.trim() !== a.id) {
          setStatus(`Para confirmar, escribe exactamente ${a.id}.`, true);
          return;
        }
        if (!window.confirm(`¿Eliminar definitivamente ${a.id}? No se puede deshacer.`)) return;
        try {
          const out = await postJson(base, { action: "ejecutar", confirm: exec.confirm.value.trim(), profileRemoved: exec.profileRemoved ? exec.profileRemoved.checked : false });
          setStatus(`Eliminada: ${out.deletion.result}. Falta: borrar los correos en Gmail y responder a la persona.`);
          history.replaceState(null, "", "/solicitudes");
          $("#detail").innerHTML = '<div class="card sol-empty"><p class="empty">Solicitud eliminada. Completa los pasos pendientes en el registro de eliminaciones.</p></div>';
          loadList();
          loadDeletions();
        } catch (e) {
          setStatus(e.message, true);
        }
      });
    }
    const cancel = $("#delCancelForm");
    if (cancel) {
      cancel.addEventListener("submit", async (ev) => {
        ev.preventDefault();
        try {
          await postJson(base, { action: "cancelar", reason: cancel.reason.value });
          setStatus("Pedido de eliminación cancelado.");
          loadList(a.id);
          loadDeletions();
        } catch (e) {
          setStatus(e.message, true);
        }
      });
    }
  }

  /* ---------- Registro de eliminaciones ---------- */
  async function loadDeletions() {
    const box = $("#deletions");
    if (!box) return;
    try {
      const { deletions } = await api("/api/eliminaciones");
      if (deletions === null) {
        box.innerHTML = '<p class="card__hint">No disponible: falta aplicar la migración <code>db/directorio/0003_eliminaciones.sql</code> en D1.</p>';
        return;
      }
      if (!deletions.length) {
        box.innerHTML = '<p class="empty">Sin pedidos de eliminación.</p>';
        return;
      }
      const step = (d, key, label, by, at) =>
        d.status !== "ejecutada" ? "—" : d[at] ? `${esc(fmtDate(d[at]))} · ${esc(d[by])}` : `<button type="button" class="btn btn--outline btn--small" data-step="${key}" data-n="${esc(d.id)}">${esc(label)}</button>`;
      box.innerHTML = `<table class="table sol-table"><thead><tr><th scope="col">Solicitud</th><th scope="col">Pedido</th><th scope="col">Estado</th><th scope="col">Responder antes del</th><th scope="col">Resultado</th><th scope="col">Correos en Gmail</th><th scope="col">Respuesta a la persona</th></tr></thead><tbody>
        ${deletions
          .map(
            (d) => `<tr><td>${esc(d.application_id)}</td><td>${esc(fmtDay(d.requested_on))} · ${esc(CHANNEL[d.channel] || d.channel)}</td>
              <td>${esc(DEL_STATUS[d.status] || d.status)}${d.executed_by ? ` · ${esc(d.executed_by)}` : ""}</td><td>${esc(fmtDay(d.due_on))}</td>
              <td>${esc(d.result || d.cancel_reason || "")}</td>
              <td>${step(d, "gmail", "Marcar borrados", "gmail_done_by", "gmail_done_at")}</td>
              <td>${step(d, "respuesta", "Marcar enviada", "reply_sent_by", "reply_sent_at")}</td></tr>`
          )
          .join("")}
      </tbody></table>`;
    } catch (e) {
      box.innerHTML = `<p class="card__hint">${esc(e.message)}</p>`;
    }
  }

  /* ---------- Contratación directa: etapa y materiales (CD-03) ---------- */
  function directaHtml(a, d) {
    if (!d) return "";
    const [titulo, clase, texto] = ETAPA[d.etapa] || ETAPA.iniciada;
    const extras = a.extra_images || [];
    /* C-2: persona natural: servicios opcionales y contacto público. */
    const persona = a.contratante_tipo === "persona";
    const etiqueta = (k, label) => (persona && k === "services" ? "Qué ofrece o qué quiere mostrar (opcional, máx. 500)" : label);
    const campos = CAMPOS_MAT.map(([k, label0, tipo, max]) => [k, etiqueta(k, label0), tipo, max]).map(([k, label, tipo, max]) =>
      tipo === "area"
        ? `<label>${esc(label)}<textarea name="${k}" rows="3" maxlength="${max}">${esc(a[k] || "")}</textarea><span class="sol-err" data-err="${k}" hidden></span></label>`
        : `<label>${esc(label)}<input name="${k}" type="${tipo === "tel" ? "tel" : "text"}" maxlength="${max}" value="${esc(a[k] || "")}"><span class="sol-err" data-err="${k}" hidden></span></label>`
    ).join("");
    const edit = d.editable
      ? `<form class="sol-form mt" id="matForm">
          <h4>Textos y contacto</h4>
          ${persona ? `<p class="card__hint">Persona natural: basta con un contacto público (teléfono, WhatsApp, página o una red social).</p>` : ""}
          <div class="sol-form__row sol-form__row--mat">${campos}</div>
          <div class="sol-form__actions"><button class="btn btn--primary" type="submit">Guardar textos</button></div>
        </form>
        <form class="sol-form mt" id="matImg">
          <h4>Imagen principal</h4>
          <div class="sol-form__row">
            <label>Tipo <select name="kind"><option value="logo"${a.image_kind === "logo" ? " selected" : ""}>Logotipo</option><option value="foto"${a.image_kind === "foto" ? " selected" : ""}>Fotografía</option></select></label>
            <label>Archivo (JPG, PNG o WebP · máx. 5 MB · mín. 300 px) <input name="file" type="file" accept="image/jpeg,image/png,image/webp" required></label>
          </div>
          <div class="sol-form__actions"><button class="btn btn--primary" type="submit">${Number(a.image_bytes) > 0 ? "Reemplazar imagen" : "Subir imagen"}</button></div>
        </form>
        <form class="sol-form mt" id="matExtra">
          <h4>Fotografías adicionales (opcional, hasta 3)</h4>
          ${extras.length ? `<ul class="sol-extras">${extras.map((x) => `<li><a href="/api/solicitudes/${esc(a.id)}/adicional/${x.n}" target="_blank" rel="noopener">Fotografía ${x.n}</a> · ${x.width}×${x.height} px <button class="btn btn--outline btn--sm" type="button" data-quitar="${x.n}">Quitar</button></li>`).join("")}</ul>` : ""}
          ${extras.length < 3 ? `<label>Añadir fotografía ${extras.length + 1} <input name="file" type="file" accept="image/jpeg,image/png,image/webp" required></label>
          <div class="sol-form__actions"><button class="btn btn--outline" type="submit">Añadir fotografía</button></div>` : ""}
        </form>
        <form class="sol-form mt" id="matOk">
          <h4>Materiales completos</h4>
          <p class="card__hint">${d.faltan.length ? `Falta: ${esc(d.faltan.join(", "))}.` : "Están todos los materiales necesarios."} Marcar los materiales como completos <strong>no aprueba ni publica</strong> la miniweb.</p>
          <label>¿Cómo los envió el cliente? <input name="origen" maxlength="200" placeholder="Correo del cliente del 05-01-2027" required></label>
          <label class="sol-check"><input type="checkbox" name="derechos"> El cliente declaró tener derecho a usar las imágenes</label>
          <label class="sol-check"><input type="checkbox" name="publicacion"> El cliente autorizó publicar la información comercial</label>
          <div class="sol-form__actions"><button class="btn btn--primary" type="submit"${d.faltan.length ? " disabled" : ""}>Marcar materiales completos</button></div>
        </form>`
      : `<p class="card__hint mt">La solicitud está «${esc(STATUS[a.status] || a.status)}»: sus materiales ya no se editan aquí.</p>`;
    return `<div class="card sol-directa" id="directa">
      <div class="sol-detail__head"><h3>Contratación directa</h3><span class="badge badge--${clase}">${esc(titulo)}</span></div>
      <p class="sol-etapa sol-etapa--${esc(d.etapa)}">${esc(texto)}</p>
      <table class="table sol-table"><tbody>
        ${row("Pago", d.pago === "confirmado" ? "Confirmado por el sistema de pagos" : "Pendiente (no hay pago confirmado)")}
        ${row("Enlace de pago", ENLACE[d.enlace] || d.enlace)}
        ${row("Materiales", d.materialesCompletos ? `Completos · confirmados el ${fmtDate(d.materialesConfirmados)}` : d.faltan.length ? `Pendientes: ${d.faltan.join(", ")}` : "Pendiente de confirmar")}
      </tbody></table>
      ${edit}
      <h4 class="mt">Constancias de aceptación</h4>
      <p class="card__hint">Texto exacto, versión, idioma, fecha e identidad de cada aceptación (declaración, datos y autorización de cobros recurrentes), con su comprobación de integridad.</p>
      <button class="btn btn--outline" type="button" id="verConstancias">Ver constancias</button>
      <div id="constancias"></div>
    </div>`;
  }

  function constanciasHtml(lista) {
    if (!lista.length) return '<p class="card__hint mt">Sin constancias registradas.</p>';
    const KIND = { datos: "Autorización de datos", autorizacion_cobros: "Autorización de cobros recurrentes" };
    return lista.map((c) => `<div class="sol-constancia mt">
      <p><span class="badge badge--${c.integra && c.enHistorial ? "aprobada" : "error"}">${c.integra && c.enHistorial ? "Íntegra" : "Revisar"}</span>
        ${esc(fmtDate(c.accepted_at))} · ${esc(c.lang === "en" ? "inglés" : "español")} · ${esc((c.identidad || {}).responsable || "")} (${esc((c.identidad || {}).contratante_tipo || "")})</p>
      <table class="table sol-table"><tbody>
        ${row("Registro", c.key)}
        ${row("Huella del registro", c.huella)}
        ${row("Anotada en el historial", c.enHistorial ? "Sí, coincide" : "No coincide")}
        ${row("Membresía · enlace", `${c.membership_id || "—"} · ${c.payment_link_id || "—"}`)}
        ${c.enlace ? row("Enlace de pago", `${c.enlace.estado}${c.enlace.sesion ? ` · sesión ${c.enlace.sesion.slice(0, 18)}…` : " · sin sesión de pago todavía"}${c.enlace.condiciones ? ` · condiciones ${c.enlace.condiciones}` : ""}`) : ""}
      </tbody></table>
      <ul class="sol-textos">${c.textos.map((t) => `<li><strong>${esc(KIND[t.kind] || "Declaración (" + t.kind.split(":")[1] + ")")}</strong> · ${esc(t.version)} · ${t.coincide ? "huella verificada" : "HUELLA DISTINTA"}<br><q>${esc(t.texto)}</q></li>`).join("")}</ul>
    </div>`).join("");
  }

  function bindDirecta(a, d) {
    if (!d) return;
    $("#verConstancias").addEventListener("click", async () => {
      try {
        const { constancias } = await api(`/api/solicitudes/${encodeURIComponent(a.id)}/constancias`);
        $("#constancias").innerHTML = constanciasHtml(constancias);
      } catch (e) {
        setStatus(e.message, true);
      }
    });
    if (!d.editable) return;
    const base = `/api/solicitudes/${encodeURIComponent(a.id)}/materiales`;
    const listo = async (msg) => { await openDetail(a.id); loadList(); setStatus(msg); };
    const errores = (f, errs) => {
      f.querySelectorAll(".sol-err").forEach((el) => { el.hidden = true; el.textContent = ""; });
      for (const [k, msg] of Object.entries(errs || {})) {
        const el = f.querySelector(`[data-err="${k}"]`);
        if (el) { el.textContent = msg; el.hidden = false; }
      }
    };
    $("#matForm").addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const f = ev.target;
      const data = {};
      for (const [k] of CAMPOS_MAT) data[k] = f[k].value;
      const res = await fetch(base, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(data) });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) { errores(f, out.errors); return setStatus(out.error || `Error ${res.status}`, true); }
      listo(`Textos guardados.${out.reconfirmar ? RECONF : ""}`);
    });
    const subir = async (slot, kind, file) => {
      if (!file) return setStatus("Elige un archivo.", true);
      if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return setStatus("Formato no admitido: usa JPG, PNG o WebP.", true);
      try {
        await api(`${base}/imagen?slot=${encodeURIComponent(slot)}${kind ? `&kind=${encodeURIComponent(kind)}` : ""}`, { method: "POST", headers: { "Content-Type": file.type, Accept: "application/json" }, body: file });
        listo(`Imagen guardada.${a.materials_received_at ? RECONF : ""}`);
      } catch (e) {
        setStatus(e.message, true);
      }
    };
    $("#matImg").addEventListener("submit", (ev) => { ev.preventDefault(); subir("principal", ev.target.kind.value, ev.target.file.files[0]); });
    $("#matExtra").addEventListener("submit", (ev) => { ev.preventDefault(); if (ev.target.file) subir(String((a.extra_images || []).length + 1), "", ev.target.file.files[0]); });
    $("#matExtra").querySelectorAll("[data-quitar]").forEach((b) => b.addEventListener("click", async () => {
      if (!window.confirm(`¿Quitar la fotografía adicional ${b.dataset.quitar}?`)) return;
      try { await postJson(`${base}/quitar`, { n: Number(b.dataset.quitar) }); listo(`Fotografía quitada.${a.materials_received_at ? RECONF : ""}`); } catch (e) { setStatus(e.message, true); }
    }));
    $("#matOk").addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const f = ev.target;
      try {
        await postJson(`${base}/confirmar`, { origen: f.origen.value, derechos: f.derechos.checked, publicacion: f.publicacion.checked });
        listo("Materiales marcados como completos. La solicitud sigue en revisión: nada se aprobó ni se publicó.");
      } catch (e) {
        setStatus(e.message, true);
      }
    });
  }

  async function openDetail(id) {
    document.querySelectorAll(".sol-item").forEach((b) => b.classList.toggle("is-active", b.dataset.id === id));
    try {
      const { application: a, history: events, deletion, directa } = await api(`/api/solicitudes/${encodeURIComponent(id)}`);
      history.replaceState(null, "", `/solicitudes?id=${encodeURIComponent(a.id)}`);
      const options = [a.status].concat(a.transitions).map((s) => `<option value="${esc(s)}"${s === a.status ? " selected" : ""}>${esc(STATUS[s] || s)}</option>`).join("");
      $("#detail").innerHTML = `
        <div class="card">
          <div class="sol-detail__head">
            <div><h2 class="sol-h2">${esc(a.name)}</h2><p class="sol-item__meta">${esc(a.id)} · recibida ${esc(fmtDate(a.created_at))}</p></div>
            <span class="badge badge--${esc(a.status)}">${esc(STATUS[a.status] || a.status)}</span>
          </div>
          <table class="table sol-table"><tbody>
            ${row("Categoría", a.category_label)}
            ${row("Ciudad y provincia", `${a.city}, ${a.province}`)}
            ${row("Representante", a.representative)}
            ${row("Cargo o especialidad", a.title)}
            ${row("Correo (privado)", a.email, "mailto:" + a.email)}
            ${row("Teléfono", a.phone, a.phone ? "tel:" + a.phone.replace(/[^\d+]/g, "") : "")}
            ${row("WhatsApp", a.whatsapp ? "+" + a.whatsapp : "", a.whatsapp ? "https://wa.me/" + a.whatsapp : "")}
            ${row("Página web", a.website, safeUrl(a.website))}
            ${row("Dirección comercial", a.address)}
            ${row("Instagram", a.instagram, safeUrl(a.instagram))}
            ${row("Facebook", a.facebook, safeUrl(a.facebook))}
            ${row("TikTok", a.tiktok, safeUrl(a.tiktok))}
            ${row("LinkedIn", a.linkedin, safeUrl(a.linkedin))}
            ${Number(a.image_bytes) > 0 ? row("Imagen", `${a.image_kind === "logo" ? "Logotipo" : "Fotografía"} · ${a.image_width}×${a.image_height} px · ${Math.round(a.image_bytes / 1024)} KB`, `/api/solicitudes/${a.id}/imagen`) : row("Imagen", "Pendiente")}
            ${(a.extra_images || []).map((x) => row(`Fotografía adicional ${x.n}`, `${x.width}×${x.height} px · ${Math.round(x.bytes / 1024)} KB`, `/api/solicitudes/${a.id}/adicional/${x.n}`)).join("")}
            ${row("Correo interno", MAIL[a.internal_email_status] || a.internal_email_status)}
            ${row("Confirmación al empresario", MAIL[a.confirmation_email_status] || a.confirmation_email_status)}
            ${row("Error de correo", a.email_error)}
            ${row("Consentimientos", `Aceptados (${a.consent_version}) el ${fmtDate(a.consent_at)}`)}
            ${row("Última revisión", a.reviewed_by ? `${a.reviewed_by} · ${fmtDate(a.reviewed_at)}` : "")}
          </tbody></table>
          <h3 class="mt">Reseña</h3>
          <p class="sol-summary">${esc(a.summary || "Pendiente.")}</p>
          ${a.services ? `<h3 class="mt">Productos o servicios principales</h3><p class="sol-summary">${esc(a.services)}</p>` : ""}
          ${a.notes ? `<h3 class="mt">Información adicional (privada)</h3><p class="sol-summary">${esc(a.notes)}</p>` : ""}
        </div>

        ${directaHtml(a, directa)}

        <div class="card">
          <h3>Vista previa del perfil</h3>
          <p class="card__hint">Aproximación de la miniweb con los datos de la solicitud. Envíala al empresario para su aprobación.</p>
          ${previewHtml(a)}
        </div>

        <form class="card sol-form" id="statusForm">
          <h3>Revisión</h3>
          <label>Estado <select name="status">${options}</select></label>
          <label class="sol-check"><input type="checkbox" name="ownerApproved"${a.owner_approved ? " checked" : ""}> El empresario aprobó la vista previa de su perfil</label>
          ${a.canal === "directo" && a.status !== "aprobada" && a.status !== "publicada" ? `<fieldset class="sol-form__row" id="aprobacion">
            <legend>Para aprobar: cómo aprobó el cliente la vista previa (queda en el historial)</legend>
            <label>Medio <select name="aprMedio"><option value="">—</option>${Object.entries(MEDIO_APR).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select></label>
            <label>Fecha <input name="aprFecha" type="date"></label>
            <label>Referencia <input name="aprRef" maxlength="200" placeholder="Respuesta al correo de la vista previa"></label>
          </fieldset>` : ""}
          <div class="sol-form__row">
            <label>BIZ-id publicado <input name="businessId" value="${esc(a.business_id || "")}" placeholder="BIZ-003" pattern="BIZ-\\d{3,6}"></label>
            <label>Slug publicado <input name="businessSlug" value="${esc(a.business_slug || "")}" placeholder="nombre-apellido"></label>
          </div>
          <label>Notas internas <textarea name="notes" rows="3" maxlength="2000">${esc(a.review_notes || "")}</textarea></label>
          <div class="sol-form__actions">
            <button class="btn btn--primary" type="submit">Guardar</button>
            <button class="btn btn--outline" type="button" id="packageBtn"${a.status === "aprobada" || a.status === "publicada" ? "" : " disabled title=\"Disponible cuando la solicitud esté aprobada\""}>Preparar publicación</button>
          </div>
        </form>
        <div id="package"></div>

        <div class="card">
          <h3>Historial</h3>
          <p class="card__hint">Registro de lo ocurrido con esta solicitud. No se puede editar.</p>
          ${historyHtml(events)}
        </div>

        ${deletionHtml(a, deletion)}`;

      bindDeletion(a);
      bindDirecta(a, directa);

      $("#statusForm").addEventListener("submit", async (ev) => {
        ev.preventDefault();
        const f = ev.target;
        try {
          await api(`/api/solicitudes/${encodeURIComponent(a.id)}/estado`, {
            method: "POST",
            headers: { "Content-Type": "application/json", Accept: "application/json" },
            body: JSON.stringify({ status: f.status.value, ownerApproved: f.ownerApproved.checked, businessId: f.businessId.value, businessSlug: f.businessSlug.value, notes: f.notes.value, ...(f.aprMedio ? { aprobacion: { medio: f.aprMedio.value, fecha: f.aprFecha.value, referencia: f.aprRef.value } } : {}) }),
          });
          setStatus("Cambios guardados.");
          loadList(a.id);
        } catch (e) {
          setStatus(e.message, true);
        }
      });
      $("#packageBtn").addEventListener("click", async () => {
        try {
          const p = await api(`/api/solicitudes/${encodeURIComponent(a.id)}/paquete`);
          $("#package").innerHTML = `<div class="card">
            <h3>Paquete de publicación</h3>
            <ol class="sol-steps">${p.steps.map((s) => `<li>${esc(s)}</li>`).join("")}</ol>
            <p><a class="btn btn--outline" href="/api/solicitudes/${esc(a.id)}/imagen" download="${esc(p.imageFile.split("/").pop())}">Descargar imagen (${esc(p.imageFile)})</a></p>
            <label class="sol-code">Ficha para js/businesses.js<textarea readonly rows="16" id="entry">${esc(p.entry)}</textarea></label>
            <button class="btn btn--outline" type="button" id="copyEntry">Copiar ficha</button>
          </div>`;
          $("#copyEntry").addEventListener("click", async () => {
            try { await navigator.clipboard.writeText($("#entry").value); setStatus("Ficha copiada."); } catch (e) { $("#entry").select(); }
          });
        } catch (e) {
          setStatus(e.message, true);
        }
      });
      setStatus("");
    } catch (e) {
      setStatus(e.message, true);
    }
  }

  document.addEventListener("click", async (ev) => {
    const btn = ev.target.closest(".sol-item");
    if (btn) openDetail(btn.dataset.id);
    const stepBtn = ev.target.closest("[data-step]");
    if (stepBtn) {
      try {
        await postJson(`/api/eliminaciones/${encodeURIComponent(stepBtn.dataset.n)}/pasos`, { step: stepBtn.dataset.step });
        setStatus("Paso registrado.");
        loadDeletions();
      } catch (e) {
        setStatus(e.message, true);
      }
    }
  });
  $("#statusFilter").addEventListener("change", () => loadList());
  loadList(new URLSearchParams(location.search).get("id"));
  loadDeletions();
})();
