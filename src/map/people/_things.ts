import {
  BoxGeometry,
  Color,
  DynamicDrawUsage,
  Euler,
  Frustum,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshDepthMaterial,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
} from 'three';
import { CastView } from '../cull';
import { devLive, devPick } from '../devFlag';
import { graphicsNow, pixelSize } from '../graphics';
import { SHORT, SHORT_NOW } from '../shortView';
import type { MapFrame } from '../types';

/**
 * The people's things (boats, the ox cart, kites and their strings, the
 * thrown net and its splash, torch stands, the fruit stall…): every box of
 * them is one instance of ONE InstancedMesh of a unit cube (a draw, and one
 * more for its shadow), with its own colour and, for flames, a glow that
 * blooms at night. Written from the CPU, and only when a thing moves.
 *
 * - A **rig** (`Rig`) is a thing made of boxes in its own space (feet on
 *   y = 0, facing +z, +x its left, like the people), grouped in **parts**
 *   that turn about their own pivot (a cart's wheels, a kite's tail). Make
 *   its boxes with `RigDef.box`, then `rig.place(...)` and `rig.turn(part,
 *   …)`; `rig.write()` puts every box on the map (cheap: one matrix product
 *   a box). `rig.hide()` folds it away.
 * - Loose boxes (a kite's string, a splash ring's bits): `things.segment`
 *   (a box stretched between two points) and `things.put` (a box at a
 *   point, turned about y).
 *
 * `flush(night)` once a frame flags what changed (`flush(night, f)` when culled).
 *
 * Culled (`{ cull: true }`, the people's: index.ts): the mesh is not culled by
 * three (its things are all over the map), so before, every slot handed out
 * was drawn in every view, shown or not (the people's 2,715 boxes, 32.6 k
 * triangles, in a village walk where none of them gave a pixel). Now each
 * thing (the slots of one `alloc`: a rig, a string, a splash) has a sphere
 * round its shown boxes, and only the things in the view's frustum (with
 * their shadows when the people's things cast live ones: high and max) and
 * at least {@link THING_PX} pixels across are drawn: their boxes are packed
 * to the front of the mesh's buffers (in slot order), `count` is how many.
 * The slots keep their own copy (what `set`, `paint` and `hide` write); the
 * buffers are packed again when the things drawn change, else only the
 * boxes that changed are sent. `thingscull=0` in the URL (or the Dev panel,
 * live) draws every slot again, as before.
 */

/** A thing drawn smaller than this (px, its sphere's width) is left out (graphics.ts `pixelSize`: the camera's pixels, a phone's coarse ones sooner). */
export const THING_PX = 1.5;
/** …and taken back once it is this share bigger (no flicker on the line while the camera sways). */
const THING_HOLD = 1.1;
/** Only the people's things in view are drawn (`thingscull=0`: every slot, as before). */
export const THINGS_CULL = { on: devPick('thingscull') !== '0' };
devLive('things', "People's things: only those in view", THINGS_CULL);

/** A box of a rig: centre and size (m, rig space), colour (sRGB), part, glow (flames), turn (rad, about x, y, z). */
interface BoxDef {
  c: [number, number, number];
  s: [number, number, number];
  color: number;
  part: number;
  glow: number;
  rot?: [number, number, number];
}

/** The boxes of a rig and its parts' pivots. */
export class RigDef {
  readonly boxes: BoxDef[] = [];
  readonly pivots: [number, number, number][] = [[0, 0, 0]];

  /** A part turning about `pivot` (rig space); returns its id (0 is the rig itself). */
  part(pivot: [number, number, number]): number {
    this.pivots.push(pivot);
    return this.pivots.length - 1;
  }

  box(c: [number, number, number], s: [number, number, number], color: number, opts: { part?: number; glow?: number; rot?: [number, number, number] } = {}): this {
    this.boxes.push({ c, s, color, part: opts.part ?? 0, glow: opts.glow ?? 0, rot: opts.rot });
    return this;
  }
}

const M = new Matrix4();
const M2 = new Matrix4();
const P = new Matrix4();
const T = new Matrix4();
const Q = new Quaternion();
const E = new Euler();
const V = new Vector3();
const S = new Vector3();
const C = new Color();

/** Unchanged slots sent along between two changed ones (fewer uploads for a few bytes more). */
const GAP = 6;

/**
 * Slots written since the last flush: sent to the GPU as update ranges
 * (runs of slots; short gaps are sent along, fewer calls), not the whole
 * buffer.
 */
export class SlotMarks {
  private readonly marks: Uint8Array;
  private lo = Number.POSITIVE_INFINITY;
  private hi = -1;

  constructor(capacity: number) {
    this.marks = new Uint8Array(capacity);
  }

  mark(i: number, n = 1): void {
    this.marks.fill(1, i, i + n);
    if (i < this.lo) this.lo = i;
    if (i + n - 1 > this.hi) this.hi = i + n - 1;
  }

  /** Each marked slot, in order (then none is marked). */
  drain(each: (i: number) => void): void {
    if (this.hi < 0) return;
    const m = this.marks;
    for (let i = this.lo; i <= this.hi; i++) if (m[i]) each(i);
    m.fill(0, this.lo, this.hi + 1);
    this.lo = Number.POSITIVE_INFINITY;
    this.hi = -1;
  }

  /** Forget every mark. */
  clear(): void {
    if (this.hi >= 0) this.marks.fill(0, this.lo, this.hi + 1);
    this.lo = Number.POSITIVE_INFINITY;
    this.hi = -1;
  }

  /** Ranges of the marked slots onto `attrs` (each `size` floats a slot), flagged for upload; false if nothing was marked. */
  flush(attrs: readonly { attr: InstancedBufferAttribute; size: number }[]): boolean {
    if (this.hi < 0) return false;
    const m = this.marks;
    let i = this.lo;
    while (i <= this.hi) {
      if (!m[i]) {
        i++;
        continue;
      }
      let end = i;
      // (a gap of up to GAP slots goes along with the run)
      for (let j = i + 1; j <= this.hi && j <= end + GAP + 1; j++) if (m[j]) end = j;
      for (const { attr, size } of attrs) attr.addUpdateRange(i * size, (end - i + 1) * size);
      i = end + 1;
    }
    for (const { attr } of attrs) attr.needsUpdate = true;
    m.fill(0, this.lo, this.hi + 1);
    this.lo = Number.POSITIVE_INFINITY;
    this.hi = -1;
    return true;
  }
}

export interface ThingsOptions {
  /** Draw only the things in view and big enough to see (see the file's note): the people's. */
  cull?: boolean;
}

export class Things {
  readonly mesh: InstancedMesh;
  readonly capacity: number;
  /** Slots handed out so far. */
  used = 0;
  /** Culled: things handed out, drawn now, and their boxes drawn (for checks and the shot's log). */
  readonly stats = { things: 0, drawn: 0, boxes: 0, packs: 0 };
  private readonly glow: InstancedBufferAttribute;
  private readonly uniforms = { uThingGlow: { value: 1.5 } };
  private readonly moved: SlotMarks;
  private readonly painted: SlotMarks;
  private readonly matrixRanges: { attr: InstancedBufferAttribute; size: number }[];
  private readonly colorRanges: { attr: InstancedBufferAttribute; size: number }[];
  /** Each slot's matrix, colour and glow as last written (culled: the mesh's buffers hold the drawn ones, packed; else these are its buffers). */
  private readonly slotM: Float32Array;
  private readonly slotC: Float32Array;
  private readonly slotG: Float32Array;
  private readonly cull: boolean;
  /** Culled: each thing (an `alloc`): its first slot and size, its sphere round its shown boxes (x, y, z, r; r < 0: none shown), stale, drawn, where its boxes start in the buffers. */
  private readonly start: number[] = [];
  private readonly size: number[] = [];
  private sphere = new Float32Array(0);
  private stale = new Uint8Array(0);
  private drawn = new Uint8Array(0);
  private at = new Int32Array(0);
  /** The thing each slot belongs to. */
  private readonly thingOf: Int32Array;
  /** Culled: the buffers' slots written since the last flush (packed places). */
  private readonly packedMoved: SlotMarks;
  private readonly packedPainted: SlotMarks;
  /** Culled: the things drawn were all of them last time (every slot, as unculled). */
  private all = false;
  private readonly frustum = new Frustum();
  private readonly cast = new CastView();

  constructor(capacity: number, opts: ThingsOptions = {}) {
    this.capacity = capacity;
    this.cull = !!opts.cull;
    this.moved = new SlotMarks(capacity);
    this.painted = new SlotMarks(capacity);
    this.packedMoved = new SlotMarks(this.cull ? capacity : 0);
    this.packedPainted = new SlotMarks(this.cull ? capacity : 0);
    this.thingOf = new Int32Array(this.cull ? capacity : 0);
    const geo = new BoxGeometry(1, 1, 1);
    this.glow = new InstancedBufferAttribute(new Float32Array(capacity), 1);
    geo.setAttribute('aThingGlow', this.glow);
    const material = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0 });
    material.name = 'people:things';
    const u = this.uniforms;
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, u);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aThingGlow;\nvarying float vThingGlow;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vThingGlow = aThingGlow;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uThingGlow;\nvarying float vThingGlow;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += diffuseColor.rgb * vThingGlow * uThingGlow;');
    };
    material.customProgramCacheKey = () => 'people:things';
    // (flames cast no shadow)
    const depth = new MeshDepthMaterial();
    depth.name = 'people:things depth';
    depth.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aThingGlow;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n  if (aThingGlow > 0.0) transformed = vec3(0.0);');
    };
    depth.customProgramCacheKey = () => 'people:things depth';
    const mesh = new InstancedMesh(geo, material, capacity);
    mesh.name = 'people:things';
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    (mesh.instanceMatrix.array as Float32Array).fill(0);
    mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(capacity * 3).fill(1), 3);
    mesh.instanceColor.setUsage(DynamicDrawUsage);
    // (things are spread over the map: one draw, no culling by three; culled, the things drawn are picked here)
    mesh.frustumCulled = false;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.customDepthMaterial = depth;
    mesh.count = 0;
    mesh.raycast = () => {};
    this.mesh = mesh;
    this.matrixRanges = [{ attr: mesh.instanceMatrix, size: 16 }];
    this.colorRanges = [
      { attr: mesh.instanceColor!, size: 3 },
      { attr: this.glow, size: 1 },
    ];
    // (culled: the slots' own copy; else the mesh's buffers are the slots)
    this.slotM = this.cull ? new Float32Array(capacity * 16) : (mesh.instanceMatrix.array as Float32Array);
    this.slotC = this.cull ? new Float32Array(capacity * 3).fill(1) : (mesh.instanceColor.array as Float32Array);
    this.slotG = this.cull ? new Float32Array(capacity) : (this.glow.array as Float32Array);
  }

  /** `n` slots (hidden until written); returns the first. */
  alloc(n: number): number {
    if (this.used + n > this.capacity) throw new Error('people: things are full');
    const i = this.used;
    this.used += n;
    if (!this.cull) {
      this.mesh.count = this.used;
      return i;
    }
    // (a new thing: its slots, nothing shown yet; the buffers are packed again at the next flush)
    const k = this.start.length;
    this.start.push(i);
    this.size.push(n);
    this.thingOf.fill(k, i, i + n);
    if (k >= this.drawn.length) {
      const grow = Math.max(64, k * 2);
      const sphere = new Float32Array(grow * 4);
      sphere.set(this.sphere);
      this.sphere = sphere;
      const stale = new Uint8Array(grow);
      stale.set(this.stale);
      this.stale = stale;
      const drawn = new Uint8Array(grow);
      drawn.set(this.drawn);
      this.drawn = drawn;
      const at = new Int32Array(grow);
      at.set(this.at);
      this.at = at;
    }
    this.sphere[k * 4 + 3] = -1;
    this.stale[k] = 0;
    this.drawn[k] = 0;
    this.all = false;
    this.stats.things = k + 1;
    return i;
  }

  /** Colour (sRGB) and glow of slot `i`. */
  paint(i: number, color: number, glow = 0): void {
    C.setHex(color);
    const a = this.slotC;
    // (compared as the buffers hold them: float32)
    const r = Math.fround(C.r);
    const g = Math.fround(C.g);
    const b = Math.fround(C.b);
    glow = Math.fround(glow);
    if (a[i * 3] === r && a[i * 3 + 1] === g && a[i * 3 + 2] === b && this.slotG[i] === glow) return;
    a[i * 3] = r;
    a[i * 3 + 1] = g;
    a[i * 3 + 2] = b;
    this.slotG[i] = glow;
    this.painted.mark(i);
  }

  /** Slot `i` takes the matrix `m` (sent to the GPU only if it changed). */
  set(i: number, m: Matrix4): void {
    const a = this.slotM;
    const e = m.elements;
    const o = i * 16;
    let k = 0;
    while (k < 16 && a[o + k] === Math.fround(e[k])) k++;
    if (k === 16) return;
    for (; k < 16; k++) a[o + k] = e[k];
    this.moved.mark(i);
    if (this.cull) this.stale[this.thingOf[i]] = 1;
  }

  /** Fold slot `i` away. */
  hide(i: number, n = 1): void {
    const a = this.slotM;
    if (a[i * 16 + 15] === 0 && a[(i + n - 1) * 16 + 15] === 0) return;
    a.fill(0, i * 16, (i + n) * 16);
    this.moved.mark(i, n);
    // (every thing the slots belong to)
    if (this.cull) for (let s = i; s < i + n; ) {
      const k = this.thingOf[s];
      this.stale[k] = 1;
      s = this.start[k] + this.size[k];
    }
  }

  /** A box in slot `i` at (x, y, z) (its middle), size (sx, sy, sz), turned `yaw` about y. */
  put(i: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, yaw = 0): void {
    Q.setFromAxisAngle(V.set(0, 1, 0), yaw);
    M.compose(V.set(x, y, z), Q, S.set(sx, sy, sz));
    this.set(i, M);
  }

  /** A box in slot `i` stretched from a to b, `w` thick (a string, a rope, a pole). */
  segment(i: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number, w: number): void {
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    // (not Math.hypot: it allocates on every call in V8)
    const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (len < 1e-4) return this.hide(i);
    Q.setFromUnitVectors(V.set(0, 0, 1), S.set(dx / len, dy / len, dz / len));
    M.compose(V.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2), Q, S.set(w, w, len));
    this.set(i, M);
  }

  /**
   * Once a frame: the glow (brighter at night) and the buffers that changed. Culled, `f` is the frame whose view
   * picks the things drawn (none given: every thing, as unculled).
   */
  flush(night: number, f?: MapFrame): void {
    this.uniforms.uThingGlow.value = 1.2 + 3.2 * night;
    if (!this.cull) {
      // (only the slots that changed: a rig's boxes, a string)
      this.moved.flush(this.matrixRanges);
      this.painted.flush(this.colorRanges);
      return;
    }
    const n = this.start.length;
    // The spheres of the things whose boxes changed.
    for (let k = 0; k < n; k++) if (this.stale[k]) this.bound(k);
    // The things drawn now: all of them (switched off, or no view), else those in view and big enough.
    const every = !THINGS_CULL.on || !f;
    let changed = every !== this.all;
    if (every) {
      for (let k = 0; k < n; k++) if (!this.drawn[k]) this.drawn[k] = 1;
    } else changed = this.pick(f!) || changed;
    this.all = every;
    if (changed) this.pack(every);
    else this.send();
  }

  /** The sphere round thing `k`'s shown boxes (a unit cube each, turned and stretched by its matrix). */
  private bound(k: number): void {
    this.stale[k] = 0;
    const m = this.slotM;
    let x0 = Infinity;
    let y0 = Infinity;
    let z0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    let z1 = -Infinity;
    for (let s = this.start[k], e = s + this.size[k]; s < e; s++) {
      const o = s * 16;
      const hx = 0.5 * (Math.abs(m[o]) + Math.abs(m[o + 4]) + Math.abs(m[o + 8]));
      const hy = 0.5 * (Math.abs(m[o + 1]) + Math.abs(m[o + 5]) + Math.abs(m[o + 9]));
      const hz = 0.5 * (Math.abs(m[o + 2]) + Math.abs(m[o + 6]) + Math.abs(m[o + 10]));
      // (a hidden box: folded to nothing)
      if (hx + hy + hz === 0) continue;
      const x = m[o + 12];
      const y = m[o + 13];
      const z = m[o + 14];
      if (x - hx < x0) x0 = x - hx;
      if (y - hy < y0) y0 = y - hy;
      if (z - hz < z0) z0 = z - hz;
      if (x + hx > x1) x1 = x + hx;
      if (y + hy > y1) y1 = y + hy;
      if (z + hz > z1) z1 = z + hz;
    }
    const q = k * 4;
    if (x0 > x1) {
      this.sphere[q + 3] = -1;
      return;
    }
    this.sphere[q] = (x0 + x1) / 2;
    this.sphere[q + 1] = (y0 + y1) / 2;
    this.sphere[q + 2] = (z0 + z1) / 2;
    this.sphere[q + 3] = 0.5 * Math.sqrt((x1 - x0) ** 2 + (y1 - y0) ** 2 + (z1 - z0) ** 2);
  }

  /** Which things are drawn in `f`'s view; true if that changed. */
  private pick(f: MapFrame): boolean {
    const cam = f.camera;
    _pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(_pm);
    const planes = this.frustum.planes;
    const ex = cam.matrixWorld.elements[12];
    const ey = cam.matrixWorld.elements[13];
    const ez = cam.matrixWorld.elements[14];
    // (a thing `2r` across at `d` m spans 2r / (d · pixel) pixels)
    const pixel = pixelSize(cam);
    // (live shadows of the things: one out of view may cast into it, cull.ts `CastView`; the still shadows of low and medium leave them out)
    const shadows = this.mesh.castShadow && !graphicsNow.stillShadows;
    if (shadows) this.cast.set(f);
    const short = SHORT_NOW.on ? SHORT.far : Infinity;
    let changed = false;
    for (let k = 0, n = this.start.length; k < n; k++) {
      const q = k * 4;
      const r = this.sphere[q + 3];
      let want = r >= 0;
      if (want) {
        const x = this.sphere[q];
        const y = this.sphere[q + 1];
        const z = this.sphere[q + 2];
        const dx = x - ex;
        const dy = y - ey;
        const dz = z - ez;
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        const was = this.drawn[k] === 1;
        // (big enough: a little bigger to come back; within the short view's reach: shortView.ts)
        want = 2 * r >= THING_PX * (was ? 1 : THING_HOLD) * Math.max(d, 1e-3) * pixel && d - r <= short;
        if (want) {
          if (shadows) want = this.cast.seesShadow(_c.set(x, y, z), r, 2 * r);
          else {
            // (the side planes and the near one: the far plane moves with the short view after the parts' update)
            for (let p = 0; p < 6 && want; p++) if (p !== 4 && planes[p].normal.x * x + planes[p].normal.y * y + planes[p].normal.z * z + planes[p].constant < -r) want = false;
          }
        }
      }
      const w = want ? 1 : 0;
      if (w !== this.drawn[k]) {
        this.drawn[k] = w;
        changed = true;
      }
    }
    return changed;
  }

  /** The drawn things' boxes packed to the front of the buffers (slot order), all of them sent. */
  private pack(every: boolean): void {
    const mesh = this.mesh;
    const gm = mesh.instanceMatrix.array as Float32Array;
    const gc = mesh.instanceColor!.array as Float32Array;
    const gg = this.glow.array as Float32Array;
    let at = 0;
    let things = 0;
    for (let k = 0, n = this.start.length; k < n; k++) {
      if (!this.drawn[k]) continue;
      const s = this.start[k];
      const z = this.size[k];
      this.at[k] = at;
      gm.set(this.slotM.subarray(s * 16, (s + z) * 16), at * 16);
      gc.set(this.slotC.subarray(s * 3, (s + z) * 3), at * 3);
      gg.set(this.slotG.subarray(s, s + z), at);
      at += z;
      things++;
    }
    // (every slot, as unculled: the buffers are the slots as they are)
    if (every) at = this.used;
    mesh.count = at;
    for (const a of [mesh.instanceMatrix, mesh.instanceColor!, this.glow]) {
      a.clearUpdateRanges();
      // (nothing drawn: nothing to send)
      if (!at) continue;
      a.addUpdateRange(0, at * a.itemSize);
      a.needsUpdate = true;
    }
    this.moved.clear();
    this.painted.clear();
    this.stats.drawn = things;
    this.stats.boxes = at;
    this.stats.packs++;
  }

  /** The drawn things' boxes that changed since the last flush, sent at their packed places. */
  private send(): void {
    const gm = this.mesh.instanceMatrix.array as Float32Array;
    const gc = this.mesh.instanceColor!.array as Float32Array;
    const gg = this.glow.array as Float32Array;
    this.moved.drain((s) => {
      const k = this.thingOf[s];
      if (!this.drawn[k]) return;
      const g = this.at[k] + s - this.start[k];
      gm.set(this.slotM.subarray(s * 16, s * 16 + 16), g * 16);
      this.packedMoved.mark(g);
    });
    this.painted.drain((s) => {
      const k = this.thingOf[s];
      if (!this.drawn[k]) return;
      const g = this.at[k] + s - this.start[k];
      gc[g * 3] = this.slotC[s * 3];
      gc[g * 3 + 1] = this.slotC[s * 3 + 1];
      gc[g * 3 + 2] = this.slotC[s * 3 + 2];
      gg[g] = this.slotG[s];
      this.packedPainted.mark(g);
    });
    this.packedMoved.flush(this.matrixRanges);
    this.packedPainted.flush(this.colorRanges);
  }
}

const _pm = new Matrix4();
const _c = new Vector3();

/** A thing on the map made of a rig's boxes (see `Things`). */
export class Rig {
  readonly base: number;
  readonly n: number;
  shown = false;
  /** Each box's own matrix (its middle, turn and size) in its part's space. */
  private readonly local: Matrix4[];
  private readonly parts: Matrix4[];
  private readonly turns: Matrix4[];
  private readonly root = new Matrix4();
  /** Placed or turned otherwise since the last write (a rig standing still is written once). */
  private moved = true;

  constructor(
    readonly things: Things,
    readonly def: RigDef,
  ) {
    this.n = def.boxes.length;
    this.base = things.alloc(this.n);
    this.local = def.boxes.map((b) => {
      const [px, py, pz] = def.pivots[b.part];
      Q.setFromEuler(E.set(...(b.rot ?? [0, 0, 0]), 'YXZ'));
      return new Matrix4().compose(V.set(b.c[0] - px, b.c[1] - py, b.c[2] - pz), Q, S.set(...b.s));
    });
    def.boxes.forEach((b, k) => things.paint(this.base + k, b.color, b.glow));
    this.parts = def.pivots.map(() => new Matrix4());
    this.turns = def.pivots.map(() => new Matrix4());
  }

  /** Recolour box `k` (e.g. a kite's sail, the cart's load). */
  paint(k: number, color: number, glow = 0): void {
    this.things.paint(this.base + k, color, glow);
  }

  /** Where the rig is: feet at (x, y, z), heading `yaw` (0 = +z), then `pitch` (front down) and `roll` (left side up), scaled `k`. */
  place(x: number, y: number, z: number, yaw: number, pitch = 0, roll = 0, k = 1): this {
    Q.setFromEuler(E.set(pitch, yaw, roll, 'YXZ'));
    M2.compose(V.set(x, y, z), Q, S.set(k, k, k));
    if (!this.root.equals(M2)) {
      this.root.copy(M2);
      this.moved = true;
    }
    return this;
  }

  /** Turn part `p` about its pivot: (x, y, z) angles (rad, applied y, then x, then z). */
  turn(p: number, ax: number, ay = 0, az = 0): this {
    Q.setFromEuler(E.set(ax, ay, az, 'YXZ'));
    M2.makeRotationFromQuaternion(Q);
    if (!this.turns[p].equals(M2)) {
      this.turns[p].copy(M2);
      this.moved = true;
    }
    return this;
  }

  /** Put every box on the map (nothing to do if it is there already and has not moved). */
  write(): void {
    if (this.shown && !this.moved) return;
    this.moved = false;
    const piv = this.def.pivots;
    for (let p = 0; p < piv.length; p++) {
      // root · T(pivot) · turn
      T.makeTranslation(piv[p][0], piv[p][1], piv[p][2]);
      this.parts[p].multiplyMatrices(this.root, T).multiply(this.turns[p]);
    }
    const boxes = this.def.boxes;
    for (let k = 0; k < this.n; k++) {
      P.multiplyMatrices(this.parts[boxes[k].part], this.local[k]);
      this.things.set(this.base + k, P);
    }
    this.shown = true;
  }

  /** A point of the rig (rig space) on the map, as last placed. */
  point(x: number, y: number, z: number, out: Vector3): Vector3 {
    return out.set(x, y, z).applyMatrix4(this.root);
  }

  hide(): void {
    if (!this.shown) return;
    this.shown = false;
    this.things.hide(this.base, this.n);
  }
}
