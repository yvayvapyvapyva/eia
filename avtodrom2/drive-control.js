/*
 * drive-control.js — модуль нижней панели управления (мобильные устройства).
 *
 * Подключается классическим <script> ПОСЛЕ основного inline-скрипта index.html.
 * Классические скрипты делят глобальную лексическую область, поэтому:
 *   — заполняет объявленные в index.html общие состояния сенсорного руля
 *     (touchSteerEnabled/touchSteerAngle) и поворотников (blinkerLeft/Right);
 *   — функции syncDvView/syncBlinkBtns/tickBlink/syncDvWheel/syncDvThrottle становятся
 *     свойствами window и вызываются из главного скрипта.
 *
 * Знак поворота: в index.html угол CAR.steer положителен при повороте налево,
 * поэтому положение ручки берётся со знаком минус — ручка влево это налево.
 * Знак газа: pos > 0 — вперёд (KeyW), pos < 0 — назад (KeyS).
 */

// Полный отворот берём у CAR: он считается по диаметру разворота при загрузке
// модели, иначе панель разошлась бы с физикой на машинах с другой геометрией.
const DV_LOCK = () => CAR.maxSteer;

// ── Руль-ползунок (горизонтальный) ───────────────────────────────────────
(function() {
  const slider = document.getElementById('dvSlider');
  const handle = document.getElementById('dvSliderH');
  if (!slider || !handle) return;
  let travel = 1, lastSliderW = 0;
  const measure = () => { lastSliderW = slider.clientWidth; travel = Math.max(1, (lastSliderW - handle.offsetWidth) / 2); };
  measure();
  addEventListener('resize', measure);
  let pos = 0, drag = null;
  const draw = (p) => {
    handle.style.transform = 'translate(-50%,-50%) translateX(' + (p * travel).toFixed(1) + 'px)';
    slider.setAttribute('aria-valuenow', Math.round(p * 100));
  };
  const setPos = (p) => {
    pos = Math.max(-1, Math.min(1, p));
    touchSteerEnabled = true; touchSteerAngle = -pos * DV_LOCK();
    draw(pos);
  };
  // Клик/тап по полосе слайдера — прыжок ручки к месту касания
  // Тап по ручке — начало драга без прыжка
  slider.addEventListener('pointerdown', e => {
    measure();
    const isHandle = e.target === handle;
    if (!isHandle) {
      const rect = slider.getBoundingClientRect();
      const p = (e.clientX - rect.left - rect.width / 2) / travel;
      setPos(p);
    }
    // начинаем драг (и для ручки, и для полосы)
    drag = { id: e.pointerId, startPos: pos, startX: e.clientX };
    slider.classList.add('dragging');
  });
  window.addEventListener('pointermove', e => {
    if (!drag || drag.id !== e.pointerId) return;
    e.preventDefault();
    setPos(drag.startPos + (e.clientX - drag.startX) / travel);
  });
  const endDrag = e => {
    if (!drag || drag.id !== e.pointerId) return;
    drag = null;
    slider.classList.remove('dragging');
    touchSteerEnabled = false;
  };
  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', endDrag);
  window.addEventListener('blur', () => { if (drag) { drag = null; slider.classList.remove('dragging'); touchSteerEnabled = false; } });
  window.syncDvWheel = () => {
    if (drag) return;
    if (slider.clientWidth !== lastSliderW) measure();
    pos = Math.max(-1, Math.min(1, -CAR.steer / DV_LOCK()));
    draw(pos);
  };
})();

// ── Газ/тормоз: две кнопки-педали (вперёд/назад) ──────────────────────────
// Держание кнопки = полный газ/тормоз (touchThrottle ±1), дальше работает
// штатная аналоговая ветка drive() (плавная дотяжка к целевой скорости).
(function() {
  const gasBtn = document.getElementById('dvGas');
  const brakeBtn = document.getElementById('dvBrake');
  if (!gasBtn || !brakeBtn) return;
  let gasHeld = false, brakeHeld = false;
  let keyGas = false, keyBrake = false; // только подсветка: газ с клавиатуры едет дискретной веткой drive()
  const apply = () => {
    touchThrottle = (gasHeld ? 1 : 0) - (brakeHeld ? 1 : 0);
    paint();
  };
  const paint = () => {
    gasBtn.classList.toggle('on', gasHeld || keyGas);
    brakeBtn.classList.toggle('on', brakeHeld || keyBrake);
  };
  const bindHold = (el, set) => {
    // Какой указатель сейчас держит кнопку. Без этой проверки запоздавший
    // pointerup/lostpointercapture от ПРОШЛОГО касания сбрасывал уже новое
    // нажатие: на iOS события после просадки кадра приходят пачкой, и при
    // частых тапах кнопка выглядела «подторможенной» (нажатие съедалось).
    let activeId = null;
    const release = (id) => {
      if (activeId === null) return;
      // Событие от другого (старого) указателя — игнорируем, иначе оно
      // снимет состояние нового нажатия.
      if (id !== undefined && id !== activeId) return;
      activeId = null;
      set(false);
    };
    el.addEventListener('pointerdown', e => {
      e.preventDefault();
      activeId = e.pointerId;
      try { el.setPointerCapture(e.pointerId); } catch (_) {}
      set(true);
    });
    el.addEventListener('pointerup', e => release(e.pointerId));
    el.addEventListener('pointercancel', e => release(e.pointerId));
    el.addEventListener('lostpointercapture', e => release(e.pointerId));
    // Страховка: если capture не сработал и pointerup ушёл мимо кнопки,
    // окно всё равно его получит. Отпускаем только свой указатель.
    addEventListener('pointerup', e => release(e.pointerId));
    addEventListener('pointercancel', e => release(e.pointerId));
    // Потеря фокуса — сбрасываем и «залипший» указатель, иначе кнопка
    // осталась бы мёртвой до следующего pointerup.
    addEventListener('blur', () => { activeId = null; set(false); });
    // Блокировка двойного тап-зума на iOS
    el.addEventListener('touchend', e => {
      if (e.detail > 1) e.preventDefault();
    }, { passive: false });
  };
  bindHold(gasBtn, v => { gasHeld = v; apply(); });
  bindHold(brakeBtn, v => { brakeHeld = v; apply(); });
  const keyTargetOk = (e) => {
    const t = e.target;
    return !(t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable));
  };
  addEventListener('keydown', e => {
    if (!keyTargetOk(e)) return;
    if (e.code === 'KeyW') { keyGas = true; paint(); }
    else if (e.code === 'KeyS') { keyBrake = true; paint(); }
  });
  addEventListener('keyup', e => {
    if (e.code === 'KeyW') { keyGas = false; paint(); }
    else if (e.code === 'KeyS') { keyBrake = false; paint(); }
  });
  addEventListener('blur', () => { gasHeld = false; brakeHeld = false; keyGas = false; keyBrake = false; apply(); });
  // Сброс извне (стоп реплея/редактора): газ в нейтраль.
  window.syncDvThrottle = () => { gasHeld = false; brakeHeld = false; apply(); };
})();

// ── Кнопка переключения вида (следом / салон / свободная) ─────
const dvView=document.getElementById('dvView');
// SVG-иконка глаза (контур Lucide, ISC): монохром под currentColor,
// никаких эмодзи — они рисуются цветом платформы.
const DV_VIEW_SVG='<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path fill="none" d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle fill="none" cx="12" cy="12" r="3"/></svg>';
function syncDvView(){
  if(!dvView)return;
  // Кнопка показывает только следующий из двух ездовых режимов.
  const modes=(typeof CAM_MODES!=='undefined')?CAM_MODES:['следом','салон','свободная'];
  const driveCount=(typeof CAM_DRIVE_MODES!=='undefined')?CAM_DRIVE_MODES:2;
  const name=modes[CAR.mode]||'';
  const next=modes[(CAR.mode+1)%driveCount];
  // Иконка — SVG из разметки; textContent не трогаем, иначе затёрли бы его эмодзи.
  if(!dvView.querySelector('svg'))dvView.innerHTML=DV_VIEW_SVG;
  dvView.classList.toggle('on',CAR.mode===1);
  dvView.setAttribute('aria-label','Вид: '+name+'. Переключить на «'+next+'»');
}
if(dvView)dvView.addEventListener('pointerdown',e=>{
  e.preventDefault();
  if(!ready)return;
  // Свободный вид убран из езды, как и в клавише C: ходим только по
  // «следом» и «салон». Ветка на случай отсутствия toggleCam держит ту же логику.
  if(typeof toggleCam==='function')toggleCam();
  else{CAR.mode=CAR.mode===1?0:1;applyCamMode();}
});
syncDvView();

// ── Кнопка прозрачности кузова (X-ray) ─────────────────────────
const dvXray=document.getElementById('dvXray');
if(dvXray)dvXray.addEventListener('pointerdown',e=>{
  e.preventDefault();
  if(!ready)return;
  if(typeof toggleXray==='function')toggleXray();
});

// ── Поворотники: состояние, мигание, кнопки ────────────────────
// Меши фонарей находятся в модели по именам indicator_l*/indicator_r*; у каждой
// стороны своя копия материала, иначе включённый левый зажигает оба фонаря.
const BLINK=0.8, BLINK_DUTY=0.4;
let blinkT=0, blinkOn=false;
let indSides=null;
let indHalos=null;   // { left:[меши-ореолы], right:[...] } — единственный видимый огонь поворотника

// Свечение линз и GlowLayer убраны: поворотник показывает только ореол.
function syncIndicatorGlow(){ /* ореолы самодостаточны, GlowLayer не используется */ }

// Ореолы-билборды не могут быть детьми кузова: billboard-режим в Babylon
// игнорирует поворот родителя, и при повороте машины огонь оставался на месте.
// Поэтому держим их в мировых координатах и каждый кадр переносим точку
// источника через матрицу кузова.
const _haloPosTmp=new BABYLON.Vector3();
function updateHaloPositions(){
  if(!indHalos||typeof CAR==='undefined'||!CAR||!CAR.root)return;
  CAR.root.computeWorldMatrix(true);
  const wm=CAR.root.getWorldMatrix();
  const move=(h)=>{
    const loc=h.metadata&&h.metadata.haloLocal;
    if(!loc)return;
    BABYLON.Vector3.TransformCoordinatesToRef(loc,wm,_haloPosTmp);
    h.position.copyFrom(_haloPosTmp);
  };
  for(const h of indHalos.left) move(h);
  for(const h of indHalos.right) move(h);
}
function applyBlink(){
  blinkOn=(blinkT%BLINK)<BLINK_DUTY;
  if(indHalos){
    updateHaloPositions();
    const show=(typeof CAR==='undefined'||!CAR||CAR.mode!==1);
    const lOn=show&&!!blinkerLeft&&blinkOn;
    const rOn=show&&!!blinkerRight&&blinkOn;
    for(const h of indHalos.left) h.isVisible=lOn;
    for(const h of indHalos.right) h.isVisible=rOn;
  }
}
window.tickBlink=function(dt){
  if(!blinkerLeft&&!blinkerRight){
    if(indHalos){
      for(const h of indHalos.left) h.isVisible=false;
      for(const h of indHalos.right) h.isVisible=false;
    }
    syncBlinkBtns(false); return;
  }
  blinkT+=dt;applyBlink();
  syncBlinkBtns(blinkOn);
};
function syncBlinkBtns(blink){
  const blkL=document.getElementById('dvBlinkL'),blkR=document.getElementById('dvBlinkR');
  if(blkL)blkL.classList.toggle('active',blinkerLeft && blink);
  if(blkR)blkR.classList.toggle('active',blinkerRight && blink);
}
// Приборные стрелки поверх картинки: только в реплее/редакторе, где тач-панель
// скрыта (в обычной езде состояние видно на кнопках ◀ ▶). Мигают в фазе blinkOn.
function syncTurnHud(){
  const hud=document.getElementById('turnHud');
  if(!hud)return;
  const R=window.Replay;
  const inReplay=!!R&&!!(R.isPlaying?.()||R.isPaused?.()||R.isEditing?.());
  // Пилюля видна всё время, пока хоть один поворотник включён
  // (и в тёмной, и в светлой фазе); гаснет только когда оба выключены.
  const show=inReplay&&(blinkerLeft||blinkerRight);
  hud.hidden=!show;
  if(!show)return;
  const L=document.getElementById('turnL'),Rr=document.getElementById('turnR');
  if(L)L.classList.toggle('lit',!!(blinkerLeft&&blinkOn));
  if(Rr)Rr.classList.toggle('lit',!!(blinkerRight&&blinkOn));
}
function toggleBlinkL(){
  if(!ready)return;
  blinkerLeft=!blinkerLeft;if(blinkerLeft)blinkerRight=false;
  blinkT=0;applyBlink();syncBlinkBtns(true);
}
function toggleBlinkR(){
  if(!ready)return;
  blinkerRight=!blinkerRight;if(blinkerRight)blinkerLeft=false;
  blinkT=0;applyBlink();syncBlinkBtns(true);
}
const blkL=document.getElementById('dvBlinkL'),blkR=document.getElementById('dvBlinkR');
if(blkL)blkL.addEventListener('pointerdown',e=>{e.preventDefault();toggleBlinkL();});
if(blkR)blkR.addEventListener('pointerdown',e=>{e.preventDefault();toggleBlinkR();});
addEventListener('keydown',e=>{
  if(e.repeat)return;
  const t=e.target;
  if(t&&(t.tagName==='INPUT'||t.tagName==='TEXTAREA'||t.tagName==='SELECT'||t.isContentEditable))return;
  if(t&&t.closest&&t.closest('#replayEditWin'))return; // фокус в редакторе — хоткеи молчат
  if(e.code==='KeyQ')toggleBlinkL();
  else if(e.code==='KeyE')toggleBlinkR();
});

// Фонари включаем только после загрузки модели: до этого их в сцене нет.
window.setupIndicators=function(meshes){
  indSides=null;
  // Паттерн фонарей и допуск оси — из конфига модели (indicators).
  const indCfg=((typeof CAR_MODEL!=="undefined"&&CAR_MODEL&&CAR_MODEL.indicators)||{});
  const indRx=new RegExp(indCfg.pattern||"indicator","i");
  const indMatRx=indCfg.material?new RegExp(indCfg.material,"i"):null;
  const leftNameRx=indCfg.leftPattern?new RegExp(indCfg.leftPattern,"i"):null;
  const excludeRx=indCfg.exclude?new RegExp(indCfg.exclude,"i"):null;
  const xEps=(isFinite(indCfg.xEps)?indCfg.xEps:0.05);
  const ind=meshes.filter(m=>{
    const nm=(m.name||'')+' '+((m.parent&&m.parent.name)||'');
    if(excludeRx&&excludeRx.test(nm)) return false;
    return indRx.test(m.name)||indRx.test((m.parent&&m.parent.name)||'')||
      (indMatRx&&indMatRx.test((m.material&&m.material.name)||''));
  });
  if(!ind.length)return;
  // Сторону фонаря берём из его положения относительно кузова, а НЕ из имени:
  // у текущей модели передняя пара названа наоборот, и разложение по именам
  // зажигало в переднем фонаре чужую сторону.
  // Переводим фонарь в локальные оси кузова: +X — правая сторона.
  const invRoot=CAR.root.getWorldMatrix().clone().invert();
  const wp=new BABYLON.Vector3(),lp=new BABYLON.Vector3();
  const left=[],right=[];
  const haloAcc={
    left:{front:{x:0,y:0,z:0,n:0},rear:{x:0,y:0,z:0,n:0}},
    right:{front:{x:0,y:0,z:0,n:0},rear:{x:0,y:0,z:0,n:0}},
  };
  for(const m of ind){
    m.computeWorldMatrix(true);
    const bb=m.getBoundingInfo().boundingBox;
    BABYLON.Vector3.TransformCoordinatesToRef(bb.centerWorld,m.getWorldMatrix(),wp);
    BABYLON.Vector3.TransformCoordinatesToRef(wp,invRoot,lp);
    // если фонарь почти на оси — модель неоднозначна, откатываемся на имя.
    // sideByPosition:false в конфиге — делить строго по именам.
    const indName=(m.name||'')+' '+((m.parent&&m.parent.name)||'')+' '+((m.material&&m.material.name)||'');
    const byName=/indicator_l[a-z]/i.test(indName)||(leftNameRx&&leftNameRx.test(indName));
    const isLeft=indCfg.sideByPosition===false?byName:(Math.abs(lp.x)>xEps?lp.x<0:byName);
    (isLeft?left:right).push(m);
    // Локальный центр фонаря — для наружного ореола, видимого издалека.
    const cpos=new BABYLON.Vector3();
    BABYLON.Vector3.TransformCoordinatesToRef(bb.center,m.getWorldMatrix(),wp);
    BABYLON.Vector3.TransformCoordinatesToRef(wp,invRoot,cpos);
    const g=(isLeft?haloAcc.left:haloAcc.right)[cpos.z<0?'front':'rear'];
    g.x+=cpos.x; g.y+=cpos.y; g.z+=cpos.z; g.n++;
  }
  // Сами меши фонарей не показываем — остаётся только ореол в их точке.
  // Если фонари являются частью общего меша (оптика Гранты), их не скрываем:
  // цветная линза остаётся на месте, а мигание показывает ореол.
  if(indCfg.hideMeshes!==false) for(const m of left.concat(right)) m.isVisible=false;
  indSides={left,right};

  // Ореолы поворотников: аддитивные билборды ровно в точке источника света
  // (центр фонаря). Видны с любого расстояния, не зависят от света/теней —
  // не мерцают и не дрожат.
  {
    const haloGrad=new BABYLON.DynamicTexture('indHaloTex',{width:128,height:128},scene,true);
    haloGrad.hasAlpha=true;
    const ctx=haloGrad.getContext();
    ctx.clearRect(0,0,128,128);
    const gr=ctx.createRadialGradient(64,64,0,64,64,64);
    gr.addColorStop(0,'rgba(255,248,225,1)');
    gr.addColorStop(0.22,'rgba(255,210,120,0.9)');
    gr.addColorStop(0.55,'rgba(255,150,30,0.38)');
    gr.addColorStop(1,'rgba(255,120,0,0)');
    ctx.fillStyle=gr;
    ctx.fillRect(0,0,128,128);
    haloGrad.update();
    const haloMat=new BABYLON.StandardMaterial('indHaloMat',scene);
    haloMat.disableLighting=true;
    haloMat.emissiveTexture=haloGrad;
    haloMat.opacityTexture=haloGrad;
    haloMat.backFaceCulling=false;
    haloMat.alphaMode=1; // ALPHA_ADD
    haloMat.forceDepthWrite=false;
    haloMat.alpha=0.9;
    indHalos={left:[],right:[]};
    for(const side of ['left','right']){
      for(const part of ['front','rear']){
        const g=haloAcc[side][part];
        if(!g.n)continue;
        const cx=g.x/g.n, cy=g.y/g.n, cz=g.z/g.n;
        const sx=Math.sign(cx)||0;
        const h=BABYLON.MeshBuilder.CreatePlane('indHalo_'+side+'_'+part,{size:0.85},scene);
        h.billboardMode=BABYLON.Mesh.BILLBOARDMODE_ALL;
        h.material=haloMat;
        h.isPickable=false;
        // ровно в точке источника (чуть наружу 4 см, чтобы не резался кузовом)
        const local=new BABYLON.Vector3(cx+sx*0.04,cy,cz);
        h.metadata={haloLocal:local};
        h.position.copyFrom(local);
        h.isVisible=false;
        indHalos[side].push(h);
      }
    }
  }
  syncBlinkBtns();applyBlink();
};

// Номера. Числа на табличках — не текстура, а отдельные тёмные меши,
// выступающие вперёд. Сама табличка — пластина со своей текстурой.
// Убираем и то и другое: меши с цифрами скрываем, а саму пластину заменяем её
// копией с той же геометрией — поэтому скругление и толщина сохраняются —
// и новой текстурой: светлый фон с надписью из конфига (plates.text).
// Плоскую наклейку сверху класть не нужно, копия стоит ровно на месте
// оригинала и закрывает его целиком.
// Что искать — из конфига модели (plates.pattern/digits/text/color/flipY).
const plateCfg = () => ((typeof CAR_MODEL !== "undefined" && CAR_MODEL && CAR_MODEL.plates) || {});
const PLATE_TEXT = () => String(plateCfg().text ?? "КОЛЕСО");
const PLATE_GREEN = "#12b312";

// Текстура номера: белый фон, чёрная окантовка и цветные буквы рисуются
// в одну канву — один меш-копия пластины вместо трёх слоёв с zOffset.
// Так края надписи сглажены (трилинейка + анизотропия), а материал освещается
// как кузов: днём белый, ночью тёмный (не светится сам по себе).
//
// Ориентацию UV проверяли опросом: канва сверху попадает на экран снизу,
// поэтому при flipY (как у текущей модели) рисунок переворачивается по Y.
function plateLabelTexture(name) {
  const W = 1024, H = 256;
  const tex = new BABYLON.DynamicTexture(name, { width: W, height: H }, scene, true);
  tex.hasAlpha = false;
  tex.wrapU = tex.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE;
  const g = tex.getContext();
  const PTEXT = PLATE_TEXT();
  const PCOLOR = String(plateCfg().color || PLATE_GREEN);
  g.fillStyle = "#f1f1ee";
  g.fillRect(0, 0, W, H);
  g.textAlign = "center";
  g.textBaseline = "alphabetic";
  // textScale — необязательный множитель ширины надписи (по умолчанию 1).
  // Для коротких номеров вроде «985» дополнительно ограничиваем высоту,
  // иначе шрифт, растянутый по ширине, обрезается сверху и снизу.
  const scale = Number(plateCfg().textScale);
  const hasScale = Number.isFinite(scale) && scale > 0;
  const weight = plateCfg().fontWeight || 'bold';
  const maxHeightK = Number(plateCfg().maxHeight);
  const TARGET = 1000 * (hasScale ? scale : 1);
  let size = 150;
  g.font = weight + ' ' + size + 'px Arial, Helvetica, sans-serif';
  size = Math.max(1, Math.round(size * TARGET / g.measureText(PTEXT).width));
  if (hasScale) size = Math.min(size, Math.round(H * (Number.isFinite(maxHeightK) && maxHeightK > 0 ? maxHeightK : 0.66)));
  g.font = weight + ' ' + size + 'px Arial, Helvetica, sans-serif';
  // Центрируем именно видимые границы глифов, а не em-бокс шрифта: иначе
  // цифры/буквы выглядят смещёнными к верху таблички.
  const tm = g.measureText(PTEXT);
  let textY = H / 2;
  if (Number.isFinite(tm.actualBoundingBoxAscent) && Number.isFinite(tm.actualBoundingBoxDescent)) {
    textY = H / 2 + (tm.actualBoundingBoxAscent - tm.actualBoundingBoxDescent) / 2;
  }
  g.save();
  const flipY = plateCfg().flipY !== false;
  const flipX = plateCfg().flipX === true;
  if (flipX || flipY) {
    g.translate(flipX ? W : 0, flipY ? H : 0);
    g.scale(flipX ? -1 : 1, flipY ? -1 : 1);
  }
  g.lineJoin = "round";
  g.miterLimit = 2;
  const swCfg = Number(plateCfg().strokeWidth);
  const strokeW = Number.isFinite(swCfg) ? swCfg : 14;
  if (strokeW > 0) {
    g.strokeStyle = "#111111";
    g.lineWidth = strokeW;
    g.strokeText(PTEXT, W / 2, textY);
  }
  g.fillStyle = PCOLOR;
  g.fillText(PTEXT, W / 2, textY);
  g.restore();
  tex.update();
  tex.anisotropicFilteringLevel = (typeof QUALITY !== "undefined" && QUALITY === "high") ? 8 : 4;
  tex.updateSamplingMode(BABYLON.Texture.TRILINEAR_SAMPLINGMODE);
  return tex;
}

function plateLayers(plate, front) {
  // Копия геометрии пластины (скругление и толщина те же), один меш
  // с одной сглаженной текстурой и PBR-материалом — освещается и темнеет
  // вместе с кузовом (день/ночь, фонари, луна), без собственного свечения.
  const q = plate.clone(plate.name + "_label", null, true);
  q.isPickable = false;
  const tex = plateLabelTexture(plate.name + "_tex");
  const mat = new BABYLON.PBRMaterial(plate.name + "_labelMat", scene);
  mat.albedoTexture = tex;
  mat.metallic = 0;
  mat.roughness = 0.55;
  mat.environmentIntensity = 0.4;
  q.material = mat;
  // Оригинал скрываем: копия стоит на его месте и полностью его закрывает.
  plate.isVisible = false;
  return q;
}

window.setupPlateLabels = function (meshes) {
  const pcfg = plateCfg();
  const plateRx = new RegExp(pcfg.pattern || "plaka", "i");
  const digitRx = new RegExp(pcfg.digits || "^siyah", "i");
  const plates = meshes.filter((m) => m.material && plateRx.test(m.material.name));
  if (!plates.length) return;
  // Работаем в локальной системе таблички: её вершины уже лежат в системе
  // координат узла машины, и локальные координаты ребёнка — те же самые.
  // Мировые брать нельзя: наклейка — ребёнок таблички, и мировое смещение
  // приплюсовалось бы к трансформу машины второй раз.
  const localBox = (m) => m.getBoundingInfo().boundingBox;
  for (const plate of plates) {
    const bb = localBox(plate), mn = bb.minimum, mx = bb.maximum;
    // цифры на номере: чёрные меши того же материала, что стоят на этой же
    // таблицечке. Совпадение проверяем по всем трём осям, иначе в переднюю
    // выборку попадает задний номер (а у него ось Z вообще другого знака)
    // и наклейка встаёт не на ту сторону.
    const near = (m) => {
      const b2 = localBox(m);
      const cx2 = (b2.maximum.x + b2.minimum.x) / 2, cy2 = (b2.maximum.y + b2.minimum.y) / 2, cz2 = (b2.maximum.z + b2.minimum.z) / 2;
      const cx = (mn.x + mx.x) / 2, cy = (mn.y + mx.y) / 2, cz = (mn.z + mx.z) / 2;
      return b2.maximum.x - b2.minimum.x < 0.6
        && Math.abs(cx2 - cx) < 0.2 && Math.abs(cy2 - cy) < 0.2 && Math.abs(cz2 - cz) < 0.2
        && (b2.minimum.z < mn.z - 0.001 || b2.maximum.z > mx.z + 0.001);
    };
    const nums = meshes.filter((m) => m !== plate && m.material && digitRx.test(m.material.name) && near(m));
    const front = nums.length ? (nums[0] && localBox(nums[0]).minimum.z < mn.z) : false;
    for (const n of nums) n.isVisible = false;

    // У части моделей (Logan 1.6) табличка уже готова, без отдельных мешей цифр —
    // всё равно накладываем текстуру с номером из конфига (plates.text).
    plateLayers(plate, front);
  }
};

// ── Кнопки масштаба (+/−) ──────────────────────────────────────
const zIn=document.getElementById('dvZoomIn'),zOut=document.getElementById('dvZoomOut');
// В «следом» зум идёт через CAR.camDist, а не через cam.radius: радиусом камеры
// каждый кадр управляет цикл рендера (cam.radius тянется к CAR.camDist), и запись
// в cam.radius из кнопок сразу затиралась — кнопки выглядели мёртвыми. Во
// «свободной» камерой управляет сама камера, там cam.radius и есть источник истины.
function zoomStep(k){
  if(typeof CAR!=='undefined'&&CAR)CAR.idle=performance.now();
  if(CAR.mode===1){setCamFov(CAR.camFov+(k<1?-0.06:0.06));return;}
  if(CAR.mode===0){CAR.camDist=clamp(CAR.camDist*k,CAM_DIST_MIN,CAM_DIST_MAX);return;}
  cam.radius=Math.max(cam.lowerRadiusLimit,Math.min(cam.upperRadiusLimit,cam.radius*k));
}
function zoomHold(k,dt){
  if(typeof CAR!=='undefined'&&CAR)CAR.idle=performance.now();
  if(CAR.mode===1){setCamFov(CAR.camFov+(k<1?-1:1)*0.9*dt);return;}
  if(CAR.mode===0){
    CAR.camDist=clamp(CAR.camDist*Math.exp(dt*Math.log(k)/0.13),CAM_DIST_MIN,CAM_DIST_MAX);
    return;
  }
  const f=Math.exp(dt*Math.log(k)/0.13);
  cam.radius=Math.max(cam.lowerRadiusLimit,Math.min(cam.upperRadiusLimit,cam.radius*f));
}
function bindZoom(el,k){
  if(!el)return;
  let raf=null,lastT=0;
  const tick=t=>{
    if(!lastT)lastT=t;
    const dt=Math.min(0.1,(t-lastT)/1000);lastT=t;
    zoomHold(k,dt);
    raf=requestAnimationFrame(tick);
  };
  const stop=()=>{if(raf){cancelAnimationFrame(raf);raf=null;lastT=0;}};
  el.addEventListener('pointerdown',e=>{e.preventDefault();zoomStep(k);
    if(!raf){lastT=0;raf=requestAnimationFrame(tick);}});
  el.addEventListener('pointerup',stop);el.addEventListener('pointercancel',stop);
  el.addEventListener('pointerleave',stop);el.addEventListener('lostpointercapture',stop);
}
bindZoom(zIn,0.9);
bindZoom(zOut,1.1);

// ── Клавиатура: = / - для зума (как кнопки на панели) ────────────
let zoomRaf = null, zoomLastT = 0, zoomDir = 0;
function zoomTick(t) {
  if (!zoomLastT) zoomLastT = t;
  const dt = Math.min(0.1, (t - zoomLastT) / 1000);
  zoomLastT = t;
  zoomHold(zoomDir, dt);
  zoomRaf = requestAnimationFrame(zoomTick);
}
function zoomStop() {
  if (zoomRaf) { cancelAnimationFrame(zoomRaf); zoomRaf = null; zoomLastT = 0; }
}
addEventListener('keydown', e => {
  if (e.repeat) return;
  const t=e.target;
  if(t&&(t.tagName==='INPUT'||t.tagName==='TEXTAREA'||t.tagName==='SELECT'||t.isContentEditable))return;
  if(t&&t.closest&&t.closest('#replayEditWin'))return; // фокус в редакторе — хоткеи молчат
  if (e.code === 'Equal' || e.code === 'NumpadAdd') { // = / +
    e.preventDefault(); zoomDir = 0.9; zoomStep(zoomDir); if (!zoomRaf) zoomRaf = requestAnimationFrame(zoomTick);
  } else if (e.code === 'Minus' || e.code === 'NumpadSubtract') { // - / _
    e.preventDefault(); zoomDir = 1.1; zoomStep(zoomDir); if (!zoomRaf) zoomRaf = requestAnimationFrame(zoomTick);
  }
});
addEventListener('keyup', e => {
  if (e.code === 'Equal' || e.code === 'NumpadAdd' || e.code === 'Minus' || e.code === 'NumpadSubtract') {
    zoomStop();
  }
});
addEventListener('blur', zoomStop);

// ── Защита от контекстного меню / выделения на мобильных ─────────
document.addEventListener('contextmenu',e=>{
  const t=e.target;
  if(t&&t.closest&&t.closest('#driveCtrl'))e.preventDefault();
});
document.addEventListener('selectstart',e=>{
  const t=e.target;
  if(t&&t.closest&&t.closest('#driveCtrl'))e.preventDefault();
});

// ── Зум страницы двойным тапом (iPad/iPhone) ───────────────────────────
// CSS тут не помогает: Safari с iOS 10 игнорирует user-scalable=no в meta,
// а touch-action:none на html,body двойной тап на iPad всё равно пропускает.
// Ловим жест по касаниям: iOS распознаёт двойной тап через touchend, и его
// умолчание (зум) отменяется именно там. preventDefault() в pointerdown из
// обработчиков кнопок от зума не спасает — событие другое.
//
// Считаем через e.detail (счётчик тапов, в Safari работает): detail>1 — это
// второй и последующие тапы, их и гашим. Одиночный тап не трогаем, поэтому
// обычное нажатие на кнопку зума по-прежнему срабатывает.
// Дублируем на touchstart как запасной вариант: на некоторых iOS detail
// приходит только на touchstart.
// Панель управления и полосы прокрутки не трогаем: у них свои pointer-
// обработчики, а preventDefault на втором тапе <300 мс только «съедал»
// быстрые нажатия (и мешал синтетическим событиям на iOS). Гасим зум
// только по сцене/окнам.
const inUiControl = (e) => {
  const t = e.target;
  return !!(t && t.closest && t.closest('#driveCtrl, #playbackUI, #replayEditWin'));
};
let lastTouchEnd = 0;
document.addEventListener('touchstart', e => {
  if (inUiControl(e)) return;
  const now = Date.now();
  if (now - lastTouchEnd < 300) e.preventDefault(); // двойной тап < 300мс
}, { passive: false });
document.addEventListener('touchend', e => {
  if (inUiControl(e)) return;
  if (e.detail > 1) e.preventDefault();
  lastTouchEnd = Date.now();
}, { passive: false });
// Пинч-зум: на iOS свой жест, гасится отдельно от двойного тапа.
document.addEventListener('gesturestart', e => e.preventDefault(), { passive: false });
