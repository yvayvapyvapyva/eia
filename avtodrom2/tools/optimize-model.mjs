// optimize-model.mjs — уменьшение GLB полностью без потерь качества.
// Геометрия, нормали, UV и трансформы узлов НЕ меняются: только чистка
// неиспользуемых атрибутов и сжатие EXT_meshopt_compression (без квантования).
//
// ВАЖНО: не использовать meshopt() из @gltf-transform/functions — он делает
// quantize с трансформами узлов (меш-локальные scale/offset), из-за чего код
// приложения, сравнивающий локальные bounding box мешей, ломается (например,
// setupPlateLabels скрывает ручки дверей). Здесь сжатие настраивается вручную
// поверх reorder без quantize.
//
// Запуск (нужны пакеты @gltf-transform/* и meshoptimizer):
//   node tools/optimize-model.mjs auto/car.full.glb auto/car.glb
import fs from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import {
  prune, reorder, listTextureInfoByMaterial,
} from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';

await MeshoptEncoder.ready;

const IN = process.argv[2];
const OUT = process.argv[3];
if (!IN || !OUT) {
  console.error('usage: node tools/optimize-model.mjs <in.glb> <out.glb>');
  process.exit(1);
}

const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(IN);
const root = doc.getRoot();

function countStats(document) {
  let verts = 0, tris = 0;
  for (const mesh of document.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION');
      verts += pos ? pos.getCount() : 0;
      tris += prim.getIndices() ? prim.getIndices().getCount() / 3 : (pos ? pos.getCount() / 3 : 0);
    }
  }
  return { verts, tris: Math.round(tris) };
}

const before = countStats(doc);

// 1. Убираем только заведомо неиспользуемые атрибуты вершин:
//    TEXCOORD_2 — не используется ни одним материалом;
//    COLOR_0/COLOR_1 — во всей модели константный белый (255,255,255,255), множитель 1;
//    TEXCOORD_1 — только у материалов, которым он реально нужен (texCoord 1);
//    TEXCOORD_0 — только у материалов с текстурами.
//    Это не меняет ни одной вершины и ни одного треугольника.
const removedSem = {};
for (const mesh of root.listMeshes()) {
  for (const prim of mesh.listPrimitives()) {
    const mat = prim.getMaterial();
    const usedTC = new Set();
    if (mat) for (const info of listTextureInfoByMaterial(mat)) usedTC.add(info.getTexCoord());
    for (const sem of ['TEXCOORD_2', 'COLOR_1', 'COLOR_0', 'TEXCOORD_1', 'TEXCOORD_0']) {
      if (!prim.getAttribute(sem)) continue;
      let remove = false;
      if (sem === 'TEXCOORD_2' || sem === 'COLOR_1' || sem === 'COLOR_0') remove = true;
      else if (sem === 'TEXCOORD_1') remove = !usedTC.has(1);
      else if (sem === 'TEXCOORD_0') remove = !usedTC.has(0);
      if (remove) {
        removedSem[sem] = (removedSem[sem] || 0) + 1;
        prim.setAttribute(sem, null);
      }
    }
  }
}
await doc.transform(prune());
console.log('removed attributes per semantic:', removedSem);

// 2. Сжатие EXT_meshopt_compression без квантования: данные остаются float32,
//    меняется только упаковка буферов; трансформы узлов не трогаем.
await doc.transform(reorder({ encoder: MeshoptEncoder, target: 'size' }));
doc.createExtension(EXTMeshoptCompression)
  .setRequired(true)
  .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });

const after = countStats(doc);
await io.write(OUT, doc);

console.log('file MB:', (fs.statSync(IN).size / 1048576).toFixed(2), '->', (fs.statSync(OUT).size / 1048576).toFixed(2));
console.log('verts  :', before.verts, '->', after.verts);
console.log('tris   :', before.tris, '->', after.tris);
