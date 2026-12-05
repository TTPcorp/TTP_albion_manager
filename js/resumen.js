/* Datos compartidos por Inicio, Fortuna y el calendario de Datos:
   movimientos con beneficio de todos los apartados, totales por día, fortuna y una ventana modal */
(function () {
  'use strict';

  const SECC = {
    facturas: { n: 'Facturas', cls: 'sec-fact', href: '#/facturas' },
    actividades: { n: 'Actividades', cls: 'sec-act', href: '#/actividades' },
    islas: { n: 'Islas', cls: 'sec-isla', href: '#/islas' },
  };

  function iso(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function sign(n) { return n > 0 ? 'pos' : n < 0 ? 'neg' : ''; }
  /** Las facturas solo tienen fecha: cuentan a mediodía de ese día */
  function fechaDia(f) { return new Date(`${f || U.today()}T12:00`); }

  /** Todos los movimientos con beneficio (facturas con la venta cerrada, actividades y días de isla) */
  function eventos() {
    const d = Store.data;
    const out = [];
    for (const op of d.operaciones || []) {
      if (!Facturas.cerrada(op)) continue; // solo cuentan las facturas con la venta cerrada
      const c = Facturas.calc(op);
      out.push({ sec: 'facturas', t: fechaDia(Facturas.fechaCierre(op)), neto: c.beneficio, c, op, go: '#/facturas/' + op.id,
        titulo: Facturas.opTitle(op), sub: 'Factura cerrada', solodia: true });
    }
    for (const a of d.actividades || []) {
      const c = Actividades.calc(a);
      out.push({ sec: 'actividades', t: Actividades.when(a), neto: c.neto, c, a, go: '#/actividades/' + a.id,
        titulo: Actividades.describe(a), sub: c.muerte ? 'Muerte' : (c.negra ? 'Zona negra' : 'Actividad') });
    }
    for (const di of d.islaDias || []) {
      const c = Islas.dayCalc(di);
      out.push({ sec: 'islas', t: Islas.when(di), neto: c.neto, c, di, go: '#/islas/dia/' + di.id,
        titulo: Islas.islaLabel(di.islaId), sub: 'Cosecha del día' });
    }
    return out;
  }

  /** Totales por día: { 'AAAA-MM-DD': { total, facturas, actividades, islas, evs: [] } } */
  function porDia(evs) {
    const map = {};
    for (const e of evs || eventos()) {
      const k = iso(e.t);
      const m = map[k] = map[k] || { total: 0, facturas: 0, actividades: 0, islas: 0, evs: [] };
      m.total += e.neto; m[e.sec] += e.neto; m.evs.push(e);
    }
    return map;
  }

  /** Racha de días seguidos con beneficio (actual y mejor). Un día sin registros corta la racha;
      hoy sin registros todavía no la corta. */
  function rachas(dias) {
    const keys = Object.keys(dias).sort();
    let mejor = 0, cur = 0, prev = null;
    for (const k of keys) {
      if (dias[k].total > 0) {
        const seguido = prev && Math.round((new Date(k + 'T12:00') - new Date(prev + 'T12:00')) / 86400e3) === 1;
        cur = seguido ? cur + 1 : 1;
        prev = k;
        mejor = Math.max(mejor, cur);
      } else { cur = 0; prev = null; }
    }
    let actual = 0;
    const d = new Date();
    if (!dias[iso(d)]) d.setDate(d.getDate() - 1);
    while (dias[iso(d)] && dias[iso(d)].total > 0) { actual++; d.setDate(d.getDate() - 1); }
    return { actual, mejor };
  }

  /* ---------- Fortuna ---------- */
  const ACTIVOS = [
    { k: 'liquida', n: 'Plata líquida', color: '#d6ac4f', auto: true, desc: 'Plata disponible. Se actualiza sola con tus facturas, actividades e islas.' },
    { k: 'invertida', n: 'Invertida en facturas', color: '#6ea8e0', auto: true, desc: 'Lo que has gastado en facturas que aún no has cerrado, menos lo ya recuperado con sus ventas.' },
    { k: 'recursos', n: 'Recursos en inventario', color: '#5fb5a8', auto: true, desc: 'Sobrantes y recursos de tu inventario, a su valor registrado.' },
    { k: 'objetos', n: 'Equipo y objetos', color: '#b58be0', desc: 'Armas, armaduras, bolsas, capas, consumibles…' },
    { k: 'monturas', n: 'Monturas', color: '#e0894f', desc: 'Caballos, bueyes, monturas raras…' },
    { k: 'oro', n: 'Oro', color: '#f3dc95', desc: 'Oro que tienes, valorado al precio de la plata por oro.' },
    { k: 'otros', n: 'Otros', color: '#939aa5', desc: 'Cualquier otra cosa: artefactos, abalorios, cofres del gremio…' },
  ];

  /** Tipos entre los que se puede pasar plata a mano (los automáticos se calculan solos) */
  const TRANSFERIBLES = ['liquida', 'objetos', 'monturas', 'oro', 'otros'];

  function fortunaCfg() { return Store.data.fortuna || null; }

  function activo(k) { return ACTIVOS.find((a) => a.k === k) || { k, n: k }; }

  /** Transferencias manuales entre tipos de activo hechas después de poner los datos */
  function transferencias() {
    const cfg = fortunaCfg();
    if (!cfg) return [];
    const desde = cfg.desde || 0;
    return (cfg.transfers || []).filter((t) => t.t > desde).sort((a, b) => b.t - a.t);
  }

  /** Instante en que un registro movió la plata (las fichas antiguas sin hora de creación usan su fecha) */
  function ts(x, fecha) { return x && x.creado ? x.creado : fechaDia(fecha).getTime(); }

  /** Movimientos de plata líquida generados automáticamente por los registros */
  function movimientosLiquidos() {
    const d = Store.data;
    const out = [];
    for (const op of d.operaciones || []) {
      const c = Facturas.calc(op);
      const pagado = c.compra + c.costes; // los sobrantes usados salen del inventario, no de la plata
      // comprar y vender son inversión: la plata pasa a invertida y vuelve; no son ganancias ni pérdidas
      if (pagado) out.push({ t: ts(op, op.compra.fecha), v: -pagado, inv: 'compra', n: 'Inversión · ' + Facturas.opTitle(op), go: '#/facturas/' + op.id });
      if (op.venta && c.ventas) out.push({ t: ts(op.venta, op.venta.fecha), v: c.ventas, inv: 'venta', benef: Facturas.cerrada(op) ? c.beneficio : null, n: 'Venta · ' + Facturas.opTitle(op), go: '#/facturas/' + op.id });
    }
    for (const a of d.actividades || []) {
      const c = Actividades.calc(a);
      if (c.neto) out.push({ t: a.creado || Actividades.when(a).getTime(), v: c.neto, n: Actividades.describe(a), go: '#/actividades/' + a.id });
    }
    for (const di of d.islaDias || []) {
      const c = Islas.dayCalc(di);
      if (c.neto) out.push({ t: di.creado || Islas.when(di).getTime(), v: c.neto, n: 'Isla · ' + Islas.islaLabel(di.islaId), go: '#/islas/dia/' + di.id });
    }
    return out.sort((a, b) => b.t - a.t);
  }

  /** Fortuna actual por tipo de activo. null si aún no se han añadido los datos */
  function fortuna() {
    const cfg = fortunaCfg();
    if (!cfg) return null;
    const desde = cfg.desde || 0;
    const movs = movimientosLiquidos().filter((m) => m.t > desde);
    const m = cfg.manual || {};
    const trs = transferencias();
    // lo que entra o sale de cada tipo por las transferencias (el oro se mueve en cantidad de oro)
    const delta = (k) => U.sum(trs, (t) => (t.a === k ? t.cantidad : 0) - (t.de === k ? t.cantidad : 0));
    const oroCantidad = (Number(m.oroCantidad) || 0) + U.sum(trs, (t) => (t.a === 'oro' ? t.oro : 0) - (t.de === 'oro' ? t.oro : 0));
    for (const t of trs) {
      if (t.de === 'liquida' || t.a === 'liquida') {
        const v = t.de === 'liquida' ? -t.cantidad : t.cantidad;
        movs.push({ t: t.t, v, n: 'Transferencia · ' + activo(t.de).n + ' → ' + activo(t.a).n + (t.nota ? ' (' + t.nota + ')' : ''), go: '#/fortuna' });
      }
    }
    movs.sort((a, b) => b.t - a.t);
    const v = {
      liquida: (Number(cfg.liquida) || 0) + U.sum(movs, (x) => x.v),
      invertida: U.sum(Store.data.operaciones || [], (o) => Facturas.pendiente(o)),
      recursos: U.sum(Facturas.leftoverPool(null).filter((p) => p.disponible > 0), (p) => p.disponible * (Number(p.sob.valor) || 0)),
      objetos: (Number(m.objetos) || 0) + delta('objetos'),
      monturas: (Number(m.monturas) || 0) + delta('monturas'),
      oro: oroCantidad * (Number(m.oroPrecio) || 0),
      otros: (Number(m.otros) || 0) + delta('otros'),
    };
    const total = U.sum(ACTIVOS, (a) => v[a.k]);
    return { v, total, movs, cfg, trs, oroCantidad, oroPrecio: Number(m.oroPrecio) || 0 };
  }

  /** Guarda el total de hoy para el gráfico de evolución */
  function registrarFortuna() {
    const f = fortuna();
    if (!f) return;
    const h = Store.data.fortunaHist = Store.data.fortunaHist || {};
    const k = iso(new Date());
    if (h[k] !== Math.round(f.total)) { h[k] = Math.round(f.total); Store.save(); }
  }

  /* ---------- Ventana modal ---------- */
  function modal(html, mount, opts) {
    const back = document.createElement('div');
    back.className = 'modal-back';
    back.innerHTML = `<div class="modal ${(opts && opts.cls) || ''}" role="dialog" aria-modal="true">${html}</div>`;
    document.body.appendChild(back);
    const close = () => { back.remove(); document.removeEventListener('keydown', esc); };
    const esc = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', esc);
    back.addEventListener('click', (e) => { if (e.target === back) close(); });
    U.$$('[data-x]', back).forEach((b) => b.addEventListener('click', close));
    const first = back.querySelector('input,select,textarea');
    if (first) setTimeout(() => first.focus(), 30);
    if (mount) mount(back.firstElementChild, close);
    return close;
  }

  window.Resumen = { SECC, ACTIVOS, TRANSFERIBLES, activo, transferencias, iso, sign, eventos, porDia, rachas, fortuna, movimientosLiquidos, registrarFortuna, modal };
})();
