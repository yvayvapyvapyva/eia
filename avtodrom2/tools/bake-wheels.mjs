import fs from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { prune, reorder } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;

const CAR = process.argv[2];
const WHEEL = process.argv[3];
const OUT = process.argv[4];
const SCALE = 0.9836555082778006;

const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

const car = await io.read(CAR);
const wheelDoc = await io.read(WHEEL);
const root = car.getRoot();
const scene = root.listScenes()[0];
if (!scene) throw new Error('no scene');
const buffer = root.listBuffers()[0] || car.createBuffer();

function stats(doc) {
  let verts = 0, tris = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const p of mesh.listPrimitives()) {
      const pos = p.getAttribute('POSITION');
      verts += pos ? pos.getCount() : 0;
      tris += p.getIndices() ? p.getIndices().getCount() / 3 : (pos ? pos.getCount() / 3 : 0);
    }
  }
  return { verts, tris: Math.round(tris) };
}
const before = stats(car);
console.log('before', before, 'file', (fs.statSync(CAR).size/1048576).toFixed(2)+'MB');

// --- 1. Copy two wheel meshes (L/R) from wheel.glb with baked scale and materials.
function makeMaterial(src, name, color, metallic, roughness) {
  const m = car.createMaterial(name);
  const c = src.getBaseColorFactor();
  m.setBaseColorFactor([color[0], color[1], color[2], 1]);
  m.setMetallicFactor(metallic);
  m.setRoughnessFactor(roughness);
  m.setDoubleSided(src.getDoubleSided());
  return m;
}

const globalMats = new Map();
function copyWheelMesh(sideName, srcNodeName) {
  const wscene = wheelDoc.getRoot().listScenes()[0];
  const srcNode = wheelDoc.getRoot().listNodes().find(n => n.getName() === srcNodeName);
  if (!srcNode) throw new Error('wheel node not found: ' + srcNodeName);
  const srcMesh = srcNode.getMesh();
  if (!srcMesh) throw new Error('wheel mesh not found: ' + srcNodeName);
  const dstMesh = car.createMesh('JDM_Street_' + sideName);
  const matMap = globalMats;
  for (const sp of srcMesh.listPrimitives()) {
    const srcMat = sp.getMaterial();
    const matName = srcMat.getName();
    let dm = matMap.get(matName);
    if (!dm) {
      const nm = matName;
      let color, metallic, roughness;
      if (/Lip_Barrel|Face/.test(nm)) { color = [0.78, 0.80, 0.83]; metallic = 0.35; roughness = 0.30; }
      else if (/Hardware/.test(nm)) { color = [0.85, 0.87, 0.90]; metallic = 0.8; roughness = 0.22; }
      else if (/Tire_Rubber/.test(nm)) { color = [0.045, 0.045, 0.048]; metallic = 0; roughness = 0.78; }
      else { color = srcMat.getBaseColorFactor().slice(0,3); metallic = srcMat.getMetallicFactor(); roughness = srcMat.getRoughnessFactor(); }
      dm = makeMaterial(srcMat, nm, color, metallic, roughness);
      matMap.set(matName, dm);
    }
    const prim = car.createPrimitive().setMaterial(dm);
    for (const sem of sp.listSemantics()) {
      const sa = sp.getAttribute(sem);
      const dst = car.createAccessor()
        .setName(sa.getName())
        .setType(sa.getType())
        .setNormalized(sa.getNormalized())
        .setBuffer(buffer);
      const arr = sa.getArray();
      if (sem === 'POSITION') {
        const out = new Float32Array(arr.length);
        for (let i = 0; i < arr.length; i++) out[i] = arr[i] * SCALE;
        dst.setArray(out);
      } else {
        dst.setArray(arr.slice ? arr.slice() : new (arr.constructor)(arr));
      }
      prim.setAttribute(sem, dst);
    }
    if (sp.getIndices()) {
      const si = sp.getIndices();
      const dst = car.createAccessor()
        .setName(si.getName())
        .setType(si.getType())
        .setBuffer(buffer)
        .setArray(si.getArray().slice());
      prim.setIndices(dst);
    }
    dstMesh.addPrimitive(prim);
  }
  console.log(sideName, 'prims', dstMesh.listPrimitives().length, 'materials', [...matMap.keys()]);
  return dstMesh;
}

const meshL = copyWheelMesh('L', 'Wheel_JDM_8Spoke_Classic_Street_L');
const meshR = copyWheelMesh('R', 'Wheel_JDM_8Spoke_Classic_Street_R');

// --- 2. Replace old wheel geometry on each car wheel node (orientation matches runtime mapping).
const map = { wheel_lf: meshR, wheel_lr: meshR, wheel_rf: meshL, wheel_rr: meshL };
const oldMeshes = new Set();
for (const node of scene.listChildren()) {
  const nm = node.getName();
  if (!(nm in map)) continue;
  const old = node.getMesh();
  if (old) oldMeshes.add(old);
  node.setMesh(map[nm]);
  node.setScale([1, 1, 1]);
  node.setRotation([0, 0, 0, 1]);
  console.log('baked wheel node:', nm, 'old mesh:', old && old.getName());
}

// --- 3. Delete old wheel meshes and prune unused resources.
for (const m of oldMeshes) { try { m.dispose(); } catch (e) {} }
await car.transform(prune());

const after = stats(car);
console.log('after', after, 'materials', car.getRoot().listMaterials().map(m=>m.getName()).join(', '));
console.log('images', car.getRoot().listTextures().length);

// --- 4. Lossless meshopt compression (same approach as tools/optimize-model.mjs).
await car.transform(reorder({ encoder: MeshoptEncoder, target: 'size' }));
car.createExtension(EXTMeshoptCompression)
  .setRequired(true)
  .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });

await io.write(OUT, car);
console.log('wrote', OUT, (fs.statSync(OUT).size/1048576).toFixed(2)+'MB');
