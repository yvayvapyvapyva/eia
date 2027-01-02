// ── боковые зеркала: плоское отражение ───────────────────
// Камера каждого зеркала стоит почти в стекле (0.3 м впереди по взгляду,
// со стороны водителя) и смотрит назад вдоль кузова (+ доворот регулировки).
// Стекло проектируется в небольшое пятно в центре кадра, шейдер тянет выборку
// шире пятна (spread) — в мелкое стекло влезает широкий угол. Зеркало плоское:
// без бочки, геометрия честная. Вынос зафиксирован: ползунка нет, ровно
// в стекле камеру ставить нельзя — вершины стекла оказываются на нулевой
// дистанции (w≈0) и проекция расползается в полосы.
// В рендер зеркал попадает весь кузов машины (кроме стёкол зеркал и близких к камере деталей), а также мир.
// Подключается после map.js, работает на глобалах index.html:
//   setupMirrors({ root, meshes }) — один раз после загрузки модели
//   setMirrorsActive(on)          — вкл/выкл из applyCamMode
//   mirrorTick()                  — каждый кадр перед scene.render()

const MIRROR_INTERIOR_ENABLED = false; // салонные зеркала убраны из моделей
let MIRROR_RES = 1024;           // сторона RTT (меняется из окна зеркал)
// Видимый угол зеркала, градусы: FOV камеры = угол × запас.
// Крутилка «Обзор» задаёт угол напрямую.
let MIRROR_VIEW_DEG = 24;
// Запас FOV поверх видимого угла: горизонталь камеры жмётся аспектом
// канваса (RTT делит аспект с окном), добирается в tickMirrors под текущий
// аспект — см. там. База 2.0 держит аспекты до ~0.5 без адаптации.
const MIRROR_FOV_MARGIN = 2.0;
// Фиксированный вынос камеры впереди стекла по взгляду, м (ползунка нет).
// 0.3 вместо прежних 1.3: стекло занимает большую часть RTT — резче и меньше
// впустую. В ноль ставить нельзя: проекция стекла вырождается (w≈0).
const MIRROR_CAM_OFFSET = 0.3;
// Выключена (1): зеркала мелкие, разницу с 4/16 надо высматривать,
// а выборки на пиксель жгут bandwidth.
const MIRROR_ANISO = 1;
// MSAA рендер-таргетов: края геометрии в зеркалах без него лесенкой
// (MSAA основного канваса на RTT не распространяется). WebGL2, движок сам
// делает resolve; цена — память/полоса ×N на два таргета.
// Только степени двойки; меняется из окна зеркал (ползунок).
const MIRROR_SAMPLE_STEPS = [1, 2, 4, 8];
let MIRROR_SAMPLES = 4;
// Регулировка зеркал по умолчанию, градусы: левое смотрит чуть влево-назад,
// правое — чуть вправо-назад, оба чуть вниз на дорогу.
const MIRROR_DEFAULT_DEG = {
  left:  { yaw: 7, pitch: -7 },
  right: { yaw: -7, pitch: -7 },
};
const mirrorDefault = side => {
  const d = MIRROR_DEFAULT_DEG[side] || { yaw: 0, pitch: 0 };
  return { yaw: d.yaw * Math.PI / 180, pitch: d.pitch * Math.PI / 180 };
};

let mirrorEntries = [];   // { mesh, tex, mat, cam, srcMat, srcVC, side, center, gptLocal, dirLocal, yaw, pitch }
let mirrorPlates = null;  // Set мешей-стёкол: их нельзя рисовать в самом RTT
let mirrorNearMeshes = null; // Set деталей у стекла (корпус зеркала): не рисуем в RTT
let mirrorHousingMeshes = null; // Set корпуса боковых зеркал: в X-ray оставляем непрозрачными
let mirrorList = null;    // общий список мешей для RTT
let mirrorListed = -1;    // сколько мешей было в сцене на прошлой сборке
let mirrorActive = false;
let mirrorCarMeshes = null; // Set всего железа машины (из setupMirrors)
let mirrorDoorKeep = null;  // Set дверных мешей: единственное железо, видимое в зеркалах

// Шейдер плоского зеркала: проекция из камеры в стекле, линейная выборка
// вокруг пятна стекла (spread) — без дисторсии.
// worldViewProjection подставляет сам движок, reflectionMatrix (= P*V
// камеры зеркала) обновляем каждый кадр в tickMirrors.
BABYLON.Effect.ShadersStore["flatMirrorVertexShader"] = `
precision highp float;
attribute vec3 position;
attribute vec2 uv;
uniform mat4 world;
uniform mat4 worldViewProjection;
varying vec3 vWorldPos;
varying vec2 vUv;
void main() {
  vec4 wp = worldViewProjection * vec4(position, 1.0);
  vWorldPos = (world * vec4(position, 1.0)).xyz;
  vUv = uv;
  gl_Position = wp;
}
`;
BABYLON.Effect.ShadersStore["flatMirrorFragmentShader"] = `
precision highp float;
varying vec3 vWorldPos;
varying vec2 vUv;
uniform mat4 reflectionMatrix;
uniform sampler2D mirrorSampler;
uniform float spread;
uniform vec3 foot;
uniform vec3 edgeColor;
void main() {
  vec4 rp = reflectionMatrix * vec4(vWorldPos, 1.0);
  if (rp.w <= 0.0) { gl_FragColor = vec4(edgeColor, 1.0); return; }
  vec2 ndc = rp.xy / rp.w;
  // выборка шире пятна стекла (spread) — в мелкое стекло влезает широкий угол
  vec2 uv = (foot.xy + (ndc - foot.xy) * spread) * 0.5 + 0.5;
  // клемп вместо отбрасывания: даже при неточном следе зеркало покажет
  // растянутое изображение, а не чёрный провал
  uv = clamp(uv, vec2(0.0), vec2(1.0));
  gl_FragColor = vec4(texture2D(mirrorSampler, uv).rgb, 1.0);
}
`;

const MIRROR_BACK = new BABYLON.Vector3(0, 0, 1);   // локально назад
const MIRROR_NONE = [];
const _mA = BABYLON.Matrix.Identity();
const _mB = BABYLON.Matrix.Identity();
const _refl = BABYLON.Matrix.Identity();
const _v0 = new BABYLON.Vector3();
const _v1 = new BABYLON.Vector3();
const _v2 = new BABYLON.Vector3();
const _cr = new BABYLON.Vector3();
const _pt = new BABYLON.Vector3();
const _fuv = new BABYLON.Vector3();

function mirrorRes() {
  return MIRROR_RES;
}

// матрица меша в системе кузова: инверсия корня умножена на мирную матрицу
// меша. Результат кладём в _mB — отдельный объект, иначе Matrix.multiplyToRef
// испортит сам себя.
function toCarSpace(invRoot, mesh) {
  mesh.computeWorldMatrix(true);
  _mA.copyFrom(invRoot);
  _mA.multiplyToRef(mesh.getWorldMatrix(), _mB);
  return _mB;
}

function fillAabb(mesh, wm, box) {
  const bb = mesh.getBoundingInfo().boundingBox;
  for (let i = 0; i < 8; i++) {
    BABYLON.Vector3.TransformCoordinatesToRef(bb.vectors[i], wm, _v0);
    if (_v0.x < box.x[0]) box.x[0] = _v0.x;
    if (_v0.x > box.x[1]) box.x[1] = _v0.x;
    if (_v0.y < box.y[0]) box.y[0] = _v0.y;
    if (_v0.y > box.y[1]) box.y[1] = _v0.y;
    if (_v0.z < box.z[0]) box.z[0] = _v0.z;
    if (_v0.z > box.z[1]) box.z[1] = _v0.z;
  }
  return box;
}

function resetAabb(box) {
  box.x[0] = box.y[0] = box.z[0] = 1e9;
  box.x[1] = box.y[1] = box.z[1] = -1e9;
  return box;
}

// нормаль пластины по порядку обхода треугольников: у зеркала это точнее
// среднего по вершинам, потому что вершины там сглажены с рамкой.
function plateNormal(mesh) {
  const pos = mesh.getVerticesData(BABYLON.VertexBuffer.PositionKind);
  const idx = mesh.getIndices();
  const n = new BABYLON.Vector3();
  if (!pos || pos.length < 9) return null;
  const get = (i, out) => {
    out.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
    return BABYLON.Vector3.TransformCoordinates(out, _mB);
  };
  if (idx && idx.length >= 3) {
    for (let t = 0; t + 2 < idx.length; t += 3) {
      const a = get(idx[t], _v0), b = get(idx[t + 1], _v1), c = get(idx[t + 2], _v2);
      b.subtractToRef(a, _v0);
      c.subtractToRef(a, _v1);
      BABYLON.Vector3.CrossToRef(_v0, _v1, _cr);
      n.addInPlace(_cr);
    }
  } else {
    const nrm = mesh.getVerticesData(BABYLON.VertexBuffer.NormalKind);
    if (!nrm) return null;
    for (let i = 0; i < pos.length; i += 3) n.addInPlace(new BABYLON.Vector3(nrm[i], nrm[i + 1], nrm[i + 2]));
  }
  const len = n.length();
  if (len < 1e-7) return null;
  n.scaleInPlace(1 / len);
  return { n, area: len / 2 };
}

// Стекло ищем геометрией, а не именем: в auto/car.glb это примитив 6
// передней двери (материал siyah.001 общий с дверью, имя у примитива
// не зеркальное). Признаки: маленькая плоская пластина, смотрит назад,
// висит сбоку в передней половине кузова на высоте двери.
function findMirrorPlates(root, meshes) {
  const invRoot = BABYLON.Matrix.Invert(root.getWorldMatrix());
  const body = resetAabb({ x: [0, 0], y: [0, 0], z: [0, 0] });
  const box = { x: [0, 0], y: [0, 0], z: [0, 0] };
  for (const m of meshes) {
    fillAabb(m, toCarSpace(invRoot, m), body);
  }
  const hw = Math.max(Math.abs(body.x[0]), Math.abs(body.x[1]));
  const h = body.y[1] - body.y[0], l = body.z[1] - body.z[0];
  if (!(hw > 0.3) || !(h > 0.3) || !(l > 1)) return [];

  const found = { "-1": null, "1": null };
  for (const m of meshes) {
    resetAabb(box);
    fillAabb(m, toCarSpace(invRoot, m), box);
    const cx = (box.x[0] + box.x[1]) / 2, cy = (box.y[0] + box.y[1]) / 2, cz = (box.z[0] + box.z[1]) / 2;
    if (Math.abs(cx) < hw * 0.72) continue;                       // не сбоку
    if (cy < body.y[0] + h * 0.12 || cy > body.y[0] + h * 0.88) continue;
    if (cz > body.z[0] + l * 0.5 || cz < body.z[0] + l * 0.04) continue;
    if (box.x[1] - box.x[0] > 0.6 || box.y[1] - box.y[0] > 0.6 || box.z[1] - box.z[0] > 0.6) continue;

    const plate = plateNormal(m);
    if (!plate || plate.area < 0.004 || plate.area > 0.25) continue;
    if (Math.abs(BABYLON.Vector3.Dot(plate.n, MIRROR_BACK)) < 0.7) continue;

    // плоскость: среднеквадратичное расстояние вершин до неё. У настоящего
    // стекла 0.001 м, у любой кривой детали кузова — сантиметры.
    const pos = m.getVerticesData(BABYLON.VertexBuffer.PositionKind);
    const idx = m.getIndices();
    const count = pos.length / 3;
    const c = BABYLON.Vector3.Zero();
    for (let i = 0; i < count; i++) {
      _v0.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
      c.addInPlace(BABYLON.Vector3.TransformCoordinates(_v0, _mB));
    }
    c.scaleInPlace(1 / count);
    let acc = 0;
    for (let i = 0; i < count; i++) {
      _v0.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
      BABYLON.Vector3.TransformCoordinatesToRef(_v0, _mB, _v1);
      _v1.subtractInPlace(c);
      const d = BABYLON.Vector3.Dot(_v1, plate.n);
      acc += d * d;
    }
    if (Math.sqrt(acc / count) > 0.006) continue;

    const side = cx < 0 ? "-1" : "1";
    if (!found[side] || found[side].area < plate.area) found[side] = { mesh: m, normal: plate.n, center: c, area: plate.area };
  }
  // Запасной путь для моделей (например, Lada Granta), где стекло
  // зеркала — отдельный меш с материалом mirror, но по геометрии не проходит
  // проверку плоскости/габаритов выше. Берём боковые меши с материалом mirror
  // и центром стекла, как в основном пути.
  if (!found["-1"] || !found["1"]) {
    for (const m of meshes) {
      if (found["-1"] && found["1"]) break;
      const mt = Array.isArray(m.material) ? m.material[0] : m.material;
      const mtName = (mt && mt.name) || "";
      const nm = m.name || "";
      if (!/^mirror$/i.test(mtName) && !/_mir(_|$)/i.test(nm)) continue;
      resetAabb(box);
      fillAabb(m, toCarSpace(invRoot, m), box);
      const cx = (box.x[0] + box.x[1]) / 2;
      if (Math.abs(cx) < hw * 0.72) continue;   // салонное/центральное не берём
      const side = cx < 0 ? "-1" : "1";
      if (found[side]) continue;
      const pos = m.getVerticesData(BABYLON.VertexBuffer.PositionKind);
      if (!pos || pos.length < 9) continue;
      const count = pos.length / 3;
      const c = BABYLON.Vector3.Zero();
      for (let i = 0; i < count; i++) {
        _v0.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
        c.addInPlace(BABYLON.Vector3.TransformCoordinates(_v0, _mB));
      }
      c.scaleInPlace(1 / count);
      found[side] = { mesh: m, normal: MIRROR_BACK.clone(), center: c, area: 0.01 };
    }
  }
  // ── Салонное зеркало: небольшая плоская пластина по центру в верхней
  // части салона, смотрит назад. У Гранты это отдельный меш bbmgranta_intmirror,
  // у X55/Логана — примитив материала mirror внутри кузова, у Логана 2 —
  // пластина материала siyah.001 в bodyshell. Поэтому ищем и по материалу,
  // и по геометрии (плоскость + нормаль назад + центр по X).
  let foundInt = null;
  for (const m of meshes) {
    if (found["-1"] && found["-1"].mesh === m) continue;
    if (found["1"] && found["1"].mesh === m) continue;
    resetAabb(box);
    fillAabb(m, toCarSpace(invRoot, m), box);
    const cx = (box.x[0] + box.x[1]) / 2;
    const cy = (box.y[0] + box.y[1]) / 2;
    const cz = (box.z[0] + box.z[1]) / 2;
    const bw = box.x[1] - box.x[0], bh = box.y[1] - box.y[0], bd = box.z[1] - box.z[0];
    if (Math.abs(cx) > hw * 0.35) continue;
    if (cy < body.y[0] + h * 0.45) continue;
    if (cz < body.z[0] + l * 0.15 || cz > body.z[0] + l * 0.55) continue;
    if (bw < 0.12 || bw > 0.45 || bh < 0.025 || bh > 0.22 || bd > 0.14) continue;
    const mt = Array.isArray(m.material) ? m.material[0] : m.material;
    const matName = (mt && mt.name) || "";
    const nm = m.name || "";
    const isMirrorMat = /^mirror$/i.test(matName) || /_mir(_|$)/i.test(nm) || /intmirror|rearview|interior.*mirror/i.test(nm);
    const plate = plateNormal(m);
    if (!plate) continue;
    const dotBack = Math.abs(BABYLON.Vector3.Dot(plate.n, MIRROR_BACK));
    if (dotBack < 0.55) continue;
    if (plate.area < 0.004 || plate.area > 0.25) continue;
    if (!isMirrorMat && plate.area < 0.008) continue;
    // Плоскостность: у пластины стекла разброс минимальный. Для готового
    // материала mirror допускаем чуть больший разброс (в меш может входить
    // рамка/корпус), для обычного материала — только реально плоская деталь.
    const pos = m.getVerticesData(BABYLON.VertexBuffer.PositionKind);
    const count = pos ? pos.length / 3 : 0;
    if (!count) continue;
    const c = BABYLON.Vector3.Zero();
    for (let i = 0; i < count; i++) {
      _v0.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
      c.addInPlace(BABYLON.Vector3.TransformCoordinates(_v0, _mB));
    }
    c.scaleInPlace(1 / count);
    let acc = 0;
    for (let i = 0; i < count; i++) {
      _v0.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
      BABYLON.Vector3.TransformCoordinatesToRef(_v0, _mB, _v1);
      _v1.subtractInPlace(c);
      const d = BABYLON.Vector3.Dot(_v1, plate.n);
      acc += d * d;
    }
    const rms = Math.sqrt(acc / count);
    if (!isMirrorMat && rms > 0.03) continue;
    const score = (isMirrorMat ? 10 : 0) + dotBack + (isMirrorMat ? 0 : 2 - rms * 20);
    if (!foundInt || score > foundInt.score) {
      foundInt = { mesh: m, normal: plate.n, center: c, area: plate.area, score, isInterior: true };
    }
  }
  if (!MIRROR_INTERIOR_ENABLED) foundInt = null;
  const res = [found["-1"], found["1"]].filter(Boolean);
  if (foundInt) res.push(foundInt);
  return res;
}

// Прицепка/отцепка RTT от конвейера. Пустого renderList недостаточно:
// текстура в scene.customRenderTargets всё равно биндится и чистится каждый
// кадр (2×2048² вхолостую снаружи). Поэтому в неактиве убираем её из списка
// целиком — GPU-работы ноль, разрешение 2048 при этом не трогаем.
function mirrorAttachTex(e) {
  e.tex.activeCamera = e.cam;
  e.tex.renderList = mirrorList || MIRROR_NONE;
  if (scene.customRenderTargets.indexOf(e.tex) < 0) scene.customRenderTargets.push(e.tex);
}
function mirrorDetachTex(e) {
  e.tex.renderList = MIRROR_NONE;
  const i = scene.customRenderTargets.indexOf(e.tex);
  if (i >= 0) scene.customRenderTargets.splice(i, 1);
}
// Очередь обновления зеркал: три RTT (левое, правое, салонное) не рендерятся
// все каждый кадр. За кадр обновляется одно зеркало (round-robin), остальные
// показывают последнюю готовую текстуру; при простое всё отключается выше.
// Так добавление салонного зеркала не увеличивает среднюю нагрузку: ~1 проход
// сцены на кадр вместо 2–3. При входе в салон/пробуждении/смене настроек
// принудительно обновляем все зеркала сразу.
let mirrorForceAll = true;
let mirrorSchedIdx = 0;
function mirrorSetPipeline(list) {
  const want = new Set(list.map(e => e.tex));
  for (let i = scene.customRenderTargets.length - 1; i >= 0; i--) {
    const t = scene.customRenderTargets[i];
    let mine = false;
    for (const e of mirrorEntries) if (e.tex === t) { mine = true; break; }
    if (mine && !want.has(t)) scene.customRenderTargets.splice(i, 1);
  }
  for (const e of list) {
    e.tex.activeCamera = e.cam;
    e.tex.renderList = mirrorList || MIRROR_NONE;
    if (scene.customRenderTargets.indexOf(e.tex) < 0) scene.customRenderTargets.push(e.tex);
  }
}

// список мешей для RTT. Пересобираем на месте и только когда сцена изменилась:
// присваивание нового массива заставляет RTT помечать submesh как
// загрязнённые, а это лишняя пересборка шейдеров.
function refreshMirrorList(force) {
  if (!mirrorEntries.length) return;
  const all = scene.meshes;
  if (!force && all.length === mirrorListed) return;
  mirrorListed = all.length;
  if (!mirrorList) {
    mirrorList = [];
    for (const e of mirrorEntries) if (mirrorActive) e.tex.renderList = mirrorList;
  }
  // В X-ray-режиме кузов становится полупрозрачным (xrayMat), и в отражении
  // зеркал появляются его призрачные части. В зеркалах на это время убираем
  // кузов совсем — остаётся чистый вид мира.
  const hideCarInMirror = (typeof xrayOn !== "undefined" && xrayOn);
  mirrorList.length = 0;
  for (const m of all) {
    if (mirrorPlates.has(m)) continue;   // стекло в своё отражение не рисуем
    if (m.metadata && m.metadata.mirror === false) continue;   // дальний фон/декор — мимо зеркал
    if (mirrorNearMeshes && mirrorNearMeshes.has(m)) continue;  // корпус зеркала/близкие детали
    if (hideCarInMirror && mirrorCarMeshes && mirrorCarMeshes.has(m)) continue;
    // В отражениях рисуем весь кузов целиком: в боковых зеркалах виден борт
    // и корма машины, в салонном — задние сиденья/стойки/крыша. Стекло самого
    // зеркала и близкие к камере детали по-прежнему исключены выше.
    mirrorList.push(m);
  }
}

function setMirrorsActive(on) {
  const want = !!on && mirrorEntries.length > 0;
  if (want === mirrorActive) return;
  mirrorActive = want;
  // смена режима — это всегда движение: сбрасываем паузу простоя
  mirrorIdlePaused = false; mirrorIdleSig = null; mirrorIdleFrames = 0;
  if (mirrorActive) { refreshMirrorList(true); mirrorForceAll = true; mirrorSchedIdx = 0; }
  for (const e of mirrorEntries) {
    if (mirrorActive) {
      e.mesh.material = e.mat;
      // цвет вершин стекла в glTF задан чёрным — с ним отражение гаснет
      e.mesh.useVertexColors = false;
      e.mesh.isVisible = true;
      // setGlassOff гасит всё с «glass» в имени: наше стекло из салона
      // видеть обязано
      if (Array.isArray(glassOff)) {
        const i = glassOff.indexOf(e.mesh);
        if (i >= 0) glassOff.splice(i, 1);
      }
      // Рендер могут выключить из окна зеркал — тогда не прицепляем.
      if (mirrorRenderEnabled) mirrorAttachTex(e);   // обратно в конвейер: список + камера + renderList
    } else {
      e.mesh.material = e.srcMat;
      e.mesh.useVertexColors = e.srcVC;
      mirrorDetachTex(e);   // из конвейера целиком, а не пустым списком
    }
  }
}

// ── пауза зеркал на простое ─────────────────────────────────────────
// Стоящая машина + неподвижная камера + тихие поворотники = картинка
// в зеркалах пиксель в пиксель та же. Тогда отцепляем RTT из конвейера:
// ни математики, ни двух рендеров сцены — ноль ватт. Первое же изменение
// (кузов, регулировка, крутилки, X-ray) будит обратно.
// Два кадра грейса после пробуждения — чтобы картинка успела обновиться.
let mirrorIdlePaused = false;
let mirrorIdleSig = null;
let mirrorIdleFrames = 0;
// Ручной выключатель рендера из окна зеркал (для замера FPS без них).
// В отличие от паузы простоя — стоит, пока пользователь не включит обратно.
let mirrorRenderEnabled = true;
function setMirrorRenderEnabled(on) {
  mirrorRenderEnabled = !!on;
  mirrorIdleSig = null; mirrorIdleFrames = 0;
  if (!mirrorRenderEnabled) {
    for (const e of mirrorEntries) mirrorDetachTex(e);
    mirrorIdlePaused = true;
  } else {
    mirrorIdlePaused = false;
    if (mirrorActive) {
      for (const e of mirrorEntries) mirrorAttachTex(e);
      refreshMirrorList(true);
      mirrorForceAll = true;
    }
  }
}
// Аспект буфера движка (= аспект канваса): его же делят камеры зеркал,
// поэтому горизонталь их FOV жмётся им же.
function mirrorAspect() {
  try {
    const eng = scene.getEngine();
    const w = eng.getRenderWidth(), h = eng.getRenderHeight();
    if (w > 0 && h > 0) return w / h;
  } catch (e) {}
  return 1;
}
function mirrorStateSig() {
  const p = CAR.root.position;
  let s = p.x.toFixed(4) + "," + p.y.toFixed(4) + "," + p.z.toFixed(4)
    + "|" + CAR.yaw.toFixed(5)
    // поворотники в зеркалах не рисуются (кузов вырезан, кроме дверей),
    // поэтому их фаза пробуждение не триггерит
    + "|" + MIRROR_RES + "," + MIRROR_VIEW_DEG
    // ресайз окна меняет покрытие RTT — будимся и под него
    + "|" + mirrorAspect().toFixed(3)
    // смена дня/ночи меняет свет и фон — зеркала должны перерисоваться
    + "|" + (typeof timeOfDay !== "undefined" ? timeOfDay : "day");
  // Наклон кузова (клевок/крен) меняет положение дверей и стёкол в зеркалах:
  // пока подвеска качается, RTT должен обновляться каждый кадр без паузы.
  try {
    if (typeof CAR !== "undefined" && CAR) {
      s += "|" + ((CAR.bodyPitch || 0).toFixed(5)) + "," + ((CAR.bodyRoll || 0).toFixed(5));
    }
  } catch (e) {}
  try { s += "|" + ((typeof xrayOn !== "undefined" && xrayOn) ? 1 : 0); } catch (e) {}
  s += "|" + scene.meshes.length;
  for (const e of mirrorEntries) s += "|" + e.yaw.toFixed(4) + "," + e.pitch.toFixed(4);
  return s;
}

// Направление взгляда камеры зеркала в системе кузова. В нулях — строго
// назад вдоль кузова (+Z): yaw крутит вокруг вертикали (← →, минус — влево),
// pitch — вверх/вниз (минус — вниз). Считается один раз (сетап) и при каждой
// смене регулировки — в кадре только перенос в мир. Глаз и нормаль стекла
// тут не участвуют вообще.
function mirrorSolveDir(e) {
  const y = e.yaw, p = e.pitch;
  const cp = Math.cos(p);
  _v1.set(Math.sin(y) * cp, Math.sin(p), Math.cos(y) * cp);
  _v1.normalize();
  e.dirLocal.copyFrom(_v1);
}
function mirrorRefreshDirs() {
  for (const e of mirrorEntries) mirrorSolveDir(e);
  mirrorForceAll = true;
}
function mirrorOnXrayChanged() {
  mirrorForceAll = true;
  if (mirrorActive) refreshMirrorList(true);
}

function tickMirrors() {
  if (!mirrorActive || !mirrorEntries.length) return;
  if (!mirrorRenderEnabled) return;   // выключены из настроек: стоят отцепленными, делать нечего
  const sig = mirrorStateSig();
  if (sig === mirrorIdleSig) {
    mirrorIdleFrames++;
    if (mirrorIdleFrames >= 2) {
      if (!mirrorIdlePaused) {
        for (const e of mirrorEntries) mirrorDetachTex(e);
        mirrorIdlePaused = true;
      }
      return;   // простой: и математику, и рендеры RTT пропускаем
    }
  } else {
    mirrorIdleSig = sig;
    mirrorIdleFrames = 0;
    if (mirrorIdlePaused) {
      for (const e of mirrorEntries) mirrorAttachTex(e);
      refreshMirrorList(true);
      mirrorForceAll = true;
      mirrorIdlePaused = false;
    }
  }
  const root = CAR.root;
  // Камера зеркала и матрица отражения считаются от узла кузова (bodyNode):
  // он наклоняется при разгоне/торможении и в поворотах, поэтому отражение
  // дверей/стёкол и направление взгляда совпадают с кузовом в этом же кадре.
  root.computeWorldMatrix(true);
  let wm = root.getWorldMatrix();
  if (CAR.bodyNode) {
    CAR.bodyNode.computeWorldMatrix(true);
    wm = CAR.bodyNode.getWorldMatrix();
  }
  // Узкий экран: горизонталь зеркальных камер ужата аспектом, фиксированного
  // запаса не хватает на любой аспект. Расширяем FOV на 1/min(1,aspect) —
  // тогда покрытие по горизонтали всегда как у базового, и выборка шейдера
  // не уходит за край текстуры. На широком экране множитель 1 — как было.
  {
    const asp = mirrorAspect() || 1;
    for (const e of mirrorEntries) {
      const need = Math.tan(mirrorEntryViewDeg(e) * Math.PI / 360) * MIRROR_FOV_MARGIN / Math.min(1, asp);
      const want = Math.min(140 * Math.PI / 180, Math.max(15 * Math.PI / 180, 2 * Math.atan(need)));
      if (Math.abs(e.cam.fov - want) > 1e-4) e.cam.fov = want;
    }
  }
  for (const e of mirrorEntries) {
    // точка стекла и направление — константы кузова: в мир одним преобразованием.
    // Камера стоит почти в стекле (фиксированные 0.3 м впереди по взгляду,
    // со стороны водителя) и смотрит точно в центр стекла: пятно стекла всегда
    // в центре кадра, широкое поле тянется spread-развёрткой в шейдере.
    BABYLON.Vector3.TransformCoordinatesToRef(e.gptLocal, wm, _pt);
    BABYLON.Vector3.TransformNormalToRef(e.dirLocal, wm, _v2);
    _v2.normalize();
    e.cam.position.copyFrom(_pt);
    e.cam.position.addInPlace(_v2.scale(-MIRROR_CAM_OFFSET));
    // обзор — напрямую через rotation, как у камеры салона: setTarget здесь
    // не даёт верной матрицы вида. _v2 — направление взгляда (единичное).
    e.cam.rotation.set(
      Math.atan2(-_v2.y, Math.hypot(_v2.x, _v2.z)),
      Math.atan2(_v2.x, _v2.z), 0);
    // матрица проекции для шейдера — ровно та, которой отрендерится RTT,
    // поэтому рассинхрона между текстурой и развёрткой нет по построению.
    // Порядок как у движка (view.multiply(projection)): A.multiply(B) в
    // Babylon даёт применение B после A.
    e.cam.getViewMatrix().multiplyToRef(e.cam.getProjectionMatrix(), _refl);
    e.m4.copyFrom(_refl);
    e.mat.setMatrix("reflectionMatrix", e.m4);
    // след центра стекла в NDC — центр выборки
    BABYLON.Vector3.TransformCoordinatesToRef(_pt, _refl, _fuv);
    e.fv.copyFrom(_fuv);
    e.mat.setVector3("foot", e.fv);
  }
  refreshMirrorList(false);
  // Планировщик RTT: после принудительного полного кадра — по одному зеркалу
  // за кадр по кругу.
  if (mirrorForceAll) {
    mirrorForceAll = false;
    mirrorSetPipeline(mirrorEntries);
  } else {
    const n = mirrorEntries.length;
    const idx = mirrorSchedIdx % n;
    mirrorSchedIdx = (idx + 1) % n;
    mirrorSetPipeline([mirrorEntries[idx]]);
  }
}

function setupMirrors(opts) {
  if (mirrorEntries.length) return;
  const root = opts.root;
  const plates = findMirrorPlates(root, opts.meshes);
  if (!plates.length) {
    console.warn("mirror.js: зеркала в модели не найдены");
    return;
  }
  mirrorPlates = new Set();
  // Разбираем кузов: в зеркалах оставляем только двери (паттерн doors
  // из конфига модели — по имени меша или любого родителя, лоадер режет
  // геометрию на примитивы).
  // Внутренняя обшивка дверей тоже попадёт, но она отвернута от камер
  // (односторонние материалы) и в отражениях не видна.
  mirrorCarMeshes = new Set(opts.meshes);
  mirrorDoorKeep = new Set();
  const doorRx = new RegExp(
    (typeof CAR_MODEL !== "undefined" && CAR_MODEL && CAR_MODEL.doors) || "door_", "i");
  for (const m of opts.meshes) {
    let c = m;
    while (c) {
      if (doorRx.test(c.name || "")) { mirrorDoorKeep.add(m); break; }
      c = c.parent;
    }
  }
  plates.forEach((p, i) => {
    const side = p.isInterior ? "interior" : (p.center.x < 0 ? "right" : "left");
    // широкоугольная камера зеркала: направление считается один раз
    // (и при регулировке), в кадре только перенос констант кузова в мир
    const cam = new BABYLON.UniversalCamera("mirrorCam_" + side, BABYLON.Vector3.Zero(), scene);
    cam.fov = 0.5;   // перезапишет applyMirrorView() ниже
    cam.minZ = 0.1;
    cam.maxZ = 300;

    // Без мипмапов: их генерация каждый кадр в 2048 (×2 зеркала) — чистая
    // пропускная способность в тепло. Трилинейный без мипов невозможен,
    // поэтому пара — билинейный фильтр (зеркала мелкие, всё равно давит).
    // Салонное зеркало рендерим в пониженном разрешении (до 512), оно мелкое
    // и не требует полного размера боковых.
    const res = side === "interior" ? Math.min(MIRROR_RES, 512) : MIRROR_RES;
    const tex = makeMirrorTex("mirrorTex_" + side, cam, res);
    tex.renderList = MIRROR_NONE;

    const mat = new BABYLON.ShaderMaterial("mirrorMat_" + side, scene,
      { vertex: "flatMirror", fragment: "flatMirror" },
      {
        attributes: ["position", "uv"],
        uniforms: ["world", "worldViewProjection", "reflectionMatrix", "spread", "foot", "edgeColor"],
        samplers: ["mirrorSampler"],
      });
    mat.setTexture("mirrorSampler", tex);
    mat.setFloat("spread", 1);
    mat.setVector3("foot", BABYLON.Vector3.Zero());
    mat.setColor3("edgeColor", new BABYLON.Color3(0.02, 0.02, 0.03));
    // стекло модели одностороннее и смотрит назад, поэтому в салоне мы видим
    // его изнанку — шейдер обязан рисоваться с обеих сторон
    mat.backFaceCulling = false;

    mirrorPlates.add(p.mesh);
    const entry = {
      mesh: p.mesh, tex, mat, cam,
      srcMat: p.mesh.material, srcVC: p.mesh.useVertexColors,
      side,
      res,
      center: p.center.clone(),
      gptLocal: p.center.clone(), dirLocal: new BABYLON.Vector3(0, 0, 1),
      glassHalf: 0.09,   // половина ширины стекла в кузове, м (замер ниже)
      // свои объекты под uniform-ы: общие темпы на всех записях приводили к
      // тому, что оба зеркала семплировали по матрице последнего (левого)
      m4: new BABYLON.Matrix(), fv: new BABYLON.Vector3(),
      yaw: side === "interior" ? 0 : mirrorDefault(side).yaw,
      pitch: side === "interior" ? 0 : mirrorDefault(side).pitch,
    };
    // RTT в конвейер не кладём: прицепит setMirrorsActive при входе в салон.
    // Иначе движок чистил бы 2×2048² каждый кадр даже снаружи.
    mirrorEntries.push(entry);
    mirrorSolveDir(entry);
  });
  // Замеряем стекла в кузове: половина ширины нужна связке угол→spread→FOV.
  {
    root.computeWorldMatrix(true);
    const invR = BABYLON.Matrix.Invert(root.getWorldMatrix());
    const gb = resetAabb({ x: [0, 0], y: [0, 0], z: [0, 0] });
    for (const e of mirrorEntries) {
      resetAabb(gb);
      fillAabb(e.mesh, toCarSpace(invR, e.mesh), gb);
      const w = Math.max(gb.x[1] - gb.x[0], gb.y[1] - gb.y[0]) / 2;
      if (w > 0.02 && w < 1) e.glassHalf = w;
    }
  }
  applyMirrorView();
  // Вырезаем ровно те детали, что перекрывают обзор: из точки камеры
  // трассируем сетку лучей через зону стекла; всё своё, во что упёрлись
  // в пределах полметра за стеклом, — из отражений вон (корпус зеркала,
  // кромка двери вокруг стекла). Остальное железо и мир остаются видимыми.
  mirrorNearMeshes = new Set();
  {
    const carSet = new Set(opts.meshes);
    root.computeWorldMatrix(true);
    const rwm = root.getWorldMatrix();
    for (const m of carSet) m.computeWorldMatrix(true);
    const upW = new BABYLON.Vector3(0, 1, 0);
    for (const e of mirrorEntries) {
      const gw = BABYLON.Vector3.TransformCoordinates(e.gptLocal, rwm);
      // направление — то же, что увидит камера: точка камеры на нём же
      const dout = BABYLON.Vector3.TransformNormal(e.dirLocal, rwm);
      dout.normalize();
      const campos = gw.subtract(dout.scale(MIRROR_CAM_OFFSET));
      const cg = BABYLON.Vector3.Distance(campos, gw);
      // базис в плоскости стекла для сетки лучей
      const lat = BABYLON.Vector3.Cross(dout, upW);
      if (lat.lengthSquared() < 1e-6) lat.set(1, 0, 0);
      lat.normalize();
      const ver = BABYLON.Vector3.Cross(lat, dout);
      ver.normalize();
      const offs = [[0, 0]];
      for (let k = 0; k < 4; k++) {
        const a = k / 4 * Math.PI * 2;
        offs.push([Math.cos(a) * 0.03, Math.sin(a) * 0.03]);
      }
      for (const [oa, ob] of offs) {
        const tgt = gw.add(lat.scale(oa)).add(ver.scale(ob));
        const dir = tgt.subtract(campos);
        dir.normalize();
        const ray = new BABYLON.Ray(campos.clone(), dir.clone(), cg + 0.6);
        const hits = scene.multiPickWithRay(ray, () => true) || [];
        for (const h of hits) {
          const m = h.pickedMesh;
          if (m && carSet.has(m) && !mirrorPlates.has(m) && h.distance < cg + 0.6)
            mirrorNearMeshes.add(m);
        }
      }
    }
  }
  // Корпус боковых зеркал (не стекло): небольшие детали рядом со стеклом.
  // В X-ray-режиме их не делаем прозрачными, иначе они накладываются на
  // отражение и выглядят как полупрозрачные части перед зеркалом.
  mirrorHousingMeshes = new Set();
  {
    root.computeWorldMatrix(true);
    const invR = BABYLON.Matrix.Invert(root.getWorldMatrix());
    const hb = resetAabb({ x: [0, 0], y: [0, 0], z: [0, 0] });
    for (const e of mirrorEntries) {
      if (e.side === "interior") continue;
      const c = e.center;
      for (const m of opts.meshes) {
        if (mirrorPlates.has(m)) continue;
        resetAabb(hb);
        fillAabb(m, toCarSpace(invR, m), hb);
        const sx = hb.x[1] - hb.x[0], sy = hb.y[1] - hb.y[0], sz = hb.z[1] - hb.z[0];
        if (sx > 0.45 || sy > 0.45 || sz > 0.45) continue;
        const dx = (hb.x[0] + hb.x[1]) / 2 - c.x;
        const dy = (hb.y[0] + hb.y[1]) / 2 - c.y;
        const dz = (hb.z[0] + hb.z[1]) / 2 - c.z;
        if (dx * dx + dy * dy + dz * dz < 0.22 * 0.22) mirrorHousingMeshes.add(m);
      }
    }
  }
  refreshMirrorList(true);
  setMirrorsActive(CAR.mode === 1);
}

function disposeMirrors() {
  for (const e of mirrorEntries) {
    e.mesh.material = e.srcMat;
    e.mesh.useVertexColors = e.srcVC;
    e.mat.dispose();
    e.tex.dispose();
    e.cam.dispose();
  }
  mirrorEntries = [];
  mirrorPlates = null;
  mirrorNearMeshes = null;
  mirrorHousingMeshes = null;
  mirrorList = null;
  mirrorListed = -1;
  mirrorActive = false;
  mirrorForceAll = true;
  mirrorSchedIdx = 0;
}

// ── крутилки из окна зеркал (index.html) ────────────────────────────────
// Значения для подписи в окне.
function mirrorTunables() {
  return {
    res: MIRROR_RES,
    fovDeg: Math.round(MIRROR_VIEW_DEG),
    msaa: MIRROR_SAMPLES,
  };
}
// Общая заготовка RTT зеркала: без мипмапов, билинейка, MSAA по MIRROR_SAMPLES.
function makeMirrorTex(name, cam, res) {
  const tex = new BABYLON.RenderTargetTexture(name, res || mirrorRes(), scene, false);
  tex.activeCamera = cam;
  tex.wrapU = BABYLON.Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE;
  tex.samplingMode = BABYLON.Texture.BILINEAR_SAMPLINGMODE;
  tex.anisotropicFilteringLevel = MIRROR_ANISO;
  tex.samples = MIRROR_SAMPLES;
  // Фон RTT = фон сцены (день/ночь): небо-купол в зеркальный рендер не попадает,
  // поэтому именно этот цвет виден в отражении над горизонтом.
  const sc = scene.clearColor;
  tex.clearColor = sc
    ? new BABYLON.Color4(sc.r, sc.g, sc.b, 1)
    : new BABYLON.Color4(0.55, 0.72, 0.94, 1);
  tex.renderList = MIRROR_NONE;
  return tex;
}
// Обновить фон существующих зеркал при смене дня/ночи (вызывает index.html).
function setMirrorClearColor() {
  const sc = scene.clearColor;
  if (!sc) return;
  for (const e of mirrorEntries) {
    if (e.tex) e.tex.clearColor = new BABYLON.Color4(sc.r, sc.g, sc.b, 1);
  }
}
// Пересоздание текстур с текущими RES+SAMPLES (смена разрешения или сглаживания).
// Короткий фриз: таргеты 1024–4096² ×2 пересоздаются целиком.
function recreateMirrorTex() {
  for (const e of mirrorEntries) {
    const old = e.tex;
    const oi = scene.customRenderTargets.indexOf(old);
    if (oi >= 0) scene.customRenderTargets.splice(oi, 1);
    const res = e.side === "interior" ? Math.min(MIRROR_RES, 512) : MIRROR_RES;
    const tex = makeMirrorTex(old.name, e.cam, res);
    e.tex = tex;
    e.mat.setTexture("mirrorSampler", tex);
    // снаружи и при выключенном рендере — остаётся отцепленной
    if (mirrorActive && mirrorRenderEnabled) mirrorAttachTex(e);
    try { old.dispose(); } catch (err) {}
  }
  refreshMirrorList(true);
  mirrorForceAll = true;
}
// Видимый угол V задаёт spread (угол = spread × угловой размер стекла),
// а FOV лишь подгоняется под конус выборки, чтобы тексели не тратились
// впустую и не было clamp-мазни по краям. Формулы — обращение школьной
// развёртки шейдера: tan(V/2) = spread·tan α; FOV = V × запас.
// Это базовый FOV под широкий экран; под узкий tickMirrors расширяет его
// ещё на 1/min(1,aspect), иначе шейдер уходит за [0,1] и clamp тянет край.
// Салонное зеркало шире боковых: в него должно влезать больше заднего
// обзора (как в широкоугольном зеркале), при том же ползунке «Обзор».
const MIRROR_INTERIOR_VIEW_K = 1.75;
const MIRROR_INTERIOR_VIEW_MAX = 72;
function mirrorEntryViewDeg(e) {
  const v = (e && e.side === "interior")
    ? Math.min(MIRROR_INTERIOR_VIEW_MAX, MIRROR_VIEW_DEG * MIRROR_INTERIOR_VIEW_K)
    : MIRROR_VIEW_DEG;
  return v;
}
function applyMirrorView() {
  for (const e of mirrorEntries) {
    const halfV = mirrorEntryViewDeg(e) * Math.PI / 360;
    const tanHalfV = Math.tan(halfV);
    const fov = Math.min(140 * Math.PI / 180, Math.max(15 * Math.PI / 180,
      2 * Math.atan(tanHalfV * MIRROR_FOV_MARGIN)));
    const alpha = Math.atan((e.glassHalf || 0.09) / MIRROR_CAM_OFFSET);
    const spread = tanHalfV / Math.tan(alpha);
    e.cam.fov = fov;
    e.mat.setFloat("spread", spread);
  }
}
function setMirrorFovDeg(deg) {
  MIRROR_VIEW_DEG = Math.min(60, Math.max(12, Math.round(deg)));
  applyMirrorView();
}
// Разрешение: текстуру проще пересоздать, чем тянуть. Состояние зеркал
// (вкл/выкл, список мешей) сохраняется.
function setMirrorRes(res) {
  res = Math.max(64, Math.round(res));
  if (res === MIRROR_RES) return;
  MIRROR_RES = res;
  recreateMirrorTex();
}
// Сглаживание: только степени двойки (1 = выкл). Ползунок шлёт индекс,
// но принимаем и сэмплы напрямую — чужие значения снапим к ближайшим.
function setMirrorSamples(s) {
  s = Math.round(s);
  if (!MIRROR_SAMPLE_STEPS.includes(s)) {
    let best = MIRROR_SAMPLE_STEPS[0];
    for (const v of MIRROR_SAMPLE_STEPS) if (Math.abs(v - s) < Math.abs(best - s)) best = v;
    s = best;
  }
  if (s === MIRROR_SAMPLES) return;
  MIRROR_SAMPLES = s;
  recreateMirrorTex();
}

mirrorTick = tickMirrors;
