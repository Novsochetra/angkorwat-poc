import type { VoxelMaterialKey } from './materials';
import type { PackedVoxelMesh } from './VoxelMesh';

/**
 * Block faces joined into bigger quads, for meshes of plain boxes that never
 * move (the world map's land on its low build: map/terrain/merged.ts).
 *
 * A plain box is 12 triangles, and drawn as an instance it shows only its
 * sides that can be seen (VoxelMesh.ts `hideCovered`): the land's are
 * mostly the tops of 2 m columns, 2 triangles each, side by side at the same
 * height over a field, a paddy or a terrace. Here the faces of a family's
 * blocks that lie in one plane and touch are drawn as one quad: tops at one
 * height into rectangles of cells, sides at one height and depth into runs
 * along the wall. The land's 517 k triangles become about 0.28 M.
 *
 * The quads look like the blocks did: each quad knows its grid of cells
 * (`head`), and each cell's block (its colour and height) sits in a data
 * texture, so the shader works out per pixel which block it is on, and so
 * the block's centre and its own position in the block, which the speckle
 * and the snow read (materials.ts `VOX_MERGED`). Only families whose plain
 * boxes are shaded from those alone can be joined ({@link mergeableFamily}).
 * A vertex holds only its position, its normal (3 bytes) and its quad (a
 * phone's memory: the quads' grids and the cells are textures, one texel pair
 * a quad, one texel a cell).
 *
 * Plain data in and out (no three.js objects): it runs in the build workers
 * (map/work/), and the page makes the meshes (mergedMesh.ts).
 */

/** One family's joined faces (of the blocks the overview sees, or of the rest), as plain data. */
export interface PackedMergedMesh {
  mat: VoxelMaterialKey;
  /** The quads of the blocks the overview camera sees (terrain/seen.ts) come first: this many of `index`. */
  seenIndex: number;
  /** 3 a vertex (the mesh's own space, as the blocks' instance positions). */
  position: Float32Array;
  /** 3 a vertex, −127‥127 (its face's axis: three shades a lit mesh without normals flat, from the pixels' slopes). */
  normal: Int8Array;
  /** 1 a vertex: its quad, of this mesh (the page adds where the mesh's quads start). */
  quad: Float32Array;
  /**
   * 8 a quad: its grid (see {@link FaceKind}), then cells across, cells along, its first cell in `data` (of this mesh:
   * the page adds where the mesh's cells start), its kind.
   */
  head: Float32Array;
  index: Uint16Array | Uint32Array;
  /** 4 a cell: the block's linear colour (times its shade) and its height. */
  data: Float32Array;
  /** Quads. */
  quads: number;
  /** Faces of the blocks they stand for. */
  faces: number;
  /** Round all its vertices: centre and radius; min and max. */
  sphere: Float64Array;
  box: Float64Array;
}

/** A group's joined faces, one mesh a family. */
export interface PackedMergedGroup {
  meshes: PackedMergedMesh[];
  /** Blocks they stand for. */
  blocks: number;
}

/**
 * The face of a quad (its `head`: kind) and what its grid (`head` 0–3) holds:
 * - top (0) and bottom (5): x and z of its first cell's corner, the cells' size across x and z;
 * - an x side (1: +x, 2: −x): z of its first cell's edge, the blocks' size across x, the cells' size along z,
 *   the blocks' middle height;
 * - a z side (3: +z, 4: −z): x of its first cell's edge, the blocks' size across z, the cells' size along x,
 *   the blocks' middle height.
 */
export const FaceKind = { top: 0, px: 1, nx: 2, pz: 3, nz: 4, bottom: 5 } as const;

/** Families whose plain boxes are shaded only from a block's colour, centre and size: no pattern, no pushed sides, lit. */
export function mergeableFamily(spec: { pattern?: unknown; seamless?: boolean; unlit?: boolean; transparent?: boolean }): boolean {
  return !spec.pattern && !spec.seamless && !spec.unlit && !spec.transparent;
}

export interface MergeOptions {
  /**
   * The grid blocks stand on (m, the land's 2 m cells): blocks this size or a whole number of times it (a coarse
   * column) whose centres lie on it are joined; a block of another size (a rock) is a quad of its own.
   */
  grid: number;
  /** Whether the overview camera sees the block standing at (x, z): its faces come first in its mesh. */
  seen?: (x: number, z: number) => boolean;
}

/** One block, read from its instance. */
interface Block {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  r: number;
  g: number;
  b: number;
  shown: number;
}

/** Millimetres: the keys faces are grouped by (blocks are laid to the millimetre or finer). */
const mm = (v: number) => Math.round(v * 1000);
/** A centre this close to a grid point (in cells) lies on it. */
const ON_GRID = 1e-3;

/**
 * The joined faces of a group's meshes (one builder's: `packVoxelMesh`), by
 * family. Null if any block is turned (or not a box): the group stays as it
 * is. Families that cannot be joined ({@link mergeableFamily}: `can`) are
 * left out of the result (their meshes draw as before: `merged` lists the
 * meshes that are).
 */
export function mergeVoxelFaces(meshes: readonly PackedVoxelMesh[], can: (mat: VoxelMaterialKey) => boolean, o: MergeOptions): (PackedMergedGroup & { merged: number[] }) | null {
  const byFamily = new Map<string, Block[][]>();
  const merged: number[] = [];
  let blocks = 0;
  for (let mi = 0; mi < meshes.length; mi++) {
    const m = meshes[mi];
    if (!can(m.mat)) continue;
    const list = readBlocks(m);
    if (!list) return null;
    merged.push(mi);
    blocks += list.length;
    let fam = byFamily.get(m.mat);
    if (!fam) byFamily.set(m.mat, (fam = [[], []]));
    for (const b of list) fam[o.seen && !o.seen(b.x, b.z) ? 1 : 0].push(b);
  }
  const out: PackedMergedMesh[] = [];
  for (const [mat, [seen, rest]] of byFamily) {
    const q = new Quads();
    joinFamily(q, seen, o.grid);
    const seenIndex = q.index.length;
    joinFamily(q, rest, o.grid);
    if (q.quads) out.push(pack(q, mat as VoxelMaterialKey, seenIndex));
  }
  return { meshes: out, blocks, merged };
}

/** A mesh's blocks, or null if one is turned or flipped. */
function readBlocks(m: PackedVoxelMesh): Block[] | null {
  const e = m.matrix;
  const list: Block[] = [];
  for (let i = 0; i < m.count; i++) {
    const k = i * 16;
    const off = Math.abs(e[k + 1]) + Math.abs(e[k + 2]) + Math.abs(e[k + 4]) + Math.abs(e[k + 6]) + Math.abs(e[k + 8]) + Math.abs(e[k + 9]);
    if (off > 1e-6 || !(e[k] > 0 && e[k + 5] > 0 && e[k + 10] > 0)) return null;
    list.push({
      x: e[k + 12],
      y: e[k + 13],
      z: e[k + 14],
      sx: e[k],
      sy: e[k + 5],
      sz: e[k + 10],
      r: m.color[i * 3],
      g: m.color[i * 3 + 1],
      b: m.color[i * 3 + 2],
      shown: m.shown ? (m.shown[i] as number) & 63 : 63,
    });
  }
  return list;
}

/** The size of the cells blocks of this size stand in (m): a whole number of grid cells it covers, else its own size. */
function pitchOf(size: number, grid: number): number {
  const g = Math.floor((size + 1e-3) / grid);
  return g >= 1 ? g * grid : size;
}

/** Builds one mesh's arrays as quads are added. */
class Quads {
  readonly position: number[] = [];
  readonly normal: number[] = [];
  readonly head: number[] = [];
  readonly index: number[] = [];
  readonly data: number[] = [];
  quads = 0;
  faces = 0;

  /** A cell's block, in the order the shader counts them (across, then along); returns its index. */
  block(b: Block): void {
    this.data.push(b.r, b.g, b.b, b.sy);
  }

  /**
   * A quad: corners `c` (4 × xyz, round it either way), facing `n`, its grid `rect`, `w` × `h` cells from data
   * cell `base`, of `kind`, standing for `faces` block faces.
   */
  add(c: readonly number[], n: readonly [number, number, number], rect: readonly [number, number, number, number], w: number, h: number, base: number, kind: number, faces: number): void {
    const v0 = this.position.length / 3;
    // (front-facing: counter-clockwise seen from where the normal points)
    const ux = c[3] - c[0];
    const uy = c[4] - c[1];
    const uz = c[5] - c[2];
    const vx = c[6] - c[0];
    const vy = c[7] - c[1];
    const vz = c[8] - c[2];
    const facing = (uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2];
    const order = facing >= 0 ? [0, 1, 2, 3] : [3, 2, 1, 0];
    for (const i of order) {
      this.position.push(c[i * 3], c[i * 3 + 1], c[i * 3 + 2]);
      this.normal.push(n[0] * 127, n[1] * 127, n[2] * 127);
    }
    this.head.push(rect[0], rect[1], rect[2], rect[3], w, h, base, kind);
    this.index.push(v0, v0 + 1, v0 + 2, v0, v0 + 2, v0 + 3);
    this.quads++;
    this.faces += faces;
  }
}

/** One family's faces (of the seen blocks, or the rest) joined into `q`. */
function joinFamily(q: Quads, list: Block[], grid: number): void {
  const groups = new Map<string, number[]>();
  const put = (key: string, j: number) => {
    let g = groups.get(key);
    if (!g) groups.set(key, (g = []));
    g.push(j);
  };
  for (let j = 0; j < list.length; j++) {
    const b = list[j];
    const s = b.shown;
    // (sides: the plane, the height range, the size across and along)
    if (s & 4) put(`t${mm(b.y + b.sy / 2)}|${mm(b.sx)}|${mm(b.sz)}`, j);
    if (s & 8) put(`b${mm(b.y - b.sy / 2)}|${mm(b.sx)}|${mm(b.sz)}`, j);
    const ys = `${mm(b.y - b.sy / 2)}|${mm(b.y + b.sy / 2)}|${mm(b.sx)}|${mm(b.sz)}`;
    if (s & 1) put(`x+${mm(b.x + b.sx / 2)}|${ys}`, j);
    if (s & 2) put(`x-${mm(b.x - b.sx / 2)}|${ys}`, j);
    if (s & 16) put(`z+${mm(b.z + b.sz / 2)}|${ys}`, j);
    if (s & 32) put(`z-${mm(b.z - b.sz / 2)}|${ys}`, j);
  }
  for (const [key, members] of groups) {
    const side = key[0];
    if (side === 't' || side === 'b') joinFlat(q, list, members, side === 't', grid);
    else joinSide(q, list, members, side === 'x', key[1] === '+', grid);
  }
}

/** Tops (or bottoms) at one height and size: rectangles of cells on the grid, and a quad each for the rest. */
function joinFlat(q: Quads, list: Block[], members: number[], top: boolean, grid: number): void {
  const ref = list[members[0]];
  const px = pitchOf(ref.sx, grid);
  const pz = pitchOf(ref.sz, grid);
  const y = top ? ref.y + ref.sy / 2 : ref.y - ref.sy / 2;
  const n: [number, number, number] = [0, top ? 1 : -1, 0];
  const kind = top ? FaceKind.top : FaceKind.bottom;
  // (cells on the grid through the first block: i across x, k along z)
  const at = new Map<number, number>();
  const cells: [number, number, number][] = [];
  for (const j of members) {
    const b = list[j];
    const fi = (b.x - ref.x) / px;
    const fk = (b.z - ref.z) / pz;
    const i = Math.round(fi);
    const k = Math.round(fk);
    const key = cellKey(i, k);
    if (Math.abs(fi - i) > ON_GRID || Math.abs(fk - k) > ON_GRID || at.has(key)) {
      single(q, b, y, n, kind);
      continue;
    }
    at.set(key, j);
    cells.push([i, k, j]);
  }
  cells.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  const used = new Set<number>();
  const free = (i: number, k: number) => at.has(cellKey(i, k)) && !used.has(cellKey(i, k));
  for (const [i, k] of cells) {
    if (used.has(cellKey(i, k))) continue;
    let w = 1;
    while (free(i + w, k)) w++;
    let h = 1;
    for (;;) {
      let row = true;
      for (let a = 0; a < w && row; a++) row = free(i + a, k + h);
      if (!row) break;
      h++;
    }
    const base = q.data.length / 4;
    for (let c = 0; c < h; c++)
      for (let a = 0; a < w; a++) {
        used.add(cellKey(i + a, k + c));
        q.block(list[at.get(cellKey(i + a, k + c))!]);
      }
    // (the quad covers the blocks as they are, overhangs too; the grid starts at the first cell's edge)
    const cx0 = ref.x + i * px;
    const cz0 = ref.z + k * pz;
    const xa = cx0 - ref.sx / 2;
    const xb = ref.x + (i + w - 1) * px + ref.sx / 2;
    const za = cz0 - ref.sz / 2;
    const zb = ref.z + (k + h - 1) * pz + ref.sz / 2;
    q.add([xa, y, za, xa, y, zb, xb, y, zb, xb, y, za], n, [cx0 - px / 2, cz0 - pz / 2, px, pz], w, h, base, kind, w * h);
  }
}

/** A block's top or bottom alone: one cell its own size. */
function single(q: Quads, b: Block, y: number, n: [number, number, number], kind: number): void {
  const base = q.data.length / 4;
  q.block(b);
  const xa = b.x - b.sx / 2;
  const xb = b.x + b.sx / 2;
  const za = b.z - b.sz / 2;
  const zb = b.z + b.sz / 2;
  q.add([xa, y, za, xa, y, zb, xb, y, zb, xb, y, za], n, [xa, za, b.sx, b.sz], 1, 1, base, kind, 1);
}

/** Sides in one plane, at one height range and size: runs of cells along the wall, and a quad each for the rest. */
function joinSide(q: Quads, list: Block[], members: number[], xSide: boolean, plus: boolean, grid: number): void {
  const ref = list[members[0]];
  // (along the wall: z for an x side, x for a z side)
  const along = (b: Block) => (xSide ? b.z : b.x);
  const sizeAlong = xSide ? ref.sz : ref.sx;
  const across = xSide ? ref.sx : ref.sz;
  const p = pitchOf(sizeAlong, grid);
  const plane = xSide ? ref.x + (plus ? 1 : -1) * (ref.sx / 2) : ref.z + (plus ? 1 : -1) * (ref.sz / 2);
  const y0 = ref.y - ref.sy / 2;
  const y1 = ref.y + ref.sy / 2;
  const n: [number, number, number] = xSide ? [plus ? 1 : -1, 0, 0] : [0, 0, plus ? 1 : -1];
  const kind = xSide ? (plus ? FaceKind.px : FaceKind.nx) : plus ? FaceKind.pz : FaceKind.nz;
  const at = new Map<number, number>();
  const cells: number[] = [];
  const quad = (u0: number, u1: number, grid0: number, step: number, w: number, base: number, faces: number) => {
    const c = xSide ? [plane, y0, u0, plane, y1, u0, plane, y1, u1, plane, y0, u1] : [u0, y0, plane, u0, y1, plane, u1, y1, plane, u1, y0, plane];
    q.add(c, n, [grid0, across, step, ref.y], w, 1, base, kind, faces);
  };
  for (const j of members) {
    const b = list[j];
    const fi = (along(b) - along(ref)) / p;
    const i = Math.round(fi);
    if (Math.abs(fi - i) > ON_GRID || at.has(i)) {
      const base = q.data.length / 4;
      q.block(b);
      quad(along(b) - sizeAlong / 2, along(b) + sizeAlong / 2, along(b) - sizeAlong / 2, sizeAlong, 1, base, 1);
      continue;
    }
    at.set(i, j);
    cells.push(i);
  }
  cells.sort((a, b) => a - b);
  for (let s = 0; s < cells.length; ) {
    let e = s + 1;
    while (e < cells.length && cells[e] === cells[e - 1] + 1) e++;
    const base = q.data.length / 4;
    for (let t = s; t < e; t++) q.block(list[at.get(cells[t])!]);
    const first = along(ref) + cells[s] * p;
    const last = along(ref) + cells[e - 1] * p;
    quad(first - sizeAlong / 2, last + sizeAlong / 2, first - p / 2, p, e - s, base, e - s);
    s = e;
  }
}

/** A cell's key in a map (cells within ±2^20 of the first). */
const cellKey = (i: number, k: number) => (i + 1048576) * 2097152 + (k + 1048576);

/** The arrays, typed, with the bounds. */
function pack(q: Quads, mat: VoxelMaterialKey, seenIndex: number): PackedMergedMesh {
  const position = Float32Array.from(q.position);
  let [x0, y0, z0, x1, y1, z1] = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let i = 0; i < position.length; i += 3) {
    x0 = Math.min(x0, position[i]);
    y0 = Math.min(y0, position[i + 1]);
    z0 = Math.min(z0, position[i + 2]);
    x1 = Math.max(x1, position[i]);
    y1 = Math.max(y1, position[i + 1]);
    z1 = Math.max(z1, position[i + 2]);
  }
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const cz = (z0 + z1) / 2;
  let r2 = 0;
  for (let i = 0; i < position.length; i += 3) r2 = Math.max(r2, (position[i] - cx) ** 2 + (position[i + 1] - cy) ** 2 + (position[i + 2] - cz) ** 2);
  const quad = new Float32Array(q.quads * 4);
  for (let i = 0; i < quad.length; i++) quad[i] = i >> 2;
  return {
    mat,
    seenIndex,
    position,
    normal: Int8Array.from(q.normal),
    quad,
    head: Float32Array.from(q.head),
    index: position.length / 3 <= 65536 ? Uint16Array.from(q.index) : Uint32Array.from(q.index),
    data: Float32Array.from(q.data),
    quads: q.quads,
    faces: q.faces,
    sphere: Float64Array.of(cx, cy, cz, Math.sqrt(r2)),
    box: Float64Array.of(x0, y0, z0, x1, y1, z1),
  };
}

/** The buffers of a merged group (to move it to another thread without a copy). */
export function mergedBuffers(g: PackedMergedGroup, out: ArrayBufferLike[] = []): ArrayBufferLike[] {
  for (const m of g.meshes) for (const a of [m.position, m.normal, m.quad, m.head, m.index, m.data, m.sphere, m.box]) out.push(a.buffer);
  return out;
}
