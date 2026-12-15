/* ============================================================
   HUD: приборы (тахометр/спидометр), шкалы, педали, рычаг КПП,
   индикатор удержания сцепления, шкала оборотов маховик/диск,
   сообщения и кнопка СТАРТ/СТОП.
   ============================================================ */

import { PHYS, GATE_X, ROW_Y } from './carConfig.js';

const SVGNS = 'http://www.w3.org/2000/svg';
function mkEl(name, attrs) {
  const e = document.createElementNS(SVGNS, name);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  return e;
}

/* ============ КРУГОВЫЕ ПРИБОРЫ ============ */
const GA_A0 = -120, GA_A1 = 120;
function gaAng(t) { return (GA_A0 + t * (GA_A1 - GA_A0)) * Math.PI / 180; }
function gaPol(a, r) { return [Math.sin(a) * r, -Math.cos(a) * r]; }
function arcPath(r, t0, t1) {
  const a0 = gaAng(t0), a1 = gaAng(t1);
  const [x0, y0] = gaPol(a0, r), [x1, y1] = gaPol(a1, r);
  const large = Math.abs(a1 - a0) > Math.PI ? 1 : 0;
  return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}
function buildGauge(svg, cfg) {
  while (svg.firstChild) svg.removeChild(svg.firstChild);
  svg.appendChild(mkEl('circle', { cx: 0, cy: 0, r: 56, fill: '#0b121b', stroke: '#2b3d52', 'stroke-width': 2.5 }));
  svg.appendChild(mkEl('circle', { cx: 0, cy: 0, r: 52, fill: '#0e1723', stroke: '#1b2a3a', 'stroke-width': 1 }));
  if (cfg.greenFrom != null && cfg.greenTo != null) {
    svg.appendChild(mkEl('path', {
      d: arcPath(46, cfg.greenFrom / cfg.max, cfg.greenTo / cfg.max),
      fill: 'none', stroke: '#2fae5f', 'stroke-width': 5, opacity: .95,
    }));
  }
  if (cfg.redFrom != null) {
    const redEnd = cfg.redTo != null ? Math.min(1, cfg.redTo / cfg.max) : 1;
    svg.appendChild(mkEl('path', {
      d: arcPath(46, cfg.redFrom / cfg.max, redEnd),
      fill: 'none', stroke: '#d6402c', 'stroke-width': 5, opacity: .9,
    }));
  }
  /* красная риска отсечки: короткая толстая метка на внешнем кольце */
  if (cfg.cutAt != null) {
    const half = Math.max(30, cfg.max * 0.008);
    const c0 = Math.max(0, (cfg.cutAt - half) / cfg.max), c1 = Math.min(1, (cfg.cutAt + half) / cfg.max);
    svg.appendChild(mkEl('path', {
      d: arcPath(50, c0, c1),
      fill: 'none', stroke: '#ff3b30', 'stroke-width': 6, opacity: .95,
    }));
  }
  const n = Math.round(cfg.max / cfg.step);
  for (let i = 0; i <= n; i++) {
    const v = i * cfg.step, t = v / cfg.max, a = gaAng(t);
    const maj = (Math.round(v) % cfg.major === 0);
    const r1 = maj ? 37 : 43, r2 = 47;
    const [x1, y1] = gaPol(a, r1), [x2, y2] = gaPol(a, r2);
    const inRed = (cfg.redFrom != null && v >= cfg.redFrom);
    const inGreen = (cfg.greenFrom != null && cfg.greenTo != null && v >= cfg.greenFrom && v <= cfg.greenTo);
    let tickCol = '#6f8298';
    if (maj) tickCol = inRed ? '#ff8d7a' : (inGreen ? '#7dffa8' : '#d8e6f5');
    else if (inGreen) tickCol = '#3f8f5f';
    svg.appendChild(mkEl('line', {
      x1: x1.toFixed(2), y1: y1.toFixed(2), x2: x2.toFixed(2), y2: y2.toFixed(2),
      stroke: tickCol, 'stroke-width': maj ? 2.2 : 1.1, 'stroke-linecap': 'round',
    }));
    if (maj) {
      const [tx, ty] = gaPol(a, 28);
      const txt = mkEl('text', {
        x: tx.toFixed(2), y: (ty + 3.2).toFixed(2),
        'text-anchor': 'middle', 'font-size': cfg.numSize || 10, 'font-weight': 'bold',
        fill: inRed ? '#ff9d8f' : (inGreen ? '#7dffa8' : cfg.color), 'font-family': 'Arial',
      });
      txt.textContent = String(Math.round(v / cfg.divider));
      svg.appendChild(txt);
    }
  }
  const unit = mkEl('text', {
    x: 0, y: 17, 'text-anchor': 'middle', 'font-size': 7.5,
    fill: '#8fa3bb', 'font-family': 'Arial', 'font-weight': 'bold', 'letter-spacing': '.5',
  });
  unit.textContent = cfg.unit; svg.appendChild(unit);
  const dig = mkEl('text', {
    x: 0, y: 34, 'text-anchor': 'middle', 'font-size': 13,
    fill: cfg.color, 'font-family': 'Arial', 'font-weight': 'bold',
  });
  dig.textContent = '0'; svg.appendChild(dig);
  const needle = mkEl('g', {});
  needle.appendChild(mkEl('path', { d: 'M -2 7 L 0 -49 L 2 7 Z', fill: cfg.needle || cfg.color }));
  needle.appendChild(mkEl('circle', { cx: 0, cy: 0, r: 4.2, fill: cfg.needle || cfg.color }));
  svg.appendChild(needle);
  svg.appendChild(mkEl('circle', { cx: 0, cy: 0, r: 6, fill: '#16202d', stroke: cfg.color, 'stroke-width': 1.8 }));
  svg.appendChild(mkEl('circle', { cx: 0, cy: 0, r: 2, fill: cfg.color }));
  return { needle, dig, max: cfg.max };
}
function setGauge(g, value) {
  const t = Math.max(0, Math.min(1, value / g.max));
  g.needle.setAttribute('transform', 'rotate(' + (GA_A0 + t * (GA_A1 - GA_A0)).toFixed(2) + ')');
}
function tachoConfig() {
  return {
    max: PHYS.REV_LIM, step: 250, major: 1000, redFrom: PHYS.REV_MAX, redTo: PHYS.RED_TO,
    greenFrom: PHYS.GREEN_FROM, greenTo: PHYS.GREEN_TO,
    divider: 1000, color: '#ffd166', needle: '#ff6b4a', unit: '×1000', cutAt: PHYS.REV_CUT,
  };
}
function speedoConfig() {
  return {
    max: 180, step: 10, major: 20, divider: 1, numSize: 8,
    color: '#6cf09c', needle: '#6cf09c', unit: 'км/ч',
  };
}

/* ============ СХЕМА «Ж» РЫЧАГА КПП ============ */
function buildGateSvg(gateSvg) {
  const gateLabelEls = {};
  const VB_W = 111, VB_H = 100;
  const X = i => GATE_X[i] * VB_W, Y = r => ROW_Y[r] * VB_H;
  const segs = [[X(0), Y(1), X(2), Y(1)], [X(0), Y(0), X(0), Y(2)], [X(1), Y(0), X(1), Y(2)], [X(2), Y(0), X(2), Y(2)]];
  for (const [x1, y1, x2, y2] of segs)
    gateSvg.appendChild(mkEl('line', { x1, y1, x2, y2, stroke: '#05080d', 'stroke-width': 32, 'stroke-linecap': 'round', opacity: .92 }));
  for (const [x1, y1, x2, y2] of segs)
    gateSvg.appendChild(mkEl('line', { x1, y1, x2, y2, stroke: '#1b2b3d', 'stroke-width': 20, 'stroke-linecap': 'round' }));
  for (const [x1, y1, x2, y2] of segs)
    gateSvg.appendChild(mkEl('line', { x1, y1, x2, y2, stroke: '#3b5872', 'stroke-width': 4.5, 'stroke-linecap': 'round', opacity: .5 }));
  gateSvg.appendChild(mkEl('line', {
    x1: X(0) + 9, y1: Y(1), x2: X(2) - 9, y2: Y(1),
    stroke: '#2fae5f', 'stroke-width': 4, 'stroke-linecap': 'round', opacity: .5,
  }));
  const mkLabel = (t, x, y, size, color) => {
    const el = mkEl('text', {
      x, y, 'text-anchor': 'middle', 'dominant-baseline': 'middle',
      'font-size': size, 'font-weight': 'bold', fill: color, 'font-family': 'Arial',
      stroke: '#060b12', 'stroke-width': 2.6, 'paint-order': 'stroke', 'stroke-linejoin': 'round',
    });
    el.textContent = t; gateSvg.appendChild(el); return el;
  };
  const labels = [
    { t: '1', x: X(0), y: 5 }, { t: '3', x: X(1), y: 5 }, { t: '5', x: X(2), y: 5 },
    { t: '2', x: X(0), y: 95 }, { t: '4', x: X(1), y: 95 }, { t: 'R', x: X(2), y: 95 },
  ];
  for (const L of labels) gateLabelEls[String(L.t)] = mkLabel(L.t, L.x, L.y, 9.5, '#93a6bb');
  mkLabel('N', (X(0) + X(1)) / 2, Y(1) - 19, 8.5, '#5cb87f');
  return gateLabelEls;
}

/* ============ ШКАЛЫ И СЛАЙДЕРЫ ПЕДАЛЕЙ ============ */
const V_TOP = 17;
const V_SPAN = 66;
const HG_TOP = 3;
const HG_SPAN = 94;

function vPosPct(v) { return (V_TOP + v * V_SPAN).toFixed(3) + '%'; }
function vFillPct(v) { return (V_TOP + v * V_SPAN).toFixed(3) + '%'; }
function vFromPointer(rect, cy) {
  const topPx = rect.top + rect.height * (V_TOP / 100);
  const spanPx = rect.height * (V_SPAN / 100);
  let v = (cy - topPx) / spanPx;
  return Math.max(0, Math.min(1, v));
}
function buildScale(el, zone, accent, t0 = V_TOP, sp = V_SPAN) {
  el.style.setProperty('--sc', accent);
  if (zone) {
    const z = document.createElement('div');
    z.className = 'scaleZone';
    const tHi = t0 + (zone[0] / 100) * sp;
    const tLo = t0 + (zone[1] / 100) * sp;
    z.style.top = tHi.toFixed(2) + '%';
    z.style.height = (tLo - tHi).toFixed(2) + '%';
    el.appendChild(z);
  }
  const ticks = [], labels = [];
  for (let pc = 0; pc <= 100; pc += 5) {
    const maj = (pc % 20 === 0);
    const top = t0 + (pc / 100) * sp;
    const t = document.createElement('i');
    t.className = 'scaleTick' + (maj ? ' maj' : '');
    t.style.top = top.toFixed(2) + '%';
    el.appendChild(t);
    ticks.push({ el: t, pct: pc });
    if (maj) {
      const b = document.createElement('b');
      b.className = 'scaleLbl';
      b.style.top = top.toFixed(2) + '%';
      b.textContent = String(pc);
      el.appendChild(b);
      labels.push({ el: b, pct: pc });
    }
  }
  return { ticks, labels };
}
function bindVSlider(wrapEl, fillEl, thumbEl, cursorEl, onChange, onRelease) {
  let dragging = false;
  const paint = (v) => {
    const pos = vPosPct(v);
    fillEl.style.height = vFillPct(v);
    thumbEl.style.top = pos;
    if (cursorEl) cursorEl.style.top = pos;
  };
  const apply = (cy) => {
    const rect = wrapEl.getBoundingClientRect();
    const v = vFromPointer(rect, cy);
    paint(v);
    if (onChange) onChange(v);
  };
  const sliderEl = wrapEl.querySelector('.sliderHalf');
  wrapEl.addEventListener('pointerdown', e => {
    if (sliderEl) {
      const r = sliderEl.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right) return;
    }
    dragging = true;
    try { wrapEl.setPointerCapture(e.pointerId); } catch (_) {}
    apply(e.clientY); e.preventDefault();
  });
  wrapEl.addEventListener('pointermove', e => { if (dragging) apply(e.clientY); });
  const stop = () => {
    if (!dragging) return;
    dragging = false;
    if (onRelease) onRelease();
  };
  wrapEl.addEventListener('pointerup', stop);
  wrapEl.addEventListener('pointercancel', stop);
  wrapEl.addEventListener('lostpointercapture', stop);
  return { set: paint, isDragging() { return dragging; } };
}
function highlightScale(data, pct) {
  const lim = pct * 100;
  for (const t of data.ticks) t.el.classList.toggle('passed', t.pct <= lim);
}

/* ============ HUD ============ */
export function createHud(sim) {
  const $ = id => document.getElementById(id);

  let tacho = buildGauge($('tachoSvg'), tachoConfig());
  const speedo = buildGauge($('speedoSvg'), speedoConfig());
  function rebuildTacho() {
    tacho = buildGauge($('tachoSvg'), tachoConfig());
  }

  const gateLabelEls = buildGateSvg($('gateSvg'));

  /* --- педали --- */
  const clutchScaleData = buildScale($('clutchScale'), [PHYS.CLUTCH_ZONE_LO * 100, PHYS.CLUTCH_ZONE_HI * 100], '#ffb166');
  const brakeScaleData = buildScale($('brakeScale'), null, '#ff6b5a');
  const gasScaleData = buildScale($('gasScale'), null, '#d0e0f2');
  const clutchSlider = bindVSlider($('pedalTrack'), $('clutchFill'), $('clutchThumb'), $('clutchCursor'),
    v => { sim.setClutch(v); }, () => { sim.releaseClutch(); });
  const brakeSlider = bindVSlider($('brakeTrack'), $('brakeFill'), $('brakeThumb'), $('brakeCursor'),
    v => { sim.setBrake(v); }, () => { sim.releaseBrake(); });
  const gasSlider = bindVSlider($('gasTrack'), $('gasFill'), $('gasThumb'), $('gasCursor'),
    v => { sim.setGas(v); }, () => { sim.releaseGas(); });
  clutchSlider.set(0); brakeSlider.set(0); gasSlider.set(0);

  /* --- индикатор удержания сцепления --- */
  const holdGaugeEl = $('holdGauge');
  const hgLimitEl = $('hgLimit');
  const hgNowEl = $('hgNow');
  const hgDangerEl = $('hgDanger');
  const hgScaleData = buildScale($('hgScale'), [PHYS.CLUTCH_ZONE_LO * 100, PHYS.CLUTCH_ZONE_HI * 100], '#ffb166', HG_TOP, HG_SPAN);

  /* --- правая шкала оборотов: маховик / диск --- */
  const scomTrack = $('scomTrack');
  const scomGaugesEl = $('scomGauges');
  const scomDigFW = $('scomDigFW');
  const scomDigDS = $('scomDigDS');
  const scomBadge = $('scomBadge');
  const scomCursorFW = document.createElement('div'), scomCursorDS = document.createElement('div');
  scomCursorFW.className = 'gCursor curFW'; scomCursorFW.style.color = '#ffd166';
  scomCursorDS.className = 'gCursor curDS'; scomCursorDS.style.color = '#8fd0ff';
  function buildScomTicks(trackEl) {
    const ticks = [];
    const max = PHYS.REV_LIM;
    const n = Math.round(max / 500);
    for (let i = 0; i <= n; i++) {
      const v = i * 500, pct = 100 * v / max;
      const maj = (v % 1000 === 0);
      const t = document.createElement('i');
      t.className = 'gTick' + (maj ? ' maj' : '');
      t.style.top = (100 - pct).toFixed(2) + '%';
      trackEl.appendChild(t);
      ticks.push({ el: t, pct });
      if (maj) {
        const b = document.createElement('b');
        b.className = 'gLbl';
        b.style.top = (100 - pct).toFixed(2) + '%';
        b.textContent = String(v / 1000);
        trackEl.appendChild(b);
      }
    }
    /* метка отсечки: скользящая риска, а не жёсткий верх шкалы */
    if (PHYS.REV_CUT < max) {
      const cut = document.createElement('i');
      cut.className = 'gCut';
      cut.style.top = (100 - 100 * PHYS.REV_CUT / max).toFixed(2) + '%';
      trackEl.appendChild(cut);
    }
    return ticks;
  }
  const scomTicks = [];
  function rebuildScomScales() {
    scomTrack.innerHTML = '';
    const tks = buildScomTicks(scomTrack);
    scomTicks.length = 0; scomTicks.push(...tks);
    scomTrack.appendChild(scomCursorFW);
    scomTrack.appendChild(scomCursorDS);
    setScomCursor(scomCursorFW, scomDigFW, 0);
    setScomCursor(scomCursorDS, scomDigDS, 0);
  }
  function setScomCursor(cursorEl, digEl, rpm) {
    const max = PHYS.REV_LIM;
    const pct = Math.max(0, Math.min(100, 100 * rpm / max));
    cursorEl.style.top = (100 - pct).toFixed(2) + '%';
    const r = Math.round(rpm);
    digEl.textContent = (r >= 1000) ? (r / 1000).toFixed(1).replace(/\.0$/, '') + 'k' : String(r);
  }
  rebuildScomScales();

  function updateGaugeVisibility() {
    scomGaugesEl.style.display = PHYS.SHOW_COM_GAUGES ? '' : 'none';
  }
  updateGaugeVisibility();

  /* --- рычаг КПП (тап/перетаскивание) --- */
  const gearTrack = $('gearTrack');
  const gearKnob = $('gearKnob');
  let gearDrag = false, gearTapX = 0, gearTapY = 0, gearTapMoved = false;
  function gearFromPointer(cx, cy) {
    const rect = gearTrack.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (cx - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (cy - rect.top) / rect.height));
    sim.dragGear(nx, ny);
  }
  function gearTapSelect(cx, cy) {
    const rect = gearTrack.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (cx - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (cy - rect.top) / rect.height));
    let gi = 0, bd = Infinity;
    for (let i = 0; i < GATE_X.length; i++) { const d = Math.abs(nx - GATE_X[i]); if (d < bd) { bd = d; gi = i; } }
    let ri = 0; bd = Infinity;
    for (let i = 0; i < ROW_Y.length; i++) { const d = Math.abs(ny - ROW_Y[i]); if (d < bd) { bd = d; ri = i; } }
    const k = ri === 1 ? 'N' : (ri === 0 ? ['1', '3', '5'][gi] : ['2', '4', 'R'][gi]);
    sim.keyGear(k);
    sim.shifterTargetX = String(sim.gearSel) === 'N' ? 0.55 : 0.30;
  }
  function gearRelease() {
    if (!gearDrag) return;
    gearDrag = false;
    if (!gearTapMoved) gearTapSelect(gearTapX, gearTapY);
    else sim.releaseGear();
  }
  gearTrack.addEventListener('pointerdown', e => {
    gearDrag = true; sim.beginGearDrag();
    gearTapX = e.clientX; gearTapY = e.clientY; gearTapMoved = false;
    try { gearTrack.setPointerCapture(e.pointerId); } catch (_) {}
    gearFromPointer(e.clientX, e.clientY); e.preventDefault();
  });
  gearTrack.addEventListener('pointermove', e => {
    if (!gearDrag) return;
    if (Math.hypot(e.clientX - gearTapX, e.clientY - gearTapY) > 12) gearTapMoved = true;
    gearFromPointer(e.clientX, e.clientY);
  });
  gearTrack.addEventListener('pointerup', gearRelease);
  gearTrack.addEventListener('pointercancel', gearRelease);

  /* --- состояние обновления --- */
  const msgEl = $('msg');
  const startBtn = $('startBtn');
  const startBtnTxt = $('startBtnTxt');
  let tachoShown = 0, speedoShown = 0, hgLimShown = null;
  let lastClutch = 0, lastGas = 0, lastBrake = 0;
  let msgShown = null;
  let hudT = 0;
  let hgLimCache = null, hgLimTimer = 0;

  function showMsg(html, cls) { msgEl.innerHTML = html; msgEl.className = cls; }
  function hideMsg() { msgEl.className = ''; msgEl.textContent = ''; }

  function update(dt) {
    const rpmNow = sim.engOmega * 9.549;          /* маховик = коленвал */
    const rpmDS = sim.dOmega * 9.549;             /* диск сцепления */
    const wheelRpm = sim.aOmega * 9.549;
    const speedKmh = wheelRpm * PHYS.SPEED_K;
    const speedDisp = Math.abs(speedKmh) * (1 + PHYS.SPEED_ERR / 100);

    gearKnob.style.left = (sim.leverNX * 100).toFixed(2) + '%';
    gearKnob.style.top = (sim.leverNY * 100).toFixed(2) + '%';

    setScomCursor(scomCursorFW, scomDigFW, rpmNow);
    setScomCursor(scomCursorDS, scomDigDS, rpmDS);
    /* при выжатом сцеплении, если маховик и диск сошлись в пределах ±100 об/мин */
    const scomSynced = sim.p >= PHYS.FULL_DEPRESS && Math.abs(rpmNow - rpmDS) <= 100;
    scomGaugesEl.classList.toggle('synced', scomSynced);
    if (scomBadge) scomBadge.classList.toggle('on', scomSynced);

    tachoShown += (rpmNow - tachoShown) * Math.min(1, dt * 9);
    speedoShown += (speedDisp - speedoShown) * Math.min(1, dt * 9);
    setGauge(tacho, tachoShown);
    setGauge(speedo, speedoShown);

    if (sim.msg) {
      if (msgShown == null || msgShown.html !== sim.msg.html || msgShown.cls !== sim.msg.cls) {
        showMsg(sim.msg.html, sim.msg.cls);
        msgShown = { html: sim.msg.html, cls: sim.msg.cls };
      }
    } else if (msgShown != null) {
      hideMsg(); msgShown = null;
    }

    if (sim.p !== lastClutch) { lastClutch = sim.p; clutchSlider.set(sim.p); }
    if (sim.brakeP !== lastBrake) { lastBrake = sim.brakeP; brakeSlider.set(sim.brakeP); }
    if (sim.gasP !== lastGas) { lastGas = sim.gasP; gasSlider.set(sim.gasP); }

    /* Индикатор удержания. releaseLimit() — дорогой расчёт (перебор шагов
       физики), поэтому считаем его не чаще ~12 раз в секунду и сглаживаем
       положение зелёной метки. Пока педаль/газ не меняются — предел почти
       постоянный, задержка в кадр-два незаметна. */
    let hgLim = null;
    if (PHYS.SHOW_HOLD_GAUGE) {
      hgLimTimer -= dt;
      if (hgLimTimer <= 0 || hgLimShown == null) {
        hgLimCache = sim.releaseLimit();
        hgLimTimer = 0.08;
      }
      hgLim = hgLimCache;
    }
    if (!PHYS.SHOW_HOLD_GAUGE) {
      holdGaugeEl.classList.add('off');
      hgLimShown = null;
    } else {
      holdGaugeEl.classList.remove('off');
      let danger = false;
      if (hgLim == null) {
        hgLimShown = null;
        hgLimitEl.style.display = 'none';
      } else {
        hgLimitEl.style.display = '';
        if (hgLimShown == null) hgLimShown = hgLim;
        else hgLimShown += (hgLim - hgLimShown) * Math.min(1, dt * 8);
        hgLimitEl.style.top = (HG_TOP + hgLimShown * HG_SPAN).toFixed(2) + '%';
        danger = sim.p < hgLim - 0.005;
        hgLimitEl.classList.toggle('danger', danger);
      }
      if (hgDangerEl) hgDangerEl.classList.toggle('on', danger);
      hgNowEl.style.top = (HG_TOP + sim.p * HG_SPAN).toFixed(2) + '%';
      highlightScale(hgScaleData, sim.p);
    }

    hudT += dt;
    if (hudT > 0.08) {
      hudT = 0;
      tacho.dig.textContent = Math.round(tachoShown);
      speedo.dig.textContent = Math.round(speedoShown);
      highlightScale(clutchScaleData, sim.p);
      highlightScale(brakeScaleData, sim.brakeP);
      highlightScale(gasScaleData, sim.gasP);
      for (const k in gateLabelEls) {
        const on = (k === String(sim.gearSel));
        const el = gateLabelEls[k];
        /* выбранная передача отличается не только цветом, но и размером/обводкой */
        el.setAttribute('fill', on ? (k === 'R' ? '#ff9d8f' : '#6cf09c') : '#93a6bb');
        el.setAttribute('font-size', on ? '11.5' : '9.5');
        el.setAttribute('stroke', on ? '#f2f7ff' : '#060b12');
        el.setAttribute('stroke-width', on ? '1.1' : '2.6');
      }
      if (sim.engineState === 'running') {
        startBtnTxt.textContent = 'СТОП';
        startBtn.classList.add('kill');
        startBtn.classList.remove('dis');
      } else {
        startBtnTxt.textContent = 'СТАРТ';
        startBtn.classList.remove('kill');
        startBtn.classList.toggle('dis', sim.engineState === 'cranking');
      }
    }
  }

  return {
    update,
    rebuildTacho,
    rebuildScomScales,
    updateGaugeVisibility,
    brakeDragging: () => brakeSlider.isDragging(),
  };
}
