/* ============================================================
   ТОЧКА ВХОДА: инициализация Telegram, Three.js, звука, HUD,
   настроек, обучения и тренажёра, главный цикл симуляции.
   ============================================================ */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Transmission, refreshDerived } from './transmission.js';
import { PHYS } from './carConfig.js';
import { EngineAudio } from './audio.js';
import { createWorld } from './scene.js';
import { createHud } from './hud.js';
import { createSettings } from './settings.js';
import { createTutorial } from './tutorial.js';
import { createTraining } from './training.js';

/* Проверка подписки до любых side-effect'ов приложения: сцена, звук,
   рендер и обработчики не создаются, пока доступ не разрешён. */
await window.AccessGate.requireAsync();

/* ---------- TELEGRAM ---------- */
const tgInit = () => {
  const tg = window.Telegram && window.Telegram.WebApp;
  if (!tg) return false;
  try { tg.ready(); } catch (e) {}
  try { tg.expand(); } catch (e) {}
  try { if (tg.requestFullscreen) tg.requestFullscreen(); } catch (e) {}
  try { if (tg.disableVerticalSwipes) tg.disableVerticalSwipes(); } catch (e) {}
  return true;
};
tgInit();
setTimeout(tgInit, 300);
setTimeout(tgInit, 800);
window._tgInitDone = true;

document.addEventListener('touchmove', e => {
  const _tg = window.Telegram && window.Telegram.WebApp;
  if (_tg && e.touches.length === 1 && e.touches[0].clientY < 50) e.preventDefault();
}, { passive: false });

let lastTap = 0;
document.addEventListener('touchend', e => {
  const now = Date.now();
  if (now - lastTap < 300) e.preventDefault();
  lastTap = now;
}, { passive: false });
document.addEventListener('dblclick', e => e.preventDefault());

/* ---------- THREE.JS ---------- */
const view = document.getElementById('view');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
view.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9aa7b8);
const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 300);
camera.position.set(4, 4.5, 18);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true; controls.dampingFactor = .08;
controls.target.set(-0.2, 0.4, 0); controls.maxDistance = 60; controls.minDistance = 1.5;

scene.add(new THREE.HemisphereLight(0xbfd4ff, 0x2a231c, 1.0));
const dl = new THREE.DirectionalLight(0xffffff, 1.7); dl.position.set(7, 12, 9); scene.add(dl);
const dl2 = new THREE.DirectionalLight(0x88aaff, 0.5); dl2.position.set(-9, 5, -7); scene.add(dl2);

const world = createWorld(scene);

/* ---------- АДАПТАЦИЯ КАМЕРЫ И ПАНЕЛЕЙ ---------- */
function resize() {
  const v = window.visualViewport;
  const w = (v && v.width > 0) ? v.width : innerWidth;
  const h = (v && v.height > 0) ? v.height : innerHeight;
  renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix();
}

const FIT_DIR = new THREE.Vector3(0, 0, 1);
function fitCameraToScene() {
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3();
  const tmp = new THREE.Box3();
  scene.traverse(obj => {
    if (obj.isGridHelper) return;
    if (obj.userData && obj.userData.noFit) return;
    if (obj.isLight) return;
    if (obj.isSprite) return;
    if (obj.isPoints) return;
    if (!obj.geometry) return;
    if (!obj.geometry.boundingBox) obj.geometry.computeBoundingBox();
    tmp.copy(obj.geometry.boundingBox).applyMatrix4(obj.matrixWorld);
    box.union(tmp);
  });
  if (box.isEmpty()) return;
  const center = box.getCenter(new THREE.Vector3());
  center.x = -1.15;
  center.y = 0;
  camera.position.copy(center).addScaledVector(FIT_DIR, 20);
  camera.up.set(0, 1, 0);
  camera.lookAt(center);
  camera.updateMatrixWorld();
  const camRight = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).normalize();
  const camUp = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1).normalize();
  const hx = (box.max.x - box.min.x) / 2, hy = (box.max.y - box.min.y) / 2, hz = (box.max.z - box.min.z) / 2;
  const maxRight = hx * Math.abs(camRight.x) + hy * Math.abs(camRight.y) + hz * Math.abs(camRight.z);
  const maxUp = hx * Math.abs(camUp.x) + hy * Math.abs(camUp.y) + hz * Math.abs(camUp.z);
  const fovV = camera.fov * Math.PI / 180;
  const tanV = Math.tan(fovV / 2);
  const tanH = tanV * camera.aspect;
  const distV = maxUp / tanV;
  const distH = maxRight / tanH;
  const dist = Math.max(distV, distH) * 1.6;
  camera.position.copy(center).addScaledVector(FIT_DIR, dist);
  camera.lookAt(center);
  controls.target.copy(center);
  camera.near = Math.max(0.05, dist * 0.01);
  camera.far = dist * 30;
  camera.updateProjectionMatrix();
  controls.update();
}

const bottomUI = document.getElementById('bottomUI');
const topUI = document.getElementById('topUI');
function vw() { const v = window.visualViewport; return (v && v.width > 0) ? v.width : innerWidth; }
function fitBottomUI() {
  const w = vw();
  if (w <= 760) { bottomUI.style.transform = 'scale(1)'; return; }
  bottomUI.style.transform = 'translateX(-50%) scale(1)';
  const bw = bottomUI.offsetWidth;
  if (!(bw > 0)) return;
  bottomUI.style.transform = 'translateX(-50%) scale(' + Math.min(1, (w - 28) / bw) + ')';
}
function fitTopUI() {
  topUI.style.transform = 'translateX(-50%) scale(1)';
  const tw = topUI.offsetWidth;
  if (!(tw > 0)) return;
  topUI.style.transform = 'translateX(-50%) scale(' + Math.min(1, (vw() - 24) / tw) + ')';
}
function fitAll() { resize(); fitBottomUI(); fitTopUI(); fitCameraToScene(); }
let fitTimer = 0;
function fitSoon() { clearTimeout(fitTimer); fitTimer = setTimeout(fitAll, 150); }
addEventListener('resize', fitSoon);
addEventListener('orientationchange', () => { setTimeout(fitAll, 200); });
if (window.visualViewport) { visualViewport.addEventListener('resize', fitSoon); }
if (window.Telegram && window.Telegram.WebApp && window.Telegram.WebApp.onEvent) {
  try { window.Telegram.WebApp.onEvent('viewportChanged', fitSoon); } catch (e) {}
  const fitStart = Date.now();
  const fitSettle = setInterval(() => {
    fitAll();
    if (Date.now() - fitStart > 1500) clearInterval(fitSettle);
  }, 300);
}
try {
  new ResizeObserver(fitAll).observe(bottomUI);
  new ResizeObserver(fitAll).observe(topUI);
} catch (e) {}
if (document.fonts && document.fonts.ready) { try { document.fonts.ready.then(fitAll); } catch (e) {} }

/* ---------- СИМУЛЯЦИЯ, HUD, ЗВУК, НАСТРОЙКИ, ТРЕНАЖЁР ---------- */
const sim = new Transmission();
const hud = createHud(sim);
const audio = new EngineAudio();

createSettings({
  onApply() {
    refreshDerived();
    hud.rebuildTacho();
    hud.rebuildScomScales();
    hud.updateGaugeVisibility();
  },
});

createTutorial();

const MUTE_KEY = 'scep.sound.muted';
const soundBtn = document.getElementById('soundBtn');
let mutedPref = false;
try { mutedPref = localStorage.getItem(MUTE_KEY) === '1'; } catch (e) {}
if (mutedPref) audio.setEnabled(false);
function updateSoundUi() {
  const on = audio.isEnabled();
  soundBtn.classList.toggle('muted', !on);
  soundBtn.setAttribute('aria-label', on ? 'Выключить звук' : 'Включить звук');
  soundBtn.title = on ? 'Звук включён' : 'Звук выключен';
}
updateSoundUi();
soundBtn.addEventListener('click', () => {
  const next = !audio.isEnabled();
  audio.setEnabled(next);
  try { localStorage.setItem(MUTE_KEY, next ? '0' : '1'); } catch (e) {}
  updateSoundUi();
});

function resetCar() {
  sim.reset();
  sim.msg = { html: 'Автомобиль сброшен.<small>Нажмите «СТАРТ», чтобы завести двигатель</small>', cls: 'info', kind: 'info' };
  audio.stopStarter();
  world.reset();
}
const resetBtn = document.getElementById('resetBtn');
if (resetBtn) resetBtn.addEventListener('click', () => {
  resetCar();
  training.resetAfterCarReset();
});

const training = createTraining({ sim, onResetCar: resetCar });

/* ---------- ВВОД: КЛАВИАТУРА ---------- */
addEventListener('keydown', e => {
  const t = e.target;
  if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
  if (e.code === 'Space' && !e.repeat) { sim.setClutch(1); e.preventDefault(); }
  if ((e.code === 'KeyB' || e.code === 'ArrowDown') && !e.repeat) { sim.holdBrake(true); e.preventDefault(); }
  const k = e.key.toUpperCase();
  if ('12345RN'.includes(k) && k.length === 1) { sim.keyGear(k); e.preventDefault(); }
});
addEventListener('keyup', e => {
  if (e.code === 'Space') { sim.setClutch(0); e.preventDefault(); }
  if (e.code === 'KeyB' || e.code === 'ArrowDown') { sim.holdBrake(false); e.preventDefault(); }
});

/* ---------- КНОПКА СТАРТ ---------- */
const startBtn = document.getElementById('startBtn');
function doStart() {
  const act = sim.pressStart();
  if (act === 'started') {
    audio.start();
    audio.stopStarter();
    audio.playStarter();
  }
}
/* Pointer-путь срабатывает раньше touchend (который гасит синтетический
   click второго тапа за 300 мс); click остаётся для мыши/клавиатуры. */
let startByPointer = 0;
startBtn.addEventListener('pointerdown', e => {
  startByPointer = 1;
  try { startBtn.setPointerCapture(e.pointerId); } catch (e) {}
  e.preventDefault();
});
startBtn.addEventListener('pointerup', e => {
  const r = startBtn.getBoundingClientRect();
  const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
  startByPointer = 2;
  setTimeout(() => { if (startByPointer === 2) startByPointer = 0; }, 500);
  if (inside) doStart();
});
startBtn.addEventListener('click', () => {
  if (startByPointer) { startByPointer = 0; return; }
  doStart();
});

/* ---------- ГЛАВНЫЙ ЦИКЛ ---------- */
fitAll();

const clock = new THREE.Clock();
let _lastFrame = 0;

renderer.setAnimationLoop(() => {
  /* жёсткое ограничение ~60 кадров/с: на экранах выше 60 Гц пропускаем
     лишние кадры, чтобы не грузить видеокарту вхолостую */
  const _now = performance.now();
  if (_lastFrame && _now - _lastFrame < 1000 / 60) return;
  _lastFrame = _now;
  const dt = Math.min(clock.getDelta(), .05);

  sim.setBrakeDragging(hud.brakeDragging());
  sim.step(dt);
  if (sim.engineState !== 'cranking') audio.stopStarter();

  world.update(sim, dt);
  hud.update(dt);
  training.update(dt);

  const rpmNow = sim.engOmega * 9.549;
  const burnN = Math.max(0, Math.min(1, (Math.abs(sim.aOmega - sim.wc) - 1.5) / 5));
  audio.update(
    Math.max(0, Math.min(1.5, (rpmNow - PHYS.IDLE_RPM) / 3200)),
    rpmNow / 60,
    sim.sparkLevel,
    sim.clash,
    sim.brakeLevel,
    burnN
  );

  controls.update();
  renderer.render(scene, camera);
});
