/* ============================================================
   ЗВУК: полностью процедурный Web Audio (двигатель, выхлоп,
   проскальзывание сцепления, хруст КПП, тормоза, визг шин, стартер).
   ============================================================ */

import { PHYS } from './carConfig.js';

export class EngineAudio {
  constructor() {
    this.audio = null;
    this.soundOn = false;
    this.muted = false;
  }

  _init() {
    if (this.audio) return this.audio;
    const AC = window.AudioContext || window.webkitAudioContext;
    const ctx = new AC();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18; comp.knee.value = 12; comp.ratio.value = 4;
    comp.attack.value = 0.004; comp.release.value = 0.2;
    const boost = ctx.createGain(); boost.gain.value = 2.2;
    comp.connect(boost); boost.connect(ctx.destination);
    const master = ctx.createGain(); master.gain.value = 0; master.connect(comp);
    const nb = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const nd = nb.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource(); noise.buffer = nb; noise.loop = true;

    const exhF = ctx.createBiquadFilter(); exhF.type = 'bandpass'; exhF.frequency.value = 500; exhF.Q.value = 0.6;
    const exhG = ctx.createGain(); exhG.gain.value = 0;
    noise.connect(exhF); exhF.connect(exhG); exhG.connect(master);

    const slipF = ctx.createBiquadFilter(); slipF.type = 'bandpass'; slipF.frequency.value = 1800; slipF.Q.value = 0.7;
    const slipG = ctx.createGain(); slipG.gain.value = 0;
    noise.connect(slipF); slipF.connect(slipG); slipG.connect(master);

    const grindF = ctx.createBiquadFilter(); grindF.type = 'bandpass'; grindF.frequency.value = 2000; grindF.Q.value = 1.1;
    const grindRattle = ctx.createGain(); grindRattle.gain.value = 0.6;
    const grindLevel = ctx.createGain(); grindLevel.gain.value = 0;
    const grindLFO = ctx.createOscillator(); grindLFO.type = 'square'; grindLFO.frequency.value = 50;
    const grindLFOG = ctx.createGain(); grindLFOG.gain.value = 0.45;
    grindLFO.connect(grindLFOG); grindLFOG.connect(grindRattle.gain);
    noise.connect(grindF); grindF.connect(grindRattle); grindRattle.connect(grindLevel); grindLevel.connect(master);
    grindLFO.start();

    const brkF = ctx.createBiquadFilter(); brkF.type = 'bandpass'; brkF.frequency.value = 2400; brkF.Q.value = 7;
    const brkG = ctx.createGain(); brkG.gain.value = 0;
    const brkLFO = ctx.createOscillator(); brkLFO.type = 'sine'; brkLFO.frequency.value = 6.5;
    const brkLFOG = ctx.createGain(); brkLFOG.gain.value = 220;
    brkLFO.connect(brkLFOG); brkLFOG.connect(brkF.frequency);
    noise.connect(brkF); brkF.connect(brkG); brkG.connect(master);
    brkLFO.start();

    /* визг шин при пробуксовке: три резонансные полосы шума + LFO */
    const burnFund = ctx.createBiquadFilter(); burnFund.type = 'bandpass'; burnFund.frequency.value = 1100; burnFund.Q.value = 2.4;
    const burnFundG = ctx.createGain(); burnFundG.gain.value = 0.55;
    const burnF = ctx.createBiquadFilter(); burnF.type = 'bandpass'; burnF.frequency.value = 2400; burnF.Q.value = 3.0;
    const burnHi = ctx.createBiquadFilter(); burnHi.type = 'bandpass'; burnHi.frequency.value = 3600; burnHi.Q.value = 9;
    const burnHG = ctx.createGain(); burnHG.gain.value = 1.1;
    const burnG = ctx.createGain(); burnG.gain.value = 0;
    const burnLFO = ctx.createOscillator(); burnLFO.type = 'sine'; burnLFO.frequency.value = 13;
    const burnLFOG = ctx.createGain(); burnLFOG.gain.value = 900;
    burnLFO.connect(burnLFOG); burnLFOG.connect(burnF.frequency);
    noise.connect(burnFund); burnFund.connect(burnFundG); burnFundG.connect(burnG);
    noise.connect(burnF); burnF.connect(burnG);
    noise.connect(burnHi); burnHi.connect(burnHG); burnHG.connect(burnG);
    burnG.connect(master);
    burnLFO.start();
    noise.start();

    const engF = ctx.createBiquadFilter(); engF.type = 'lowpass'; engF.Q.value = 0.7; engF.frequency.value = 1400;
    const engPeak = ctx.createBiquadFilter(); engPeak.type = 'peaking'; engPeak.frequency.value = 450; engPeak.Q.value = 0.9; engPeak.gain.value = 12;
    const engG = ctx.createGain(); engG.gain.value = 0;
    engF.connect(engPeak); engPeak.connect(engG); engG.connect(master);
    const o1 = ctx.createOscillator(); o1.type = 'sawtooth';
    const o2 = ctx.createOscillator(); o2.type = 'sawtooth'; o2.detune.value = 5;
    const o3 = ctx.createOscillator(); o3.type = 'square';
    const o4 = ctx.createOscillator(); o4.type = 'sawtooth';
    const o5 = ctx.createOscillator(); o5.type = 'square';
    const g2 = ctx.createGain(); g2.gain.value = 0.7;
    const g3 = ctx.createGain(); g3.gain.value = 0.35;
    const g4 = ctx.createGain(); g4.gain.value = 0.4;
    const g5 = ctx.createGain(); g5.gain.value = 0.22;
    o1.connect(engF); o2.connect(g2); g2.connect(engF); o3.connect(g3); g3.connect(engF);
    o4.connect(g4); g4.connect(engF); o5.connect(g5); g5.connect(engF);
    o1.start(); o2.start(); o3.start(); o4.start(); o5.start();

    this.audio = {
      ctx, master, comp, o1, o2, o3, o4, o5, engF, engG,
      exhF, exhG, slipG, grindLevel, brkF, brkG, burnG, noiseBuf: nb,
    };
    this.starterStopFn = null;
    return this.audio;
  }

  /** Запуск звука по нажатию СТАРТ (разблокирует AudioContext). */
  start() {
    this._init();
    if (this.audio.ctx.state === 'suspended') this.audio.ctx.resume();
    this.soundOn = true;
    const gain = this.muted ? 0 : 1.0;
    this.audio.master.gain.setTargetAtTime(gain, this.audio.ctx.currentTime, 0.05);
  }

  /** Принудительное включение/выключение звука (кнопка динамика). */
  setEnabled(on) {
    this.muted = !on;
    if (!this.audio) {
      if (!on) return;
      this.start();
      return;
    }
    if (on) {
      if (this.audio.ctx.state === 'suspended') this.audio.ctx.resume();
      this.soundOn = true;
    }
    this.audio.master.gain.setTargetAtTime(on ? 1.0 : 0, this.audio.ctx.currentTime, 0.05);
  }

  isEnabled() { return !this.muted; }

  update(rpmNorm, f, sparkLevel, clash, brakeLevel, burnLevel) {
    if (!this.audio || !this.soundOn) return;
    const a = this.audio;
    burnLevel = burnLevel || 0;
    const t = a.ctx.currentTime, k = 0.08;
    const act = f > 0.8 ? 1 : 0;
    /* на время пробуксовки слегка глушим двигатель, чтобы визг шин был слышен */
    const duck = 1 - 0.65 * Math.min(1, burnLevel);
    a.o1.frequency.setTargetAtTime(f, t, k);
    a.o2.frequency.setTargetAtTime(f * 2, t, k);
    a.o3.frequency.setTargetAtTime(f * 3, t, k);
    a.o4.frequency.setTargetAtTime(f * 6, t, k);
    a.o5.frequency.setTargetAtTime(f * 10, t, k);
    a.engF.frequency.setTargetAtTime(900 + f * 12, t, k);
    a.engG.gain.setTargetAtTime((0.9 + 1.4 * rpmNorm) * 0.35 * act * duck, t, k);
    a.exhF.frequency.setTargetAtTime(400 + f * 8, t, k);
    a.exhG.gain.setTargetAtTime((0.5 + 0.9 * rpmNorm) * 0.35 * act * duck, t, k);
    a.slipG.gain.setTargetAtTime(sparkLevel * 2.2, t, 0.05);
    a.grindLevel.gain.setTargetAtTime(clash * 1.0, t, 0.03);
    a.brkF.frequency.setTargetAtTime(1900 + brakeLevel * 2200, t, 0.10);
    a.brkG.gain.setTargetAtTime(brakeLevel * 1.15, t, 0.06);
    if (a.burnG) a.burnG.gain.setTargetAtTime(burnLevel * 2.6, t, 0.03);
  }

  /** Звук стартера; возвращает функцию досрочной остановки. */
  playStarter(dur) {
    this._init();
    dur = dur || PHYS.START_DUR;
    const a = this.audio;
    if (a.ctx.state === 'suspended') a.ctx.resume();
    const ctx = a.ctx, t0 = ctx.currentTime + 0.02;
    /* Шина идёт через master, а не компрессор напрямую — иначе кнопка
       «без звука» не глушила бы стартер. */
    const bus = ctx.createGain(); bus.gain.value = 0; bus.connect(a.master);
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(26, t0); o.frequency.linearRampToValueAtTime(54, t0 + dur);
    const og = ctx.createGain(); og.gain.value = 0.4; o.connect(og); og.connect(bus);
    const o2 = ctx.createOscillator(); o2.type = 'square'; o2.frequency.setValueAtTime(13, t0);
    o2.frequency.linearRampToValueAtTime(27, t0 + dur);
    const og2 = ctx.createGain(); og2.gain.value = 0.2; o2.connect(og2); og2.connect(bus);
    const n = ctx.createBufferSource(); n.buffer = a.noiseBuf; n.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 240; bp.Q.value = 3;
    const ng = ctx.createGain(); ng.gain.value = 0.75;
    const lfo = ctx.createOscillator(); lfo.type = 'square'; lfo.frequency.value = 19;
    const lfoG = ctx.createGain(); lfoG.gain.value = 0.6;
    lfo.connect(lfoG); lfoG.connect(ng.gain);
    n.connect(bp); bp.connect(ng); ng.connect(bus);
    bus.gain.setValueAtTime(0, t0);
    bus.gain.linearRampToValueAtTime(1.1, t0 + 0.05);
    bus.gain.setValueAtTime(1.1, t0 + dur - 0.12);
    bus.gain.linearRampToValueAtTime(0, t0 + dur);
    o.start(t0); o.stop(t0 + dur + 0.05);
    o2.start(t0); o2.stop(t0 + dur + 0.05);
    n.start(t0); n.stop(t0 + dur + 0.05);
    lfo.start(t0); lfo.stop(t0 + dur + 0.05);
    let stopped = false;
    const stop = () => {
      if (stopped) return; stopped = true;
      const tc = ctx.currentTime, end = tc + 0.1;
      bus.gain.cancelScheduledValues(tc);
      bus.gain.setValueAtTime(bus.gain.value, tc);
      bus.gain.linearRampToValueAtTime(0, tc + 0.06);
      try { o.stop(end); o2.stop(end); n.stop(end); lfo.stop(end); } catch (e) {}
    };
    this.starterStopFn = stop;
    return stop;
  }

  stopStarter() {
    if (this.starterStopFn) { this.starterStopFn(); this.starterStopFn = null; }
  }
}
