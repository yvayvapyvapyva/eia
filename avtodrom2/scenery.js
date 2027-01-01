/*
 * scenery.js — антураж вокруг площадки: трава за забором, деревья,
 * дорожные знаки, столбы освещения и дальние силуэты зданий.
 *
 * Подключается классическим <script> после map.js (делит глобальную
 * лексическую область: scene, BABYLON, mapMeshes, addShadowCaster,
 * freezeStatic, mergeStaticGroup). В редактор карты не входит.
 *
 * Всё статичное и дешёвое для телефона:
 *   — деревья: два меша + thin instances (2–3 draw call на все деревья);
 *   — трава: 5 плоскостей с общей PBR-текстурой;
 *   — столбы/знаки: несколько небольших мешей;
 *   — дальние здания помечены mirror:false и в зеркала не рисуются.
 */

(function () {
  'use strict';
  if (typeof scene === 'undefined' || typeof BABYLON === 'undefined') return;

  // Детерминированный ГПСЧ: антураж одинаковый при каждом запуске.
  let seed = 20260101;
  const rnd = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const rand = (a, b) => a + (b - a) * rnd();

  const register = (mesh, opts) => {
    if (!mesh) return mesh;
    opts = opts || {};
    mesh.metadata = Object.assign({ scenery: true }, mesh.metadata || {}, opts.metadata || {});
    if (opts.shadow) addShadowCaster(mesh);
    if (opts.freeze !== false) freezeStatic(mesh);
    if (typeof mapMeshes !== 'undefined') mapMeshes.add(mesh);
    return mesh;
  };

  // ── Трава/грунт за забором ─────────────────────────────────────────
  // Забор площадки (default-map.js): x -3..62, z -27..45, с вырезом
  // x 27..62, z -27..-17. Кладём траву вокруг этого контура.
  {
    const grassMat = new BABYLON.PBRMaterial('grassMat', scene);
    const grassTex = new BABYLON.Texture('textures/grass_albedo.webp', scene);
    grassTex.wrapU = grassTex.wrapV = BABYLON.Texture.WRAP_ADDRESSMODE;
    grassTex.anisotropicFilteringLevel = (typeof QUALITY !== 'undefined' && QUALITY === 'high') ? 4 : 2;
    grassTex.updateSamplingMode(BABYLON.Texture.TRILINEAR_SAMPLINGMODE);
    grassMat.albedoTexture = grassTex;
    grassMat.albedoColor = new BABYLON.Color3(0.78, 0.80, 0.72);
    grassMat.metallic = 0;
    grassMat.roughness = 0.96;
    grassMat.environmentIntensity = 0.25;

    const TILE_M = 4;
    function grassPatch(x0, x1, z0, z1) {
      const w = x1 - x0, h = z1 - z0;
      const g = BABYLON.MeshBuilder.CreateGround('grass', { width: w, height: h, subdivisions: 1 }, scene);
      g.position.set((x0 + x1) / 2, 0.004, (z0 + z1) / 2);
      // UV в мировых метрах, чтобы текстура не растягивалась на длинных полосах
      const uv = g.getVerticesData(BABYLON.VertexBuffer.UVKind);
      if (uv) {
        for (let i = 0; i < uv.length; i += 2) {
          uv[i] *= w / TILE_M;
          uv[i + 1] *= h / TILE_M;
        }
        g.setVerticesData(BABYLON.VertexBuffer.UVKind, uv);
      }
      g.material = grassMat;
      g.isPickable = false;
      g.receiveShadows = true;
      register(g);
      return g;
    }
    // Слева/справа и сверху/снизу от забора + вырез под забором справа-снизу.
    grassPatch(-200, -3, -200, 200);
    grassPatch(62, 200, -200, 200);
    grassPatch(-3, 62, -200, -27);
    grassPatch(-3, 62, 45, 200);
    grassPatch(27, 62, -27, -17);
  }

  // ── Деревья: thin instances (дёшево на телефоне) ───────────────────
  {
    const barkMat = new BABYLON.PBRMaterial('barkMat', scene);
    barkMat.albedoColor = new BABYLON.Color3(0.20, 0.14, 0.08);
    barkMat.metallic = 0;
    barkMat.roughness = 0.95;
    barkMat.environmentIntensity = 0.2;

    const leafMat = new BABYLON.PBRMaterial('leafMat', scene);
    leafMat.albedoColor = new BABYLON.Color3(0.10, 0.20, 0.07);
    leafMat.metallic = 0;
    leafMat.roughness = 0.9;
    leafMat.environmentIntensity = 0.25;

    const coniferMat = new BABYLON.PBRMaterial('coniferMat', scene);
    coniferMat.albedoColor = new BABYLON.Color3(0.055, 0.14, 0.07);
    coniferMat.metallic = 0;
    coniferMat.roughness = 0.92;
    coniferMat.environmentIntensity = 0.22;

    const trunkBase = BABYLON.MeshBuilder.CreateCylinder('treeTrunk', {
      height: 2.2, diameterTop: 0.16, diameterBottom: 0.28, tessellation: 6,
    }, scene);
    trunkBase.material = barkMat;
    trunkBase.isPickable = false;
    trunkBase.metadata = { scenery: true };

    const canopyBase = BABYLON.MeshBuilder.CreateIcoSphere('treeCanopy', {
      radius: 1.35, subdivisions: 1,
    }, scene);
    try { canopyBase.convertToFlatShadedMesh(); } catch (e) {}
    canopyBase.material = leafMat;
    canopyBase.isPickable = false;
    canopyBase.metadata = { scenery: true };

    const coniferBase = BABYLON.MeshBuilder.CreateCylinder('treeConifer', {
      diameterTop: 0, diameterBottom: 2.3, height: 4.4, tessellation: 7,
    }, scene);
    try { coniferBase.convertToFlatShadedMesh(); } catch (e) {}
    coniferBase.material = coniferMat;
    coniferBase.isPickable = false;
    coniferBase.metadata = { scenery: true };

    const trunkMats = [], canopyMats = [], coniferMats = [];
    const addTree = (x, z, scaleMul) => {
      const s = rand(0.8, 1.25) * (scaleMul || 1);
      const trunkH = rand(1.7, 2.8) * (scaleMul || 1);
      const trunkSY = trunkH / 2.2;
      const trunkSXZ = rand(0.8, 1.15);
      const rot = rand(0, Math.PI * 2);
      const q = BABYLON.Quaternion.RotationYawPitchRoll(rot, 0, 0);
      trunkMats.push(BABYLON.Matrix.Compose(
        new BABYLON.Vector3(trunkSXZ, trunkSY, trunkSXZ), q,
        new BABYLON.Vector3(x, trunkH / 2, z)));
      if (rnd() < 0.24) {
        const sy = s * rand(0.85, 1.15);
        coniferMats.push(BABYLON.Matrix.Compose(
          new BABYLON.Vector3(s, sy, s), q,
          new BABYLON.Vector3(x, trunkH * 0.85 + 2.2 * sy * 0.75, z)));
      } else {
        const sy = s * rand(0.85, 1.15);
        canopyMats.push(BABYLON.Matrix.Compose(
          new BABYLON.Vector3(s, sy, s), q,
          new BABYLON.Vector3(x, trunkH + 0.85 * sy, z)));
      }
    };
    // Вне забора с запасом 3 м (и с учётом выреза у забора).
    const isOutside = (x, z) =>
      x < -6 || x > 65 || z < -30 || z > 48 || (x > 30 && z < -20);
    let placed = 0;
    for (let tries = 0; tries < 4000 && placed < 95; tries++) {
      const ang = rnd() * Math.PI * 2;
      const rad = 22 + Math.pow(rnd(), 0.7) * 115;
      const x = 29.5 + Math.cos(ang) * rad * 1.05;
      const z = 9 + Math.sin(ang) * rad * 0.92;
      if (x < -190 || x > 190 || z < -190 || z > 190) continue;
      if (!isOutside(x, z)) continue;
      addTree(x, z, 1);
      placed++;
    }
    // Дальний лесополосный фон по периметру, мельче и реже.
    for (let i = 0; i < 40; i++) {
      const ang = (i / 40) * Math.PI * 2 + rand(-0.05, 0.05);
      const rad = rand(120, 175);
      const x = 29.5 + Math.cos(ang) * rad;
      const z = 9 + Math.sin(ang) * rad * 0.9;
      if (x < -195 || x > 195 || z < -195 || z > 195) continue;
      addTree(x, z, 1.25);
    }

    const applyThin = (mesh, mats, shadow) => {
      for (const m of mats) mesh.thinInstanceAdd(m);
      try { mesh.thinInstanceRefreshBoundingInfo(true); } catch (e) {}
      mesh.isPickable = false;
      mesh.receiveShadows = true;
      if (shadow) addShadowCaster(mesh);
      if (typeof mapMeshes !== 'undefined') mapMeshes.add(mesh);
    };
    applyThin(trunkBase, trunkMats, true);
    applyThin(canopyBase, canopyMats, true);
    applyThin(coniferBase, coniferMats, true);
  }

  // ── Дорожные знаки ─────────────────────────────────────────────────
  {
    const poleMat = new BABYLON.PBRMaterial('signPoleMat', scene);
    poleMat.albedoColor = new BABYLON.Color3(0.35, 0.38, 0.42);
    poleMat.metallic = 0.7;
    poleMat.roughness = 0.45;
    const poles = [];
    const signMats = {};

    function signMat(texFile) {
      if (signMats[texFile]) return signMats[texFile];
      const tex = new BABYLON.Texture('textures/' + texFile, scene);
      tex.hasAlpha = true;
      const mat = new BABYLON.PBRMaterial('sign_' + texFile, scene);
      mat.albedoTexture = tex;
      mat.useAlphaFromAlbedoTexture = true;
      mat.transparencyMode = BABYLON.Material.MATERIAL_ALPHATEST;
      mat.alphaCutOff = 0.5;
      mat.backFaceCulling = false;
      mat.metallic = 0;
      mat.roughness = 0.55;
      mat.environmentIntensity = 0.45;
      signMats[texFile] = mat;
      return mat;
    }
    function addSign(x, z, rotY, texFile, size) {
      const pole = BABYLON.MeshBuilder.CreateCylinder('signPole', {
        height: 2.35, diameter: 0.07, tessellation: 8,
      }, scene);
      pole.position.set(x, 1.175, z);
      pole.material = poleMat;
      pole.isPickable = false;
      pole.receiveShadows = true;
      poles.push(pole);

      const s = size || 0.72;
      const plane = BABYLON.MeshBuilder.CreatePlane('sign_' + texFile, {
        width: s, height: s, sideOrientation: BABYLON.Mesh.DOUBLESIDE,
      }, scene);
      plane.position.set(x, 2.15, z);
      // +PI: лицевая (читаемая) сторона смотрит на площадку/центр
      plane.rotation.y = rotY + Math.PI;
      plane.material = signMat(texFile);
      plane.isPickable = false;
      plane.receiveShadows = true;
      register(plane);
    }
    const cx = 29.5, cz = 9;
    const face = (x, z) => Math.atan2(cx - x, cz - z);
    // Знаки расставлены у забора, не перекрывают упражнения.
    addSign(-1.2, -10, face(-1.2, -10), 'sign_speed10.webp');
    addSign(-1.2, 30, face(-1.2, 30), 'sign_main.webp');
    addSign(23, -25.6, face(23, -25.6), 'sign_stop.webp');
    addSign(53.8, -13.5, face(53.8, -13.5), 'sign_parking.webp');
    addSign(60.3, 30, face(60.3, 30), 'sign_yield.webp');
    const mergedPoles = (typeof mergeStaticGroup === 'function')
      ? mergeStaticGroup(poles, poleMat, 'signPoles', true)
      : null;
    if (!mergedPoles) for (const p of poles) register(p, { shadow: true });
  }

  // ── Столбы освещения ───────────────────────────────────────────────
  {
    const poleMat = new BABYLON.PBRMaterial('lampPoleMat', scene);
    poleMat.albedoColor = new BABYLON.Color3(0.22, 0.25, 0.28);
    poleMat.metallic = 0.75;
    poleMat.roughness = 0.42;
    const lampMat = new BABYLON.PBRMaterial('lampHeadMat', scene);
    lampMat.albedoColor = new BABYLON.Color3(0.75, 0.78, 0.80);
    lampMat.metallic = 0.3;
    lampMat.roughness = 0.35;
    const poles = [], heads = [];
    const spots = [
      [-8, -20], [-8, 10], [-8, 40],
      [67, -15], [67, 15], [67, 42],
      [10, 52], [45, 52], [28, -33],
    ];
    for (const [x, z] of spots) {
      const pole = BABYLON.MeshBuilder.CreateCylinder('lampPole', {
        height: 6.2, diameterTop: 0.09, diameterBottom: 0.14, tessellation: 8,
      }, scene);
      pole.position.set(x, 3.1, z);
      pole.material = poleMat;
      pole.isPickable = false;
      pole.receiveShadows = true;
      poles.push(pole);
      const head = BABYLON.MeshBuilder.CreateBox('lampHead', {
        width: 0.42, height: 0.14, depth: 0.28,
      }, scene);
      head.position.set(x + (x < 29.5 ? 0.22 : -0.22), 6.22, z);
      head.material = lampMat;
      head.isPickable = false;
      heads.push(head);
    }
    const mp = (typeof mergeStaticGroup === 'function') ? mergeStaticGroup(poles, poleMat, 'lampPoles', true) : null;
    if (!mp) for (const p of poles) register(p, { shadow: true });
    const mh = (typeof mergeStaticGroup === 'function') ? mergeStaticGroup(heads, lampMat, 'lampHeads', false) : null;
    if (!mh) for (const h of heads) register(h);
  }

  // ── Дальние силуэты зданий (в зеркала не рисуем) ───────────────────
  {
    const bMat = new BABYLON.PBRMaterial('farBuildingMat', scene);
    bMat.albedoColor = new BABYLON.Color3(0.24, 0.25, 0.27);
    bMat.metallic = 0;
    bMat.roughness = 0.92;
    bMat.environmentIntensity = 0.15;
    const boxes = [
      [88, -32, 24, 7, 16],
      [90, 12, 18, 9, 18],
      [84, 42, 22, 6, 16],
      [14, 78, 26, 8, 14],
      [52, 84, 20, 10, 16],
      [78, 72, 16, 7, 14],
    ];
    const list = [];
    for (const [x, z, w, h, d] of boxes) {
      const b = BABYLON.MeshBuilder.CreateBox('farBuilding', { width: w, height: h, depth: d }, scene);
      b.position.set(x, h / 2, z);
      b.material = bMat;
      b.isPickable = false;
      list.push(b);
    }
    let merged = null;
    try { merged = BABYLON.Mesh.MergeMeshes(list, true, true, undefined, false, false); } catch (e) {}
    if (merged) {
      merged.name = 'farBuildings';
      merged.material = bMat;
      merged.isPickable = false;
      merged.metadata = { scenery: true, mirror: false };
      register(merged, { freeze: true, metadata: { mirror: false } });
    } else {
      for (const b of list) register(b, { metadata: { mirror: false } });
    }
  }
})();
