// Генерация текстур окружения для avtodrom2: асфальт (albedo/normal/roughness) и небо.
// Запуск: node tools/generate-textures.mjs textures
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const OUT = process.argv[2] || 'textures';
fs.mkdirSync(OUT, { recursive: true });

const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const smooth = (t) => t * t * (3 - 2 * t);
const mix = (a, b, t) => a + (b - a) * t;

function hash2(x, y, seed) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

// Периодический (бесшовный по обеим осям) value-noise.
function vnoise(u, v, period, seed) {
  const x = u * period, y = v * period;
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = smooth(x - ix), fy = smooth(y - iy);
  const wrap = (n) => ((n % period) + period) % period;
  const x0 = wrap(ix), x1 = wrap(ix + 1), y0 = wrap(iy), y1 = wrap(iy + 1);
  const a = hash2(x0, y0, seed), b = hash2(x1, y0, seed);
  const c = hash2(x0, y1, seed), d = hash2(x1, y1, seed);
  return mix(mix(a, b, fx), mix(c, d, fx), fy);
}

function fbm(u, v, basePeriod, octaves, seed) {
  let sum = 0, amp = 0.5, norm = 0, p = basePeriod;
  for (let o = 0; o < octaves; o++) {
    sum += amp * vnoise(u, v, p, seed + o * 17);
    norm += amp;
    amp *= 0.5;
    p *= 2;
  }
  return sum / norm;
}

async function writeWebp(name, w, h, rgba, quality) {
  const file = path.join(OUT, name);
  await sharp(Buffer.from(rgba), { raw: { width: w, height: h, channels: 4 } })
    .webp({ quality, effort: 5 })
    .toFile(file);
  console.log(name, ((fs.statSync(file).size) / 1024).toFixed(0) + ' КБ');
}

// ── Асфальт: albedo 1024×1024 ────────────────────────────────────────
{
  const W = 1024, H = 1024;
  const buf = Buffer.alloc(W * H * 4);
  for (let y = 0; y < H; y++) {
    const v = y / H;
    for (let x = 0; x < W; x++) {
      const u = x / W;
      const low = fbm(u, v, 3, 5, 11);
      const mid = fbm(u, v, 22, 4, 31);
      const fine = fbm(u, v, 160, 3, 53);
      const grain = hash2(x, y, 97) - 0.5;
      // редкие вкрапления щебня
      const stone = vnoise(u, v, 420, 131);
      let val = 52
        + (low - 0.5) * 12
        + (mid - 0.5) * 10
        + (fine - 0.5) * 10
        + grain * 10;
      if (stone > 0.86) val += (stone - 0.86) * 80;
      if (stone < 0.12) val -= (0.12 - stone) * 60;
      // редкие тёмные пятна (масло/ремонт)
      const patch = fbm(u, v, 4, 3, 211);
      if (patch > 0.60) val -= (patch - 0.60) * 38;
      val = clamp(val, 22, 105);
      const i = (y * W + x) * 4;
      buf[i] = clamp(val + 1, 0, 255);
      buf[i + 1] = clamp(val, 0, 255);
      buf[i + 2] = clamp(val - 1, 0, 255);
      buf[i + 3] = 255;
    }
  }
  await writeWebp('asphalt_albedo.webp', W, H, buf, 82);
}

// ── Асфальт: нормали 512×512 ─────────────────────────────────────────
{
  const N = 512;
  const height = new Float32Array(N * N);
  for (let y = 0; y < N; y++) {
    const v = y / N;
    for (let x = 0; x < N; x++) {
      const u = x / N;
      const h = 0.50 * vnoise(u, v, 190, 71)
        + 0.30 * vnoise(u, v, 340, 83)
        + 0.20 * vnoise(u, v, 64, 109);
      const stone = vnoise(u, v, 220, 131);
      height[y * N + x] = h + (stone > 0.80 ? (stone - 0.80) * 1.6 : 0);
    }
  }
  const buf = Buffer.alloc(N * N * 4);
  const STRENGTH = 4.5;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const xl = (x - 1 + N) % N, xr = (x + 1) % N;
      const yu = (y - 1 + N) % N, yd = (y + 1) % N;
      const dx = (height[y * N + xr] - height[y * N + xl]) * STRENGTH;
      const dy = (height[yd * N + x] - height[yu * N + x]) * STRENGTH;
      let nx = -dx, ny = -dy, nz = 1;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len; ny /= len; nz /= len;
      const i = (y * N + x) * 4;
      buf[i] = Math.round((nx * 0.5 + 0.5) * 255);
      buf[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      buf[i + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      buf[i + 3] = 255;
    }
  }
  await writeWebp('asphalt_normal.webp', N, N, buf, 92);
}

// ── Асфальт: ORM (R=AO, G=roughness, B=metallic) 512×512 ─────────────
{
  const N = 512;
  const buf = Buffer.alloc(N * N * 4);
  for (let y = 0; y < N; y++) {
    const v = y / N;
    for (let x = 0; x < N; x++) {
      const u = x / N;
      const big = fbm(u, v, 5, 4, 23);
      const fine = fbm(u, v, 120, 2, 47);
      const grain = hash2(x, y, 59) - 0.5;
      let rough = 0.86 + (big - 0.5) * 0.14 + (fine - 0.5) * 0.08 + grain * 0.04;
      rough = clamp(rough, 0.68, 0.97);
      const ao = clamp(0.88 + (fine - 0.5) * 0.18, 0.7, 1);
      const i = (y * N + x) * 4;
      buf[i] = Math.round(ao * 255);
      buf[i + 1] = Math.round(rough * 255);
      buf[i + 2] = 0;
      buf[i + 3] = 255;
    }
  }
  await writeWebp('asphalt_orm.webp', N, N, buf, 85);
}

// ── Небо: equirectangular 1024×512 ───────────────────────────────────
{
  const W = 1024, H = 512;
  const buf = Buffer.alloc(W * H * 4);
  // Направление на солнце из света сцены: sun.direction = (-0.15, -1, 0.13)
  const sunDir = [0.42, 1, -0.55];
  const sl = Math.hypot(...sunDir);
  const sd = sunDir.map((x) => x / sl);
  const sunElev = Math.asin(sd[1]);            // ~80°
  const sunAz = Math.atan2(sd[0], sd[2]);      // долгота
  const sunV = 0.5 - sunElev / Math.PI;        // 0 — зенит, 0.5 — горизонт
  const sunU = 0.5 - sunAz / (2 * Math.PI);
  const zenith = [44, 92, 164];
  const mid = [116, 160, 210];
  const horizon = [214, 229, 242];
  const below = [118, 136, 156];

  for (let y = 0; y < H; y++) {
    const v = y / H;
    let base;
    if (v <= 0.5) {
      const t = v / 0.5;
      if (t < 0.55) base = zenith.map((c, k) => mix(c, mid[k], smooth(t / 0.55)));
      else base = mid.map((c, k) => mix(c, horizon[k], smooth((t - 0.55) / 0.45)));
    } else {
      const t = (v - 0.5) / 0.5;
      base = horizon.map((c, k) => mix(c, below[k], smooth(t)));
    }
    for (let x = 0; x < W; x++) {
      const u = x / W;
      let [r, g, b] = base;

      // Облака: только верхняя половина, бесшовные по горизонтали.
      if (v > 0.06 && v < 0.485) {
        const c1 = fbm(u, v * 0.55 + 0.05, 6, 5, 301);
        const c2 = fbm(u, v * 0.55 + 0.05, 14, 4, 337);
        let cloud = smooth(clamp((c1 * 0.7 + c2 * 0.3 - 0.50) / 0.26, 0, 1));
        // к горизонту облака тоньше, у зенита — тоже
        const env = smooth(clamp((v - 0.06) / 0.14, 0, 1)) * smooth(clamp((0.485 - v) / 0.16, 0, 1));
        cloud *= env * 0.78;
        if (cloud > 0.001) {
          const shade = 0.72 + 0.28 * smooth(clamp((c2 - 0.35) / 0.4, 0, 1));
          const cr = 252 * shade, cg = 253 * shade, cb = 255 * shade;
          r = mix(r, cr, cloud); g = mix(g, cg, cloud); b = mix(b, cb, cloud);
        }
      }

      // Солнечное свечение и диск.
      let du = Math.abs(u - sunU); if (du > 0.5) du = 1 - du;
      const dv = v - sunV;
      const ax = du * 2; // эквиректангуляр: по горизонтали 2π на ширину
      const dist = Math.hypot(ax, dv);
      const halo = Math.exp(-(dist * dist) / (2 * 0.085 * 0.085)) * 0.55;
      r += 255 * halo * 0.55; g += 244 * halo * 0.48; b += 214 * halo * 0.32;
      const disc = smooth(clamp((0.030 - dist) / 0.012, 0, 1));
      if (disc > 0) { r = mix(r, 255, disc); g = mix(g, 252, disc); b = mix(b, 238, disc); }

      const i = (y * W + x) * 4;
      buf[i] = clamp(Math.round(r), 0, 255);
      buf[i + 1] = clamp(Math.round(g), 0, 255);
      buf[i + 2] = clamp(Math.round(b), 0, 255);
      buf[i + 3] = 255;
    }
  }
  await writeWebp('sky.webp', W, H, buf, 82);
}

// ── Трава/грунт за забором: albedo 512×512 ───────────────────────────
{
  const N = 512;
  const buf = Buffer.alloc(N * N * 4);
  for (let y = 0; y < N; y++) {
    const v = y / N;
    for (let x = 0; x < N; x++) {
      const u = x / N;
      const big = fbm(u, v, 4, 4, 401);
      const mid = fbm(u, v, 24, 3, 419);
      const fine = fbm(u, v, 180, 2, 433);
      const grain = hash2(x, y, 449) - 0.5;
      const dirt = smooth(clamp((big - 0.52) / 0.22, 0, 1));
      let r = mix(58, 96, dirt) + (mid - 0.5) * 16 + (fine - 0.5) * 14 + grain * 10;
      let g = mix(82, 84, dirt) + (mid - 0.5) * 18 + (fine - 0.5) * 16 + grain * 10;
      let b = mix(42, 58, dirt) + (mid - 0.5) * 10 + (fine - 0.5) * 8 + grain * 6;
      // светлые сухие травинки
      if (fine > 0.67) { r += 12; g += 16; b += 6; }
      const i = (y * N + x) * 4;
      buf[i] = clamp(Math.round(r), 0, 255);
      buf[i + 1] = clamp(Math.round(g), 0, 255);
      buf[i + 2] = clamp(Math.round(b), 0, 255);
      buf[i + 3] = 255;
    }
  }
  await writeWebp('grass_albedo.webp', N, N, buf, 80);
}

// ── Ночное небо: equirectangular 1024×512 (звёзды + луна) ────────────
{
  const W = 1024, H = 512;
  const buf = Buffer.alloc(W * H * 4);
  const zen = [18, 28, 58];
  const mid = [30, 46, 82];
  const hor = [58, 78, 112];
  const below = [10, 15, 27];
  // Луна (примерно там же, где солнце днём, но чуть в стороне)
  const moonU = 0.34, moonV = 0.14;
  for (let y = 0; y < H; y++) {
    const v = y / H;
    let base;
    if (v <= 0.5) {
      const t = v / 0.5;
      if (t < 0.6) base = zen.map((c, k) => mix(c, mid[k], smooth(t / 0.6)));
      else base = mid.map((c, k) => mix(c, hor[k], smooth((t - 0.6) / 0.4)));
    } else {
      const t = (v - 0.5) / 0.5;
      base = hor.map((c, k) => mix(c, below[k], smooth(t)));
    }
    for (let x = 0; x < W; x++) {
      const u = x / W;
      let [r, g, b] = base;
      // звёзды только над горизонтом
      if (v < 0.49) {
        const fade = smooth(clamp((0.49 - v) / 0.1, 0, 1));
        const s1 = hash2(x, y, 701);
        const s2 = hash2(Math.floor(x / 2), Math.floor(y / 2), 733);
        if (s1 > 0.9975) {
          const br = 0.6 + (s1 - 0.9975) / 0.0025 * 0.4;
          r += 220 * br * fade; g += 225 * br * fade; b += 245 * br * fade;
        } else if (s2 > 0.9990) {
          r += 180 * fade; g += 190 * fade; b += 220 * fade;
        }
        // лёгкая полоса Млечного пути
        const band = Math.exp(-Math.pow((v - 0.24 - Math.sin(u * Math.PI * 2) * 0.03) / 0.08, 2));
        const mw = fbm(u, v, 10, 4, 811) * band * 12 * fade;
        r += mw * 0.7; g += mw * 0.8; b += mw * 1.0;
      }
      // луна с ореолом
      let du = Math.abs(u - moonU); if (du > 0.5) du = 1 - du;
      const dv = v - moonV;
      const dist = Math.hypot(du * 2, dv);
      const halo = Math.exp(-(dist * dist) / (2 * 0.10 * 0.10)) * 0.45;
      r += 210 * halo; g += 220 * halo; b += 245 * halo;
      const disc = smooth(clamp((0.024 - dist) / 0.006, 0, 1));
      if (disc > 0) { r = mix(r, 238, disc); g = mix(g, 242, disc); b = mix(b, 250, disc); }
      const i = (y * W + x) * 4;
      buf[i] = clamp(Math.round(r), 0, 255);
      buf[i + 1] = clamp(Math.round(g), 0, 255);
      buf[i + 2] = clamp(Math.round(b), 0, 255);
      buf[i + 3] = 255;
    }
  }
  await writeWebp('sky_night.webp', W, H, buf, 84);
}

// ── Текстура шины: круглая развёртка (UV0 шины — плоская проекция на YZ) ──
{
  const N = 1024;
  const buf = Buffer.alloc(N * N * 4);
  const cx = N / 2, cy = N / 2;
  const outer = N / 2 - 1;       // r=1.0 в UV (внешний радиус шины)
  const inner = outer * 0.66;    // внутренняя граница используемой области UV
  const ringCenters = [0.72, 0.76, 0.80, 0.84, 0.88, 0.915, 0.948, 0.978].map(k => outer * k);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const dx = x - cx, dy = y - cy;
      const r = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      const grain = hash2(x, y, 911) - 0.5;
      const fine = hash2(x >> 1, y >> 1, 937) - 0.5;
      let v = 22 + grain * 7 + fine * 5;
      if (r > inner - 4 && r <= outer + 1) {
        // мелкие радиальные рёбра боковины
        v += Math.sin(ang * 120 + Math.sin(r * 0.045) * 1.5) * 2.4;
        // концентрические канавки/валики
        for (let k = 0; k < ringCenters.length; k++) {
          const d = Math.abs(r - ringCenters[k]);
          if (d < 2.1) v -= 9 * (1 - d / 2.1);
          else if (d < 5) v += 3.2 * (1 - (d - 2.1) / 2.9);
        }
        // протектор у внешней кромки: шашки и ламели
        if (r > outer * 0.925) {
          const seg = ang / (Math.PI * 2) * 64;
          const f = seg - Math.floor(seg);
          v += f < 0.30 ? -8 : 2.5;
          const sip = Math.sin(ang * 320);
          if (sip > 0.75) v -= 4;
        }
        // чуть светлее к плечу шины
        if (r > outer * 0.88) v += 3;
      } else {
        v = 18 + grain * 3;
      }
      const val = clamp(Math.round(v + 2), 6, 80); // лёгкий холодный сдвиг
      const i = (y * N + x) * 4;
      buf[i] = clamp(val - 1, 0, 255);
      buf[i + 1] = clamp(val, 0, 255);
      buf[i + 2] = clamp(val + 2, 0, 255);
      buf[i + 3] = 255;
    }
  }
  await writeWebp('tire_albedo.webp', N, N, buf, 82);
}
