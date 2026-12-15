/* ============================================================
   3D-СЦЕНА: асфальт, двигатель, сцепление, КПП, кулиса, педали,
   колёса, искры, дым, 3D-таблички и вся по-кадровая анимация.
   Чистый Three.js без DOM-интерфейса (кроме canvas-текстур).
   ============================================================ */

import * as THREE from 'three';
import { PHYS } from './carConfig.js';
import { enginePowerPS } from './transmission.js';

/* ---------- АСФАЛЬТ (прокручивается при движении) ---------- */
function makeAsphalt(scene) {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#3a3e44'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 9000; i++) {
    const v = Math.random();
    g.fillStyle = v < .55
      ? 'rgba(255,255,255,' + (0.035 + Math.random() * 0.05).toFixed(3) + ')'
      : 'rgba(0,0,0,' + (0.05 + Math.random() * 0.09).toFixed(3) + ')';
    g.fillRect(Math.random() * 256, Math.random() * 256, 1, 1 + Math.random() * 3);
  }
  for (let i = 0; i < 60; i++) {
    g.fillStyle = 'rgba(0,0,0,' + (0.05 + Math.random() * 0.08).toFixed(3) + ')';
    g.beginPath();
    g.arc(Math.random() * 256, Math.random() * 256, 3 + Math.random() * 28, 0, 7);
    g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2.88, 12);
  const mat = new THREE.MeshStandardMaterial({ map: tex, color: 0xffffff, roughness: .96, metalness: 0 });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(24, 100), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(-1.49, -3.835, 0);
  mesh.userData.noFit = true;
  scene.add(mesh);

  const lc = document.createElement('canvas'); lc.width = 16; lc.height = 256;
  const lg = lc.getContext('2d');
  lg.clearRect(0, 0, 16, 256);
  lg.fillStyle = '#f2f4f5';
  lg.fillRect(0, 0, 16, 78);
  const ltex = new THREE.CanvasTexture(lc);
  ltex.wrapS = ltex.wrapT = THREE.RepeatWrapping;
  ltex.repeat.set(1, 7.81);
  const lmat = new THREE.MeshStandardMaterial({ map: ltex, color: 0xffffff, roughness: .95, metalness: 0, transparent: true });
  const line = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 100), lmat);
  line.rotation.x = -Math.PI / 2;
  line.position.set(-1.49, -3.831, 0);
  line.userData.noFit = true;
  scene.add(line);
  return { mesh, tex, mat, line, lineTex: ltex };
}

function combustionTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const k = c.getContext('2d');
  const g = k.createRadialGradient(32, 32, 2, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,240,1)');
  g.addColorStop(0.22, 'rgba(255,230,140,0.98)');
  g.addColorStop(0.45, 'rgba(255,150,30,0.75)');
  g.addColorStop(1, 'rgba(190,40,0,0)');
  k.fillStyle = g; k.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

function sparkTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 48;
  const k = c.getContext('2d');
  const g = k.createRadialGradient(24, 24, 0, 24, 24, 24);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(.3, 'rgba(255,235,150,1)');
  g.addColorStop(.55, 'rgba(255,150,40,.7)');
  g.addColorStop(1, 'rgba(255,110,0,0)');
  k.fillStyle = g; k.fillRect(0, 0, 48, 48);
  return new THREE.CanvasTexture(c);
}

function glowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const k = c.getContext('2d');
  const g = k.createRadialGradient(128, 128, 8, 128, 128, 128);
  g.addColorStop(0.00, 'rgba(255,120,20,0)');
  g.addColorStop(0.30, 'rgba(255,90,10,0)');
  g.addColorStop(0.42, 'rgba(255,120,25,0.65)');
  g.addColorStop(0.55, 'rgba(255,215,120,1)');
  g.addColorStop(0.66, 'rgba(255,130,35,0.7)');
  g.addColorStop(0.80, 'rgba(210,45,0,0.3)');
  g.addColorStop(1.00, 'rgba(120,20,0,0)');
  k.fillStyle = g; k.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(c);
}

function tireSmokeTex() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const k = c.getContext('2d');
  const g = k.createRadialGradient(32, 32, 1, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.78)');
  g.addColorStop(0.7, 'rgba(230,230,235,0.36)');
  g.addColorStop(1, 'rgba(215,215,220,0)');
  k.fillStyle = g; k.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

function roundRectPath(k, x, y, w, h, r) {
  k.beginPath(); k.moveTo(x + r, y);
  k.lineTo(x + w - r, y); k.quadraticCurveTo(x + w, y, x + w, y + r);
  k.lineTo(x + w, y + h - r); k.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  k.lineTo(x + r, y + h); k.quadraticCurveTo(x, y + h, x, y + h - r);
  k.lineTo(x, y + r); k.quadraticCurveTo(x, y, x + r, y);
  k.closePath();
}

function makeTextLabel({ w, h, scaleX, scaleY, font, draw }) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const k = c.getContext('2d');
  const tex = new THREE.CanvasTexture(c); tex.minFilter = THREE.LinearFilter;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
  s.scale.set(scaleX, scaleY, 1); s.renderOrder = 10;
  let last = null;
  s.userData.draw = (val) => {
    const txt = String(val);
    if (txt === last) return;
    last = txt;
    k.clearRect(0, 0, w, h);
    draw(k, txt);
    tex.needsUpdate = true;
  };
  return s;
}

export function createWorld(scene) {
  const asphaltGround = makeAsphalt(scene);
  const WHEEL_R3D = 2.32;

  /* ===================== МАТЕРИАЛЫ ===================== */
  const M = {
    red: new THREE.MeshStandardMaterial({ color: 0xc0503c, metalness: .65, roughness: .35 }),
    steel: new THREE.MeshStandardMaterial({ color: 0xb9c4cf, metalness: .8, roughness: .3 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x3a434f, metalness: .6, roughness: .5 }),
    orange: new THREE.MeshStandardMaterial({ color: 0xd9822b, metalness: .5, roughness: .45, emissive: 0xff5500, emissiveIntensity: 0 }),
    blue: new THREE.MeshStandardMaterial({ color: 0x54a8dc, metalness: .7, roughness: .3 }),
    green: new THREE.MeshStandardMaterial({ color: 0x4fc98a, metalness: .6, roughness: .35 }),
    tire: new THREE.MeshStandardMaterial({ color: 0x17181c, metalness: .05, roughness: .95 }),
    tread: new THREE.MeshStandardMaterial({ color: 0x0a0b0d, metalness: .0, roughness: 1.0 }),
    alloy: new THREE.MeshStandardMaterial({ color: 0x93a7bc, metalness: .9, roughness: .22 }),
    brake: new THREE.MeshStandardMaterial({ color: 0x6a727c, metalness: .85, roughness: .4 }),
    brakeHot: new THREE.MeshStandardMaterial({ color: 0x6a727c, metalness: .85, roughness: .4, emissive: 0xff4a10, emissiveIntensity: 0 }),
    caliper: new THREE.MeshStandardMaterial({ color: 0xc0503c, metalness: .65, roughness: .35, emissive: 0xff2200, emissiveIntensity: 0 }),
    journal: new THREE.MeshStandardMaterial({ color: 0xd9dfe6, metalness: .95, roughness: .18 }),
    web: new THREE.MeshStandardMaterial({ color: 0x7d848d, metalness: .85, roughness: .42 }),
    iron: new THREE.MeshStandardMaterial({ color: 0x2e333a, metalness: .6, roughness: .5 }),
    cable: new THREE.MeshStandardMaterial({ color: 0x15171c, metalness: .7, roughness: .55 }),
    pedal: new THREE.MeshStandardMaterial({ color: 0xf2c14e, metalness: .4, roughness: .5 }),
  };
  const DISC_COLD = new THREE.Color(0x6a727c);
  const DISC_HOT = new THREE.Color(0xffd0a0);
  function glass() { return new THREE.MeshStandardMaterial({ color: 0x9fb4c8, metalness: .1, roughness: .05, transparent: true, opacity: .13, side: THREE.DoubleSide, depthWrite: false }); }
  function addHousing(mesh) { scene.add(mesh); return mesh; }
  function cylX(rt, rb, h, seg = 28) { const g = new THREE.CylinderGeometry(rt, rb, h, seg); g.rotateZ(Math.PI / 2); return g; }

  /* ===================== ДВИГАТЕЛЬ ===================== */
  const cylXs = [-3.2, -2.2], phases = [0, Math.PI];
  const CR = 0.42, RL = 1.05;
  addHousing(new THREE.Mesh(new THREE.BoxGeometry(2.1, 2.75, 2.0), glass())).position.set(-2.75, 0.625, 0);
  const head = new THREE.Mesh(new THREE.BoxGeometry(2.1, .25, 2.05), M.dark); head.position.set(-2.75, 2.145, 0); scene.add(head);
  cylXs.forEach(x => { const s = new THREE.Mesh(new THREE.CylinderGeometry(.47, .47, 1.6, 24, 1, true), glass()); s.position.set(x, 1.25, 0); scene.add(s); });
  const crank = new THREE.Group(); scene.add(crank);
  function makeWebGeo(thick) {
    const rW = 0.40, rC = 0.52, d2r = Math.PI / 180;
    const s = new THREE.Shape();
    s.absarc(0, 0, rC, 200 * d2r, 340 * d2r, false);
    s.lineTo(Math.cos(340 * d2r) * rW, Math.sin(340 * d2r) * rW);
    s.absarc(0, 0, rW, 340 * d2r, 560 * d2r, false);
    s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: true, bevelThickness: .012, bevelSize: .012, bevelSegments: 1, curveSegments: 24 });
    g.rotateY(Math.PI / 2); return g;
  }
  const webGeo = makeWebGeo(0.13);
  [[-3.675, 0.25], [-2.70, 0.30], [-1.60, 0.50]].forEach(([x, l]) => {
    const j = new THREE.Mesh(cylX(.17, .17, l, 20), M.journal); j.position.x = x; crank.add(j);
  });
  {
    const f = new THREE.Mesh(cylX(.42, .42, .20, 24), M.journal); f.position.x = -1.25; crank.add(f);
    for (let i = 0; i < 6; i++) {
      const a = i / 6 * Math.PI * 2;
      const b = new THREE.Mesh(cylX(.04, .04, .24, 8), M.dark); b.position.set(-1.24, Math.cos(a) * .30, Math.sin(a) * .30); crank.add(b);
    }
  }
  cylXs.forEach((x, i) => {
    const th = new THREE.Group(); th.position.x = x; th.rotation.x = phases[i]; crank.add(th);
    const w1 = new THREE.Mesh(webGeo, M.web); w1.position.x = -0.34; th.add(w1);
    const w2 = new THREE.Mesh(webGeo, M.web); w2.position.x = 0.23; th.add(w2);
    const b1 = new THREE.Mesh(cylX(.19, .19, .16, 16), M.web); b1.position.set(-0.285, CR, 0); th.add(b1);
    const b2 = new THREE.Mesh(cylX(.19, .19, .16, 16), M.web); b2.position.set(0.285, CR, 0); th.add(b2);
    const pin = new THREE.Mesh(cylX(.13, .13, .46, 16), M.journal); pin.position.set(0, CR, 0); th.add(pin);
  });
  const pistons = [], rods = [], bigEnds = [];
  cylXs.forEach(x => {
    const p = new THREE.Group(); scene.add(p);
    const body = new THREE.Mesh(new THREE.CylinderGeometry(.37, .37, .5, 24), M.steel); p.add(body);
    const pin = new THREE.Mesh(cylX(.06, .06, .5), M.dark); p.add(pin);
    pistons.push(p);
    const rod = new THREE.Mesh(new THREE.BoxGeometry(.11, RL, .17), M.steel); scene.add(rod); rods.push(rod);
    const be = new THREE.Mesh(cylX(.21, .21, .2), M.dark); scene.add(be); bigEnds.push(be);
  });
  const combTex = combustionTexture();
  const combs = [];
  cylXs.forEach(x => {
    const mat = new THREE.SpriteMaterial({ map: combTex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
    const s = new THREE.Sprite(mat); s.position.set(x, 1.8, 0); s.scale.set(.3, .3, 1); scene.add(s);
    const L = new THREE.PointLight(0xffa030, 0, 2.0); L.position.set(x, 1.8, 0); scene.add(L);
    combs.push({ s, L, mat });
  });

  /* ===================== СЦЕПЛЕНИЕ ===================== */
  {
    const g = new THREE.CylinderGeometry(1.45, 1.45, 1.4, 32, 1, true); g.rotateZ(Math.PI / 2);
    const bell = new THREE.Mesh(g, glass()); bell.position.set(-0.7, 0, 0); addHousing(bell);
  }
  const flywheel = new THREE.Group(); flywheel.position.x = -1.15; scene.add(flywheel);
  flywheel.add(new THREE.Mesh(cylX(1.25, 1.25, .22, 40), M.red));
  {
    const n = 40, tg2 = new THREE.BoxGeometry(.18, .07, .16);
    for (let i = 0; i < n; i++) {
      const a = i / n * Math.PI * 2, t = new THREE.Mesh(tg2, M.dark);
      t.position.set(0, Math.cos(a) * 1.285, Math.sin(a) * 1.285); t.rotation.x = a; flywheel.add(t);
    }
  }
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * Math.PI * 2, b = new THREE.Mesh(cylX(.06, .06, .1), M.steel);
    b.position.set(-0.16, Math.cos(a) * .95, Math.sin(a) * .95); b.visible = false; flywheel.add(b);
  }
  const clutchDisc = new THREE.Group(); scene.add(clutchDisc);
  clutchDisc.add(new THREE.Mesh(cylX(1.12, 1.12, .08, 36), M.orange));
  {
    const mk = new THREE.BoxGeometry(.05, .02, .1);
    for (let i = 0; i < 36; i++) {
      const a = i / 36 * Math.PI * 2;
      const m = new THREE.Mesh(mk, M.dark); m.position.set(0, Math.cos(a) * 1.125, Math.sin(a) * 1.125); m.rotation.x = a; clutchDisc.add(m);
    }
  }
  const chub = new THREE.Mesh(cylX(.3, .3, .24), M.dark); chub.position.x = .12; clutchDisc.add(chub);
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * Math.PI * 2, s = new THREE.Mesh(new THREE.BoxGeometry(.05, .16, .22), M.steel);
    s.position.set(.025, Math.cos(a) * .62, Math.sin(a) * .62); s.rotation.x = a; clutchDisc.add(s);
  }
  const inputShaft = new THREE.Mesh(cylX(.11, .11, 1.26), M.blue); inputShaft.position.set(-0.18, 0, 0); scene.add(inputShaft);
  const forkPivot = new THREE.Vector3(-0.30, 1.20, 0);
  const pivotPin = new THREE.Mesh(new THREE.CylinderGeometry(.06, .06, .4, 16), M.steel); pivotPin.geometry.rotateX(Math.PI / 2);
  pivotPin.position.copy(forkPivot); scene.add(pivotPin);
  const forkG = new THREE.Group(); forkG.position.copy(forkPivot); scene.add(forkG);
  const fbar = new THREE.Mesh(new THREE.BoxGeometry(.1, 1.18, .14), M.dark);
  fbar.position.set(-0.265, -0.5, 0); fbar.rotation.z = 2.654; forkG.add(fbar);
  const fpad = new THREE.Mesh(new THREE.BoxGeometry(.08, .3, .5), M.dark); fpad.position.set(-0.53, -1.0, 0); forkG.add(fpad);

  /* ===================== ИСКРЫ ===================== */
  const SPARK_N = 520;
  const sparkPos = new Float32Array(SPARK_N * 3), sparkCol = new Float32Array(SPARK_N * 3);
  const sparkVel = new Float32Array(SPARK_N * 3), sparkLife = new Float32Array(SPARK_N), sparkMax = new Float32Array(SPARK_N);
  for (let i = 0; i < SPARK_N; i++) { sparkPos[i * 3 + 1] = -999; }
  const sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
  sparkGeo.setAttribute('color', new THREE.BufferAttribute(sparkCol, 3));
  const sparkMat = new THREE.PointsMaterial({
    size: .18, map: sparkTexture(), vertexColors: true, transparent: true,
    blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const sparks = new THREE.Points(sparkGeo, sparkMat); sparks.frustumCulled = false; scene.add(sparks);
  const sparkLight = new THREE.PointLight(0xff7722, 0, 4.5); scene.add(sparkLight);
  let sparkHead = 0, emitAcc = 0, grindAcc = 0, brakeEmitAcc = 0;
  function spawnSpark(gx) {
    const i = sparkHead; sparkHead = (sparkHead + 1) % SPARK_N;
    const a = Math.random() * Math.PI * 2, r = 0.60 + Math.random() * 0.42;
    sparkPos[i * 3] = gx + (Math.random() - 0.5) * 0.03;
    sparkPos[i * 3 + 1] = Math.cos(a) * r;
    sparkPos[i * 3 + 2] = Math.sin(a) * r;
    const tv = 1.4 + Math.random() * 2.6;
    sparkVel[i * 3] = (Math.random() - 0.5) * 0.9;
    sparkVel[i * 3 + 1] = -Math.sin(a) * tv + Math.cos(a) * Math.random() * 1.2;
    sparkVel[i * 3 + 2] = Math.cos(a) * tv + Math.sin(a) * Math.random() * 1.2;
    sparkMax[i] = sparkLife[i] = 0.24 + Math.random() * 0.42;
  }
  const MESH = { x: 0.30, y: -0.75, z: 0 };
  function spawnGearSpark() {
    const i = sparkHead; sparkHead = (sparkHead + 1) % SPARK_N;
    sparkPos[i * 3] = MESH.x + (Math.random() - 0.5) * 0.30;
    sparkPos[i * 3 + 1] = MESH.y + (Math.random() - 0.5) * 0.30;
    sparkPos[i * 3 + 2] = MESH.z + (Math.random() - 0.5) * 0.30;
    const sp = 1.8 + Math.random() * 3.2, a = Math.random() * Math.PI * 2;
    sparkVel[i * 3] = Math.cos(a) * sp * 0.7;
    sparkVel[i * 3 + 1] = -Math.random() * sp - 0.5;
    sparkVel[i * 3 + 2] = Math.sin(a) * sp * 0.7;
    sparkMax[i] = sparkLife[i] = 0.18 + Math.random() * 0.32;
  }
  const grindLight = new THREE.PointLight(0xffcc66, 0, 2.6); grindLight.position.set(MESH.x, MESH.y, MESH.z); scene.add(grindLight);
  function spawnBrakeSpark(b) {
    const i = sparkHead; sparkHead = (sparkHead + 1) % SPARK_N;
    const a = Math.random() * Math.PI * 2;
    sparkPos[i * 3] = b.x + (Math.random() - 0.5) * 0.12;
    sparkPos[i * 3 + 1] = b.y + (Math.random() - 0.5) * 0.12;
    sparkPos[i * 3 + 2] = b.z + (Math.random() - 0.5) * 0.26;
    const sp = 1.6 + Math.random() * 3.6;
    sparkVel[i * 3] = Math.cos(a) * sp * 0.30;
    sparkVel[i * 3 + 1] = -0.7 - Math.random() * sp * 0.45;
    sparkVel[i * 3 + 2] = Math.sin(a) * sp * 0.85;
    sparkMax[i] = sparkLife[i] = 0.16 + Math.random() * 0.34;
  }
  const glowMat = new THREE.MeshBasicMaterial({
    map: glowTexture(), transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  });
  const glowRing = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.6), glowMat);
  glowRing.geometry.rotateY(Math.PI / 2); scene.add(glowRing);

  /* ===================== КПП ===================== */
  addHousing(new THREE.Mesh(new THREE.BoxGeometry(0.82, 3.1, 1.7), glass())).position.set(0.41, -0.75, 0);
  const OUT_Y = -1.50;
  const outShaft = new THREE.Mesh(cylX(.12, .12, 8.2, 24), M.blue); outShaft.position.set(-1.49, OUT_Y, 0); scene.add(outShaft);
  const GA_X = 0.30;
  function makeGear(teeth, r, thick, mat) {
    const g = new THREE.Group();
    g.add(new THREE.Mesh(cylX(r, r, thick, 30), mat));
    g.add(new THREE.Mesh(cylX(r * .3, r * .3, thick * 1.25, 14), mat));
    const tg2 = new THREE.BoxGeometry(thick * .8, .04, 2 * Math.PI * r / teeth * .55);
    for (let i = 0; i < teeth; i++) {
      const a = i / teeth * Math.PI * 2, t = new THREE.Mesh(tg2, mat);
      t.position.set(0, Math.cos(a) * (r + .02), Math.sin(a) * (r + .02)); t.rotation.x = a; g.add(t);
    }
    return g;
  }
  const gA = makeGear(16, .75, .2, M.blue); gA.position.set(GA_X, 0, 0); scene.add(gA);
  const shifter = new THREE.Group(); scene.add(shifter);
  const gD = makeGear(16, .75, .2, M.blue); gD.position.y = OUT_Y; shifter.add(gD);
  const prongGeo = new THREE.BoxGeometry(.06, .5, .12);
  const pr1 = new THREE.Mesh(prongGeo, M.dark); pr1.position.set(-.16, OUT_Y, .18); shifter.add(pr1);
  const pr2 = new THREE.Mesh(prongGeo, M.dark); pr2.position.set(-.16, OUT_Y, -.18); shifter.add(pr2);
  const cross = new THREE.Mesh(new THREE.BoxGeometry(.1, .1, .5), M.dark); cross.position.set(-.16, OUT_Y + .25, 0); shifter.add(cross);

  /* ===================== РЫЧАГ КПП + КУЛИСА + ТРОС ===================== */
  const SHIFTER_POS = new THREE.Vector3(-1.5, -0.40, 3.15);
  const gearConsole = new THREE.Group();
  gearConsole.position.copy(SHIFTER_POS); scene.add(gearConsole);
  const consoleBase = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.32, 0.26, 20), M.dark);
  gearConsole.add(consoleBase);
  const gearLever3D = new THREE.Group();
  gearLever3D.position.set(0, 0.12, 0); gearConsole.add(gearLever3D);
  const leverStick = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, 1.0, 12), M.steel);
  leverStick.position.y = 0.5; gearLever3D.add(leverStick);
  const leverKnob = new THREE.Mesh(new THREE.SphereGeometry(0.15, 20, 14), M.dark);
  leverKnob.position.y = 1.0; gearLever3D.add(leverKnob);
  const CABLE_SEGS = 10;
  const cableSegs = [];
  for (let i = 0; i < CABLE_SEGS; i++) {
    const seg = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 1, 6), M.cable);
    scene.add(seg); cableSegs.push(seg);
  }
  const _pA = new THREE.Vector3(), _pB = new THREE.Vector3();
  const _cFrom = new THREE.Vector3(), _cTo = new THREE.Vector3(), _cMid = new THREE.Vector3();
  const _cDir = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
  function bezierPoint(p0, p1, p2, t, out) {
    const it = 1 - t;
    out.set(it * it * p0.x + 2 * it * t * p1.x + t * t * p2.x, it * it * p0.y + 2 * it * t * p1.y + t * t * p2.y, it * it * p0.z + 2 * it * t * p1.z + t * t * p2.z);
  }
  function updateShiftCable(from, mid, to) {
    for (let i = 0; i < CABLE_SEGS; i++) {
      bezierPoint(from, mid, to, i / CABLE_SEGS, _pA);
      bezierPoint(from, mid, to, (i + 1) / CABLE_SEGS, _pB);
      const seg = cableSegs[i];
      seg.position.copy(_pA).lerp(_pB, 0.5);
      _cDir.subVectors(_pB, _pA);
      const len = _cDir.length();
      seg.scale.set(1, len, 1);
      if (len > 0.0001) seg.quaternion.setFromUnitVectors(_up, _cDir.normalize());
    }
  }

  /* ===================== 3D ПЕДАЛИ ===================== */
  const PEDALS_POS = new THREE.Vector3(-3.0, -2.15, 2.6);
  const PEDALS_TILT = -Math.PI / 4;
  const pedals3D = new THREE.Group();
  pedals3D.position.copy(PEDALS_POS);
  pedals3D.rotation.x = PEDALS_TILT;
  scene.add(pedals3D);
  const pedalsBracket = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.18, 1.0), glass());
  pedalsBracket.position.set(0, 0.55, 0);
  pedals3D.add(pedalsBracket);
  const padClutchMat = new THREE.MeshStandardMaterial({ color: 0xd9822b, metalness: .4, roughness: .5 });
  const padBrakeMat = new THREE.MeshStandardMaterial({ color: 0xd0402e, metalness: .4, roughness: .5 });
  const padGasMat = new THREE.MeshStandardMaterial({ color: 0x9fb4c8, metalness: .4, roughness: .5 });
  function makeRoundedSquareGeo(size, radius, depth) {
    const s = new THREE.Shape();
    const h = size / 2, r = Math.min(radius, h);
    s.moveTo(-h + r, -h); s.lineTo(h - r, -h);
    s.absarc(h - r, -h + r, r, -Math.PI / 2, 0, false);
    s.lineTo(h, h - r);
    s.absarc(h - r, h - r, r, 0, Math.PI / 2, false);
    s.lineTo(-h + r, h);
    s.absarc(-h + r, h - r, r, Math.PI / 2, Math.PI, false);
    s.lineTo(-h, -h + r);
    s.absarc(-h + r, -h + r, r, Math.PI, Math.PI * 1.5, false);
    const g = new THREE.ExtrudeGeometry(s, {
      depth, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.015, bevelSegments: 2,
    });
    g.translate(0, 0, -depth / 2);
    return g;
  }
  const padGeo = makeRoundedSquareGeo(0.40, 0.06, 0.10);
  function makePedal3D(padMat, xOff) {
    const holder = new THREE.Group();
    holder.position.set(xOff, 0.45, 0.15);
    pedals3D.add(holder);
    const pivot = new THREE.Group();
    holder.add(pivot);
    const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.55, 12), M.dark);
    axle.rotation.z = Math.PI / 2;
    pivot.add(axle);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.93, 0.09), M.steel);
    arm.position.set(0, -0.465, 0);
    pivot.add(arm);
    const pad = new THREE.Mesh(padGeo, padMat);
    pad.position.set(0, -0.99, 0);
    pivot.add(pad);
    return pivot;
  }
  const pedal3D_clutch = makePedal3D(padClutchMat, -0.85);
  const pedal3D_brake = makePedal3D(padBrakeMat, 0.00);
  const pedal3D_gas = makePedal3D(padGasMat, 0.85);

  /* ===================== КОЛЕСО ===================== */
  const WX = 2.6, LWX = -5.58;
  const WSCALE = 1.5;
  function makeWheel(flip) {
    const f = flip < 0 ? -1 : 1;
    const assembly = new THREE.Group();
    const g = new THREE.Group();
    assembly.add(g); assembly.userData.rotor = g;
    const discX = -0.25 * f, faceX = 0.25 * f, hubX = 0.30 * f;
    const wheelGlass = new THREE.MeshStandardMaterial({ color: 0x88aacc, metalness: .2, roughness: .1, transparent: true, opacity: .18, side: THREE.DoubleSide, depthWrite: false });
    const tireGlass = new THREE.MeshStandardMaterial({ color: 0x2c3947, metalness: .05, roughness: .45, transparent: true, opacity: .26, side: THREE.DoubleSide, depthWrite: false });
    const HW = 0.47;
    const prof = [
      new THREE.Vector2(0.950, -HW), new THREE.Vector2(1.220, -HW), new THREE.Vector2(1.400, -0.462),
      new THREE.Vector2(1.490, -0.420), new THREE.Vector2(1.535, -0.338), new THREE.Vector2(1.550, -0.300),
      new THREE.Vector2(1.550, 0.000), new THREE.Vector2(1.550, 0.300), new THREE.Vector2(1.535, 0.338),
      new THREE.Vector2(1.490, 0.420), new THREE.Vector2(1.400, 0.462), new THREE.Vector2(1.220, HW),
      new THREE.Vector2(0.950, HW),
    ];
    const tg3 = new THREE.LatheGeometry(prof, 64); tg3.rotateZ(Math.PI / 2);
    g.add(new THREE.Mesh(tg3, tireGlass));
    const rimWidth = 0.80, halfW = rimWidth / 2;
    const lipGeo = new THREE.TorusGeometry(0.90, 0.045, 12, 48); lipGeo.rotateY(Math.PI / 2);
    const lipF = new THREE.Mesh(lipGeo, wheelGlass); lipF.position.x = halfW; g.add(lipF);
    const lipB = new THREE.Mesh(lipGeo.clone(), wheelGlass); lipB.position.x = -halfW; g.add(lipB);
    const barrelGeo = new THREE.CylinderGeometry(0.90, 0.90, rimWidth, 48, 1, true);
    barrelGeo.rotateZ(Math.PI / 2); g.add(new THREE.Mesh(barrelGeo, wheelGlass));
    const spokeGeo = new THREE.BoxGeometry(0.12, 0.70, 0.10);
    for (let i = 0; i < 5; i++) {
      const a = i / 5 * Math.PI * 2;
      const spoke = new THREE.Mesh(spokeGeo, wheelGlass);
      spoke.position.set(faceX, Math.cos(a) * 0.45, Math.sin(a) * 0.45);
      spoke.rotation.x = a; g.add(spoke);
    }
    const hubGeo = new THREE.CylinderGeometry(0.26, 0.26, 0.12, 24); hubGeo.rotateZ(Math.PI / 2);
    const hubMesh = new THREE.Mesh(hubGeo, wheelGlass); hubMesh.position.x = hubX; g.add(hubMesh);
    const discGeo = new THREE.CylinderGeometry(0.72, 0.72, 0.05, 48); discGeo.rotateZ(Math.PI / 2);
    const disc = new THREE.Mesh(discGeo, M.brakeHot); disc.position.x = discX; g.add(disc);
    const discHoleGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.06, 32, 1, true); discHoleGeo.rotateZ(Math.PI / 2);
    const discHole = new THREE.Mesh(discHoleGeo, M.dark); discHole.position.x = discX; g.add(discHole);
    const ventGeo = new THREE.CylinderGeometry(0.045, 0.045, 0.07, 10); ventGeo.rotateZ(Math.PI / 2);
    for (let i = 0; i < 10; i++) {
      const a = i / 10 * Math.PI * 2;
      const v = new THREE.Mesh(ventGeo, M.dark);
      v.position.set(discX, Math.cos(a) * 0.56, Math.sin(a) * 0.56); g.add(v);
    }
    const A0 = Math.PI * 0.36, A1 = Math.PI * 0.64, Ro = 0.80, Ri = 0.60;
    const caliperShape = new THREE.Shape();
    caliperShape.absarc(0, 0, Ro, A0, A1, false);
    caliperShape.lineTo(Math.cos(A1) * Ri, Math.sin(A1) * Ri);
    caliperShape.absarc(0, 0, Ri, A1, A0, true);
    caliperShape.closePath();
    const caliperGeo = new THREE.ExtrudeGeometry(caliperShape, {
      depth: 0.14, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.015, bevelSegments: 1,
    });
    caliperGeo.translate(0, 0, -0.07); caliperGeo.rotateY(Math.PI / 2); caliperGeo.translate(discX, 0, 0);
    assembly.add(new THREE.Mesh(caliperGeo, M.caliper));
    const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.55, 0.16), M.dark);
    bracket.position.set(discX, 0.42, 0); assembly.add(bracket);
    assembly.add(new THREE.Mesh(cylX(.29, .29, .96, 20), M.steel));
    assembly.add(new THREE.Mesh(cylX(.15, .15, 1.04, 14), M.dark));
    return assembly;
  }
  const wheel = makeWheel(); wheel.position.set(WX, OUT_Y, 0); wheel.scale.setScalar(WSCALE); scene.add(wheel);
  const wheelL = makeWheel(-1); wheelL.position.set(LWX, OUT_Y, 0); wheelL.scale.setScalar(WSCALE); scene.add(wheelL);

  /* ===================== ДЫМ ПРОБУКСОВКИ ===================== */
  const SMOKE_N = 380;
  const smokePos = new Float32Array(SMOKE_N * 3), smokeVel = new Float32Array(SMOKE_N * 3);
  const smokeLife = new Float32Array(SMOKE_N), smokeMax = new Float32Array(SMOKE_N);
  const smokeSize = new Float32Array(SMOKE_N), smokeA = new Float32Array(SMOKE_N);
  const smokeAttrS = new Float32Array(SMOKE_N), smokeAttrA = new Float32Array(SMOKE_N);
  for (let i = 0; i < SMOKE_N; i++) { smokePos[i * 3 + 1] = -999; }
  const smokeGeo = new THREE.BufferGeometry();
  smokeGeo.setAttribute('position', new THREE.BufferAttribute(smokePos, 3));
  smokeGeo.setAttribute('size', new THREE.BufferAttribute(smokeAttrS, 1));
  smokeGeo.setAttribute('alpha', new THREE.BufferAttribute(smokeAttrA, 1));
  const smokeMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { tex: { value: tireSmokeTex() } },
    vertexShader:
      'attribute float size;attribute float alpha;varying float vA;' +
      'void main(){vA=alpha;vec4 mv=modelViewMatrix*vec4(position,1.0);' +
      'gl_PointSize=max(0.01,size*(260.0/ -mv.z));gl_Position=projectionMatrix*mv;}',
    fragmentShader:
      'uniform sampler2D tex;varying float vA;' +
      'void main(){vec4 c=texture2D(tex,gl_PointCoord);' +
      'gl_FragColor=vec4(vec3(0.94,0.94,0.97),c.a*vA);}',
  });
  const smoke = new THREE.Points(smokeGeo, smokeMat); smoke.frustumCulled = false; scene.add(smoke);
  let smokeHead = 0, smokeAcc = 0;
  function spawnSmoke(wx, burnN) {
    const i = smokeHead; smokeHead = (smokeHead + 1) % SMOKE_N;
    const s = 0.6 + 1.4 * burnN;
    smokePos[i * 3] = wx + (Math.random() - 0.5) * 0.9;
    smokePos[i * 3 + 1] = OUT_Y - WHEEL_R3D * 0.85 + Math.random() * 0.55;
    smokePos[i * 3 + 2] = (Math.random() - 0.5) * 1.3;
    smokeVel[i * 3] = -s * (1.0 + Math.random() * 1.6);
    smokeVel[i * 3 + 1] = 0.4 + Math.random() * s * 1.6;
    smokeVel[i * 3 + 2] = (Math.random() - 0.5) * 1.9 * s;
    smokeMax[i] = smokeLife[i] = 0.55 + Math.random() * 0.8;
    smokeSize[i] = 0.8 + Math.random() * 1.2;
    smokeA[i] = 0.55 + Math.random() * 0.35;
  }
  const brakes = [];
  [[WX, 1], [LWX, -1]].forEach(([wx, f]) => {
    const dx = -0.25 * f * WSCALE;
    const px = wx + dx, py = OUT_Y + 0.70 * WSCALE, pz = 0;
    const L = new THREE.PointLight(0xff4a10, 0, 4.2);
    L.position.set(px, py, pz); scene.add(L);
    brakes.push({ x: px, y: py, z: pz, L });
  });

  /* ===================== 3D-ТАБЛИЧКИ ===================== */
  function makeRpmLabel(accent) {
    return makeTextLabel({
      w: 200, h: 96, scaleX: 0.71, scaleY: 0.34,
      draw(k, txt) {
        roundRectPath(k, 6, 10, 188, 76, 16);
        k.fillStyle = 'rgba(10,20,32,.78)'; k.fill();
        k.lineWidth = 4; k.strokeStyle = accent; k.stroke();
        k.font = 'bold 62px Arial'; k.textAlign = 'center'; k.textBaseline = 'middle';
        k.fillStyle = accent; k.fillText(txt, 100, 50);
      },
    });
  }
  function makePsLabel(accent) {
    return makeTextLabel({
      w: 200, h: 88, scaleX: 0.71, scaleY: 0.32,
      draw(k, txt) {
        roundRectPath(k, 6, 10, 188, 68, 14);
        k.fillStyle = 'rgba(10,20,32,.78)'; k.fill();
        k.lineWidth = 4; k.strokeStyle = accent; k.stroke();
        k.font = 'bold 52px Arial'; k.textAlign = 'center'; k.textBaseline = 'middle';
        k.fillStyle = accent; k.fillText(txt + ' л.с.', 100, 46);
      },
    });
  }
  function makeSpeedLabel(accent) {
    return makeTextLabel({
      w: 240, h: 120, scaleX: 0.95, scaleY: 0.48,
      draw(k, txt) {
        roundRectPath(k, 6, 8, 228, 104, 16);
        k.fillStyle = 'rgba(10,20,32,.78)'; k.fill();
        k.lineWidth = 4; k.strokeStyle = accent; k.stroke();
        k.font = 'bold 64px Arial'; k.textAlign = 'center'; k.textBaseline = 'middle';
        k.fillStyle = accent; k.fillText(txt, 120, 48);
        k.font = 'bold 22px Arial'; k.globalAlpha = 0.85;
        k.fillText('км/ч', 120, 95); k.globalAlpha = 1;
      },
    });
  }
  const engLabel = makeRpmLabel('#ffd166'); engLabel.position.set(-2.75, 2.8, 0); scene.add(engLabel); engLabel.userData.draw(0);
  const psLabel = makePsLabel('#9db4cc'); psLabel.position.set(-2.75, 2.05, 0); scene.add(psLabel); psLabel.userData.draw(0);
  const whlLabel = makeSpeedLabel('#6cf09c'); whlLabel.position.set(WX, OUT_Y + 2.94, 0); scene.add(whlLabel); whlLabel.userData.draw(0);

  /* ===================== АНИМАЦИЯ ===================== */
  let wheelAngle = 0;
  let labelT = 0;

  function update(sim, dt) {
    crank.rotation.x = sim.thE; flywheel.rotation.x = sim.thE;
    clutchDisc.position.x = sim.cdx;
    clutchDisc.rotation.x = sim.discAng;
    forkG.rotation.z = sim.gf * 0.25;
    gA.rotation.x = sim.discAng; gD.rotation.x = -sim.axleAng;

    {
      const gateT = sim.gateT, rowT = sim.rowT;
      shifter.position.x += (sim.shifterTargetX - shifter.position.x) * Math.min(1, dt * 10);
      gearLever3D.rotation.x = (rowT - 0.5) * 0.9;
      gearLever3D.rotation.z = (0.5 - gateT) * 0.7;
    }

    {
      _cFrom.set(SHIFTER_POS.x, SHIFTER_POS.y + 0.10, SHIFTER_POS.z - 0.28);
      _cTo.set(shifter.position.x - 0.16, OUT_Y + 0.25, 0);
      _cMid.set((_cFrom.x + _cTo.x) * 0.5, Math.min(_cFrom.y, _cTo.y) - 0.20, (_cFrom.z + _cTo.z) * 0.5);
      updateShiftCable(_cFrom, _cMid, _cTo);
    }

    MESH.x = (GA_X + shifter.position.x) / 2;
    MESH.y = (0 + OUT_Y) / 2;
    MESH.z = 0;
    grindLight.position.set(MESH.x, MESH.y, MESH.z);

    const PEDAL_ANGLE = 0.5 + Math.PI / 4 - 20 * Math.PI / 180;
    pedal3D_clutch.rotation.x = sim.p * PEDAL_ANGLE;
    pedal3D_brake.rotation.x = sim.brakeP * PEDAL_ANGLE;
    pedal3D_gas.rotation.x = sim.gasP * PEDAL_ANGLE;

    /* ω колеса = v / R, рад/с (×0.5 — наглядность вращения) */
    wheelAngle += sim.aOmega * dt * 0.5;
    wheel.userData.rotor.rotation.x = -wheelAngle;
    wheelL.userData.rotor.rotation.x = -wheelAngle;
    const gOff = wheelAngle * WHEEL_R3D / (100 / 12);
    asphaltGround.tex.offset.y = gOff % 1;
    asphaltGround.lineTex.offset.y = (gOff * (8.334 / 12.8)) % 1;

    for (let i = 0; i < cylXs.length; i++) {
      const x = cylXs[i], psi = sim.thE + phases[i];
      const py = CR * Math.cos(psi), pz = CR * Math.sin(psi);
      const ypis = py + Math.sqrt(Math.max(RL * RL - pz * pz, 0));
      pistons[i].position.set(x, ypis + 0.18, 0);
      rods[i].position.set(x, (py + ypis) / 2, pz / 2);
      rods[i].rotation.x = Math.atan2(-pz, ypis - py);
      bigEnds[i].position.set(x, py, pz);
      let ign = Math.pow(Math.max(0, Math.cos(psi)), 6);
      if (sim.engineState !== 'running') ign = 0;
      const cb = combs[i];
      cb.mat.opacity = ign;
      const sc = 0.25 + ign * 0.1; cb.s.scale.set(sc, sc, 1);
      cb.L.intensity = ign * 7.5;
    }

    const brakeLevel = sim.brakeLevel;
    const hh = Math.min(1, sim.brakeHeat * 1.15 + brakeLevel * 0.25);
    M.brakeHot.color.copy(DISC_COLD).lerp(DISC_HOT, hh);
    M.brakeHot.emissiveIntensity = hh * hh * 3.0;
    M.brakeHot.roughness = 0.40 - hh * 0.22;
    M.caliper.emissiveIntensity = sim.brakeP * (0.65 + 0.55 * sim.speedN) * 2.3;
    if (brakeLevel > 0.01) {
      brakeEmitAcc += dt * (110 + 1700 * brakeLevel) * brakeLevel;
      while (brakeEmitAcc >= 1) { brakeEmitAcc -= 1; spawnBrakeSpark(brakes[(Math.random() < 0.5) ? 0 : 1]); }
    } else brakeEmitAcc = 0;
    const flick = brakeLevel > 0.01 ? brakeLevel * (5.0 + Math.random() * 3.5) : 0;
    for (let i = 0; i < brakes.length; i++) brakes[i].L.intensity = flick + sim.brakeHeat * sim.brakeHeat * 1.8;

    const sparkLevel = sim.sparkLevel;
    emitAcc += dt * (60 + 700 * sparkLevel) * sparkLevel;
    while (emitAcc >= 1) { emitAcc -= 1; spawnSpark(sim.gx); }

    const clash = sim.clash;
    if (clash > 0.02) {
      grindAcc += dt * (300 + 1300 * clash) * clash;
      while (grindAcc >= 1) { grindAcc -= 1; spawnGearSpark(); }
    } else grindAcc = 0;
    grindLight.intensity = clash > 0 ? clash * (6.0 + Math.random() * 4.5) : 0;

    /* дым от пробуксовки: чем сильнее колёса обгоняют кузов, тем гуще */
    const spinDiff = Math.abs(sim.aOmega - sim.wc);
    const burnN = Math.max(0, Math.min(1, (spinDiff - 1.5) / 5));
    if (burnN > 0.02) {
      smokeAcc += dt * (30 + 650 * burnN);
      while (smokeAcc >= 1) { smokeAcc -= 1; spawnSmoke(Math.random() < 0.5 ? WX : LWX, burnN); }
    } else smokeAcc = 0;
    for (let i = 0; i < SMOKE_N; i++) {
      if (smokeLife[i] > 0) {
        smokeLife[i] -= dt;
        smokeVel[i * 3 + 1] += 1.0 * dt;
        smokeVel[i * 3] -= smokeVel[i * 3] * 0.35 * dt;
        smokeVel[i * 3 + 2] -= smokeVel[i * 3 + 2] * 0.35 * dt;
        smokePos[i * 3] += smokeVel[i * 3] * dt;
        smokePos[i * 3 + 1] += smokeVel[i * 3 + 1] * dt;
        smokePos[i * 3 + 2] += smokeVel[i * 3 + 2] * dt;
        const f = Math.max(0, smokeLife[i] / smokeMax[i]);
        const fA = f * f;
        /* клубок растёт и тает */
        smokeAttrS[i] = smokeSize[i] * (1.9 - 1.1 * f);
        smokeAttrA[i] = smokeA[i] * fA;
        if (f <= 0) { smokePos[i * 3 + 1] = -999; smokeAttrS[i] = 0; smokeAttrA[i] = 0; }
      }
    }
    smokeGeo.attributes.position.needsUpdate = true;
    smokeGeo.attributes.size.needsUpdate = true;
    smokeGeo.attributes.alpha.needsUpdate = true;

    for (let i = 0; i < SPARK_N; i++) {
      if (sparkLife[i] > 0) {
        sparkLife[i] -= dt;
        sparkVel[i * 3 + 1] -= 2.2 * dt;
        sparkPos[i * 3] += sparkVel[i * 3] * dt;
        sparkPos[i * 3 + 1] += sparkVel[i * 3 + 1] * dt;
        sparkPos[i * 3 + 2] += sparkVel[i * 3 + 2] * dt;
        const f0 = Math.max(0, sparkLife[i] / sparkMax[i]);
        sparkCol[i * 3] = Math.min(1, f0 * 2.6);
        sparkCol[i * 3 + 1] = Math.min(1, f0 * 2.1);
        sparkCol[i * 3 + 2] = Math.min(1, f0 * 1.4);
        if (sparkLife[i] <= 0) { sparkPos[i * 3 + 1] = -999; sparkCol[i * 3] = sparkCol[i * 3 + 1] = sparkCol[i * 3 + 2] = 0; }
      }
    }
    sparkGeo.attributes.position.needsUpdate = true;
    sparkGeo.attributes.color.needsUpdate = true;

    glowRing.position.x = sim.gx;
    glowMat.opacity = sparkLevel > 0 ? Math.min(1, sparkLevel * 1.5) * (0.85 + Math.random() * 0.25) : 0;
    const gsc = 0.9 + sparkLevel * 0.35; glowRing.scale.set(gsc, gsc, gsc);
    sparkLight.position.set(sim.gx, 0.4, 0.4);
    sparkLight.intensity = sparkLevel > 0 ? sparkLevel * (4.5 + Math.random() * 3.0) : 0;
    const slipGlow = sim.clutchSlipping ? (sim.e * Math.pow(sim.slip, 1.5) * 0.03 + sparkLevel * 1.2) : 0;
    M.orange.emissiveIntensity = Math.min(2.0, slipGlow);

    /* 3D-таблички: обороты, мощность, скорость — 10-12 раз в секунду */
    labelT += dt;
    if (labelT > 0.08) {
      labelT = 0;
      const rpmNow = sim.engOmega * 9.549;
      const wheelRpm = sim.aOmega * 9.549;
      const speedDisp = Math.abs(wheelRpm * PHYS.SPEED_K) * (1 + PHYS.SPEED_ERR / 100);
      engLabel.userData.draw(Math.round(rpmNow));
      psLabel.userData.draw(sim.engineState === 'running' ? Math.round(enginePowerPS(Math.round(rpmNow))) : 0);
      whlLabel.userData.draw(Math.round(speedDisp));
    }
  }

  function reset() {
    wheelAngle = 0;
  }

  return { update, reset };
}
