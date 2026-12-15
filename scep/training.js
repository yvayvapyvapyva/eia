/* ============================================================
   ТРЕНАЖЁР: задания, чек-лист выполнения, статистика ошибок и оценка.
   Логика не лезет в физику — только читает состояние Transmission.
   ============================================================ */

import { PHYS } from './carConfig.js';

const speedKmh = (sim) => Math.abs(sim.aOmega) * 9.549 * PHYS.SPEED_K;

const EXERCISES = [
  {
    id: 'launch',
    title: 'Тронуться с места',
    desc: 'Заведите двигатель, включите 1-ю передачу, плавно отпустите сцепление и добавьте газ.',
    init: () => ({ speedReached: false }),
    update(sim, ctx) {
      if (sim.engineState === 'running' && String(sim.gearSel) === '1' && speedKmh(sim) >= 5) {
        ctx.speedReached = true;
      }
    },
    steps: [
      { label: 'Двигатель заведён', ok: (sim) => sim.engineState === 'running' },
      { label: 'Включена 1-я передача', ok: (sim) => sim.engineState === 'running' && String(sim.gearSel) === '1' },
      { label: 'Машина поехала (≥ 5 км/ч)', ok: (sim, ctx) => ctx.speedReached },
      { label: 'Сцепление полностью отпущено', ok: (sim, ctx) => ctx.speedReached && sim.p <= 0.02 },
    ],
  },
  {
    id: 'gears',
    title: 'Разгон 1→2→3',
    desc: 'Разгонитесь на первой и переключитесь на 2-ю, затем на 3-ю передачу (сцепление выжимайте полностью).',
    init: () => ({ reached: {} }),
    update(sim, ctx) {
      if (sim.engineState !== 'running') return;
      const g = String(sim.gearSel);
      const kmh = speedKmh(sim);
      if (g === '1' && kmh >= 10) ctx.reached['1'] = true;
      if (g === '2' && kmh >= 15) ctx.reached['2'] = true;
      if (g === '3' && kmh >= 25) ctx.reached['3'] = true;
    },
    steps: [
      { label: 'Двигатель заведён', ok: (sim) => sim.engineState === 'running' },
      { label: 'Разгон на 1-й (≥ 10 км/ч)', ok: (sim, ctx) => !!ctx.reached['1'] },
      { label: 'Включена 2-я на ходу (≥ 15 км/ч)', ok: (sim, ctx) => !!ctx.reached['2'] },
      { label: 'Включена 3-я на ходу (≥ 25 км/ч)', ok: (sim, ctx) => !!ctx.reached['3'] },
    ],
  },
  {
    id: 'reverse',
    title: 'Задний ход',
    desc: 'Включите заднюю передачу (R) и плавно поедьте назад хотя бы до 3 км/ч.',
    init: () => ({ movedBack: false }),
    update(sim, ctx) {
      if (sim.engineState === 'running' && String(sim.gearSel) === 'R' && sim.aOmega < 0 && speedKmh(sim) >= 3) {
        ctx.movedBack = true;
      }
    },
    steps: [
      { label: 'Двигатель заведён', ok: (sim) => sim.engineState === 'running' },
      { label: 'Включена задняя передача (R)', ok: (sim) => sim.engineState === 'running' && String(sim.gearSel) === 'R' },
      { label: 'Машина поехала назад (≥ 3 км/ч)', ok: (sim, ctx) => ctx.movedBack },
    ],
  },
  {
    id: 'stop',
    title: 'Плавная остановка',
    desc: 'Разгонитесь до 20 км/ч и остановитесь тормозом (сцепление выжать или нейтраль), не заглушив двигатель.',
    init: () => ({ reached20: false }),
    update(sim, ctx) {
      if (sim.engineState === 'running' && speedKmh(sim) >= 20) ctx.reached20 = true;
    },
    steps: [
      { label: 'Двигатель заведён', ok: (sim) => sim.engineState === 'running' },
      { label: 'Разогнаться до 20 км/ч', ok: (sim, ctx) => ctx.reached20 },
      { label: 'Остановиться (< 1 км/ч) с работающим двигателем', ok: (sim, ctx) => ctx.reached20 && speedKmh(sim) < 1 && sim.engineState === 'running' },
    ],
  },
];

export function createTraining({ sim, onResetCar }) {
  const $ = id => document.getElementById(id);
  const panel = $('trainingPanel');
  const taskBtn = $('taskBtn');
  const listEl = $('exList');
  const descEl = $('exDesc');
  const stepsEl = $('exSteps');
  const resultEl = $('exResult');
  const statsEl = $('exStats');
  const retryBtn = $('exRetry');
  const resetCarBtn = $('exResetCar');
  const closeBtn = $('exClose');

  let current = EXERCISES[0];
  let exState = null;
  let stats = { stalls: 0, clashes: 0, spinTime: 0, time: 0 };
  let prevEngine = sim.engineState;
  let prevClash = sim.clashActive;
  let completed = false;
  let score = 0;
  let finalOk = null;

  /* кнопки выбора задания */
  for (const ex of EXERCISES) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'exBtn';
    b.dataset.id = ex.id;
    b.textContent = ex.title;
    b.addEventListener('click', () => selectExercise(ex.id));
    listEl.appendChild(b);
  }

  function markActiveButton() {
    listEl.querySelectorAll('.exBtn').forEach(b => {
      b.classList.toggle('active', b.dataset.id === current.id);
    });
  }

  function resetRun() {
    exState = current.init();
    stats = { stalls: 0, clashes: 0, spinTime: 0, time: 0 };
    prevEngine = sim.engineState;
    prevClash = sim.clashActive;
    completed = false;
    score = 0;
    finalOk = null;
    renderExercise();
  }

  function selectExercise(id) {
    const ex = EXERCISES.find(e => e.id === id);
    if (!ex) return;
    current = ex;
    markActiveButton();
    resetRun();
  }

  function computeScore() {
    const raw = 100
      - stats.stalls * 25
      - stats.clashes * 20
      - stats.spinTime * 8
      - stats.time * 0.15;
    return Math.max(0, Math.round(raw));
  }

  function renderSteps(okList) {
    stepsEl.innerHTML = '';
    current.steps.forEach((st, i) => {
      const li = document.createElement('div');
      li.className = 'exStep' + (okList[i] ? ' done' : '');
      const mark = document.createElement('span');
      mark.className = 'exMark';
      mark.textContent = okList[i] ? '✓' : '○';
      const txt = document.createElement('span');
      txt.textContent = st.label;
      li.appendChild(mark); li.appendChild(txt);
      stepsEl.appendChild(li);
    });
  }

  function renderExercise() {
    descEl.textContent = current.desc;
    const okList = finalOk && completed ? finalOk
      : (exState ? current.steps.map(st => !!st.ok(sim, exState)) : []);
    renderSteps(okList);
    if (completed) {
      resultEl.hidden = false;
      resultEl.className = 'exResult done';
      resultEl.textContent = `✅ Задание выполнено! Оценка ${score} из 100` +
        (score >= 90 ? ' — отлично!' : score >= 70 ? ' — хорошо!' : ' — попробуйте аккуратнее.');
    } else {
      resultEl.hidden = true;
      resultEl.className = 'exResult';
      resultEl.textContent = '';
    }
    renderStats();
  }

  function renderStats() {
    statsEl.innerHTML = '';
    const items = [
      ['Время', stats.time.toFixed(1) + ' с'],
      ['Заглох', String(stats.stalls)],
      ['Хруст КПП', String(stats.clashes)],
      ['Пробуксовка', stats.spinTime.toFixed(1) + ' с'],
    ];
    for (const [k, v] of items) {
      const d = document.createElement('div');
      d.className = 'exStat';
      const kk = document.createElement('span'); kk.textContent = k;
      const vv = document.createElement('b'); vv.textContent = v;
      d.appendChild(kk); d.appendChild(vv);
      statsEl.appendChild(d);
    }
  }

  function update(dt) {
    if (!exState) return;
    if (!completed) {
      /* статистика ошибок */
      if (prevEngine === 'running' && sim.engineState === 'stalled') stats.stalls++;
      if (!prevClash && sim.clashActive) stats.clashes++;
      if (sim.wheelSpin) stats.spinTime += dt;
      stats.time += dt;
      prevEngine = sim.engineState;
      prevClash = sim.clashActive;

      current.update(sim, exState);
      const allOk = current.steps.every(st => !!st.ok(sim, exState));
      if (allOk) {
        completed = true;
        score = computeScore();
        finalOk = current.steps.map(() => true);
      }
    }
  }

  /* отрисовка панели 10-12 раз в секунду — не каждый кадр */
  let uiT = 0;
  function renderTick(dt) {
    uiT += dt;
    if (uiT < 0.08) return;
    uiT = 0;
    renderExercise();
  }

  function togglePanel(force) {
    const open = force !== undefined ? force : !panel.classList.contains('open');
    panel.classList.toggle('open', open);
    taskBtn.classList.toggle('active', open);
    if (open) renderExercise();
  }

  taskBtn.addEventListener('click', () => togglePanel());
  if (closeBtn) closeBtn.addEventListener('click', () => togglePanel(false));
  retryBtn.addEventListener('click', () => resetRun());
  resetCarBtn.addEventListener('click', () => {
    if (onResetCar) onResetCar();
    resetRun();
  });

  markActiveButton();
  resetRun();

  function resetAfterCarReset() {
    resetRun();
  }

  return {
    update(dt) {
      update(dt);
      renderTick(dt);
    },
    resetAfterCarReset,
    selectExercise,
  };
}
