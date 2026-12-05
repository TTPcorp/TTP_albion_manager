/* Inicio: resumen general de beneficios, objetivos, rankings y rachas */
(function () {
  'use strict';

  const PERIODOS = { '24h': 'Últimas 24 h', '7d': '7 días', '30d': '30 días', all: 'Desde siempre' };
  const PER_MS = { '24h': 24 * 3600e3, '7d': 7 * 86400e3, '30d': 30 * 86400e3 };
  const R = () => window.Resumen;
  const SECC = () => R().SECC;
  const OBJ_TIPOS = { semanal: 'Semanal', mensual: 'Mensual', libre: 'Sin tiempo' };

  function ico(name) { return `<img class="ico" src="img/${name}.png" alt="">`; }
  function sign(n) { return n > 0 ? 'pos' : n < 0 ? 'neg' : ''; }
  function iso(d) { return R().iso(d); }

  /** ¿Cae el movimiento en [desde, hasta)? Las facturas (solo fecha) se comparan por día */
  function dentro(e, desde, hasta) {
    if (e.solodia) {
      const k = iso(e.t);
      return (!desde || k >= iso(desde)) && (!hasta || k < iso(hasta));
    }
    return (!desde || e.t >= desde) && (!hasta || e.t < hasta);
  }

  /** Comparación con el periodo anterior de la misma duración */
  function cmp(cur, prev) {
    if (prev == null) return '';
    const d = cur - prev;
    if (!prev && !cur) return '<span class="cmp muted">Sin cambios respecto al periodo anterior</span>';
    const p = prev ? d / Math.abs(prev) : null;
    const up = d >= 0;
    return `<span class="cmp ${up ? 'pos' : 'neg'}" title="Periodo anterior: ${U.fmtSigned(prev)}">${up ? '▲' : '▼'} ${p == null ? U.fmtSigned(d) : U.pct(Math.abs(p), 0)} <span class="muted">vs periodo anterior</span></span>`;
  }

  function buckets(per, evs) {
    const now = new Date();
    const out = [];
    const dm = (s) => String(s.getDate()).padStart(2, '0') + '/' + String(s.getMonth() + 1).padStart(2, '0');
    if (per === '24h') {
      const end = new Date(now); end.setMinutes(0, 0, 0);
      for (let i = 23; i >= 0; i--) {
        const s = new Date(end.getTime() - i * 3600e3);
        const hh = String(s.getHours()).padStart(2, '0');
        out.push({ s, e: new Date(s.getTime() + 3600e3), label: hh + 'h', tip: dm(s) + ' ' + hh + ':00' });
      }
      return out;
    }
    const day0 = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate());
    let first;
    if (PER_MS[per]) first = day0(new Date(now.getTime() - PER_MS[per] + 86400e3));
    else {
      const ts = evs.map((e) => e.t.getTime());
      first = day0(new Date(ts.length ? Math.min(...ts) : now.getTime()));
    }
    const days = Math.round((day0(now) - first) / 86400e3) + 1;
    if (days <= 62) {
      for (let i = 0; i < days; i++) {
        const s = new Date(first.getFullYear(), first.getMonth(), first.getDate() + i);
        out.push({ s, e: new Date(s.getFullYear(), s.getMonth(), s.getDate() + 1), label: dm(s), tip: dm(s) + '/' + s.getFullYear() });
      }
    } else {
      for (let s = new Date(first.getFullYear(), first.getMonth(), 1); s <= now; s = new Date(s.getFullYear(), s.getMonth() + 1, 1)) {
        const mm = String(s.getMonth() + 1).padStart(2, '0');
        out.push({ s, e: new Date(s.getFullYear(), s.getMonth() + 1, 1), label: mm + '/' + String(s.getFullYear()).slice(2), tip: mm + '/' + s.getFullYear() });
      }
    }
    return out;
  }

  function secCard(key, neto, prev, rows, extra) {
    const s = SECC()[key];
    return `<section class="card home-sec ${s.cls}" data-go="${s.href}" tabindex="0" title="Ir a ${s.n}">
      <div class="home-sec-head"><h2>${s.n}</h2><span class="home-go">Ver →</span></div>
      <div class="home-sec-net"><span>Beneficio</span><b class="${sign(neto)}">${U.fmtSigned(neto)}</b>${cmp(neto, prev)}</div>
      <dl class="home-kv">${rows.map(([k, v, cls]) => `<div><dt>${k}</dt><dd class="${cls || ''}">${v}</dd></div>`).join('')}</dl>
      ${extra || ''}
    </section>`;
  }

  /* ---------- Objetivos ---------- */
  function objetivos() { return (Store.data.objetivos = Store.data.objetivos || []); }

  function inicioPeriodo(tipo) {
    const n = new Date();
    if (tipo === 'semanal') return new Date(n.getFullYear(), n.getMonth(), n.getDate() - ((n.getDay() + 6) % 7));
    return new Date(n.getFullYear(), n.getMonth(), 1);
  }

  /** Progreso: semanal y mensual suman lo ganado y restan lo perdido; los «sin tiempo» solo cuentan las aportaciones */
  function progreso(o, todos) {
    if (o.tipo === 'libre') return U.sum(o.aportes || [], (a) => a.importe);
    const desde = inicioPeriodo(o.tipo);
    return U.sum(todos.filter((e) => dentro(e, desde, null)), (e) => e.neto);
  }

  function objCard(o, todos) {
    const p = progreso(o, todos);
    const meta = Number(o.meta) || 0;
    const r = meta > 0 ? Math.max(0, Math.min(1, p / meta)) : 0;
    const hecho = meta > 0 && p >= meta;
    let pie = '';
    if (o.tipo === 'libre') {
      const per = {};
      (o.aportes || []).forEach((a) => { per[a.quien || '—'] = (per[a.quien || '—'] || 0) + (Number(a.importe) || 0); });
      const quienes = Object.entries(per).sort((a, b) => b[1] - a[1]);
      pie = o.conjunto && quienes.length
        ? `<div class="obj-who">${quienes.map(([q, v]) => `<span class="chip">${U.esc(q)} <b class="${sign(v)}">${U.fmt(v)}</b></span>`).join('')}</div>` : '';
      pie += `<div class="obj-actions"><button type="button" class="btn small primary" data-aportar="${o.id}">+ Aportar</button></div>`;
    } else {
      const fin = o.tipo === 'semanal' ? 'domingo' : 'fin de mes';
      pie = `<p class="muted small obj-note">Suma lo que ganas y resta lo que pierdes · se reinicia el ${o.tipo === 'semanal' ? 'lunes' : 'día 1'} (cierra el ${fin})</p>`;
    }
    return `<div class="obj-card ${hecho ? 'done' : ''}">
      <div class="obj-head"><b>${U.esc(o.nombre || 'Objetivo')}</b>
        <span class="tag tag-obj">${OBJ_TIPOS[o.tipo]}${o.conjunto ? ' · conjunto' : ''}</span>
        <button type="button" class="icon-btn obj-edit" data-obj="${o.id}" title="Editar objetivo">✎</button></div>
      <div class="obj-nums"><b class="${p < 0 ? 'neg' : ''}">${U.fmtSigned(p)}</b><span class="muted"> / ${U.fmt(meta)}</span>
        <span class="obj-pct ${hecho ? 'pos' : ''}">${hecho ? '¡Conseguido!' : meta ? U.pct(Math.max(0, p) / meta, 0) : ''}</span></div>
      <div class="obj-bar"><i style="width:${(r * 100).toFixed(1)}%"></i></div>
      ${pie}
    </div>`;
  }

  function editarObjetivo(o, done) {
    const isNew = !o;
    const d = o || { tipo: 'semanal', nombre: '', meta: '', conjunto: false };
    R().modal(`<form autocomplete="off">
      <h2>${isNew ? 'Nuevo objetivo' : 'Editar objetivo'}</h2>
      <div class="grid2 modal-grid">
        <label class="span2">Nombre<input type="text" name="nombre" value="${U.esc(d.nombre || '')}" placeholder="p. ej. Montura de 8.3"></label>
        <label>Tipo<select name="tipo">${Object.entries(OBJ_TIPOS).map(([k, v]) => `<option value="${k}" ${d.tipo === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
        <label>Meta (plata)${U.numInput('meta', d.meta ? U.fmt(d.meta) : '', 'placeholder="0"')}</label>
      </div>
      <p class="hint" data-h="per">Los objetivos semanales y mensuales se actualizan solos: suman lo que ganas y restan lo que pierdes en facturas, actividades e islas.</p>
      <div data-h="libre">
        <p class="hint">Un objetivo sin tiempo no se mueve solo: tú añades (o retiras) plata cuando quieras.</p>
        <label class="chk"><input type="checkbox" name="conjunto" ${d.conjunto ? 'checked' : ''}> Objetivo conjunto <small>(varias personas aportan; se apunta quién pone cada cantidad)</small></label>
      </div>
      <div class="actions">${isNew ? '' : '<button type="button" class="btn danger" data-del>Eliminar</button>'}
        <button type="button" class="btn" data-x>Cancelar</button><button type="submit" class="btn primary">Guardar</button></div>
    </form>`, (box, close) => {
      const form = box.querySelector('form');
      const sync = () => {
        const libre = form.tipo.value === 'libre';
        form.querySelector('[data-h=per]').hidden = libre;
        form.querySelector('[data-h=libre]').hidden = !libre;
      };
      form.tipo.addEventListener('change', sync); sync();
      const del = form.querySelector('[data-del]');
      if (del) del.addEventListener('click', () => {
        if (!confirm('¿Eliminar este objetivo?')) return;
        Store.data.objetivos = objetivos().filter((x) => x.id !== o.id);
        Store.save(); close(); done();
      });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const meta = U.parseNum(form.meta.value);
        if (!(meta > 0)) { alert('Pon una meta mayor que 0.'); return; }
        const obj = o || { id: U.uid(), creado: Date.now(), aportes: [] };
        obj.nombre = form.nombre.value.trim() || OBJ_TIPOS[form.tipo.value];
        obj.tipo = form.tipo.value;
        obj.meta = meta;
        obj.conjunto = obj.tipo === 'libre' && form.conjunto.checked;
        if (isNew) objetivos().push(obj);
        Store.save(); close(); done();
        U.toast('Objetivo guardado', 'ok');
      });
    });
  }

  function aportar(o, done) {
    const user = (Store.data.ajustes.usuario || '').trim() || 'Yo';
    const nombres = new Set([user, ...(o.aportes || []).map((a) => a.quien), ...(Store.data.jugadores || []).map((p) => p.nombre)].filter(Boolean));
    R().modal(`<form autocomplete="off">
      <h2>Aportar a «${U.esc(o.nombre)}»</h2>
      <div class="grid2 modal-grid">
        ${o.conjunto ? `<label class="span2">¿Quién aporta?<input type="text" name="quien" list="dl-aport" value="${U.esc(user)}">
          <datalist id="dl-aport">${[...nombres].map((n) => `<option value="${U.esc(n)}">`).join('')}</datalist></label>` : ''}
        <label>Cantidad${U.numInput('importe', '', 'placeholder="0"')}</label>
        <label class="chk"><input type="checkbox" name="retirar"> Es una retirada</label>
      </div>
      ${(o.aportes || []).length ? `<h3>Últimas aportaciones</h3><ul class="obj-log">${o.aportes.slice(-6).reverse().map((a) => `<li><span>${U.fmtDate(a.fecha)}${o.conjunto ? ' · ' + U.esc(a.quien) : ''}</span>
        <b class="${sign(a.importe)}">${U.fmtSigned(a.importe)}</b><button type="button" class="icon-btn" data-rm="${a.id}" title="Quitar">✕</button></li>`).join('')}</ul>` : ''}
      <div class="actions"><button type="button" class="btn" data-x>Cerrar</button><button type="submit" class="btn primary">Guardar</button></div>
    </form>`, (box, close) => {
      const form = box.querySelector('form');
      U.$$('[data-rm]', form).forEach((b) => b.addEventListener('click', () => {
        o.aportes = o.aportes.filter((a) => a.id !== b.dataset.rm);
        Store.save(); close(); done(); aportar(o, done);
      }));
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const v = U.parseNum(form.importe.value);
        if (!(v > 0)) { alert('Pon una cantidad mayor que 0.'); return; }
        o.aportes = o.aportes || [];
        o.aportes.push({ id: U.uid(), quien: o.conjunto ? (form.quien.value.trim() || user) : user, importe: form.retirar.checked ? -v : v, fecha: U.today() });
        Store.save(); close(); done();
        U.toast(form.retirar.checked ? 'Retirada guardada' : 'Aportación guardada', 'ok');
      });
    });
  }

  /* ---------- Rankings ---------- */
  function top(evs, keyFn, n) {
    const g = {};
    for (const e of evs) {
      const k = keyFn(e);
      if (!k) continue;
      g[k] = g[k] || { k, v: 0, n: 0 };
      g[k].v += e.neto; g[k].n++;
    }
    return Object.values(g).sort((a, b) => b.v - a.v).slice(0, n || 3);
  }
  function rankList(title, rows, uno, varios) {
    return `<div class="rank"><h3>${title}</h3>${rows.length ? `<ol>${rows.map((r) => `<li><span>${U.esc(r.k)} <small class="muted">${r.n} ${r.n === 1 ? uno : varios}</small></span><b class="${sign(r.v)}">${U.fmtSigned(r.v)}</b></li>`).join('')}</ol>` : '<p class="muted small">Sin datos en este periodo.</p>'}</div>`;
  }
  function productoFactura(e) {
    const l = (e.op.venta.lineas || [])[0];
    return l ? (l.t ? U.tierLabel(l.t, l.e) + ' ' : '') + D.lineName(l) : e.titulo;
  }

  /** Pestaña con las facturas que aún no tienen la venta cerrada */
  function feedAbiertas(ops) {
    if (!ops.length) return '<p class="muted">No tienes facturas sin cerrar.</p>';
    return `<ul class="home-feed">${ops.map((op) => {
      const t = Facturas.calc(op);
      return `<li data-go="#/facturas/${op.id}" tabindex="0">
        <i class="dot-sec sec-fact"></i>
        <div><b>${U.esc(Facturas.opTitle(op))}</b><span class="muted small">${op.venta
          ? `Venta sin cerrar · provisional <span class="${sign(t.beneficio)}">${U.fmtSigned(t.beneficio)}</span>`
          : 'Sin factura de venta'} · compra ${U.fmtDate(op.compra.fecha)}</span></div>
        <b title="Plata aún invertida">${U.fmt(Facturas.pendiente(op))}</b></li>`;
    }).join('')}</ul>
    <p class="muted small">Su ingreso o pérdida se sumará al beneficio cuando marques la venta como cerrada.</p>`;
  }

  /* ---------- Página ---------- */
  function render(el) {
    const per = render.per || '30d';
    const now = new Date();
    const desde = PER_MS[per] ? new Date(now.getTime() - PER_MS[per]) : null;
    const prevDesde = desde ? new Date(desde.getTime() - PER_MS[per]) : null;
    const todos = R().eventos();
    const evs = todos.filter((e) => dentro(e, desde, null));
    const prevEvs = desde ? todos.filter((e) => dentro(e, prevDesde, desde) && !dentro(e, desde, null)) : null;
    const by = (list, k) => list.filter((e) => e.sec === k);
    const tot = (list) => U.sum(list, (e) => e.neto);
    const F = by(evs, 'facturas'), A = by(evs, 'actividades'), I = by(evs, 'islas');
    const nF = tot(F), nA = tot(A), nI = tot(I), total = nF + nA + nI;
    const pv = (k) => (prevEvs ? tot(k ? by(prevEvs, k) : prevEvs) : null);
    const user = (Store.data.ajustes.usuario || '').trim();
    const S = SECC();

    const abiertas = (Store.data.operaciones || []).filter((o) => !Facturas.cerrada(o))
      .sort((a, b) => (b.compra.fecha || '').localeCompare(a.compra.fecha || '') || (b.creado || 0) - (a.creado || 0));
    const invertidoAbierto = U.sum(abiertas, (o) => Facturas.pendiente(o));
    const feedTab = render.feed || 'reciente';
    const muertes = A.filter((e) => e.c.muerte).length;
    const mejor = evs.slice().sort((a, b) => b.neto - a.neto)[0];
    const reciente = todos.slice().sort((a, b) => b.t - a.t).slice(0, 8);
    const pos = [['facturas', nF], ['actividades', nA], ['islas', nI]].filter(([, v]) => v > 0);
    const racha = R().rachas(R().porDia(todos));
    const fort = R().fortuna();

    // compañeros: lo que ganas en las actividades en las que van contigo
    const jug = Object.fromEntries((Store.data.jugadores || []).map((p) => [p.id, p.nombre]));
    const comp = {};
    for (const e of A) for (const id of [...(e.a.participantes || []), ...(e.c.gremio ? ['__gremio'] : [])]) {
      const n = id === '__gremio' ? 'Con gremio' : jug[id] || '(desconocido)';
      comp[n] = comp[n] || { k: n, v: 0, n: 0 };
      comp[n].v += e.neto; comp[n].n++;
    }
    const comps = Object.values(comp).sort((a, b) => b.v - a.v).slice(0, 5);

    el.innerHTML = `
      <div class="page-head home-head">
        <div><p class="home-kicker">Resumen general</p>
          <h1>${user ? `Hola, <span class="gold">${U.esc(user)}</span>` : 'TTP Albion Manager'}</h1></div>
        <div class="seg">${Object.entries(PERIODOS).map(([k, l]) => `<button type="button" data-per="${k}" class="${per === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      </div>

      <section class="card home-hero">
        <div class="home-total">
          <span>${ico('plata')}Beneficio total · ${PERIODOS[per].toLowerCase()}</span>
          <b class="${sign(total)}">${U.fmtSigned(total)}</b>
          ${cmp(total, pv())}
          <small class="muted">${evs.length} registro${evs.length === 1 ? '' : 's'} con resultado en este periodo</small>
        </div>
        <div class="home-split">
          <div class="home-bar">${pos.map(([k, v]) => `<i class="${S[k].cls}" style="flex:${v}" title="${S[k].n}: ${U.fmt(v)}"></i>`).join('')}</div>
          <div class="home-legend">${['facturas', 'actividades', 'islas'].map((k) => {
            const v = { facturas: nF, actividades: nA, islas: nI }[k];
            return `<a href="${S[k].href}" class="${S[k].cls}"><i></i>${S[k].n}<b class="${sign(v)}">${U.fmtSigned(v)}</b></a>`;
          }).join('')}</div>
        </div>
      </section>

      <div class="home-tiles">
        <a class="card home-tile tile-fort" href="#/fortuna">
          <span>${ico('plata')}Fortuna total</span>
          ${fort ? `<b class="gold">${U.fmt(fort.total)}</b><small class="muted">Líquida ${U.fmt(fort.v.liquida)} · invertida ${U.fmt(fort.v.invertida + fort.v.recursos)}</small>`
            : '<b class="muted">Pendiente</b><small class="muted">Añade tus datos en Fortuna →</small>'}
        </a>
        <div class="card home-tile tile-racha">
          <span>🔥 Racha de días con beneficio</span>
          <b>${racha.actual} día${racha.actual === 1 ? '' : 's'}</b>
          <small class="muted">Mejor racha: ${racha.mejor} día${racha.mejor === 1 ? '' : 's'}${racha.actual && racha.actual >= racha.mejor ? ' · ¡es tu récord!' : ''}</small>
        </div>
        <a class="card home-tile" href="#/" data-feed-go="abiertas">
          <span>Facturas sin cerrar</span>
          <b>${abiertas.length}</b>
          <small class="muted">${U.fmt(invertidoAbierto)} invertidos · no cuentan en el beneficio</small>
        </a>
      </div>

      <section class="card">
        <div class="card-head"><h2>Objetivos</h2><button type="button" class="btn small" id="obj-new">+ Nuevo objetivo</button></div>
        ${objetivos().length ? `<div class="obj-grid">${objetivos().map((o) => objCard(o, todos)).join('')}</div>`
          : '<p class="muted">Ponte una meta de plata semanal o mensual (se actualiza sola con lo que ganas y pierdes) o un objetivo sin tiempo al que aportar a mano, tú solo o con otras personas.</p>'}
      </section>

      <div class="home-grid">
        ${secCard('facturas', nF, pv('facturas'), [
          ['Operaciones cerradas', U.fmt(F.length)],
          ['Invertido', U.fmt(U.sum(F, (e) => e.c.costeTotal))],
          ['Vendido (neto)', U.fmt(U.sum(F, (e) => e.c.ventas))],
          ['Rentabilidad media', (() => { const inv = U.sum(F, (e) => e.c.costeTotal); return inv ? U.pct(nF / inv) : '—'; })(), sign(nF)],
        ])}
        ${secCard('actividades', nA, pv('actividades'), [
          ['Actividades', U.fmt(A.length)],
          ['Plata ganada', U.fmt(U.sum(A, (e) => e.c.mia))],
          ['Perdido en muertes', U.fmt(U.sum(A, (e) => e.c.perdida)) + (muertes ? ` <span class="muted">(${muertes} ☠)</span>` : ''), muertes ? 'neg' : ''],
          [`${ico('fama')}Fama`, U.fmt(U.sum(A, (e) => e.c.fama))],
        ])}
        ${secCard('islas', nI, pv('islas'), [
          ['Días registrados', U.fmt(I.length)],
          ['Ingresos', U.fmt(U.sum(I, (e) => e.c.ingresos))],
          ['Gastos', U.fmt(U.sum(I, (e) => e.c.semillas + e.c.comida + e.c.otros + e.c.impuestos))],
          ['Media por día', I.length ? U.fmtSigned(nI / I.length) : '—', sign(nI)],
        ])}
      </div>

      <section class="card">
        <div class="card-head"><h2>Ganancias y pérdidas · todos los apartados</h2></div>
        <div class="legend"><span><i class="sw s-gain"></i>Resultados positivos</span><span><i class="sw s-loss"></i>Resultados negativos</span></div>
        <div class="chart-box" id="ch-home"></div>
      </section>

      <div class="two-col">
        <section class="card">
          <h2>Lo más rentable · ${PERIODOS[per].toLowerCase()}</h2>
          <div class="rank-grid">
            ${rankList('Actividades', top(A, (e) => e.titulo), 'vez', 'veces')}
            ${rankList('Islas', top(I, (e) => e.titulo), 'día', 'días')}
            ${rankList('Productos (facturas)', top(F, productoFactura), 'venta', 'ventas')}
          </div>
        </section>
        <section class="card">
          <h2>Compañeros con los que más ganas</h2>
          ${comps.length ? `<ol class="rank comp-list">${comps.map((c, i) => `<li><span><b class="rank-n">${i + 1}</b>${U.esc(c.k)} <small class="muted">${c.n} actividad${c.n === 1 ? '' : 'es'} · media ${U.fmtSigned(c.v / c.n)}</small></span><b class="${sign(c.v)}">${U.fmtSigned(c.v)}</b></li>`).join('')}</ol>`
            : '<p class="muted">Cuando registres actividades con compañeros, aquí verás con quién sacas más plata (tu parte, descontando muertes).</p>'}
        </section>
      </div>

      <div class="two-col">
        <section class="card" id="home-feed">
          <div class="seg feed-tabs">
            <button type="button" data-feed="reciente" class="${feedTab === 'reciente' ? 'on' : ''}">Actividad reciente</button>
            <button type="button" data-feed="abiertas" class="${feedTab === 'abiertas' ? 'on' : ''}">Facturas sin cerrar (${abiertas.length})</button>
          </div>
          ${feedTab === 'abiertas' ? feedAbiertas(abiertas) : reciente.length ? `<ul class="home-feed">${reciente.map((e) => `<li data-go="${e.go}" tabindex="0">
            <i class="dot-sec ${S[e.sec].cls}"></i>
            <div><b>${U.esc(e.titulo)}</b><span class="muted small">${S[e.sec].n} · ${U.esc(e.sub)} · ${U.fmtDate(iso(e.t))}</span></div>
            <b class="${sign(e.neto)}">${U.fmtSigned(e.neto)}</b></li>`).join('')}</ul>`
          : '<p class="empty">Aún no hay nada registrado. Empieza por una factura, una actividad o tu isla.</p>'}
        </section>
        <section class="card">
          <h2>Destacado del periodo</h2>
          ${mejor && mejor.neto > 0 ? `<div class="home-best" data-go="${mejor.go}" tabindex="0">
              <span class="muted small">Mejor resultado</span>
              <b>${U.esc(mejor.titulo)}</b>
              <span class="pos big">${U.fmtSigned(mejor.neto)}</span>
              <span class="muted small">${S[mejor.sec].n} · ${U.fmtDate(iso(mejor.t))}</span>
            </div>` : '<p class="muted">Todavía no hay resultados positivos en este periodo.</p>'}
          <div class="actions home-quick">
            <a class="btn" href="#/facturas/nueva">+ Factura de compra</a>
            <a class="btn" href="#/actividades/nueva">+ Actividad</a>
            <a class="btn" href="#/islas/dia/nuevo">+ Cosecha del día</a>
          </div>
        </section>
      </div>`;

    const again = () => render(el);
    U.$$('[data-per]', el).forEach((b) => b.addEventListener('click', () => { render.per = b.dataset.per; again(); }));
    U.$('#obj-new', el).addEventListener('click', () => editarObjetivo(null, again));
    U.$$('[data-feed]', el).forEach((b) => b.addEventListener('click', () => { render.feed = b.dataset.feed; again(); }));
    U.$$('[data-feed-go]', el).forEach((b) => b.addEventListener('click', (e) => {
      e.preventDefault();
      render.feed = b.dataset.feedGo; again();
      U.$('#home-feed', el).scrollIntoView({ behavior: 'smooth', block: 'start' });
    }));
    U.$$('[data-obj]', el).forEach((b) => b.addEventListener('click', () => editarObjetivo(objetivos().find((o) => o.id === b.dataset.obj), again)));
    U.$$('[data-aportar]', el).forEach((b) => b.addEventListener('click', () => aportar(objetivos().find((o) => o.id === b.dataset.aportar), again)));

    const draw = () => {
      const box = U.$('#ch-home', el);
      if (!box) return;
      const bs = buckets(per, evs);
      const up = bs.map(() => 0), down = bs.map(() => 0);
      for (const e of evs) {
        const i = bs.findIndex((b) => e.t >= b.s && e.t < b.e);
        if (i < 0) continue;
        if (e.neto >= 0) up[i] += e.neto; else down[i] -= e.neto;
      }
      Charts.gainLoss(box, { labels: bs.map((b) => b.label), tips: bs.map((b) => b.tip), up, down, upName: 'Positivo', downName: 'Negativo' });
    };
    draw();
    window.onresize = draw;
  }

  window.Inicio = { render };
})();
