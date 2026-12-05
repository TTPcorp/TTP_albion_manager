/* Fortuna: patrimonio total por tipo de activo, actualizado automáticamente */
(function () {
  'use strict';

  const R = () => window.Resumen;
  const GRUPOS = [
    { n: 'Líquida', color: '#d6ac4f', keys: ['liquida'] },
    { n: 'Invertida', color: '#6ea8e0', keys: ['invertida', 'recursos'] },
    { n: 'En bienes', color: '#b58be0', keys: ['objetos', 'monturas', 'oro', 'otros'] },
  ];

  function render(el) {
    const f = R().fortuna();
    if (!f) return renderVacio(el);
    R().registrarFortuna();
    const A = R().ACTIVOS;
    const pct = (v) => (f.total > 0 ? U.pct(v / f.total, 1) : '—');
    const grupos = GRUPOS.map((g) => ({ ...g, value: U.sum(g.keys, (k) => f.v[k]) }));
    const hist = Store.data.fortunaHist || {};
    const hk = Object.keys(hist).sort();
    const desde = f.cfg.desde ? new Date(f.cfg.desde) : null;

    el.innerHTML = `
      <div class="page-head">
        <div><p class="home-kicker">Patrimonio</p><h1>Fortuna</h1></div>
        <div class="actions"><button class="btn" id="transfer" title="Pasar plata de un tipo de fortuna a otro, sin factura">⇄ Transferir</button><button class="btn primary" id="edit">Editar datos</button></div>
      </div>

      <section class="card home-hero fort-hero">
        <div class="home-total">
          <span><img class="ico" src="img/plata.png" alt="">Fortuna total</span>
          <b class="gold">${U.fmt(f.total)}</b>
          <small class="muted">Datos puestos a mano el ${desde ? U.fmtDate(R().iso(desde)) + ' a las ' + String(desde.getHours()).padStart(2, '0') + ':' + String(desde.getMinutes()).padStart(2, '0') : '—'} · desde entonces se actualiza sola</small>
        </div>
        <div class="home-split">
          <div class="home-bar">${grupos.filter((g) => g.value > 0).map((g) => `<i style="flex:${g.value};--sec:${g.color}" title="${g.n}: ${U.fmt(g.value)}"></i>`).join('') || ''}</div>
          <div class="home-legend">${grupos.map((g) => `<span style="--sec:${g.color}"><i></i>${g.n}<b>${U.fmt(g.value)}</b><small class="muted">${pct(g.value)}</small></span>`).join('')}</div>
        </div>
      </section>

      <div class="fort-grid">
        <section class="card">
          <h2>Reparto por tipo de activo</h2>
          <div class="fort-donut"><div id="ch-donut"></div>
            <table class="tbl fort-tbl"><tbody>
              ${A.map((a) => `<tr class="${f.v[a.k] ? '' : 'zero'}">
                <td><i class="sw" style="background:${a.color}"></i>${a.n}${a.auto ? ' <span class="tag tag-auto" title="Se calcula solo">auto</span>' : ''}<div class="muted small">${a.desc}</div></td>
                <td class="r"><b>${U.fmt(f.v[a.k])}</b><div class="muted small">${pct(f.v[a.k])}</div></td></tr>`).join('')}
            </tbody></table></div>
        </section>
        <section class="card">
          <h2>Líquida, invertida y en bienes</h2>
          <div id="ch-grupos"></div>
          <dl class="home-kv fort-kv">${grupos.map((g) => `<div><dt><i class="sw" style="background:${g.color}"></i>${g.n}</dt><dd>${U.fmt(g.value)} <span class="muted">${pct(g.value)}</span></dd></div>`).join('')}</dl>
        </section>
      </div>

      <section class="card">
        <h2>Evolución de la fortuna</h2>
        ${hk.length > 1 ? '<div class="chart-box" id="ch-evol"></div>' : '<p class="muted">La web guarda tu fortuna cada día que la abres. En cuanto haya dos días, aquí verás su evolución.</p>'}
      </section>

      <section class="card">
        <div class="fort-sec-head"><h2>Transferencias entre tipos</h2><button class="btn small" id="transfer2">⇄ Nueva transferencia</button></div>
        <p class="hint">Para cuando compras o vendes algo que no es una inversión: una montura, equipo, un arma, oro… La plata pasa de un tipo a otro y la fortuna total no cambia.</p>
        ${f.trs.length ? `<ul class="home-feed fort-trs">${f.trs.map((t) => `<li>
            <i class="dot-sec" style="--sec:${R().activo(t.a).color}"></i>
            <div><b>${U.esc(R().activo(t.de).n)} → ${U.esc(R().activo(t.a).n)}${t.oro ? ` · ${U.fmt(t.oro)} oro` : ''}</b><span class="muted small">${fechaHora(t.t)}${t.nota ? ' · ' + U.esc(t.nota) : ''}</span></div>
            <b>${U.fmt(t.cantidad)}</b>
            <button class="btn small danger" data-del="${t.id}" title="Deshacer esta transferencia">✕</button></li>`).join('')}</ul>`
          : '<p class="muted">Todavía no has hecho ninguna transferencia.</p>'}
      </section>

      <section class="card">
        <h2>Movimientos de plata líquida</h2>
        <p class="hint">Desde que pusiste los datos: comprar en una factura es una inversión (la plata pasa a invertida, no es una pérdida) y al vender vuelve con el beneficio; las actividades y las cosechas suman o restan, y las transferencias la pasan a otro tipo o la traen de vuelta.</p>
        ${f.movs.length ? `<ul class="home-feed">${f.movs.slice(0, 15).map((m) => `<li data-go="${m.go}" tabindex="0">
            <i class="dot-sec" style="--sec:${m.inv ? R().activo('invertida').color : m.v >= 0 ? 'var(--pos)' : 'var(--neg)'}"></i>
            <div><b>${U.esc(m.n)}</b><span class="muted small">${U.fmtDate(R().iso(new Date(m.t)))}${m.inv === 'compra' ? ' · líquida → invertida' : ''}${m.inv === 'venta' ? ` · invertida → líquida · ${m.benef == null ? 'venta sin cerrar' : `beneficio <span class="${R().sign(m.benef)}">${U.fmtSigned(m.benef)}</span>`}` : ''}</span></div>
            <b class="${m.inv ? '' : R().sign(m.v)}">${U.fmtSigned(m.v)}</b></li>`).join('')}</ul>`
          : '<p class="muted">Todavía no hay movimientos desde la última vez que editaste los datos.</p>'}
      </section>`;

    U.$('#edit', el).addEventListener('click', () => editar(() => render(el)));
    U.$$('#transfer, #transfer2', el).forEach((b) => b.addEventListener('click', () => transferir(() => render(el))));
    U.$$('[data-del]', el).forEach((b) => b.addEventListener('click', () => {
      if (!confirm('¿Deshacer esta transferencia? La plata volverá al tipo de origen.')) return;
      const cfg = Store.data.fortuna;
      cfg.transfers = (cfg.transfers || []).filter((t) => t.id !== b.dataset.del);
      Store.save();
      R().registrarFortuna();
      U.toast('Transferencia deshecha', 'ok');
      render(el);
    }));
    Charts.donut(U.$('#ch-donut', el), A.map((a) => ({ name: a.n, value: f.v[a.k], color: a.color })), { label: 'Total', value: short(f.total) });
    Charts.donut(U.$('#ch-grupos', el), grupos, { label: 'Líquida', value: f.total > 0 ? U.pct(grupos[0].value / f.total, 0) : '—' });
    const draw = () => {
      const box = U.$('#ch-evol', el);
      if (!box) return;
      const labels = hk.map((k) => k.slice(8, 10) + '/' + k.slice(5, 7));
      Charts.lines(box, { labels, tips: hk.map((k) => U.fmtDate(k)),
        series: [{ name: 'Fortuna', cls: 's-fort', values: hk.map((k) => hist[k]) }] });
    };
    draw();
    window.onresize = draw;
  }

  function fechaHora(t) {
    const d = new Date(t);
    return U.fmtDate(R().iso(d)) + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }

  /** Ventana para pasar plata de un tipo de fortuna a otro (p. ej. de líquida a monturas al comprar un caballo) */
  function transferir(done) {
    const f = R().fortuna();
    if (!f) return;
    const T = R().TRANSFERIBLES.map((k) => R().activo(k));
    const opts = (sel) => T.map((a) => `<option value="${a.k}"${a.k === sel ? ' selected' : ''}>${U.esc(a.n)} (${U.fmt(f.v[a.k])})</option>`).join('');
    R().modal(`
      <form autocomplete="off">
        <h2>Transferir entre tipos de fortuna</h2>
        <p>Por ejemplo, si compras una montura o un arma con plata líquida: la plata pasa de <b>Plata líquida</b> a <b>Monturas</b> o <b>Equipo y objetos</b>, sin hacer una factura. La fortuna total no cambia.</p>
        <div class="grid2 modal-grid">
          <label>Desde<select name="de">${opts('liquida')}</select></label>
          <label>Hacia<select name="a">${opts('monturas')}</select></label>
          <label>Cantidad <small>(plata)</small>${U.numInput('cantidad', '', 'placeholder="0"')}</label>
          <label class="fort-oro" hidden>Oro <small>(cantidad)</small>${U.numInput('oro', '', 'placeholder="0"')}</label>
          <label class="span2">Nota <small>(opcional)</small><input type="text" name="nota" maxlength="80" placeholder="Ej.: Caballo T5, espada T6.1…"></label>
        </div>
        <p class="hint fort-oro-hint" hidden>Con el oro, pon la plata que pagas o cobras y la cantidad de oro. Después el oro se valora al precio guardado${f.oroPrecio ? ` (${U.fmt(f.oroPrecio, 2)} plata por oro)` : ''}.</p>
        <div class="actions"><button type="button" class="btn" data-x>Cancelar</button><button type="submit" class="btn primary">Transferir</button></div>
      </form>`, (box, close) => {
      const form = box.querySelector('form');
      const fd = (n) => form.querySelector(`[name=${n}]`);
      const sync = () => {
        const oro = fd('de').value === 'oro' || fd('a').value === 'oro';
        box.querySelector('.fort-oro').hidden = !oro;
        box.querySelector('.fort-oro-hint').hidden = !oro;
      };
      fd('de').addEventListener('change', sync);
      fd('a').addEventListener('change', sync);
      sync();
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const de = fd('de').value, a = fd('a').value;
        const cantidad = U.parseNum(fd('cantidad').value) || 0;
        const usaOro = de === 'oro' || a === 'oro';
        const oro = usaOro ? U.parseNum(fd('oro').value) || 0 : 0;
        if (de === a) return U.toast('Elige dos tipos distintos', 'error');
        if (cantidad <= 0) return U.toast('Pon una cantidad mayor que 0', 'error');
        if (usaOro && oro <= 0) return U.toast('Pon la cantidad de oro', 'error');
        if (de === 'oro' ? oro > f.oroCantidad + 1e-9 : cantidad > f.v[de] + 1e-9) {
          return U.toast(`No tienes tanto en ${R().activo(de).n} (${de === 'oro' ? U.fmt(f.oroCantidad) + ' oro' : U.fmt(f.v[de])})`, 'error');
        }
        const cfg = Store.data.fortuna;
        cfg.manual = cfg.manual || {};
        if (usaOro && !(Number(cfg.manual.oroPrecio) > 0)) cfg.manual.oroPrecio = cantidad / oro; // sin precio guardado, usa el de esta operación
        cfg.transfers = cfg.transfers || [];
        cfg.transfers.push({ id: U.uid(), t: Date.now(), de, a, cantidad, oro: usaOro ? oro : 0, nota: fd('nota').value.trim() });
        Store.save();
        R().registrarFortuna();
        close();
        U.toast('Transferencia hecha', 'ok');
        done();
      });
    }, { cls: 'wide' });
  }

  function short(n) {
    const a = Math.abs(n);
    if (a >= 1e9) return U.fmt(n / 1e9, 2) + 'b';
    if (a >= 1e6) return U.fmt(n / 1e6, 1) + 'm';
    if (a >= 1e3) return U.fmt(n / 1e3, 0) + 'k';
    return U.fmt(n);
  }

  function renderVacio(el) {
    el.innerHTML = `
      <div class="page-head"><div><p class="home-kicker">Patrimonio</p><h1>Fortuna</h1></div></div>
      <section class="card fort-empty">
        <img src="img/brand/logo.svg" alt="" width="72" height="72">
        <h2>Pendiente de añadir datos</h2>
        <p>Para calcular tu fortuna necesitamos saber de dónde partes: tu plata líquida y lo que tienes en objetos, monturas u oro.
          A partir de ahí se actualiza sola: cuando creas una factura de compra, esa plata pasa de líquida a invertida; al venderla, vuelve a líquida con el beneficio; y las actividades y cosechas suman o restan.</p>
        <button class="btn primary" id="add">Añadir datos manualmente</button>
      </section>`;
    U.$('#add', el).addEventListener('click', () => editar(() => render(el)));
  }

  /** Ventana para poner o modificar los datos en cualquier momento */
  function editar(done) {
    const f = R().fortuna();
    const m = (Store.data.fortuna && Store.data.fortuna.manual) || {};
    const val = (x) => (x ? U.fmt(x) : '');
    const campo = (name, label, help, v) => `<label>${label}${help ? ` <small>${help}</small>` : ''}${U.numInput(name, val(v), 'placeholder="0"')}</label>`;
    R().modal(`
      <form autocomplete="off">
        <h2>${f ? 'Editar datos de la fortuna' : 'Añadir datos de la fortuna'}</h2>
        <p>Pon los valores de hoy. Puedes cambiarlos cuando quieras; la plata líquida seguirá actualizándose sola desde ese momento.</p>
        <div class="grid2 modal-grid">
          ${campo('liquida', 'Plata líquida', '(lo que tienes ahora)', f ? Math.round(f.v.liquida) : '')}
          ${campo('objetos', 'Equipo y objetos', '', f ? f.v.objetos : m.objetos)}
          ${campo('monturas', 'Monturas', '', f ? f.v.monturas : m.monturas)}
          ${campo('oroCantidad', 'Oro', '(cantidad)', f ? f.oroCantidad : m.oroCantidad)}
          ${campo('oroPrecio', 'Precio del oro', '(plata por 1 oro)', m.oroPrecio)}
          ${campo('otros', 'Otros', '', f ? f.v.otros : m.otros)}
        </div>
        ${f && f.trs.length ? '<p class="hint">Los valores ya incluyen tus transferencias. Al guardar pasan a ser los datos de partida y la lista de transferencias se vacía.</p>' : ''}
        <p class="hint">Se calculan solas y no hace falta ponerlas: plata invertida en facturas sin cerrar${f ? ` (${U.fmt(f.v.invertida)})` : ''} y recursos del inventario${f ? ` (${U.fmt(f.v.recursos)})` : ''}.</p>
        <div class="actions"><button type="button" class="btn" data-x>Cancelar</button><button type="submit" class="btn primary">Guardar</button></div>
      </form>`, (box, close) => {
      const form = box.querySelector('form');
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const g = (n) => U.parseNum(form.querySelector(`[name=${n}]`).value) || 0;
        Store.data.fortuna = {
          liquida: g('liquida'), desde: Date.now(),
          manual: { objetos: g('objetos'), monturas: g('monturas'), oroCantidad: g('oroCantidad'), oroPrecio: g('oroPrecio'), otros: g('otros') },
        };
        Store.save();
        R().registrarFortuna();
        close();
        U.toast('Datos de la fortuna guardados', 'ok');
        done();
      });
    }, { cls: 'wide' });
  }

  window.Fortuna = { render, editar };
})();
