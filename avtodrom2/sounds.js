// sounds.js — звуковой движок приложения
// Подключается после drive-control.js, использует глобальные: scene, BABYLON, CAR, blinkerLeft, blinkerRight, blinkOn

const AudioCtx = window.AudioContext || window.webkitAudioContext;
let audioCtx = null;
const soundBuffers = new Map();
// Общая шина: все звуки идут через неё в колонки.
let soundBus = null;

// Контекст создаём ТОЛЬКО из жеста (unlockAudio). Иначе Chrome/Safari заводят
// его в suspended и сыплют предупреждением «AudioContext was not allowed to
// start» — а tickBlinkSounds дёргается каждые 25 мс ещё до первого касания.
// ensureAudioContext только использует уже созданный контекст.
function ensureAudioContext() {
  if (!audioCtx) return null;
  if (audioCtx.state === 'suspended') {
    const p = audioCtx.resume();
    if (p && p.catch) p.catch(() => {});
  }
  if (!soundBus) {
    soundBus = audioCtx.createGain();
    soundBus.gain.value = masterVolume;
    soundBus.connect(audioCtx.destination);
  }
  return audioCtx;
}
function unlockAudio() {
  try {
    if (!audioCtx) audioCtx = new AudioCtx();
    ensureAudioContext();
  } catch (e) {}
}
// Узел для подключения рекордера/TTS. Создаёт контекст при необходимости.
function soundBusNode() {
  try {
    if (typeof ensureAudioContext === 'function') ensureAudioContext();
  } catch (e) {}
  return soundBus;
}
// Куда выводить очередной звук: в шину, а если её нет — напрямую.
function soundOut(ctx) {
  return soundBus || ctx.destination;
}

// Контекст разрешают запускать только из жеста: будим заранее первым
// тапом/клавишей, иначе на мобильных он висит suspended и планировать нечего.
addEventListener('pointerdown', unlockAudio);
addEventListener('keydown', unlockAudio);

// Генерация реалистичного щелчка реле поворотника
function createBlinkClickBuffers(ctx) {
  const sampleRate = ctx.sampleRate;

  // ON click — глухой механический щелчок (замыкание)
  const onDur = 0.035;
  const onSamples = Math.floor(sampleRate * onDur);
  const onBuffer = ctx.createBuffer(1, onSamples, sampleRate);
  const onData = onBuffer.getChannelData(0);

  // OFF click — ещё более глухой (размыкание)
  const offDur = 0.045;
  const offSamples = Math.floor(sampleRate * offDur);
  const offBuffer = ctx.createBuffer(1, offSamples, sampleRate);
  const offData = offBuffer.getChannelData(0);

  for (let i = 0; i < onSamples; i++) {
    const t = i / sampleRate;
    // Глухой импульс + низкий резонанс корпуса ~600-900 Гц
    const impulse = Math.exp(-t * 600) * 0.6;
    const resonance = Math.sin(2 * Math.PI * 850 * t) * Math.exp(-t * 150) * 0.35;
    const body = Math.sin(2 * Math.PI * 300 * t) * Math.exp(-t * 50) * 0.2;
    onData[i] = (impulse + resonance + body) * 0.45;
  }

  for (let i = 0; i < offSamples; i++) {
    const t = i / sampleRate;
    // Ещё более приглушённый, низкий, "вязкий"
    const impulse = Math.exp(-t * 350) * 0.45;
    const resonance = Math.sin(2 * Math.PI * 650 * t) * Math.exp(-t * 120) * 0.3;
    const body = Math.sin(2 * Math.PI * 250 * t) * Math.exp(-t * 35) * 0.15;
    offData[i] = (impulse + resonance + body) * 0.45;
  }

  return { on: onBuffer, off: offBuffer };
}

function playBlinkClick(isOn, when) {
  let ctx;
  try { ctx = ensureAudioContext(); } catch (e) { return; }
  if (!ctx || ctx.state !== 'running') return;
  if (!soundBuffers.has('blinkClick')) {
    soundBuffers.set('blinkClick', createBlinkClickBuffers(ctx));
  }
  const buffers = soundBuffers.get('blinkClick');
  const buffer = isOn ? buffers.on : buffers.off;
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const gain = ctx.createGain();
  gain.gain.value = 0.7;
  source.connect(gain).connect(soundOut(ctx));
  // when — точное аудиовремя фронта от планировщика ниже; без него — сразу
  if (when != null && isFinite(when) && when > ctx.currentTime + 0.005) source.start(when);
  else source.start();
}

// ── Планировщик щелчков ─────────────────────────────────────────────
// Раньше щелчок играл в момент детекции фронта в render loop. В живой езде
// кадры по 16 мс — ошибка неслышна, а под нагрузкой кадры тянутся по 100+ мс:
// каждый щелчок опаздывал до кадра, нерегулярно — ритм сбивался.
// Теперь сетка фронтов считается от стенных часов независимо от кадров:
// период 0.8 с, фронты каждые 0.4 с от сброса фазы (BLINK/BLINK_DUTY из
// drive-control.js), чётный фронт — щелчок ON, нечётный — OFF. Каждый фронт
// планируется один раз заранее на аудиочасах. Дёргается и из render loop,
// и своим 25-мс таймером — кто раньше увидит окно планирования, тот и ставит.
const BLINK_EDGE = 0.4;      // интервал между фронтами, с
const BLINK_AHEAD = 0.3;     // за сколько планируем фронт, с
const BLINK_SKIP_LATE = 0.15; // фронт старше этого — молча пропускаем, не догоняем
let blinkPhaseT0 = 0;   // wall-время сброса фазы (performance.now()/1000)
let blinkSchedIdx = -1; // индекс последнего запланированного фронта
let blinkLastT = 0;     // прошлый blinkT: по откату назад ловим сброс фазы
let blinkWasActive = false;

function tickBlinkSounds() {
  if (typeof blinkerLeft === 'undefined' || typeof blinkerRight === 'undefined') return;
  if (typeof blinkOn === 'undefined') return;
  const active = !!(blinkerLeft || blinkerRight);
  const pNow = performance.now() / 1000;
  const bt = (typeof blinkT === 'number' && isFinite(blinkT)) ? blinkT : 0;
  if (!active) {
    // всё выключили — сброс, следующий вкл начнёт сетку заново.
    // Контекст тут не трогаем: иначе он создавался бы на старте, до жеста.
    blinkSchedIdx = -1;
    blinkWasActive = false;
    blinkLastT = bt;
    return;
  }
  let ctx;
  try { ctx = ensureAudioContext(); } catch (e) { return; }
  if (!ctx || ctx.state !== 'running') return;
  if (!blinkWasActive || bt < blinkLastT - 1e-4) {
    // включение или сброс фазы (рычаг/фронт записи ставит blinkT=0) —
    // привязываем сетку к текущему моменту
    blinkPhaseT0 = pNow - bt;
    blinkSchedIdx = -1;
    // свежий фронт ON в точке сброса: лампа уже горит — щёлкаем сразу,
    // иначе включение останется без щелчка до первого OFF
    if (bt < BLINK_EDGE) {
      playBlinkClick(true, null);
      blinkSchedIdx = 0;
    }
  }
  blinkWasActive = true;
  blinkLastT = bt;
  // первый фронт строго после текущей фазы
  const phase = pNow - blinkPhaseT0;
  const idx = Math.floor(phase / BLINK_EDGE + 1e-6) + 1;
  if (idx <= blinkSchedIdx) return; // уже запланирован
  const edgeIn = (blinkPhaseT0 + idx * BLINK_EDGE) - pNow;
  if (edgeIn > BLINK_AHEAD) return; // рано, подойдём ближе следующим тиком
  if (edgeIn < -BLINK_SKIP_LATE) { blinkSchedIdx = idx; return; } // проспали — пропускаем
  playBlinkClick(idx % 2 === 0, ctx.currentTime + Math.max(0, edgeIn));
  blinkSchedIdx = idx;
}

// Запуск тика звуков в основном рендер-лупе (index.html вызывает tickBlinkSounds).
// Свой частый таймер — чтобы планирование не зависело от темпа кадров.
window.tickBlinkSounds = tickBlinkSounds;
setInterval(tickBlinkSounds, 25);

// Громкость мастер (0..1)
let masterVolume = 1;
window.setMasterVolume = (v) => {
  masterVolume = Math.max(0, Math.min(1, v));
  try { if (soundBus) soundBus.gain.value = masterVolume; } catch (e) {}
};
window.getMasterVolume = () => masterVolume;

// ── Кнопка звука под спидометром ─────────────────────────────────────────
let soundsMuted = false;
try { soundsMuted = localStorage.getItem('avtodrom2_muted') === '1'; } catch (e) {}
function applyMutedUi() {
  const btn = document.getElementById('muteBtn');
  if (!btn) return;
  btn.classList.toggle('muted', soundsMuted);
  btn.setAttribute('aria-pressed', soundsMuted ? 'true' : 'false');
  const label = soundsMuted ? 'Включить звук' : 'Выключить звук';
  btn.setAttribute('aria-label', label);
  btn.title = label;
}
function setSoundsMuted(v) {
  soundsMuted = !!v;
  try { localStorage.setItem('avtodrom2_muted', soundsMuted ? '1' : '0'); } catch (e) {}
  window.setMasterVolume(soundsMuted ? 0 : 1);
  applyMutedUi();
}
window.setSoundsMuted = setSoundsMuted;
window.isSoundsMuted = () => soundsMuted;
(function initMuteButton() {
  const btn = document.getElementById('muteBtn');
  if (!btn) return;
  // Начальное состояние: применяем сохранённое, не создавая AudioContext.
  window.setMasterVolume(soundsMuted ? 0 : 1);
  applyMutedUi();
  btn.addEventListener('click', () => setSoundsMuted(!soundsMuted));
})();

// Мягкий звук касания конуса: короткий глухой удар пластика + тихий
// негромкий бип-предупреждение (не резкая «пищалка» и не сигнал авто).
function createConeHitBuffer(ctx) {
  const sampleRate = ctx.sampleRate;
  const duration = 0.16;
  const samples = Math.floor(sampleRate * duration);
  const buffer = ctx.createBuffer(1, samples, sampleRate);
  const data = buffer.getChannelData(0);

  for (let i = 0; i < samples; i++) {
    const t = i / sampleRate;
    // Глухой удар конуса: низкие быстро затухающие гармоники
    const knock = Math.sin(2 * Math.PI * 150 * t) * Math.exp(-t * 38) * 0.5
                + Math.sin(2 * Math.PI * 310 * t) * Math.exp(-t * 55) * 0.22;
    // Мягкий короткий бип без квадратной волны
    const beepFreq = 620 * Math.exp(-t * 4) + 500;
    const beep = Math.sin(2 * Math.PI * beepFreq * t) * Math.exp(-t * 28) * 0.3;
    data[i] = (knock + beep) * 0.65;
  }
  return buffer;
}

function playConeHit() {
  const ctx = ensureAudioContext();
  if (!ctx) return;
  if (!soundBuffers.has('coneHit')) {
    soundBuffers.set('coneHit', createConeHitBuffer(ctx));
  }
  const buffer = soundBuffers.get('coneHit');
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const gain = ctx.createGain();
  gain.gain.value = 0.7; // умеренно, не резко
  source.connect(gain).connect(soundOut(ctx));
  source.start();
}

window.playConeHit = playConeHit;

// ── Звук двигателя ────────────────────────────────────────────────────────
// Процедурный, без внешних файлов: низкий гул на холостых + рост тона и
// громкости при нажатии на газ. Уровень идёт через общую шину masterVolume.
let engineSoundNode = null;
function initEngineSound(ctx) {
  if (engineSoundNode && engineSoundNode.ctx === ctx) return engineSoundNode;
  try {
    const out = ctx.createGain();
    out.gain.value = 0;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    filter.Q.value = 0.7;
    const mk = (type, gain) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = 42;
      const g = ctx.createGain();
      g.gain.value = gain;
      o.connect(g).connect(filter);
      o.start();
      return o;
    };
    const oscA = mk('sawtooth', 0.34);       // основной тон
    const oscB = mk('triangle', 0.26);       // октавный призвук
    const oscC = mk('sine', 0.42);           // низкий «кузовной» гул
    filter.connect(out).connect(soundOut(ctx));
    engineSoundNode = { ctx, out, filter, oscA, oscB, oscC };
    return engineSoundNode;
  } catch (e) {
    engineSoundNode = null;
    return null;
  }
}
function tickEngineSound(dt) {
  let ctx;
  try { ctx = ensureAudioContext(); } catch (e) { return; }
  if (!ctx) return;
  if (!engineSoundNode || engineSoundNode.ctx !== ctx) {
    if (!initEngineSound(ctx)) return;
  }
  const now = ctx.currentTime;
  const isReady = (typeof ready !== 'undefined' && ready);
  const car = (typeof CAR !== 'undefined' && CAR) ? CAR : null;
  const v = car && isFinite(car.v) ? Math.abs(car.v) : 0;
  let throttle = 0;
  if (typeof touchThrottle === 'number' && Math.abs(touchThrottle) > 0.02) {
    throttle = Math.abs(touchThrottle);
  } else if (typeof keys !== 'undefined' && keys) {
    if (keys.KeyW) throttle = 1;
    else if (keys.KeyS && (!car || car.v <= 0.2)) throttle = 1;
  }
  const speedKmh = v * 3.6;
  // Тон растёт со скоростью: ~28 Гц холостые → ~31 Гц на 10 км/ч → ~34 Гц на 20 км/ч.
  // Газ на месте слегка повышает тон, но на 10 км/ч и выше не влияет.
  const targetFreq = 28 + 0.3 * speedKmh + 4 * throttle * (1 - Math.min(1, speedKmh / 10));
  const rev = Math.min(1, speedKmh / 20 + throttle * 0.25);
  const inCockpit = !!(car && car.mode === 1);
  // Громкость одинаковая на холостых и на 10 км/ч (в 1.5 раза громче
  // прежнего максимума); меняется только частота по газу/скорости.
  const baseGain = inCockpit ? 0.312 : 0.216;
  const targetGain = isReady ? baseGain : 0;
  try {
    engineSoundNode.oscA.frequency.setTargetAtTime(targetFreq, now, 0.08);
    engineSoundNode.oscB.frequency.setTargetAtTime(targetFreq * 2.01, now, 0.08);
    engineSoundNode.oscC.frequency.setTargetAtTime(targetFreq * 0.5, now, 0.08);
    // Срез фильтра пропорционален оборотам: на 20 км/ч (rev=1) ~315 Гц,
    // ниже — пропорционально меньше; небольшой пол сохраняет слышимость холостых.
    engineSoundNode.filter.frequency.setTargetAtTime(Math.max(70, 315 * rev), now, 0.10);
    engineSoundNode.out.gain.setTargetAtTime(targetGain, now, 0.12);
  } catch (e) {}
}
window.tickEngineSound = tickEngineSound;
