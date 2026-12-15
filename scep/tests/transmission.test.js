import test from 'node:test';
import assert from 'node:assert/strict';
import { Transmission, refreshDerived, enginePowerPS } from '../transmission.js';
import {
  PHYS, GEAR_RATIO, TQ_CURVE, SETTINGS, EXPERT_SETTINGS, cfgGet, cfgSet,
} from '../carConfig.js';

const DT = 1 / 60;
const RPM = 60 / (2 * Math.PI);
const run = (sim, seconds, fn) => {
  const n = Math.round(seconds / DT);
  for (let i = 0; i < n; i++) { if (fn) fn(i * DT); sim.step(DT); }
};
const rpmOf = (sim) => sim.engOmega * RPM;
const kmhOf = (sim) => Math.abs(sim.aOmega) * RPM * PHYS.SPEED_K;

function startEngine(sim) {
  sim.setClutch(1);
  assert.equal(sim.pressStart(), 'started');
  run(sim, 1);
  assert.equal(sim.engineState, 'running');
}

test('стартер заводит двигатель на нейтрали', () => {
  const sim = new Transmission();
  startEngine(sim);
  assert.ok(rpmOf(sim) > PHYS.IDLE_RPM * 0.8);
});

test('резкий отпуск сцепления на 1-й без газа глохнет', () => {
  const sim = new Transmission();
  startEngine(sim);
  sim.keyGear('1');
  run(sim, 0.3);
  assert.equal(String(sim.gearSel), '1');
  sim.setClutch(0);
  run(sim, 1.5);
  assert.equal(sim.engineState, 'stalled');
  assert.equal(sim.msg.kind, 'stall');
});

test('плавное трогание на 1-й с газом: машина едет, двигатель работает', () => {
  const sim = new Transmission();
  startEngine(sim);
  sim.keyGear('1');
  sim.setClutch(0.55);     // в зоне схватывания
  sim.setGas(0.2);
  run(sim, 0.8);
  assert.equal(sim.engineState, 'running');
  for (let p = 0.55; p >= 0; p -= 0.01) { sim.setClutch(Math.max(0, p)); sim.step(DT); }
  run(sim, 1.5);
  assert.equal(sim.engineState, 'running');
  assert.ok(kmhOf(sim) > 5, `скорость ${kmhOf(sim).toFixed(1)} км/ч`);
});

test('переключение передач при работающем двигателе без выжатого сцепления блокируется', () => {
  const sim = new Transmission();
  startEngine(sim);
  sim.setClutch(0);        // сцепление отпущено
  sim.setGas(0.15);
  run(sim, 0.4);
  sim.dragGear(0.85, 0.22); // попытка включить 5-ю
  run(sim, 0.2);
  assert.equal(String(sim.gearSel), 'N');
  assert.ok(sim.msg && sim.msg.kind === 'block');
});

test('полный газ на нейтрали ограничивается отсечкой (с гистерезисом)', () => {
  const sim = new Transmission();
  startEngine(sim);
  sim.keyGear('N');
  sim.setGas(1);
  run(sim, 6);
  const rpm = rpmOf(sim);
  assert.ok(rpm <= PHYS.REV_CUT + PHYS.CUT_HYS_RPM + 50, `rpm=${rpm.toFixed(0)}`);
  assert.ok(rpm >= PHYS.REV_CUT - PHYS.CUT_HYS_RPM - 50, `rpm=${rpm.toFixed(0)}`);
});

test('колёса могут раскрутить двигатель выше отсечки, но не выше жёсткого лимита', () => {
  const sim = new Transmission();
  const r2 = GEAR_RATIO['2'] * PHYS.FINAL_DRIVE;
  sim.gearSel = '2';
  sim.engineState = 'running';
  sim.p = 0; sim.gasP = 1;
  sim.engOmega = sim.dOmega = 5000 / RPM;
  sim.aOmega = sim.wc = sim.engOmega / r2;
  run(sim, 0.2);
  assert.ok(rpmOf(sim) > PHYS.REV_CUT, `rpm=${rpmOf(sim).toFixed(0)} должен быть выше отсечки`);
  assert.ok(rpmOf(sim) <= PHYS.REV_LIM + 1, `rpm=${rpmOf(sim).toFixed(0)} не выше лимита`);
});

test('запуск с толкача: заглохший двигатель схватывает от колёс', () => {
  const sim = new Transmission();
  const r2 = GEAR_RATIO['2'] * PHYS.FINAL_DRIVE;
  const we = 1400 / RPM;
  sim.engineState = 'stalled';
  sim.gearSel = '2';
  sim.p = 0.5;
  sim.dOmega = we;
  sim.aOmega = sim.wc = we / r2;
  for (let i = 0; i < 20; i++) { sim.setClutch(0.5); sim.step(DT); }
  assert.equal(sim.bumpArmed, true);
  let started = false;
  for (let i = 0; i < 120; i++) {
    sim.setClutch(0);
    sim.step(DT);
    if (sim.engineState === 'running') { started = true; break; }
  }
  assert.equal(started, true);
  assert.equal(sim.msg.kind, 'bump');
});

test('скорость на передаче соответствует передаточному числу и главной паре', () => {
  const sim = new Transmission();
  const ratio = GEAR_RATIO['1'] * PHYS.FINAL_DRIVE;
  sim.gearSel = '1';
  sim.engineState = 'running';
  sim.p = 0; sim.gasP = 0.05;
  const wa = 10;             // рад/с колёс ≈ 11 км/ч
  sim.aOmega = sim.wc = wa;
  sim.dOmega = sim.engOmega = wa * ratio;
  run(sim, 0.1);
  const kmh = Math.abs(sim.aOmega) * RPM * PHYS.SPEED_K;
  const theoretical = sim.dOmega * RPM / ratio * PHYS.SPEED_K;
  assert.ok(Math.abs(kmh - theoretical) < 0.05);
  assert.ok(kmh > 10 && kmh < 12);
});

test('releaseLimit: на нейтрали 0, без двигателя null, на 1-й — безопасный предел в зоне 0..0.6', () => {
  const sim = new Transmission();
  assert.equal(sim.releaseLimit(), null);
  startEngine(sim);
  assert.equal(sim.releaseLimit(), 0);
  sim.keyGear('1');
  sim.setClutch(1);
  sim.step(DT);
  const lim = sim.releaseLimit();
  assert.ok(Number.isFinite(lim));
  assert.ok(lim > 0 && lim <= 0.6, `lim=${lim}`);
});

test('мощность двигателя масштабирует момент и пиковую мощность', () => {
  refreshDerived();
  const p82 = enginePowerPS(3200);
  const prev = PHYS.PWR_PS;
  try {
    PHYS.PWR_PS = 164;
    const p164 = enginePowerPS(3200);
    assert.ok(Math.abs(p164 / p82 - 2) < 1e-6);
  } finally {
    PHYS.PWR_PS = prev;
    refreshDerived();
  }
});

test('все пути настроек из SETTINGS/EXPERT_SETTINGS существуют и читаются', () => {
  const all = [...SETTINGS, ...EXPERT_SETTINGS].flatMap(g => g.fields);
  assert.ok(all.length > 20);
  for (const f of all) {
    assert.doesNotThrow(() => cfgGet(f.path), `не читается путь ${f.path}`);
    if (f.type === 'number') {
      assert.equal(typeof cfgGet(f.path), 'number', `не число: ${f.path}`);
      if (f.min != null && f.max != null) assert.ok(f.min <= f.max, `min>max: ${f.path}`);
    }
  }
  /* проверка обратимости cfgSet на безопасном поле */
  const prev = cfgGet('PHYS.SPEED_ERR');
  cfgSet('PHYS.SPEED_ERR', 7.5);
  assert.equal(cfgGet('PHYS.SPEED_ERR'), 7.5);
  cfgSet('PHYS.SPEED_ERR', prev);
});

test('кривая момента задана корректно и положительна на рабочем диапазоне', () => {
  assert.ok(Array.isArray(TQ_CURVE) && TQ_CURVE.length > 5);
  for (const [rpm, tq] of TQ_CURVE) {
    assert.ok(Number.isFinite(rpm) && Number.isFinite(tq));
    assert.ok(tq >= 0);
  }
});
