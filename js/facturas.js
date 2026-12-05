/* Apartado de facturas: operaciones de compra/venta de refinado y crafteo */
(function () {
  'use strict';

  const TIPOS = { refinado: 'Refinado', crafteo: 'Crafteo' };

  function db() { return Store.data; }
  function findOp(id) { return db().operaciones.find((o) => o.id === id); }

  /* ---------- Cálculos ---------- */
  function lineTotal(l) { return (Number(l.cantidad) || 0) * (Number(l.precio) || 0); }

  /** Busca una entrada del inventario: sobrante de una venta ("opId:sobId") o añadida a mano ("inv:id") */
  function findLeftover(ref) {
    const [opId, sobId] = String(ref).split(':');
    if (opId === 'inv') {
      const e = (db().inventario || []).find((x) => x.id === sobId);
      return e ? { op: null, sob: e } : null;
    }
    const op = findOp(opId);
    if (!op || !op.venta) return null;
    const sob = (op.venta.sobrantes || []).find((s) => s.id === sobId);
    return sob ? { op: op, sob: sob } : null;
  }

  /** Sobrantes con su disponibilidad. excludeOpId: no cuenta los usos de esa operación (al editarla) */
  function leftoverPool(excludeOpId) {
    const used = {};
    for (const op of db().operaciones) {
      if (op.id === excludeOpId) continue;
      for (const u of op.compra.sobrantesUsados || []) used[u.ref] = (used[u.ref] || 0) + (Number(u.cantidad) || 0);
    }
    const out = [];
    for (const op of db().operaciones) {
      if (!op.venta) continue;
      for (const s of op.venta.sobrantes || []) {
        const ref = op.id + ':' + s.id;
        const total = Number(s.cantidad) || 0;
        const usado = used[ref] || 0;
        out.push({ ref: ref, op: op, sob: s, total: total, usado: usado, disponible: total - usado });
      }
    }
    for (const e of db().inventario || []) {
      const ref = 'inv:' + e.id;
      const total = Number(e.cantidad) || 0;
      const usado = used[ref] || 0;
      out.push({ ref: ref, op: null, sob: e, total: total, usado: usado, disponible: total - usado });
    }
    return out;
  }

  function originLabel(p) {
    return p.op ? opTitle(p.op) : (p.sob.origen || 'Añadido a mano');
  }
  function originHTML(p) {
    return p.op ? `<a href="#/facturas/${p.op.id}">${U.esc(opTitle(p.op))}</a>` : U.esc(originLabel(p));
  }

  /** La venta está cerrada: solo entonces su beneficio cuenta en los totales.
      Las ventas guardadas antes de existir esta opción se consideran cerradas. */
  function cerrada(op) { return !!(op && op.venta && op.venta.cerrada !== false); }
  /** Día en que se cerró la venta (para los totales por fecha) */
  function fechaCierre(op) { return (op.venta && (op.venta.cerradaFecha || op.venta.fecha)) || U.today(); }
  /** Plata que sigue invertida en una factura sin cerrar: el coste menos lo ya recuperado con ventas y sobrantes */
  function pendiente(op) {
    if (cerrada(op)) return 0;
    const t = calc(op);
    return Math.max(0, t.costeTotal - (op.venta ? t.ventas + t.sobrantes : 0));
  }
  /** Marca una venta como cerrada o la reabre */
  function setCerrada(op, on) {
    if (!op.venta) return;
    op.venta.cerrada = !!on;
    op.venta.cerradaFecha = on ? (op.venta.cerradaFecha || U.today()) : null;
  }
  const ESTADOS = { '': 'Todas', abiertas: 'Sin cerrar', cerradas: 'Cerradas' };

  function calc(op) {
    const c = op.compra;
    const compra = U.sum(c.lineas || [], lineTotal);
    const sobUsados = U.sum(c.sobrantesUsados || [], (u) => {
      const f = findLeftover(u.ref);
      return f ? (Number(u.cantidad) || 0) * (Number(f.sob.valor) || 0) : 0;
    });
    const costes = U.sum(c.costes || [], (x) => x.importe);
    const costeTotal = compra + sobUsados + costes;
    const v = op.venta;
    const ventasBrutas = v ? U.sum(v.lineas || [], lineTotal) : 0;
    const impuestos = ventasBrutas * U.taxRate(v);
    const ventas = ventasBrutas - impuestos;
    const sobrantes = v ? U.sum(v.sobrantes || [], (s) => (Number(s.cantidad) || 0) * (Number(s.valor) || 0)) : 0;
    const beneficio = ventas + sobrantes - costeTotal;
    return {
      compra, sobUsados, costes, costeTotal, ventas, ventasBrutas, impuestos, sobrantes, beneficio,
      beneficioPlata: ventas - costeTotal,
      rentabilidad: costeTotal > 0 ? beneficio / costeTotal : null,
      uCompradas: U.sum(c.lineas || [], (l) => l.cantidad),
      uVendidas: v ? U.sum(v.lineas || [], (l) => l.cantidad) : 0,
    };
  }

  /** Precio medio de compra de un recurso dentro de una operación (para valorar sobrantes) */
  function avgPurchasePrice(op, key) {
    let q = 0, t = 0;
    for (const l of op.compra.lineas || []) {
      if (D.lineKey(l) === key) { q += Number(l.cantidad) || 0; t += lineTotal(l); }
    }
    for (const u of op.compra.sobrantesUsados || []) {
      const f = findLeftover(u.ref);
      if (f && D.lineKey(f.sob) === key) { q += Number(u.cantidad) || 0; t += (Number(u.cantidad) || 0) * (Number(f.sob.valor) || 0); }
    }
    return q > 0 ? t / q : null;
  }

  /* ---------- Vistas ---------- */
  function render(el, parts) {
    const id = parts[1];
    if (!id) return renderList(el);
    if (id === 'nueva') return renderCompraEditor(el, null);
    const op = findOp(id);
    if (!op) { el.innerHTML = `<p class="empty">No existe esa factura.</p>`; return; }
    if (parts[2] === 'compra') return renderCompraEditor(el, op);
    if (parts[2] === 'venta') return renderVentaEditor(el, op);
    return renderDetail(el, op);
  }

  function linesSummary(lines) {
    if (!lines || !lines.length) return '<span class="muted">Sin líneas</span>';
    const first = lines.slice(0, 3).map((l) =>
      `<span class="chip">${U.tierLabel(l.t, l.e)} ${U.esc(D.lineName(l))} × ${U.fmt(l.cantidad)}</span>`).join('');
    return first + (lines.length > 3 ? `<span class="chip muted">+${lines.length - 3} más</span>` : '');
  }

  function renderList(el) {
    const ops = db().operaciones.slice().sort((a, b) => (b.compra.fecha || '').localeCompare(a.compra.fecha || '') || b.creado - a.creado);
    const filtro = renderList.filtro || '';
    const estado = renderList.estado || '';
    const shown = ops.filter((o) => (!filtro || o.tipo === filtro)
      && (!estado || (estado === 'cerradas') === cerrada(o)));
    const totals = shown.map(calc);
    const pool = leftoverPool(null).filter((p) => p.disponible > 0);
    const benef = U.sum(shown.filter(cerrada).map(calc), (t) => t.beneficio);

    el.innerHTML = `
      <div class="page-head">
        <h1>Facturas</h1>
        <div class="actions">
          <div class="seg" id="fl-estado">${Object.entries(ESTADOS).map(([k, l]) => `<button type="button" data-estado="${k}" class="${estado === k ? 'on' : ''}">${l}${k === 'abiertas' ? ` (${ops.filter((o) => !cerrada(o)).length})` : ''}</button>`).join('')}</div>
          <select id="fl-tipo">
            <option value="">Todos los tipos</option>
            ${Object.entries(TIPOS).map(([k, v]) => `<option value="${k}" ${filtro === k ? 'selected' : ''}>${v}</option>`).join('')}
          </select>
          <a class="btn primary" href="#/facturas/nueva">+ Nueva factura de compra</a>
        </div>
      </div>

      <div class="stats">
        <div class="stat"><span>Operaciones</span><b>${shown.length}</b></div>
        <div class="stat"><span><img class="ico" src="img/plata.png" alt="">Invertido</span><b>${U.fmt(U.sum(totals, (t) => t.costeTotal))}</b></div>
        <div class="stat"><span><img class="ico" src="img/plata.png" alt="">Vendido (neto)</span><b>${U.fmt(U.sum(totals, (t) => t.ventas))}</b></div>
        <div class="stat"><span><img class="ico" src="img/plata.png" alt="">Beneficio (facturas cerradas)</span><b class="${sign(benef)}">${U.fmtSigned(benef)}</b></div>
      </div>

      <div class="op-list">
        ${shown.length ? `<div class="op-row op-head"><div>Factura de compra</div><div>Factura de venta</div><div>Rendimiento</div></div>` : ''}
        ${shown.map((op, i) => opRow(op, totals[i])).join('') || `<p class="empty">Todavía no hay facturas. Crea la primera factura de compra.</p>`}
      </div>

      <details class="card" id="inv" open>
        <summary><h2>Inventario (${pool.length})</h2></summary>
        <p class="hint">Recursos disponibles para usar en tus facturas de compra: los sobrantes de tus ventas y lo que añadas a mano (por ejemplo, lo que farmeas).</p>
        ${pool.length ? `<div class="table-wrap"><table class="tbl">
          <thead><tr><th>Recurso</th><th class="r">Disponible</th><th class="r">Valor unit.</th><th class="r">Valor total</th><th>Procede de</th><th></th></tr></thead>
          <tbody>${pool.map((p) => `<tr>
            <td>${U.tierLabel(p.sob.t, p.sob.e)} ${U.esc(D.lineName(p.sob))}</td>
            <td class="r">${U.fmt(p.disponible)} <span class="muted">/ ${U.fmt(p.total)}</span></td>
            <td class="r">${U.fmt(p.sob.valor, 2)}</td>
            <td class="r">${U.fmt(p.disponible * (Number(p.sob.valor) || 0))}</td>
            <td>${originHTML(p)}${p.sob.fecha ? ` <span class="muted small">${U.fmtDate(p.sob.fecha)}</span>` : ''}</td>
            <td class="r">${!p.op && !p.usado ? `<button class="icon-btn" data-inv-del="${p.sob.id}" title="Quitar del inventario">✕</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`
          : '<p class="muted">El inventario está vacío.</p>'}

        <form id="inv-add" class="inv-add" autocomplete="off">
          <h3>Añadir al inventario</h3>
          <div class="inv-add-grid">
            ${Picker.html({}, { list: 'all', placeholder: 'Recurso…' })}
            <label>Cantidad${U.numInput('cantidad', '', 'placeholder="0"')}</label>
            <label>Valor unitario <small>(opcional)</small>${U.numInput('valor', '', 'placeholder="0"')}</label>
            <label>Origen<input type="text" name="origen" value="Farmeo"></label>
            <button type="button" class="btn small save">+ Añadir</button>
          </div>
        </form>
      </details>`;

    U.$('#fl-tipo', el).addEventListener('change', (e) => { renderList.filtro = e.target.value; renderList(el); });
    U.$$('[data-estado]', el).forEach((b) => b.addEventListener('click', () => { renderList.estado = b.dataset.estado; renderList(el); }));

    const invForm = U.$('#inv-add', el);
    Picker.bind(invForm);
    U.onSave(invForm, () => {
      const p = Picker.read(U.$('[data-picker]', invForm));
      const cantidad = U.parseNum(U.$('[name=cantidad]', invForm).value);
      if (!p.nombre || !(cantidad > 0)) { alert('Elige un recurso y una cantidad.'); return; }
      db().inventario = db().inventario || [];
      db().inventario.push({
        id: U.uid(), fecha: U.today(), fam: p.fam, nombre: p.nombre, t: p.t, e: p.e, cantidad: cantidad,
        valor: U.parseNum(U.$('[name=valor]', invForm).value),
        origen: U.$('[name=origen]', invForm).value.trim() || 'Añadido a mano',
      });
      Store.save();
      renderList.invOpen = true;
      U.toast('Añadido al inventario', 'ok');
      renderList(el);
    });
    U.$$('[data-inv-del]', el).forEach((b) => b.addEventListener('click', () => {
      if (!confirm('¿Quitar este recurso del inventario?')) return;
      db().inventario = db().inventario.filter((x) => x.id !== b.dataset.invDel);
      Store.save();
      renderList(el);
    }));
  }

  function sign(n) { return n > 0 ? 'pos' : n < 0 ? 'neg' : ''; }
  function opTitle(op) { return op.nombre || `${TIPOS[op.tipo] || ''} ${U.fmtDate(op.compra.fecha)}`; }

  function estadoTag(op) {
    return cerrada(op) ? '<span class="tag tag-cerrada">Cerrada</span>' : '<span class="tag tag-abierta">Sin cerrar</span>';
  }

  function opRow(op, t) {
    const venta = op.venta
      ? `<div class="inv inv-venta">
          <div class="inv-top"><b>Venta</b>${estadoTag(op)}<span>${U.fmtDate(op.venta.fecha)}</span></div>
          <div class="chips">${linesSummary(op.venta.lineas)}</div>
          <div class="inv-total">${U.fmt(t.ventas)} <small>plata</small>${t.sobrantes ? ` <small class="muted">+ ${U.fmt(t.sobrantes)} en sobrantes</small>` : ''}</div>
        </div>`
      : `<div class="inv inv-venta pending">
          <span class="muted">Venta pendiente</span>
          <a class="btn small" href="#/facturas/${op.id}/venta" onclick="event.stopPropagation()">+ Crear factura de venta</a>
        </div>`;
    return `<div class="op-row" data-go="#/facturas/${op.id}" tabindex="0">
      <div class="inv inv-compra">
        <div class="inv-top"><b>${U.esc(opTitle(op))}</b><span class="tag tag-${op.tipo}">${TIPOS[op.tipo] || ''}</span></div>
        <div class="chips">${linesSummary(op.compra.lineas)}</div>
        <div class="inv-total">${U.fmt(t.costeTotal)} <small>plata invertida</small>${op.tipo === 'crafteo' && !(op.compra.costes || []).length ? ' <span class="chip warn-chip">Coste de crafteo pendiente</span>' : ''}</div>
      </div>
      ${venta}
      <div class="inv inv-rend">
        ${cerrada(op) ? `<div class="big ${sign(t.beneficio)}">${U.fmtSigned(t.beneficio)}</div><div class="${sign(t.beneficio)}">${U.pct(t.rentabilidad)}</div>`
          : op.venta ? `<div class="muted">${U.fmtSigned(t.beneficio)}</div><div class="muted small">Provisional · sin cerrar</div>` : '<span class="muted">—</span>'}
      </div>
    </div>`;
  }

  /* ---------- Detalle (compra + venta + rendimiento) ---------- */
  function linesTable(lines, priceLabel) {
    if (!lines || !lines.length) return '<p class="muted">Sin líneas.</p>';
    return `<table class="tbl">
      <thead><tr><th>Nivel</th><th>Objeto</th><th class="r">Cantidad</th><th class="r">${priceLabel || 'Precio'}</th><th class="r">Total</th></tr></thead>
      <tbody>${lines.map((l) => `<tr><td>${U.tierLabel(l.t, l.e)}</td><td>${U.esc(D.lineName(l))}</td>
        <td class="r">${U.fmt(l.cantidad)}</td><td class="r">${U.fmt(l.precio != null ? l.precio : l.valor, 2)}</td>
        <td class="r">${U.fmt((Number(l.cantidad) || 0) * (Number(l.precio != null ? l.precio : l.valor) || 0))}</td></tr>`).join('')}</tbody>
    </table>`;
  }

  function renderDetail(el, op) {
    const t = calc(op);
    const c = op.compra;
    const usados = (c.sobrantesUsados || []).map((u) => {
      const f = findLeftover(u.ref);
      return f ? Object.assign({}, f.sob, { cantidad: u.cantidad, origenHTML: originHTML(f) }) : null;
    }).filter(Boolean);

    el.innerHTML = `
      <div class="page-head">
        <div><a href="#/facturas" class="back">← Facturas</a><h1>${U.esc(opTitle(op))} <span class="tag tag-${op.tipo}">${TIPOS[op.tipo]}</span></h1></div>
        <div class="actions"><button class="btn danger" id="del-op">Eliminar operación</button></div>
      </div>

      <div class="two-col">
        <section class="card">
          <div class="card-head"><h2>Factura de compra</h2><a class="btn small" href="#/facturas/${op.id}/compra">Editar</a></div>
          <p class="muted">Fecha: ${U.fmtDate(c.fecha)}</p>
          <h3>Recursos comprados</h3>
          ${linesTable(c.lineas)}
          ${usados.length ? `<h3>Recursos del inventario usados</h3>
            <table class="tbl"><thead><tr><th>Nivel</th><th>Recurso</th><th class="r">Cantidad</th><th class="r">Valor unit.</th><th class="r">Total</th><th>Origen</th></tr></thead>
            <tbody>${usados.map((s) => `<tr><td>${U.tierLabel(s.t, s.e)}</td><td>${U.esc(D.lineName(s))}</td><td class="r">${U.fmt(s.cantidad)}</td>
              <td class="r">${U.fmt(s.valor, 2)}</td><td class="r">${U.fmt(s.cantidad * (Number(s.valor) || 0))}</td>
              <td>${s.origenHTML}</td></tr>`).join('')}</tbody></table>` : ''}
          <h3>Costes de crafteo <span class="muted">(opcional)</span></h3>
          ${(c.costes || []).length
            ? `<table class="tbl"><tbody>${c.costes.map((x) => `<tr><td>${U.esc(x.concepto || 'Coste de crafteo')}</td><td class="r">${U.fmt(x.importe)}</td></tr>`).join('')}</tbody></table>`
            : `<p class="muted small">${op.tipo === 'crafteo' ? 'Pendiente: añádelo cuando lo sepas.' : 'Sin costes.'}</p>`}
          <form class="row quick-cost" id="q-cost" autocomplete="off">
            <input type="text" name="concepto" value="Tasa de la estación de crafteo">
            ${U.numInput('importe', '', 'placeholder="Importe"')}
            <button type="button" class="btn small save">+ Añadir</button>
          </form>
          ${c.notas ? `<p class="notes">${U.esc(c.notas)}</p>` : ''}
          <div class="inv-total">Total: ${U.fmt(t.costeTotal)} <small>plata</small></div>
        </section>

        <section class="card">
          <div class="card-head"><h2>Factura de venta ${op.venta ? estadoTag(op) : ''}</h2>${op.venta ? `<a class="btn small" href="#/facturas/${op.id}/venta">Editar</a>` : ''}</div>
          ${op.venta ? `
            <div class="cierre ${cerrada(op) ? 'on' : ''}">
              <p class="small">${cerrada(op)
                ? `Venta cerrada${op.venta.cerradaFecha ? ' el ' + U.fmtDate(op.venta.cerradaFecha) : ''}: su beneficio cuenta en los totales.`
                : 'Venta sin cerrar: el beneficio aún no cuenta en los totales. Ciérrala cuando hayas vendido todo.'}</p>
              <button type="button" class="btn small ${cerrada(op) ? '' : 'primary'}" id="toggle-cierre">${cerrada(op) ? 'Reabrir venta' : '✓ Marcar venta como cerrada'}</button>
            </div>
            <p class="muted">Fecha: ${U.fmtDate(op.venta.fecha)}</p>
            <h3>Productos vendidos</h3>
            ${linesTable(op.venta.lineas)}
            <h3>Recursos sobrantes</h3>
            ${(op.venta.sobrantes || []).length ? linesTable(op.venta.sobrantes, 'Valor unit.') : '<p class="muted">No sobró nada.</p>'}
            ${op.venta.notas ? `<p class="notes">${U.esc(op.venta.notas)}</p>` : ''}
            <p class="muted small">Impuesto de venta: ${U.pct(U.taxRate(op.venta))}${op.venta.orden ? ' (incluye 2,5 % de orden de venta)' : ''}${op.venta.impuesto ? '' : ' · importes ya netos'}</p>
            <div class="inv-total">Total vendido: ${U.fmt(t.ventasBrutas)} <small>plata</small>${t.impuestos ? ` · neto ${U.fmt(t.ventas)}` : ''}</div>`
          : `<p class="muted">Aún no has registrado la venta de esta operación.</p>
             <a class="btn primary" href="#/facturas/${op.id}/venta">+ Crear factura de venta</a>`}
        </section>
      </div>

      <section class="card rend">
        <h2>Rendimiento total</h2>
        <div class="rend-grid">
          <div><span>Compra de recursos</span><b>${U.fmt(t.compra)}</b></div>
          <div><span>Inventario usado (valor)</span><b>${U.fmt(t.sobUsados)}</b></div>
          <div><span>Costes de crafteo</span><b>${U.fmt(t.costes)}</b></div>
          <div class="hl"><span>Coste total</span><b>${U.fmt(t.costeTotal)}</b></div>
          <div><span>Ventas (brutas)</span><b>${U.fmt(t.ventasBrutas)}</b></div>
          <div><span>Impuestos de venta</span><b class="${t.impuestos ? 'neg' : ''}">${t.impuestos ? '−' + U.fmt(t.impuestos) : '0'}</b></div>
          <div><span>Sobrantes generados (valor)</span><b>${U.fmt(t.sobrantes)}</b></div>
          <div class="hl"><span>Beneficio${op.venta && !cerrada(op) ? ' (provisional)' : ''}</span><b class="${sign(t.beneficio)}">${op.venta ? U.fmtSigned(t.beneficio) : '—'}</b></div>
          <div class="hl"><span>Rentabilidad</span><b class="${sign(t.beneficio)}">${op.venta ? U.pct(t.rentabilidad) : '—'}</b></div>
        </div>
        <p class="muted small">Beneficio = ventas − impuestos de venta + valor de los sobrantes (pasan a tu inventario) − coste total.
          Solo en plata (sin contar sobrantes): <b class="${sign(t.beneficioPlata)}">${op.venta ? U.fmtSigned(t.beneficioPlata) : '—'}</b>.
          Unidades compradas: ${U.fmt(t.uCompradas)} · vendidas: ${U.fmt(t.uVendidas)}.</p>
      </section>`;

    const tc = U.$('#toggle-cierre', el);
    if (tc) tc.addEventListener('click', () => {
      setCerrada(op, !cerrada(op));
      Store.save();
      U.toast(cerrada(op) ? 'Venta cerrada: el beneficio ya cuenta en los totales' : 'Venta reabierta', 'ok');
      renderDetail(el, op);
    });

    const qc = U.$('#q-cost', el);
    U.onSave(qc, () => {
      const importe = U.parseNum(U.$('[name=importe]', qc).value);
      if (!importe) { alert('Escribe el importe.'); return; }
      op.compra.costes = op.compra.costes || [];
      op.compra.costes.push({ concepto: U.$('[name=concepto]', qc).value.trim(), importe: importe });
      Store.save();
      U.toast('Coste de crafteo añadido', 'ok');
      renderDetail(el, op);
    });

    U.$('#del-op', el).addEventListener('click', () => {
      const refs = (op.venta ? op.venta.sobrantes || [] : []).map((s) => op.id + ':' + s.id);
      const usedBy = db().operaciones.filter((o) => o.id !== op.id && (o.compra.sobrantesUsados || []).some((u) => refs.includes(u.ref)));
      if (usedBy.length) {
        alert('No se puede eliminar: sus sobrantes se usan en ' + usedBy.map(opTitle).join(', ') + '.');
        return;
      }
      if (!confirm('¿Eliminar esta operación (compra y venta)?')) return;
      db().operaciones = db().operaciones.filter((o) => o.id !== op.id);
      Store.save();
      location.hash = '#/facturas';
    });
  }

  /* ---------- Componentes de edición ---------- */
  function lineRow(l, opts) {
    l = l || {};
    const priceField = opts.priceField || 'precio';
    return `<tr class="line">
      <td>${Picker.html(l, { list: 'all' })}</td>
      <td>${U.numInput('cantidad', l.cantidad, 'placeholder="0"')}</td>
      <td>${U.numInput(priceField, l[priceField], 'placeholder="0"')}</td>
      <td class="r sub">—</td>
      <td><button type="button" class="icon-btn del-line" title="Quitar línea">✕</button></td>
    </tr>`;
  }

  function lineTableHTML(id, lines, opts) {
    return `<table class="tbl edit" id="${id}">
      <thead><tr><th>Objeto · nivel · encantamiento</th><th>Cantidad</th><th>${opts.priceLabel}</th><th class="r">Subtotal</th><th></th></tr></thead>
      <tbody>${(lines && lines.length ? lines : [{}]).map((l) => lineRow(l, opts)).join('')}</tbody>
    </table>
    <button type="button" class="btn small add-line" data-target="${id}">+ Añadir línea</button>`;
  }

  function readLines(table, priceField) {
    return U.$$('tr.line', table).map((tr) => {
      const p = Picker.read(U.$('[data-picker]', tr));
      const out = { fam: p.fam, nombre: p.nombre, t: p.t, e: p.e, cantidad: U.parseNum(U.$('[name=cantidad]', tr).value) };
      out[priceField] = U.parseNum(U.$(`[name=${priceField}]`, tr).value);
      const prev = tr.dataset.sid;
      if (prev) out.id = prev;
      return out;
    }).filter((l) => l.nombre && l.cantidad > 0);
  }

  function wireLineTables(form, opts, onChange) {
    form.addEventListener('click', (e) => {
      const add = e.target.closest('.add-line');
      if (add) {
        const tb = U.$('#' + add.dataset.target + ' tbody', form);
        const o = (opts[add.dataset.target]) || { priceLabel: 'Precio' };
        tb.insertAdjacentHTML('beforeend', add.dataset.target === 'tb-usados' ? usadoRow({}, o.pool) : add.dataset.target === 'tb-costes' ? costeRow({}) : lineRow({}, o));
        Picker.bind(tb, onChange);
        onChange();
      }
      const del = e.target.closest('.del-line');
      if (del) { del.closest('tr').remove(); onChange(); }
    });
    form.addEventListener('input', onChange);
    form.addEventListener('change', onChange);
    Picker.bind(form, onChange);
  }

  function updateSubtotals(form, priceField) {
    let total = 0;
    U.$$('tr.line', form).forEach((tr) => {
      const q = U.$('[name=cantidad]', tr);
      const p = U.$(`[name=${tr.closest('table').dataset.price || priceField}]`, tr);
      if (!q || !p) return;
      const v = U.parseNum(q.value) * U.parseNum(p.value);
      U.$('.sub', tr).textContent = U.fmt(v);
      total += v;
    });
    return total;
  }

  /* ---------- Editor de compra ---------- */
  function usadoRow(u, pool) {
    return `<tr class="usado">
      <td><select name="ref"><option value="">— Elige del inventario —</option>${pool.map((p) =>
        `<option value="${p.ref}" ${u.ref === p.ref ? 'selected' : ''}>${U.tierLabel(p.sob.t, p.sob.e)} ${U.esc(D.lineName(p.sob))} · ${U.esc(originLabel(p))} · disp. ${U.fmt(p.disponible)}</option>`).join('')}</select></td>
      <td>${U.numInput('cantidad', u.cantidad, 'placeholder="0"')}</td>
      <td class="r val">—</td>
      <td class="r sub">—</td>
      <td><button type="button" class="icon-btn del-line" title="Quitar">✕</button></td>
    </tr>`;
  }

  function costeRow(x) {
    return `<tr class="coste">
      <td><input type="text" name="concepto" value="${U.esc(x.concepto || 'Tasa de la estación de crafteo')}"></td>
      <td>${U.numInput('importe', x.importe, 'placeholder="0"')}</td>
      <td><button type="button" class="icon-btn del-line" title="Quitar">✕</button></td>
    </tr>`;
  }

  function renderCompraEditor(el, op) {
    const isNew = !op;
    const c = op ? op.compra : { fecha: U.today(), lineas: Facturas.prefill || [], sobrantesUsados: [], costes: [], notas: '' };
    const tipo = op ? op.tipo : (Facturas.prefillTipo || 'refinado');
    const nombre = op ? op.nombre || '' : '';
    Facturas.prefill = null; Facturas.prefillTipo = null;
    const pool = leftoverPool(op ? op.id : null).filter((p) => p.disponible > 0 || (c.sobrantesUsados || []).some((u) => u.ref === p.ref));

    el.innerHTML = `
      <div class="page-head"><div><a href="${isNew ? '#/facturas' : '#/facturas/' + op.id}" class="back">← Volver</a>
        <h1>${isNew ? 'Nueva factura de compra' : 'Editar factura de compra'}</h1></div></div>
      <form class="card form" id="f-compra" autocomplete="off">
        <div class="grid3">
          <label>Nombre / descripción<input type="text" name="nombre" value="${U.esc(nombre)}" placeholder="p. ej. Lingotes T5 semana 12"></label>
          <label>Fecha<input type="date" name="fecha" value="${U.esc(c.fecha)}"></label>
          <label>Tipo de operación<select name="tipo">${Object.entries(TIPOS).map(([k, v]) => `<option value="${k}" ${tipo === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
        </div>

        <h2>Recursos comprados</h2>
        <p class="hint">Puedes mezclar varios recursos, niveles y encantamientos. Los precios admiten formatos como <code>1.250</code>, <code>2,5k</code> o <code>1,2m</code>.</p>
        ${lineTableHTML('tb-lineas', c.lineas, { priceLabel: 'Precio unitario' })}

        <h2>Recursos del inventario</h2>
        <p class="hint">Recursos de tu inventario (sobrantes de otras operaciones o añadidos a mano, como lo que farmeas) que usas en esta. Se valoran al precio con el que se registraron.</p>
        <table class="tbl edit" id="tb-usados">
          <thead><tr><th>Recurso del inventario</th><th>Cantidad usada</th><th class="r">Valor unit.</th><th class="r">Subtotal</th><th></th></tr></thead>
          <tbody>${(c.sobrantesUsados || []).map((u) => usadoRow(u, pool)).join('')}</tbody>
        </table>
        ${pool.length ? `<button type="button" class="btn small add-line" data-target="tb-usados">+ Usar del inventario</button>` : '<p class="muted small">El inventario está vacío.</p>'}

        <h2>Coste de crafteo <span class="muted">(opcional)</span></h2>
        <p class="hint">Lo que pagas en la estación (tasa de uso / nutrición) u otros gastos. Si todavía no lo sabes, déjalo vacío: puedes añadirlo más tarde desde la factura o editándola en cualquier momento.</p>
        <table class="tbl edit" id="tb-costes">
          <thead><tr><th>Concepto</th><th>Importe</th><th></th></tr></thead>
          <tbody>${(c.costes || []).map(costeRow).join('')}</tbody>
        </table>
        <button type="button" class="btn small add-line" data-target="tb-costes">+ Añadir coste de crafteo</button>

        <label>Notas<textarea name="notas" rows="2">${U.esc(c.notas || '')}</textarea></label>

        <div class="form-foot">
          <div class="total">Total compra: <b id="tot">0</b> plata</div>
          <div class="actions"><a class="btn" href="${isNew ? '#/facturas' : '#/facturas/' + op.id}">Cancelar</a><button class="btn primary save" type="button">Guardar</button></div>
        </div>
      </form>`;

    const form = U.$('#f-compra', el);
    const poolByRef = Object.fromEntries(pool.map((p) => [p.ref, p]));
    const refresh = () => {
      let total = updateSubtotals(form, 'precio');
      U.$$('tr.usado', form).forEach((tr) => {
        const p = poolByRef[U.$('[name=ref]', tr).value];
        const q = U.parseNum(U.$('[name=cantidad]', tr).value);
        const val = p ? Number(p.sob.valor) || 0 : 0;
        U.$('.val', tr).textContent = p ? U.fmt(val, 2) : '—';
        U.$('.sub', tr).textContent = U.fmt(q * val);
        tr.classList.toggle('warn', !!p && q > p.disponible);
        total += q * val;
      });
      U.$$('tr.coste', form).forEach((tr) => { total += U.parseNum(U.$('[name=importe]', tr).value); });
      U.$('#tot', form).textContent = U.fmt(total);
    };
    wireLineTables(form, { 'tb-lineas': { priceLabel: 'Precio unitario' }, 'tb-usados': { pool: pool } }, refresh);
    refresh();

    U.onSave(form, () => {
      const fd = new FormData(form);
      const usados = U.$$('tr.usado', form).map((tr) => ({ ref: U.$('[name=ref]', tr).value, cantidad: U.parseNum(U.$('[name=cantidad]', tr).value) }))
        .filter((u) => u.ref && u.cantidad > 0);
      for (const u of usados) {
        const p = poolByRef[u.ref];
        if (p && u.cantidad > p.disponible) {
          alert(`Estás usando ${U.fmt(u.cantidad)} de "${D.lineName(p.sob)}" pero en el inventario solo hay ${U.fmt(p.disponible)}.`);
          return;
        }
      }
      const compra = {
        fecha: fd.get('fecha') || U.today(),
        lineas: readLines(U.$('#tb-lineas', form), 'precio'),
        sobrantesUsados: usados,
        costes: U.$$('tr.coste', form).map((tr) => ({ concepto: U.$('[name=concepto]', tr).value.trim(), importe: U.parseNum(U.$('[name=importe]', tr).value) }))
          .filter((x) => x.importe),
        notas: fd.get('notas') || '',
      };
      if (!compra.lineas.length && !compra.sobrantesUsados.length) {
        alert('Añade al menos un recurso comprado o un recurso del inventario.');
        return;
      }
      if (isNew) {
        op = { id: U.uid(), creado: Date.now(), tipo: fd.get('tipo'), nombre: fd.get('nombre').trim(), compra: compra, venta: null };
        db().operaciones.push(op);
      } else {
        op.tipo = fd.get('tipo');
        op.nombre = fd.get('nombre').trim();
        op.compra = compra;
      }
      Store.save();
      U.toast('Factura de compra guardada', 'ok');
      location.hash = '#/facturas/' + op.id;
    });
  }

  /* ---------- Editor de venta ---------- */
  function renderVentaEditor(el, op) {
    const v = op.venta || Object.assign({ fecha: U.today(), lineas: [], sobrantes: [], notas: '' }, U.taxDefault());
    const isNew = !op.venta;

    // propuesta inicial de productos: el siguiente paso de lo comprado (refinado del mismo tier)
    let lineas = v.lineas;
    if (isNew && op.tipo === 'refinado') {
      const prods = new Set();
      for (const l of op.compra.lineas) {
        const prod = l.fam ? findRefinedProduct(D.variantId(l.fam, l.t, l.e)) : null;
        if (prod) prods.add(prod);
      }
      // si se compró toda la cadena (T2…T6), solo se propone el producto final:
      // se descartan los refinados que son ingrediente de otro producto propuesto
      const ingredients = new Set();
      for (const id of prods) for (const [rid] of (D.item(id).r || [{ r: [] }])[0].r) ingredients.add(rid);
      lineas = Array.from(prods).filter((id) => !ingredients.has(id)).map((id) => {
        const p = D.item(id);
        return { fam: p.f, t: p.t, e: p.e, nombre: D.family(p.f).n };
      });
    }

    const usedRefs = db().operaciones.filter((o) => o.id !== op.id)
      .flatMap((o) => (o.compra.sobrantesUsados || []).map((u) => u.ref));

    el.innerHTML = `
      <div class="page-head"><div><a href="#/facturas/${op.id}" class="back">← Volver</a>
        <h1>${isNew ? 'Nueva factura de venta' : 'Editar factura de venta'}</h1>
        <p class="muted">Vinculada a la compra: <b>${U.esc(opTitle(op))}</b> · coste ${U.fmt(calc(op).costeTotal)} plata</p></div></div>
      <form class="card form" id="f-venta" autocomplete="off">
        <div class="grid3"><label>Fecha<input type="date" name="fecha" value="${U.esc(v.fecha)}"></label>${U.taxFields(v)}</div>

        <h2>${op.tipo === 'refinado' ? 'Recursos refinados vendidos' : 'Objetos vendidos'}</h2>
        ${lineTableHTML('tb-lineas', lineas, { priceLabel: 'Precio unitario' })}

        <h2>Recursos sobrantes</h2>
        <p class="hint">Lo que no se ha usado en el refinado o crafteo (por ejemplo recursos en bruto devueltos por la tasa de retorno). Pasarán a tu inventario para usarlos en futuras facturas de compra. El valor unitario se propone con el precio medio de compra.</p>
        <table class="tbl edit" id="tb-sobrantes" data-price="valor">
          <thead><tr><th>Recurso · nivel · encantamiento</th><th>Cantidad</th><th>Valor unitario</th><th class="r">Subtotal</th><th></th></tr></thead>
          <tbody>${(v.sobrantes || []).map((s) => lineRow(s, { priceField: 'valor' }).replace('<tr class="line">', `<tr class="line" data-sid="${s.id}">`)).join('')}</tbody>
        </table>
        <button type="button" class="btn small add-line" data-target="tb-sobrantes">+ Añadir sobrante</button>

        <label>Notas<textarea name="notas" rows="2">${U.esc(v.notas || '')}</textarea></label>
        <label class="chk cierre-chk"><input type="checkbox" name="cerrada" ${!isNew && cerrada(op) ? 'checked' : ''}> <b>Venta cerrada</b>
          <small>Márcalo cuando hayas vendido todo. Hasta entonces, el ingreso o la pérdida de esta factura no cuenta en los beneficios.</small></label>
        <div class="form-foot">
          <div class="total">Ventas: <b id="tot">0</b> · Impuesto: <b id="tot-imp">0</b> · Neto: <b id="tot-net">0</b> · Sobrantes: <b id="tot2">0</b></div>
          <div class="actions">
            ${!isNew ? '<button type="button" class="btn danger" id="del-venta">Eliminar venta</button>' : ''}
            <a class="btn" href="#/facturas/${op.id}">Cancelar</a><button class="btn primary save" type="button">Guardar</button></div>
        </div>
      </form>`;

    const form = U.$('#f-venta', el);
    const refresh = (pk) => {
      // al elegir un sobrante nuevo, proponer el valor con el precio medio de compra
      if (pk && pk.closest && pk.closest('#tb-sobrantes')) {
        const tr = pk.closest('tr');
        const inp = U.$('[name=valor]', tr);
        const p = Picker.read(pk);
        const avg = avgPurchasePrice(op, D.lineKey(p));
        if (avg != null && (!inp.value || inp.dataset.auto)) { inp.value = String(Math.round(avg * 100) / 100).replace('.', ','); inp.dataset.auto = '1'; }
      }
      let tv = 0, ts = 0;
      U.$$('#tb-lineas tr.line', form).forEach((tr) => {
        const x = U.parseNum(U.$('[name=cantidad]', tr).value) * U.parseNum(U.$('[name=precio]', tr).value);
        U.$('.sub', tr).textContent = U.fmt(x); tv += x;
      });
      U.$$('#tb-sobrantes tr.line', form).forEach((tr) => {
        const x = U.parseNum(U.$('[name=cantidad]', tr).value) * U.parseNum(U.$('[name=valor]', tr).value);
        U.$('.sub', tr).textContent = U.fmt(x); ts += x;
      });
      U.$('#tot', form).textContent = U.fmt(tv);
      const imp = tv * U.taxRate(U.readTax(form));
      U.$('#tot-imp', form).textContent = imp ? '−' + U.fmt(imp) : '0';
      U.$('#tot-net', form).textContent = U.fmt(tv - imp);
      U.$('#tot2', form).textContent = U.fmt(ts);
    };
    wireLineTables(form, { 'tb-lineas': { priceLabel: 'Precio unitario' }, 'tb-sobrantes': { priceField: 'valor', priceLabel: 'Valor unitario' } }, refresh);
    form.addEventListener('input', (e) => { if (e.target.name === 'valor') delete e.target.dataset.auto; });
    form.addEventListener('change', (e) => { if (e.target.name === 'impuesto' || e.target.name === 'orden') refresh(); });
    refresh();

    U.onSave(form, () => {
      const fd = new FormData(form);
      const sobrantes = readLines(U.$('#tb-sobrantes', form), 'valor').map((s) => Object.assign(s, { id: s.id || U.uid() }));
      // no permitir dejar sin cantidad un sobrante que ya se está usando
      const pool = leftoverPool(null);
      for (const p of pool.filter((x) => x.op && x.op.id === op.id && x.usado > 0)) {
        const s = sobrantes.find((x) => x.id === p.sob.id);
        if (!s || s.cantidad < p.usado) {
          alert(`El sobrante "${D.lineName(p.sob)}" ya está en tu inventario y se usa (${U.fmt(p.usado)} unidades) en otra factura. No puedes dejar menos cantidad.`);
          return;
        }
      }
      const prev = op.venta;
      op.venta = Object.assign({
        creado: (prev && prev.creado) || Date.now(),
        fecha: fd.get('fecha') || U.today(),
        lineas: readLines(U.$('#tb-lineas', form), 'precio'),
        sobrantes: sobrantes,
        notas: fd.get('notas') || '',
      }, U.readTax(form));
      const cerrar = !!fd.get('cerrada');
      op.venta.cerrada = cerrar;
      const yaCerrada = prev && prev.cerrada !== false; // si ya estaba cerrada se conserva su fecha de cierre
      op.venta.cerradaFecha = !cerrar ? null : yaCerrada ? (prev.cerradaFecha || null) : U.today();
      Store.save();
      U.toast(cerrar ? 'Factura de venta guardada y cerrada' : 'Factura de venta guardada (sin cerrar)', 'ok');
      location.hash = '#/facturas/' + op.id;
    });

    const del = U.$('#del-venta', form);
    if (del) del.addEventListener('click', () => {
      const refs = (op.venta.sobrantes || []).map((s) => op.id + ':' + s.id);
      if (usedRefs.some((r) => refs.includes(r))) { alert('No se puede eliminar: sus sobrantes (ya en tu inventario) se usan en otras facturas.'); return; }
      if (!confirm('¿Eliminar la factura de venta?')) return;
      op.venta = null;
      Store.save();
      location.hash = '#/facturas/' + op.id;
    });
  }

  /** Busca el recurso refinado que usa como ingrediente principal el recurso en bruto dado */
  let rawToRefined = null;
  function findRefinedProduct(rawId) {
    if (!rawToRefined) {
      rawToRefined = {};
      for (const id in D.raw.items) {
        if (!D.isRefined(id)) continue;
        const it = D.raw.items[id];
        if (!it.r) continue;
        const first = it.r[0].r[0];
        if (first && !rawToRefined[first[0]]) rawToRefined[first[0]] = id;
      }
    }
    return rawToRefined[rawId] || null;
  }

  const Facturas = { render: render, calc: calc, cerrada: cerrada, fechaCierre: fechaCierre, pendiente: pendiente, setCerrada: setCerrada, opTitle: opTitle, leftoverPool: leftoverPool, lineTotal: lineTotal, prefill: null, prefillTipo: null };
  window.Facturas = Facturas;
})();
