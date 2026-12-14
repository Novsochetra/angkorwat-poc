// Checks the joined block faces (src/voxel/mergedFaces.ts) against the blocks they stand for: made-up blocks
// (2 m and 4 m columns, stacked strata, rocks of any size and place, random sides shown) and the world map's own
// land on its low build (every chunk, near and far, as the build workers join it: src/map/terrain/mergeLay.ts).
// For points on every shown face it asks the quads of that plane what the shader would work out there (the block's
// colour, its centre, the point's place in it: materials.ts `MERGED_FRAGMENT`), and it checks that the quads
// cover no more than the faces do, and that each faces the way its normal (and its vertices' normals) points.
//
//   npm run mergecheck
import { resolve } from 'node:path';
import { createServer } from 'vite';

const root = resolve(import.meta.dirname, '..');
const server = await createServer({ root, logLevel: 'error', server: { middlewareMode: true, hmr: false }, appType: 'custom' });

let seed = 1;
const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
const f32 = Math.fround;
const near = (a, b, e = 2e-3) => Math.abs(a - b) <= e;
const SIDES = [
  [1, [1, 0, 0]],
  [2, [-1, 0, 0]],
  [4, [0, 1, 0]],
  [8, [0, -1, 0]],
  [16, [0, 0, 1]],
  [32, [0, 0, -1]],
];

/** Made-up blocks of the kinds the land has. */
function madeUp() {
  const list = [];
  const color = () => [rnd(), rnd(), rnd()];
  for (let i = 0; i < 40; i++)
    for (let k = 0; k < 40; k++) {
      const top = rnd() < 0.6 ? 10 : 10 + Math.floor(rnd() * 6) * 0.5;
      const bottom = top - (1 + Math.floor(rnd() * 4));
      list.push({ x: -101 + i * 2, z: 33 + k * 2, y: (top + bottom) / 2, sx: 2, sy: top - bottom, sz: 2, c: color(), mat: rnd() < 0.8 ? 'mapGrass' : 'mapRock', shown: Math.floor(rnd() * 64) | (rnd() < 0.9 ? 4 : 0) });
    }
  for (let i = 0; i < 10; i++)
    for (let k = 0; k < 10; k++) {
      const top = 8 + Math.floor(rnd() * 3);
      list.push({ x: 200 + i * 4, z: -50 + k * 4, y: top - 2, sx: 4, sy: 4, sz: 4, c: color(), mat: 'mapGrass', shown: Math.floor(rnd() * 64) });
    }
  for (let r = 0; r < 300; r++) list.push({ x: rnd() * 80 - 100, z: rnd() * 80 + 30, y: 10 + rnd() * 2, sx: 0.3 + rnd() * 2.5, sy: 0.3 + rnd(), sz: 0.3 + rnd() * 2, c: color(), mat: 'mapRock', shown: Math.floor(rnd() * 64) });
  for (let k = 0; k < 20; k++) for (let j = 0; j < 4; j++) list.push({ x: 301, z: 1 + k * 2, y: j * 1.5 + 0.75, sx: 2, sy: 1.5, sz: 2, c: color(), mat: 'mapRock', shown: 1 | 2 | (j === 3 ? 4 : 0) });
  const meshes = ['mapGrass', 'mapRock'].map((mat) => {
    const own = list.filter((b) => b.mat === mat);
    const matrix = new Float32Array(own.length * 16);
    const color = new Float32Array(own.length * 3);
    const shown = new Float32Array(own.length);
    own.forEach((b, i) => {
      matrix.set([b.sx, 0, 0, 0, 0, b.sy, 0, 0, 0, 0, b.sz, 0, b.x, b.y, b.z, 1], i * 16);
      color.set(b.c, i * 3);
      shown[i] = b.shown | 64;
    });
    return { mat, count: own.length, matrix, color, shown };
  });
  return meshes;
}

/** The blocks of packed meshes, as the merge reads them. */
function blocksOf(meshes, families) {
  const out = [];
  for (const m of meshes) {
    if (!families.has(m.mat)) continue;
    for (let i = 0; i < m.count; i++) {
      const e = m.matrix.subarray(i * 16, i * 16 + 16);
      out.push({ x: e[12], y: e[13], z: e[14], sx: e[0], sy: e[5], sz: e[10], c: [m.color[i * 3], m.color[i * 3 + 1], m.color[i * 3 + 2]], mat: m.mat, shown: m.shown ? m.shown[i] & 63 : 63 });
    }
  }
  return out;
}

/** A quad's normal, from its kind (mergedFaces.ts `FaceKind`). */
const NORMALS = [
  [0, 1, 0],
  [1, 0, 0],
  [-1, 0, 0],
  [0, 0, 1],
  [0, 0, -1],
  [0, -1, 0],
];

/** The quads of a merge, with what the shader needs and their bounds. */
function quadsOf(merged) {
  const quads = [];
  let area = 0;
  let wrong = 0;
  for (const m of merged.meshes)
    for (let q = 0; q < m.index.length / 6; q++) {
      const v = [0, 1, 2, 3].map((j) => m.index[q * 6] + j);
      if (v.some((i) => m.quad[i] !== q)) wrong++;
      const P = v.map((i) => [m.position[i * 3], m.position[i * 3 + 1], m.position[i * 3 + 2]]);
      const head = [...m.head.slice(q * 8, q * 8 + 8)];
      const n = NORMALS[head[7]];
      if (v.some((i) => [0, 1, 2].some((j) => m.normal[i * 3 + j] / 127 !== n[j]))) wrong++;
      const u = P[1].map((x, j) => x - P[0][j]);
      const w = P[2].map((x, j) => x - P[0][j]);
      const facing = (u[1] * w[2] - u[2] * w[1]) * n[0] + (u[2] * w[0] - u[0] * w[2]) * n[1] + (u[0] * w[1] - u[1] * w[0]) * n[2];
      if (!(facing > 0)) wrong++;
      const lo = [0, 1, 2].map((j) => Math.min(...P.map((p) => p[j])));
      const hi = [0, 1, 2].map((j) => Math.max(...P.map((p) => p[j])));
      const ext = [0, 1, 2].map((j) => hi[j] - lo[j]).filter((e) => e > 1e-9);
      area += ext[0] * ext[1];
      quads.push({ m, q, lo, hi, n, rect: head.slice(0, 4), cell: head.slice(4, 8), plane: P[0][0] * Math.abs(n[0]) + P[0][1] * Math.abs(n[1]) + P[0][2] * Math.abs(n[2]) });
    }
  return { quads, area, wrong };
}

/** What the shader works out at point `W` on quad `Q` (materials.ts `MERGED_FRAGMENT`), in 32-bit floats where it matters. */
function shade(Q, W) {
  const [rx, ry, rz, rw] = Q.rect.map(f32);
  const [cw, ch, base] = Q.cell;
  const kind = Math.round(Q.cell[3]);
  const level = kind === 0 || kind === 5;
  const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
  const along = kind === 1 || kind === 2 ? W[2] : W[0];
  const ci = clamp(Math.floor(((level ? W[0] : along) - rx) / rz), 0, cw - 1);
  const ck = level ? clamp(Math.floor((W[2] - ry) / rw), 0, ch - 1) : 0;
  const idx = base + ci + ck * cw;
  const d = Q.m.data.slice(idx * 4, idx * 4 + 4);
  const s = kind === 0 || kind === 1 || kind === 3 ? 1 : -1;
  if (level) {
    const c = [rx + (ci + 0.5) * rz, Q.plane - s * 0.5 * d[3], ry + (ck + 0.5) * rw];
    return { color: [...d.slice(0, 3)], seed: c, P: [W[0] - c[0], s * 0.5 * d[3], W[2] - c[2]] };
  }
  const c = rx + (ci + 0.5) * rz;
  const h = 0.5 * ry;
  if (kind < 3) return { color: [...d.slice(0, 3)], seed: [Q.plane - s * h, rw, c], P: [s * h, W[1] - rw, W[2] - c] };
  return { color: [...d.slice(0, 3)], seed: [c, rw, Q.plane - s * h], P: [W[0] - c, W[1] - rw, s * h] };
}

/** Points on every shown face of `blocks` against the quads of `merged`; returns the problems found. */
function check(name, blocks, merged, seenAt, samples) {
  const { quads, area, wrong } = quadsOf(merged);
  // (quads by plane, for speed)
  const byPlane = new Map();
  for (const Q of quads) {
    const key = `${Q.m.mat}|${Q.n.join()}|${Math.round(Q.plane * 1000)}`;
    if (!byPlane.has(key)) byPlane.set(key, []);
    byPlane.get(key).push(Q);
  }
  let faceArea = 0;
  let bad = 0;
  let points = 0;
  const problems = [];
  for (const b of blocks)
    for (const [bit, n] of SIDES) {
      if (!(b.shown & bit)) continue;
      const half = [b.sx / 2, b.sy / 2, b.sz / 2];
      const axis = n.findIndex((x) => x !== 0);
      const dims = [0, 1, 2].filter((j) => j !== axis);
      faceArea += 4 * half[dims[0]] * half[dims[1]];
      const centre = [b.x, b.y, b.z];
      const plane = centre[axis] + n[axis] * half[axis];
      const list = byPlane.get(`${b.mat}|${n.join()}|${Math.round(f32(plane) * 1000)}`) ?? [];
      for (let t = 0; t < samples; t++) {
        const W = [...centre];
        W[axis] = plane;
        for (const j of dims) W[j] += (rnd() * 1.9 - 0.95) * half[j];
        points++;
        const ok = list.some((Q) => {
          if (!dims.every((j) => W[j] >= Q.lo[j] - 1e-5 && W[j] <= Q.hi[j] + 1e-5) || Q.q * 6 < Q.m.seenIndex !== seenAt(b.x, b.z)) return false;
          const r = shade(Q, W);
          return r.color.every((c, j) => near(c, f32(b.c[j]), 1e-6)) && r.seed.every((c, j) => near(c, centre[j])) && r.P.every((p, j) => near(p, W[j] - centre[j]));
        });
        if (ok) continue;
        // (rocks overlap: a point inside another shown face of the plane may be drawn as that block)
        const other = blocks.some((o) => o !== b && o.mat === b.mat && o.shown & bit && near([o.x, o.y, o.z][axis] + (n[axis] * [o.sx, o.sy, o.sz][axis]) / 2, plane, 1e-4) && dims.every((j) => Math.abs(W[j] - [o.x, o.y, o.z][j]) <= [o.sx, o.sy, o.sz][j] / 2));
        if (other) continue;
        bad++;
        if (problems.length < 3) problems.push(`${b.mat} block at ${b.x}, ${b.y}, ${b.z} (${b.sx} × ${b.sy} × ${b.sz}), side ${bit}: point ${W.map((v) => v.toFixed(3)).join(', ')}`);
      }
    }
  const extra = Math.abs(area - faceArea) > 1e-3 * Math.max(1, faceArea);
  console.log(`${name}: ${blocks.length} blocks, ${merged.meshes.reduce((a, m) => a + m.faces, 0)} faces → ${quads.length} quads · ${points} points, ${bad} wrong · ${wrong} quads facing away or misnamed · quads' area ${area.toFixed(1)} m², faces' ${faceArea.toFixed(1)} m²`);
  for (const p of problems) console.log(`  ${p}`);
  return bad + wrong + (extra ? 1 : 0);
}

let problems = 0;
try {
  const { mergeVoxelFaces } = await server.ssrLoadModule('/src/voxel/mergedFaces.ts');
  const meshes = madeUp();
  const seenAt = (x) => x < 0;
  const merged = mergeVoxelFaces(meshes, () => true, { grid: 2, seen: seenAt });
  problems += check('made-up blocks', blocksOf(meshes, new Set(['mapGrass', 'mapRock'])), merged, seenAt, 6);

  const { buildHeightField } = await server.ssrLoadModule('/src/map/heightfield.ts');
  const { layTerrain, terrainMeshOptions } = await server.ssrLoadModule('/src/map/terrain/lay.ts');
  const { packVoxelMesh } = await server.ssrLoadModule('/src/voxel/VoxelMesh.ts');
  const { mergeLand } = await server.ssrLoadModule('/src/map/terrain/mergeLay.ts');
  const laid = layTerrain(buildHeightField());
  let landBlocks = [];
  const landMerged = { meshes: [] };
  for (let n = 0; n < laid.chunks.length; n++)
    for (const lod of [0, 1]) {
      const b = laid.chunks[n][lod];
      if (!b.boxes.length) continue;
      const packed = packVoxelMesh(b, terrainMeshOptions(n, lod, true, laid.ground));
      const m = mergeLand(packed, laid.seenAt);
      if (!m) continue;
      landBlocks = landBlocks.concat(blocksOf(packed.meshes, new Set(m.meshes.map((x) => x.mat))));
      landMerged.meshes.push(...m.meshes);
    }
  problems += check('the land (low build)', landBlocks, landMerged, laid.seenAt, 2);
} finally {
  await server.close();
}
if (problems) {
  console.error(`mergecheck: ${problems} problems`);
  process.exit(1);
}
console.log('mergecheck: the joined faces draw the blocks');
