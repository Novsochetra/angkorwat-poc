import {
  BufferGeometry,
  Color,
  Frustum,
  FrontSide,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshDepthMaterial,
  NearestFilter,
  PerspectiveCamera,
  RGBAFormat,
  Scene,
  UnsignedByteType,
  Vector3,
  WebGLCoordinateSystem,
  WebGLRenderTarget,
  type BufferAttribute,
  type InterleavedBufferAttribute,
  type Material,
  type Object3D,
  type WebGLProgramParametersWithUniforms,
  type WebGLRenderer,
} from 'three';
import { skipBackFacets } from '../voxel/backFacets';
import { injectVoxelVertex, VOXEL_MATERIALS, voxelPatternOf, type VoxelMaterialKey } from '../voxel/materials';
import { devChoice, devPick, devSwitch } from './devFlag';
import { PHONE } from './graphics';
import { OVERVIEW } from './layout';
import { freezeMatrices } from './matrices';
import { view } from './resolution';
import type { MapFrame, MapPart } from './types';

/**
 * The overview draws only the blocks its camera can see (December 2026: an
 * iPhone's frame is bound by triangles, about ten a pixel in the expedition
 * picker, and a third of the land's, trees', road's and temples' blocks it
 * drew in portrait were out of the frame, inside meshes 100–300 m across).
 *
 * Once the map is built (its first frame, under the loading screen), and
 * again whenever the view changes shape, while the camera rests on the
 * overview:
 * - **Out of the frame**: every block of the tested meshes ({@link isPart},
 *   {@link OverviewSeen.candidate}) is a box (grown by the leaves' sway where
 *   they sway), left out if it is past one of the frame's sides from every
 *   point the camera's lean and sway can bring it to ({@link ENVELOPE}: the
 *   eye moves 0.6 m at most, the view turns about 0.7°). Exact: the picture
 *   is the same, pixel for pixel.
 * - **Hidden behind the land** (`ovseen=hidden`, or the Dev panel's choice;
 *   not the game's own): the land's blocks ({@link hidesIn}) are drawn from
 *   the overview camera into a picture of their depth (m), shaped as their
 *   shader shapes them (voxel/materials.ts `injectVoxelVertex`; their covered
 *   sides left out as the cut materials leave them out, veg/sway.ts and
 *   cull.ts; a chunk's bevelled blocks where it draws its plain twin: what is
 *   smaller hides less), as dense as the scene's pixels, a little wider than
 *   the view, and read back. A block is kept if any pixel of its rectangle
 *   there, grown by how far a nearer block can slide over it while the eye
 *   moves and {@link PAD_PX}, is deeper than its nearest point less its own
 *   depth. Not exact, and so not the game's own: the land has pinholes, a
 *   fraction of a pixel, where its blocks' corners meet, and as the camera
 *   sways a pixel now and then falls through one and shows what is behind
 *   (the hills behind, now left out: the haze shows instead, a pixel for a
 *   frame; a few times in a hundred poses in portrait, one in fifteen on a
 *   phone held sideways). The trees, the road and the temples hide nothing
 *   (their gaps let far more through).
 * - **A copy of the kept blocks**: each mesh with blocks left out gets a copy
 *   with only those (their instances' data copied; the mesh's shape,
 *   material, round and choice of back facets followed each frame:
 *   voxel/backFacets.ts), drawn instead of it by the view camera while the
 *   camera stays within the lean and sway. The meshes are left as they are
 *   (the walk maps, the bamboo cutting, the bug report's picks hold their
 *   blocks by index): the shadow passes, the snow's map from above, the
 *   mini-map, every other picture draws them whole. A mesh with none kept is
 *   not drawn at all; one with nearly all kept ({@link KEEP_ALL}) draws
 *   itself.
 * - **Anything changes**: a copied mesh whose blocks or place change draws
 *   itself from then on; the land changing (or hidden, or shown), or the
 *   view's shape, the copies all go and the work is done again once things
 *   have settled (a mesh that changed is left out of it). After the first
 *   time the work is spread over frames ({@link SLICE_MS} a frame). Leaving
 *   the overview (a place's card, roaming, the story, the free camera) every
 *   mesh draws whole at once; back on it, the copies at once.
 *
 * Which picture gets the copies: three asks each mesh `intersectsFrustum` as
 * it lists what to draw; only the view camera's frustum, as it is this frame
 * while it rests, is answered with the copies ({@link OverviewSeen.view}: its
 * six planes compared).
 *
 * `ovseen=0|hidden` in the address (or the Dev panel's choice, after a
 * reload): off, or hidden blocks too; the Dev panel's "Now" switch turns it
 * off and on live; `ovpad=`, `ovss=2` (the depth picture twice as dense) for
 * the hidden blocks; `ovseendbg=1` logs the work; `window.__ovSeen` (`stats`,
 * `enabled`).
 */

/** The parts whose still voxel meshes are tested ({@link OverviewSeen.candidate} picks the meshes). */
const isPart = (name: string) => ['terrain', 'vegetation', 'path', 'jungle', 'camps', 'hamlet'].includes(name) || name.startsWith('landmark:');
/**
 * The part whose blocks hide others: the land, closed to its seams. Not the road's paving, the temples' and ruins'
 * stones (the land under them shows through pinholes between their blocks, a pixel now and then), nor the hamlets'
 * (their toggles change with the clock) or the camps' (their swing).
 */
const hidesIn = (name: string) => name === 'terrain';
/** Families that never hide others: the trees' (the land behind crowns shows through gaps between them thinner than a pixel). */
const SEE_THROUGH = new Set(['mapLeaf', 'mapBark', 'petal']);

/**
 * The overview camera's lean and sway at most (camera.ts `MapCameraRig.update`: sway 0.22 m and lean 0.35 m to the
 * side, 0.1 + 0.18 m up; the aim 0.0055 + 0.004 of the distance to the side, 0.0015 + 0.002 up), with a little room:
 * the eye moves `side` m along the view's right, `up` m up and so `along` the view; the aim `turn` and `tilt` of the
 * distance; the view's right stays level within `roll`.
 */
const ENVELOPE = { side: 0.6, up: 0.3, along: 0.02, turn: 0.0097, tilt: 0.0037, roll: 0.001 };

/**
 * The leaves' sway at most (m, veg/sway.ts `swayAt` in a full wind, × its 1.6 for the highest leaves): their blocks
 * grow by it. A phone's leaves stand still (veg/sway.ts `STILL`: `sway=1|0` in the address picks either, as there).
 */
const LEAF_SWAY = 0.7;
const SWAY_STILL = (() => {
  const want = typeof location === 'undefined' ? null : devPick('sway');
  return want === '0' || (want !== '1' && PHONE);
})();

/** Pixels more round every block's rectangle (`ovpad=`): where three ridges' edges meet, 1 px left a one-pixel glimpse of what is behind in a pose in two (844 × 390), 2 px in one in fifteen. */
const PAD_PX = Number(devPick('ovpad') ?? 2);
/** A block is hidden only if what is in front of it is nearer than its nearest point by this share of its own depth more. */
const BEHIND = 1;
/** A block whose nearest point is this near the camera (m) is kept. */
const NEAR_M = 2;
/** Depth kept in the picture (m): its 24 bits are a millimetre each. */
const RANGE = 16384;
/** A mesh with more than this share of its blocks kept draws itself (no copy). */
const KEEP_ALL = 0.9;
/** Meshes with fewer blocks than this are not tested. */
const MIN_BLOCKS = 16;
/** Seconds a change must have settled before the work is done again (a window being resized). */
const SETTLE = 0.4;
/** The work's share of a frame when it is done again (ms; the first time, under the loading screen, at once). */
const SLICE_MS = 4;

const params = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);
/** `ovseen=0|hidden` (or the Dev panel's kept choice): off, or hidden blocks too; else the game's own, the frame only. */
const MODE = devPick('ovseen');
/** The depth picture's pixels per scene pixel across (`ovss=2`: twice as dense, to compare). */
const SUPER = Math.min(3, Math.max(1, Number(devPick('ovss')) || 1));
const DEBUG = params.has('ovseendbg');

/** Hidden blocks are found too (not the game's own: see the file's comment). */
const findHidden = (): boolean => MODE === 'hidden';

/** The families that are seen through or glow: never tested (cull.ts `NO_COVER`). */
const SKIP_FAMILIES = new Set(['glow', 'water', 'wax']);

/** The hooks voxel/backFacets.ts gives a mesh, and three's own (found by giving them to a stand-in). */
const FACING = (() => {
  const g = new BufferGeometry();
  g.setIndex([0, 1, 2]);
  g.setAttribute('voxOpen', new InstancedBufferAttribute(new Float32Array(1), 1));
  const m = new InstancedMesh(g, undefined, 1);
  const plain = { before: m.onBeforeRender, after: m.onAfterRender };
  skipBackFacets(m);
  return { before: m.onBeforeRender, after: m.onAfterRender, plain };
})();

/**
 * How a mesh's material leaves out the sides of a block that lie against another (leaving a hole where that other
 * is not drawn): `open` the leaves' (veg/sway.ts `SW_CUT`: the sides not open in `voxOpen`, but the undersides),
 * `shown` cull.ts's cut copies (`CUT_VERTEX`: the sides not in `voxShown`), or none. Both do it on a plain box only;
 * the depth picture does it on any shape (each facet facing such a side), so it never hides more than is drawn.
 */
type Cut = 'open' | 'shown' | 'none';
function cutOf(m: InstancedMesh): Cut {
  const name = ((m.userData.voxRimOwn as Material | undefined) ?? (m.material as Material)).name;
  return name.includes('sway-cut') ? 'open' : name.split(':').includes('cut') ? 'shown' : 'none';
}

/** GLSL: the sides a cut leaves out, as the shaders above do (the facet's normal picks its side). */
const CUT_GLSL = /* glsl */ `
#if defined(OV_CUT_OPEN) || defined(OV_CUT_SHOWN)
{
  vec3 ovA = abs(normal);
  if (max(ovA.x, max(ovA.y, ovA.z)) > 0.9) {
    int ovSide = ovA.x > 0.5 ? (normal.x > 0.0 ? 1 : 2) : ovA.y > 0.5 ? (normal.y > 0.0 ? 4 : 8) : (normal.z > 0.0 ? 16 : 32);
    #ifdef OV_CUT_OPEN
      if (ovSide != 8 && (int(voxOpen + 0.5) & ovSide) == 0) gl_Position = vec4(0.0, 0.0, -2.0, 1.0);
    #else
      if (voxShown > 63.5 && (int(voxShown + 0.5) & ovSide) == 0) gl_Position = vec4(0.0, 0.0, -2.0, 1.0);
    #endif
  }
}
#endif`;

/** A voxel family's material for the depth picture: the family's vertex shape and cut, the depth (m) in 24 bits of RGB. */
const depthMaterials = new Map<string, MeshDepthMaterial>();
function depthMaterial(key: VoxelMaterialKey, cut: Cut): MeshDepthMaterial {
  const id = `${key}|${cut}`;
  let m = depthMaterials.get(id);
  if (m) return m;
  const spec = VOXEL_MATERIALS[key];
  const pattern = voxelPatternOf(key) !== undefined;
  m = new MeshDepthMaterial();
  m.defines = { ...(pattern ? { VOX_PAT: '' } : {}), ...(cut === 'open' ? { OV_CUT_OPEN: '' } : cut === 'shown' ? { OV_CUT_SHOWN: '' } : {}) };
  m.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
    injectVoxelVertex(shader, spec);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nvarying float vOvDepth;${cut === 'shown' ? '\nattribute float voxShown;' : ''}`)
      .replace('#include <project_vertex>', `#include <project_vertex>\nvOvDepth = -mvPosition.z;${CUT_GLSL}`);
    const f = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vOvDepth;');
    const end = f.lastIndexOf('}');
    shader.fragmentShader = `${f.slice(0, end)}
  uint ovU = uint(clamp(vOvDepth / ${RANGE.toFixed(1)}, 0.0, 1.0) * 16777215.0 + 0.5);
  gl_FragColor = vec4(float(ovU >> 16u), float((ovU >> 8u) & 255u), float(ovU & 255u), 255.0) / 255.0;
}`;
  };
  m.customProgramCacheKey = () => `ovseen-depth-v2${pattern ? ':pat' : ''}:${cut}`;
  m.name = `ovseen-depth:${id}`;
  depthMaterials.set(id, m);
  return m;
}

/** The voxel family a mesh's material draws (`voxel:<family>[:variant]`), or null. */
function familyOf(mesh: InstancedMesh): VoxelMaterialKey | null {
  const name = (mesh.material as Material).name;
  const key = name.split(':')[1] ?? '';
  return name.startsWith('voxel:') && key in VOXEL_MATERIALS && !SKIP_FAMILIES.has(key) ? (key as VoxelMaterialKey) : null;
}

/** It and every parent shown (`skip`: a parent whose own flag is not asked). */
function shown(o: Object3D, skip: Object3D | null = null): boolean {
  for (let x: Object3D | null = o; x; x = x.parent) if (x !== skip && !x.visible) return false;
  return true;
}

/** Leaves that sway (veg/sway.ts names their materials so), where they do. */
const swaysNow = (m: InstancedMesh) => !SWAY_STILL && /:sway/.test((m.material as Material).name);

/** The far trees' pictures on a phone (veg/impostors.ts): the mesh's far blocks, from this index, out of the view now (≥ 0) or not (−1). */
type FarFirst = () => number;

/** A mesh's blocks and place as they are: its count, its instance buffers (and their versions), its world matrix. */
interface Content {
  count: number;
  matrix: BufferAttribute;
  attrs: BufferAttribute[];
  versions: number[];
  world: Float64Array;
}
function contentOf(m: InstancedMesh): Content {
  const attrs = [m.instanceMatrix as BufferAttribute, ...(m.instanceColor ? [m.instanceColor as BufferAttribute] : []), ...(Object.values(m.geometry.attributes).filter((a) => (a as InstancedBufferAttribute).isInstancedBufferAttribute) as BufferAttribute[])];
  return { count: m.count, matrix: m.instanceMatrix, attrs, versions: attrs.map((a) => a.version), world: Float64Array.from(m.matrixWorld.elements) };
}
function sameContent(m: InstancedMesh, c: Content): boolean {
  if (m.count !== c.count || m.instanceMatrix !== c.matrix) return false;
  for (let i = 0; i < c.attrs.length; i++) if (c.attrs[i].version !== c.versions[i]) return false;
  const e = m.matrixWorld.elements;
  for (let i = 0; i < 16; i++) if (e[i] !== c.world[i]) return false;
  return true;
}

/** What the work found of one mesh. */
interface Tested {
  mesh: InstancedMesh;
  /** `copy`: its copy is drawn instead; `none`: nothing is; `whole`: it draws itself. */
  mode: 'copy' | 'none' | 'whole';
  /** Its kept blocks, by index, in order; of them, those before the far trees' pictures' first (or all). */
  kept: Uint32Array;
  keptNear: number;
  /** Its blocks tested (its count at rest). */
  count: number;
  copy: SeenCopy | null;
  farFirst: FarFirst | null;
  content: Content;
}

/** A mesh that hides others, as it was: its blocks, and shown (a chunk's fine blocks: their group's own flag not asked). */
interface Hider {
  mesh: InstancedMesh;
  lod: Object3D | null;
  content: Content;
  shown: boolean;
}

/** One time the work was done. */
interface Pass {
  /** The view it was done for ({@link OverviewSeen.viewKey}). */
  key: string;
  tested: Tested[];
  hiders: Hider[];
}

/** The work under way (spread over frames after the first time). */
interface Job {
  key: string;
  meshes: InstancedMesh[];
  lod: Map<InstancedMesh, Object3D | null>;
  hiders: Hider[];
  test: TestView;
  next: number;
  recs: Tested[];
  byBuffer: Map<BufferAttribute, { world: Float64Array; count: number; sway: boolean; kept: Uint32Array }>;
  blocks: number;
  ms: Record<string, number>;
}

/** A mesh's copy with only its kept blocks, drawn by the view camera instead of it while the overview rests. */
class SeenCopy extends InstancedMesh {
  constructor(
    readonly source: InstancedMesh,
    geometry: BufferGeometry,
    private readonly owner: OverviewSeen,
    readonly rec: Tested,
  ) {
    super(geometry, source.material, 0);
  }

  override intersectsFrustum(frustum: Frustum): boolean {
    const src = this.source;
    if (!this.owner.active || this.owner.rec(src) !== this.rec || !this.owner.view(frustum) || !shown(src)) return false;
    // (as the mesh is now: its material — a rim variant far off, graphics.ts — and its blocks' shape, plain or bevelled)
    if (this.material !== src.material) this.material = src.material;
    const g = this.geometry;
    const s = src.geometry;
    if (g.index !== s.index) g.setIndex(s.index);
    for (const name of ['position', 'normal']) if (g.getAttribute(name) !== s.getAttribute(name)) g.setAttribute(name, s.getAttribute(name));
    // (a phone's far trees drawn as pictures: their blocks are left out, veg/impostors.ts)
    const far = this.rec.farFirst?.() ?? -1;
    this.count = far >= 0 ? this.rec.keptNear : this.rec.kept.length;
    // (three's test as the map has it now: shortView.ts adds its own)
    return this.count > 0 && Mesh.prototype.intersectsFrustum.call(this, frustum);
  }

  override raycast(): void {}
}

const _m = new Matrix4();
const _v = new Vector3();
const _f = new Vector3();
const _x = new Vector3();
const _y = new Vector3();
const _frustum = new Frustum();

/** The renderer, the scene, the view camera and the parts. */
export interface OverviewSeenEnv {
  renderer: WebGLRenderer;
  scene: Scene;
  camera: PerspectiveCamera;
  parts: () => readonly MapPart[];
  /** A shot (`shot=1`): the work is done at once, never spread over frames, nor waiting for things to settle. */
  shot: boolean;
  /** Not now (the bug report's tool, the free camera): every mesh draws whole. */
  suspended?: () => boolean;
}

/** Make it (null: `ovseen=0`). Call {@link OverviewSeen.update} once a frame, after the parts' updates. */
export function installOverviewSeen(env: OverviewSeenEnv): OverviewSeen | null {
  devChoice({
    name: 'ovseen',
    label: 'Overview: only the blocks it sees',
    values: [
      [null, 'Out of the frame'],
      ['hidden', 'Hidden behind the land too (a pixel now and then)'],
      ['0', 'Off'],
    ],
  });
  if (MODE === '0') return null;
  const s = new OverviewSeen(env);
  devSwitch({ label: 'Overview: only the blocks it sees', get: () => s.enabled, set: (v) => (s.enabled = v) });
  Object.assign(window, { __ovSeen: s });
  return s;
}

/** How far the overview's view turns at most (rad): to the side, up, and its roll (a turn to the side of a view that looks down rolls it). */
function envelopeAngles(): { h: number; v: number; roll: number; dist: number } {
  const [px, py, pz] = OVERVIEW.pos;
  const [tx, ty, tz] = OVERVIEW.target;
  const dist = Math.hypot(tx - px, ty - py, tz - pz);
  const down = Math.abs(ty - py) / dist;
  // (the aim moves and the eye moves the other way: seen from the eye, both turn the view; 2 % for the distance changing)
  const h = (ENVELOPE.turn + ENVELOPE.side / dist) * 1.02;
  const v = (ENVELOPE.tilt + ENVELOPE.up / dist) * 1.02;
  return { h, v, roll: ENVELOPE.roll + h * down, dist };
}

export class OverviewSeen {
  /** The live switch (the Dev panel's, checks): off, every mesh draws whole. */
  enabled = true;
  /** The copies are drawn this frame (the camera rests on the overview, the work done for this view). */
  active = false;
  /** The copies' group (in the scene, out of every part). */
  readonly root = new Group();
  readonly stats = { passes: 0, hidden: false, meshes: 0, hiders: 0, copies: 0, none: 0, whole: 0, blocks: 0, kept: 0, tris: 0, trisKept: 0, fallbacks: 0, copyMB: 0, dropped: '', ms: {} as Record<string, number>, size: [0, 0] };
  private pass: Pass | null = null;
  private job: Job | null = null;
  /** Meshes that changed after a pass: left out of the work from then on. */
  private readonly unstable = new WeakSet<InstancedMesh>();
  /** The view's frustum planes this frame (while active). */
  private readonly planes = new Float64Array(24);
  /** The view's key last seen, and since when it stayed so (s); the time now (s). */
  private seenKey = '';
  private settled = 0;
  private time = 0;
  /** The work is to be done (again), once things have settled. */
  private wanted = true;
  /** Frames seen so far (the first is drawn under the loading screen: the work is done at once then). */
  private frames = 0;
  private readonly hooked = new WeakSet<InstancedMesh>();
  private readonly proxies = new Map<InstancedMesh, InstancedMesh>();

  constructor(private readonly env: OverviewSeenEnv) {
    this.root.name = 'overview:seen';
    env.scene.add(this.root);
    freezeMatrices(this.root);
  }

  /** The record of a mesh in the work in use (null: it draws as itself). */
  rec(m: InstancedMesh): Tested | null {
    return (m.userData.ovSeen as Tested | null | undefined) ?? null;
  }

  /** Is `frustum` the view camera's this frame (three's own while it lists the view's draws)? */
  view(frustum: Frustum): boolean {
    const p = frustum.planes;
    const q = this.planes;
    for (let i = 0; i < 6; i++) {
      const n = p[i].normal;
      const k = i * 4;
      if (n.x !== q[k] || n.y !== q[k + 1] || n.z !== q[k + 2] || p[i].constant !== q[k + 3]) return false;
    }
    return true;
  }

  /** Once a frame, after the parts' updates (the camera placed, the land's and trees' shapes picked). */
  update(f: MapFrame): void {
    this.time += f.dt;
    this.frames++;
    const cam = this.env.camera;
    const key = this.viewKey();
    if (key !== this.seenKey) {
      this.seenKey = key;
      this.settled = this.time;
    }
    const on = this.enabled && !this.env.suspended?.();
    const resting = on && f.roam === 'overview' && this.atRest(cam);
    // (another view: the work no longer holds; while it would be used, what hides others or a copied mesh changed)
    if (this.job && this.job.key !== key) this.job = null;
    if (this.pass && this.pass.key !== key) this.drop('view');
    else if (this.pass && resting) this.check(this.pass);
    if (!this.pass && !this.job && resting && this.wanted && (this.env.shot || this.frames === 1 || this.time - this.settled >= SETTLE)) this.job = this.start(key);
    // (the first frame, under the loading screen, not resting — the story opens the first visit —: the depth picture's
    // shaders compiled now all the same, not in the middle of play)
    if (this.frames === 1 && !this.job && !this.pass) this.warm();
    if (this.job) {
      try {
        // (at once: in a shot, and on the first frame — under the loading screen; else a share of each frame)
        this.work(this.job, this.env.shot || this.frames === 1 ? Infinity : SLICE_MS);
      } catch (e) {
        console.error('[ovseen] failed (every mesh draws whole from now on):', e);
        this.job = null;
        this.drop('failed');
      }
    }
    this.active = resting && !!this.pass;
    if (!this.active) return;
    // (the view's frustum as three makes it for this frame: WebGLRenderer `render`)
    _m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_m, WebGLCoordinateSystem, cam.reversedDepth);
    _frustum.planes.forEach((pl, i) => this.planes.set([pl.normal.x, pl.normal.y, pl.normal.z, pl.constant], i * 4));
  }

  /** The view the work is done for: the camera's field of view and shape, the window's size, whether hidden blocks are found (and then the scene's pixels). */
  private viewKey(): string {
    const c = this.env.camera;
    const hidden = findHidden();
    return `${c.fov}|${c.aspect}|${c.near}|${c.far}|${c.zoom}|${innerWidth}x${innerHeight}|${hidden ? `hidden ${view.scene}` : 'frame'}`;
  }

  /** The camera stands within the overview's lean and sway ({@link ENVELOPE}), looking as it does there. */
  private atRest(cam: PerspectiveCamera): boolean {
    if (cam.view?.enabled || cam.filmOffset !== 0) return false;
    const [px, py, pz] = OVERVIEW.pos;
    const [tx, ty, tz] = OVERVIEW.target;
    const a = envelopeAngles();
    _f.set(tx - px, ty - py, tz - pz).divideScalar(a.dist);
    // (the rest view's right and up: the rig's `lookAt` with the world's up)
    _x.set(-_f.z, 0, _f.x).normalize();
    _y.crossVectors(_x, _f);
    const e = cam.matrixWorld.elements;
    _v.set(e[12] - px, e[13] - py, e[14] - pz);
    if (Math.abs(_v.dot(_x)) > ENVELOPE.side || Math.abs(_v.y) > ENVELOPE.up || Math.abs(_v.dot(_f)) > ENVELOPE.along + ENVELOPE.up * Math.abs(_f.y)) return false;
    // (looking: the camera's −z)
    const fx = -e[8];
    const fy = -e[9];
    const fz = -e[10];
    const h = Math.asin(Math.min(1, Math.abs(fx * _x.x + fy * _x.y + fz * _x.z)));
    const v = Math.asin(Math.min(1, Math.abs(fx * _y.x + fy * _y.y + fz * _y.z)));
    // (the camera's right stays level: the rig's `lookAt`)
    return h <= a.h && v <= a.v && Math.abs(e[1]) <= ENVELOPE.roll;
  }

  /** The copies go (every mesh draws whole), and the work is to be done again (unless it failed). */
  private drop(why: string): void {
    const p = this.pass;
    this.pass = null;
    this.active = false;
    this.wanted = why !== 'failed';
    this.stats.dropped = why;
    // (done again once things have settled: a mesh that keeps changing is left out of the next work)
    this.settled = this.time;
    if (DEBUG && p) console.info(`[ovseen] dropped: ${why}`);
    if (!p) return;
    for (const t of p.tested) {
      t.mesh.userData.ovSeen = null;
      if (t.copy) this.free(t.copy);
    }
  }

  /** A copy out of the scene, its own buffers freed (not the shape's: the mesh's; a subset shared with its twin's copy goes with that too). */
  private free(c: SeenCopy): void {
    c.removeFromParent();
    const g = c.geometry;
    g.setIndex(null);
    for (const [name, a] of Object.entries(g.attributes)) if (!(a as InstancedBufferAttribute).isInstancedBufferAttribute) g.deleteAttribute(name);
    g.dispose();
    c.dispose();
  }

  /** While it would be used: a mesh that hides others changed (all go), a copied mesh changed (it draws itself). */
  private check(p: Pass): void {
    for (const h of p.hiders) {
      if (sameContent(h.mesh, h.content) && shown(h.mesh, h.lod) === h.shown) continue;
      this.unstable.add(h.mesh);
      this.drop(`changed: ${h.mesh.name}`);
      return;
    }
    for (const t of p.tested) {
      if (t.mode === 'whole' || sameContent(t.mesh, t.content)) continue;
      this.unstable.add(t.mesh);
      t.mode = 'whole';
      t.mesh.userData.ovSeen = null;
      if (t.copy) t.copy.visible = false;
      this.stats.fallbacks++;
      if (DEBUG) console.info(`[ovseen] ${t.mesh.name} changed: it draws itself`);
    }
  }

  /** A mesh to test: a still part's opaque voxel mesh, drawn as three draws one, or with back facets left out. */
  private candidate(m: InstancedMesh): boolean {
    if (!m.isInstancedMesh || this.unstable.has(m) || m.count < MIN_BLOCKS || !m.frustumCulled || !m.layers.isEnabled(0)) return false;
    if (Object.prototype.hasOwnProperty.call(m, 'intersectsFrustum') && !this.hooked.has(m)) return false;
    const mat = m.material as Material;
    if (Array.isArray(mat) || !mat.visible || mat.transparent || !mat.depthWrite || !mat.depthTest || mat.side !== FrontSide || mat.alphaTest > 0) return false;
    const g = m.geometry;
    if (!g.index || !g.getAttribute('voxOpen') || g.morphAttributes.position || g.drawRange.start !== 0 || g.drawRange.count !== Infinity) return false;
    if (Object.values(g.attributes).some((a) => (a as InterleavedBufferAttribute).isInterleavedBufferAttribute)) return false;
    if (!familyOf(m)) return false;
    // (its own way of drawing: three's, back facets left out, or a phone's far trees' pictures round that: veg/impostors.ts)
    const inner = m.userData.ovInner as { before: unknown; after: unknown } | undefined;
    const before = inner ? inner.before : m.onBeforeRender;
    const after = inner ? inner.after : m.onAfterRender;
    return (before === FACING.before && after === FACING.after) || (before === FACING.plain.before && after === FACING.plain.after);
  }

  /** The depth picture's shaders compiled (a picture of 4 × 4 pixels of what hides others), if hidden blocks are found. */
  private warm(): void {
    if (!findHidden()) return;
    try {
      const hiders: Hider[] = [];
      for (const p of this.env.parts()) {
        if (!hidesIn(p.name)) continue;
        p.object.traverse((o) => {
          const m = o as InstancedMesh;
          if (this.candidate(m) && !SEE_THROUGH.has(familyOf(m)!) && !m.name.endsWith(':plain')) hiders.push({ mesh: m, lod: null, content: contentOf(m), shown: true });
        });
      }
      if (hiders.length) this.drawDepth(this.env.renderer, this.env.camera, hiders, 4, 4);
    } catch (e) {
      console.warn('[ovseen] the depth picture\'s shaders:', e);
    }
  }

  /** The work begins: the meshes, the rest view and, if hidden blocks are found, the depth picture (one frame). */
  private start(key: string): Job {
    const ms: Record<string, number> = {};
    let t = performance.now();
    const lap = (k: string) => {
      const now = performance.now();
      ms[k] = Math.round((now - t) * 10) / 10;
      t = now;
    };
    const { renderer, camera } = this.env;
    // The tested parts' meshes drawn at rest; and what hides others: the land's, and a chunk's bevelled blocks
    // where it draws its plain twin (twins share their fine blocks' instances; terrain/lod.ts).
    const hidden = findHidden();
    const meshes: InstancedMesh[] = [];
    const lod = new Map<InstancedMesh, Object3D | null>();
    const hiders: Hider[] = [];
    for (const p of this.env.parts()) {
      if (!isPart(p.name) || !p.object.visible) continue;
      const hides = hidden && hidesIn(p.name);
      p.object.traverse((o) => {
        const m = o as InstancedMesh;
        if (!this.candidate(m)) return;
        const group = m.parent?.userData.chunkLod ? m.parent : null;
        const drawn = shown(m);
        if (drawn) meshes.push(m);
        lod.set(m, group);
        if (hides && !SEE_THROUGH.has(familyOf(m)!) && !m.name.endsWith(':plain') && (drawn || (group && shown(m, group)))) hiders.push({ mesh: m, lod: group, content: contentOf(m), shown: shown(m, group) });
      });
    }
    lap('gather');

    // The rest view, and the depth picture's camera: the same, a little wider (the view's turn, tilt and roll).
    const rest = new PerspectiveCamera(camera.fov, camera.aspect, camera.near, camera.far);
    rest.position.set(...OVERVIEW.pos);
    rest.lookAt(...OVERVIEW.target);
    rest.updateMatrixWorld(true);
    const ang = envelopeAngles();
    const tv0 = Math.tan((camera.fov * Math.PI) / 360);
    const th0 = tv0 * camera.aspect;
    const roll = Math.hypot(th0, tv0) * ang.roll;
    const tv = Math.tan(Math.atan(tv0) + ang.v) + roll;
    const th = Math.tan(Math.atan(th0) + ang.h) + roll;
    let pyr: Pyramid | null = null;
    let nearest = Infinity;
    let W = 0;
    let H = 0;
    if (hiders.length) {
      // (as dense as the scene's pixels, × SUPER)
      const k = (innerHeight * view.scene * SUPER) / (2 * tv0);
      W = Math.max(8, Math.ceil(2 * th * k));
      H = Math.max(8, Math.ceil(2 * tv * k));
      const depthCam = new PerspectiveCamera((2 * Math.atan(tv) * 180) / Math.PI, th / tv, camera.near, camera.far);
      depthCam.position.copy(rest.position);
      depthCam.quaternion.copy(rest.quaternion);
      depthCam.updateMatrixWorld(true);
      depthCam.updateProjectionMatrix();
      const bytes = this.drawDepth(renderer, depthCam, hiders, W, H);
      lap('draw');
      const D = new Float32Array(W * H);
      const u32 = new Uint32Array(bytes.buffer, bytes.byteOffset, W * H);
      const scale = RANGE / 16777215;
      for (let i = 0; i < u32.length; i++) {
        // (the bytes r, g, b, a: little-endian)
        const v = u32[i];
        const d = (((v & 255) << 16) | (v & 0xff00) | ((v >>> 16) & 255)) * scale;
        D[i] = d;
        if (d < nearest) nearest = d;
      }
      pyr = pyramid(D, W, H);
      lap('read');
    }
    const test: TestView = { V: rest.matrixWorldInverse.elements, W, H, fx: W / (2 * th), fy: H / (2 * tv), th, tv, th0, tv0, pyr, nearest, move: Math.hypot(ENVELOPE.side, ENVELOPE.up, ENVELOPE.along), turn: ang.h + ang.v + ang.roll };
    return { key, meshes, lod, hiders, test, next: 0, recs: [], byBuffer: new Map(), blocks: 0, ms };
  }

  /** More of the work, for about `budget` ms; the copies made once every mesh is tested. */
  private work(job: Job, budget: number): void {
    const t0 = performance.now();
    // Each mesh's blocks (twins share their blocks: tested once).
    while (job.next < job.meshes.length) {
      if (performance.now() - t0 > budget) {
        job.ms.test = (job.ms.test ?? 0) + Math.round(performance.now() - t0);
        job.ms.slices = (job.ms.slices ?? 1) + 1;
        return;
      }
      const m = job.meshes[job.next++];
      const count = m.count;
      const e = m.matrixWorld.elements;
      const swaying = swaysNow(m);
      let found = job.byBuffer.get(m.instanceMatrix);
      if (!found || found.count !== count || found.sway !== swaying || !found.world.every((v, i) => v === e[i])) {
        found = { world: Float64Array.from(e), count, sway: swaying, kept: keepBlocks(m, count, swaying, job.test) };
        job.byBuffer.set(m.instanceMatrix, found);
        job.blocks += count;
      }
      const farFirst = (m.userData.ovFarFirst as FarFirst | undefined) ?? null;
      const first = (m.userData.ovFirst as number | undefined) ?? count;
      const kept = found.kept;
      let keptNear = kept.length;
      if (farFirst) {
        keptNear = 0;
        while (keptNear < kept.length && kept[keptNear] < first) keptNear++;
      }
      const mode = kept.length > KEEP_ALL * count ? 'whole' : kept.length ? 'copy' : 'none';
      job.recs.push({ mesh: m, mode, kept, keptNear, count, copy: null, farFirst, content: contentOf(m) });
    }
    job.ms.test = (job.ms.test ?? 0) + Math.round(performance.now() - t0);
    // (what hides others changed meanwhile, or a mesh tested: the work again, without it)
    for (const h of job.hiders)
      if (!sameContent(h.mesh, h.content) || shown(h.mesh, h.lod) !== h.shown) {
        this.unstable.add(h.mesh);
        this.job = null;
        this.settled = this.time;
        return;
      }
    for (const r of job.recs) if (!sameContent(r.mesh, r.content)) r.mode = 'whole';
    // The copies (a subset of a buffer is shared by a fine mesh's copy and its twin's).
    const t1 = performance.now();
    const subsets = new Map<BufferAttribute, InstancedBufferAttribute>();
    const s = { copies: 0, none: 0, whole: 0, kept: 0, tris: 0, trisKept: 0 };
    for (const rec of job.recs) {
      const m = rec.mesh;
      const per = (m.geometry.index?.count ?? 0) / 3;
      s.tris += per * rec.count;
      s[rec.mode === 'copy' ? 'copies' : rec.mode]++;
      const drawn = rec.mode === 'whole' ? rec.count : rec.kept.length;
      s.kept += drawn;
      s.trisKept += per * drawn;
      if (rec.mode === 'whole') continue;
      this.hook(m);
      if (rec.mode === 'copy') this.root.add((rec.copy = this.copyOf(m, rec, subsets)));
    }
    for (const rec of job.recs) rec.mesh.userData.ovSeen = rec.mode === 'whole' ? null : rec;
    let bytes = 0;
    for (const a of subsets.values()) bytes += a.array.byteLength;
    job.ms.copies = Math.round(performance.now() - t1);
    this.pass = { key: job.key, tested: job.recs, hiders: job.hiders };
    this.job = null;
    this.wanted = false;
    Object.assign(this.stats, {
      passes: this.stats.passes + 1,
      hidden: !!job.test.pyr,
      meshes: job.recs.length,
      hiders: job.hiders.length,
      blocks: job.blocks,
      ...s,
      tris: Math.round(s.tris),
      trisKept: Math.round(s.trisKept),
      ms: job.ms,
      size: [job.test.W, job.test.H],
      copyMB: Math.round(bytes / 1e5) / 10,
      dropped: '',
    });
    if (DEBUG)
      console.info(`[ovseen] pass ${this.stats.passes} (${job.test.pyr ? 'hidden blocks too' : 'the frame only'}): ${job.recs.length} meshes tested (${job.hiders.length} hide others), ${job.blocks} blocks · copies ${s.copies}, none kept ${s.none}, whole ${s.whole} · blocks drawn ${s.kept} of ${job.recs.reduce((n, r) => n + r.count, 0)} · triangles as built ${Math.round(s.tris / 1e3)}k → ${Math.round(s.trisKept / 1e3)}k · copies' buffers ${(bytes / 1e6).toFixed(1)} MB · depth ${job.test.W}×${job.test.H} · ms ${JSON.stringify(job.ms)}`);
  }

  /** The depth picture of `hiders` from `cam` (W × H), read back: 4 bytes a pixel, the depth in the first three. */
  private drawDepth(renderer: WebGLRenderer, cam: PerspectiveCamera, hiders: Hider[], W: number, H: number): Uint8Array {
    const scene = new Scene();
    scene.matrixWorldAutoUpdate = false;
    for (const { mesh: m } of hiders) {
      let p = this.proxies.get(m);
      if (!p) {
        // (the mesh's blocks, in the shape they were built with: the bevelled one where the level made them plain)
        const g = new BufferGeometry();
        const own = m.geometry.userData.voxelOwnShape as { index: BufferAttribute; position: BufferAttribute; normal: BufferAttribute } | undefined;
        g.setIndex(own?.index ?? m.geometry.index);
        g.setAttribute('position', own?.position ?? m.geometry.getAttribute('position'));
        g.setAttribute('normal', own?.normal ?? m.geometry.getAttribute('normal'));
        for (const [name, a] of Object.entries(m.geometry.attributes)) if ((a as InstancedBufferAttribute).isInstancedBufferAttribute) g.setAttribute(name, a);
        p = new InstancedMesh(g, depthMaterial(familyOf(m)!, cutOf(m)), 0);
        p.instanceMatrix = m.instanceMatrix;
        p.frustumCulled = false;
        p.matrixAutoUpdate = false;
        p.matrixWorldAutoUpdate = false;
        this.proxies.set(m, p);
      }
      p.matrixWorld.copy(m.matrixWorld);
      p.count = m.count;
      scene.add(p);
    }
    const target = new WebGLRenderTarget(W, H, { type: UnsignedByteType, format: RGBAFormat, depthBuffer: true, stencilBuffer: false, generateMipmaps: false, minFilter: NearestFilter, magFilter: NearestFilter, samples: 0 });
    const shadows = renderer.shadowMap;
    const was = { target: renderer.getRenderTarget(), color: renderer.getClearColor(new Color()), alpha: renderer.getClearAlpha(), autoClear: renderer.autoClear, needs: shadows.needsUpdate, auto: shadows.autoUpdate };
    const out = new Uint8Array(W * H * 4);
    try {
      shadows.autoUpdate = false;
      renderer.setRenderTarget(target);
      renderer.setClearColor(0xffffff, 1);
      renderer.autoClear = true;
      renderer.render(scene, cam);
      renderer.readRenderTargetPixels(target, 0, 0, W, H, out);
    } finally {
      renderer.setRenderTarget(was.target);
      renderer.setClearColor(was.color, was.alpha);
      renderer.autoClear = was.autoClear;
      shadows.autoUpdate = was.auto;
      shadows.needsUpdate = was.needs;
      scene.clear();
      // (its memory back: a picture a pass)
      target.dispose();
    }
    return out;
  }

  /** A mesh answers three's frustum test so: not drawn by the view while its copy (or nothing) stands for it. */
  private hook(m: InstancedMesh): void {
    if (this.hooked.has(m)) return;
    this.hooked.add(m);
    const self = this;
    m.intersectsFrustum = function (this: InstancedMesh, frustum: Frustum): boolean {
      if (self.active && self.rec(this) && self.view(frustum)) return false;
      // (three's test as the map has it now: shortView.ts adds its own)
      return Mesh.prototype.intersectsFrustum.call(this, frustum);
    };
  }

  /** The copy of a mesh with its kept blocks (`subsets`: of the buffers so far, shared with its twin's copy). */
  private copyOf(m: InstancedMesh, rec: Tested, subsets: Map<BufferAttribute, InstancedBufferAttribute>): SeenCopy {
    const kept = rec.kept;
    const subset = (a: BufferAttribute): InstancedBufferAttribute => {
      let s = subsets.get(a);
      if (s) return s;
      const n = a.itemSize;
      const src = a.array as Float32Array;
      const arr = new (src.constructor as Float32ArrayConstructor)(kept.length * n);
      for (let i = 0; i < kept.length; i++) {
        const o = kept[i] * n;
        for (let j = 0; j < n; j++) arr[i * n + j] = src[o + j];
      }
      s = new InstancedBufferAttribute(arr, n, a.normalized);
      subsets.set(a, s);
      return s;
    };
    const g = new BufferGeometry();
    g.setIndex(m.geometry.index);
    for (const [name, a] of Object.entries(m.geometry.attributes)) g.setAttribute(name, (a as InstancedBufferAttribute).isInstancedBufferAttribute ? subset(a as BufferAttribute) : a);
    g.boundingBox = m.geometry.boundingBox;
    g.boundingSphere = m.geometry.boundingSphere;
    const c = new SeenCopy(m, g, this, rec);
    c.instanceMatrix = subset(m.instanceMatrix);
    if (m.instanceColor) c.instanceColor = subset(m.instanceColor);
    c.count = kept.length;
    c.name = `${m.name}:seen`;
    c.castShadow = false;
    c.receiveShadow = m.receiveShadow;
    c.layers.mask = 1;
    c.renderOrder = m.renderOrder;
    c.matrixAutoUpdate = false;
    c.matrixWorldAutoUpdate = false;
    c.matrix.copy(m.matrixWorld);
    c.matrixWorld.copy(m.matrixWorld);
    // (the mesh's own round: three draws meshes of one material nearest first, by its centre, so the copy keeps the
    // mesh's place among them — where two meshes' faces meet flush, the first drawn shows — and its frustum test is
    // the mesh's, a little wider than its blocks need)
    if (!m.boundingSphere) m.computeBoundingSphere();
    c.boundingSphere = m.boundingSphere!.clone();
    // (back facets left out as the mesh leaves them out, voxel/backFacets.ts: the same sides, judged by the mesh's own
    // blocks — the copy's fewer blocks would keep fewer sides seen nearly edge-on, a sliver of a pixel here and there)
    const before = (m.userData.ovInner as { before: unknown } | undefined)?.before ?? m.onBeforeRender;
    if (before === FACING.before) {
      c.onBeforeRender = (renderer, scene, camera, geometry, material, group) => FACING.before.call(m, renderer, scene, camera, geometry, material, group);
      c.onAfterRender = (renderer, scene, camera, geometry, material, group) => FACING.after.call(m, renderer, scene, camera, geometry, material, group);
    }
    return c;
  }
}

/** The depth picture's max and min, halved level by level (level 0 the picture). */
interface Pyramid {
  w: number[];
  max: Float32Array[];
  min: Float32Array[];
}

function pyramid(D: Float32Array, W: number, H: number): Pyramid {
  const p: Pyramid = { w: [W], max: [D], min: [D] };
  let w = W;
  let h = H;
  let mx = D;
  let mn = D;
  while (w > 1 || h > 1) {
    const w2 = (w + 1) >> 1;
    const h2 = (h + 1) >> 1;
    const a = new Float32Array(w2 * h2);
    const b = new Float32Array(w2 * h2);
    for (let y = 0; y < h2; y++) {
      const r0 = 2 * y * w;
      const r1 = Math.min(2 * y + 1, h - 1) * w;
      for (let x = 0; x < w2; x++) {
        const x0 = 2 * x;
        const x1 = Math.min(x0 + 1, w - 1);
        let hi = mx[r0 + x0];
        let lo = mn[r0 + x0];
        let v = mx[r0 + x1];
        if (v > hi) hi = v;
        v = mx[r1 + x0];
        if (v > hi) hi = v;
        v = mx[r1 + x1];
        if (v > hi) hi = v;
        v = mn[r0 + x1];
        if (v < lo) lo = v;
        v = mn[r1 + x0];
        if (v < lo) lo = v;
        v = mn[r1 + x1];
        if (v < lo) lo = v;
        a[y * w2 + x] = hi;
        b[y * w2 + x] = lo;
      }
    }
    p.w.push(w2);
    p.max.push(a);
    p.min.push(b);
    w = w2;
    h = h2;
    mx = a;
    mn = b;
  }
  return p;
}

/** The max (or min) of the picture over pixels [x0, x1] × [y0, y1] (inside it), read where that is at most 4 × 4 texels. */
function query(p: Pyramid, x0: number, y0: number, x1: number, y1: number, max: boolean): number {
  let L = 0;
  while ((x1 >> L) - (x0 >> L) > 3 || (y1 >> L) - (y0 >> L) > 3) L++;
  const a = max ? p.max[L] : p.min[L];
  const w = p.w[L];
  let r = max ? -Infinity : Infinity;
  for (let y = y0 >> L; y <= y1 >> L; y++)
    for (let x = x0 >> L; x <= x1 >> L; x++) {
      const v = a[y * w + x];
      if (max ? v > r : v < r) r = v;
    }
  return r;
}

/** What the blocks are tested against: the rest view, the depth picture (null: the frame only) and the margins. */
interface TestView {
  /** The rest view's world → view matrix (elements). */
  V: number[];
  W: number;
  H: number;
  /** Pixels per unit of tangent, across and up; the picture's half tangents, and the rest view's. */
  fx: number;
  fy: number;
  th: number;
  tv: number;
  th0: number;
  tv0: number;
  pyr: Pyramid | null;
  /** The nearest depth in the picture (m). */
  nearest: number;
  /** How far the eye moves at most (m); how far the view turns at most (rad). */
  move: number;
  turn: number;
}

const shapeBoxes = new WeakMap<BufferAttribute, number[]>();
/** The box round a unit shape's corners: its centre and half size. */
function shapeBox(pos: BufferAttribute): number[] {
  let b = shapeBoxes.get(pos);
  if (b) return b;
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.count; i++)
    for (let a = 0; a < 3; a++) {
      const v = pos.getComponent(i, a);
      if (v < lo[a]) lo[a] = v;
      if (v > hi[a]) hi[a] = v;
    }
  b = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2, (hi[0] - lo[0]) / 2, (hi[1] - lo[1]) / 2, (hi[2] - lo[2]) / 2];
  shapeBoxes.set(pos, b);
  return b;
}

/**
 * The blocks of `m` (its first `count`) the overview may see, by index. Each block's box (its instance's unit box:
 * the shader shapes it no bigger, but where it pushes a bevel into the next block, which is there; a centimetre
 * more, and the leaves' sway if `swaying`) in the world, then in the rest view. Left out if it is out of every
 * frustum the lean and sway give; else kept if it reaches near the camera, or there is no depth picture, or the
 * eye's move can bring it past the picture's edge, or any pixel of its rectangle, grown by how far a nearer block
 * may slide over it (the eye's move at the depth of the nearest block that can reach it) and {@link PAD_PX}, is
 * deeper than its nearest point less {@link BEHIND} × its own depth.
 */
function keepBlocks(m: InstancedMesh, count: number, swaying: boolean, t: TestView): Uint32Array {
  const own = m.geometry.userData.voxelOwnShape as { position: BufferAttribute } | undefined;
  const [bcx, bcy, bcz, bhx, bhy, bhz] = shapeBox(own?.position ?? (m.geometry.getAttribute('position') as BufferAttribute));
  const e = m.instanceMatrix.array as Float32Array;
  const M = m.matrixWorld.elements;
  const V = t.V;
  // (mesh → view: V · M)
  const A = new Float64Array(16);
  for (let r = 0; r < 4; r++)
    for (let c = 0; c < 4; c++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += V[k * 4 + r] * M[c * 4 + k];
      A[c * 4 + r] = s;
    }
  // (|M|: the world box's half size; the sway grows it in the world)
  const am = [Math.abs(M[0]), Math.abs(M[1]), Math.abs(M[2]), Math.abs(M[4]), Math.abs(M[5]), Math.abs(M[6]), Math.abs(M[8]), Math.abs(M[9]), Math.abs(M[10])];
  const grow = 0.01;
  const sway = swaying ? LEAF_SWAY : 0;
  const { W, H, fx, fy, th, tv, th0, tv0, pyr, nearest, move, turn } = t;
  const nH = Math.hypot(1, th0);
  const nV = Math.hypot(1, tv0);
  const sinTurn = Math.sin(turn);
  const out = new Uint32Array(count);
  let n = 0;
  for (let i = 0; i < count; i++) {
    const o = i * 16;
    // The block's box in the mesh.
    const lx = e[o] * bcx + e[o + 4] * bcy + e[o + 8] * bcz + e[o + 12];
    const ly = e[o + 1] * bcx + e[o + 5] * bcy + e[o + 9] * bcz + e[o + 13];
    const lz = e[o + 2] * bcx + e[o + 6] * bcy + e[o + 10] * bcz + e[o + 14];
    const hx = Math.abs(e[o]) * bhx + Math.abs(e[o + 4]) * bhy + Math.abs(e[o + 8]) * bhz;
    const hy = Math.abs(e[o + 1]) * bhx + Math.abs(e[o + 5]) * bhy + Math.abs(e[o + 9]) * bhz;
    const hz = Math.abs(e[o + 2]) * bhx + Math.abs(e[o + 6]) * bhy + Math.abs(e[o + 10]) * bhz;
    // In the world: its half size, grown (the sway in x and z).
    const wx = am[0] * hx + am[3] * hy + am[6] * hz + grow + sway;
    const wy = am[1] * hx + am[4] * hy + am[7] * hz + grow;
    const wz = am[2] * hx + am[5] * hy + am[8] * hz + grow + sway;
    // In the view: its centre, and its three half axes (V's columns × the world half size).
    const vx = A[0] * lx + A[4] * ly + A[8] * lz + A[12];
    const vy = A[1] * lx + A[5] * ly + A[9] * lz + A[13];
    const vz = A[2] * lx + A[6] * ly + A[10] * lz + A[14];
    const ax = V[0] * wx, ay = V[1] * wx, az = V[2] * wx;
    const bx = V[4] * wy, by = V[5] * wy, bz = V[6] * wy;
    const qx = V[8] * wz, qy = V[9] * wz, qz = V[10] * wz;
    const ex = Math.abs(ax) + Math.abs(bx) + Math.abs(qx);
    const ey = Math.abs(ay) + Math.abs(by) + Math.abs(qy);
    const ez = Math.abs(az) + Math.abs(bz) + Math.abs(qz);
    const zmin = -vz - ez;
    const zmax = -vz + ez;
    // (behind the camera: not seen; reaching near it: kept)
    if (zmax <= 0) continue;
    if (zmin < NEAR_M) {
      out[n++] = i;
      continue;
    }
    // Out of every frustum the lean and sway give: past one of the view's four sides (planes through the eye; inside
    // x ≥ th0·z, −x ≥ th0·z, y ≥ tv0·z, −y ≥ tv0·z, z < 0) by more than the eye moves and the side turns there.
    const slack = move + (Math.hypot(vx, vy, vz) + Math.hypot(ex, ey, ez)) * sinTurn;
    const zx = -th0 * vz + th0 * ez;
    const zy = -tv0 * vz + tv0 * ez;
    if ((vx + ex + zx) / nH < -slack || (-vx + ex + zx) / nH < -slack || (vy + ey + zy) / nV < -slack || (-vy + ey + zy) / nV < -slack) continue;
    if (!pyr) {
      out[n++] = i;
      continue;
    }
    // Its rectangle in the picture (pixels, y up), from its eight corners.
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let c = 0; c < 8; c++) {
      const sx = c & 1 ? 1 : -1;
      const sy = c & 2 ? 1 : -1;
      const sz = c & 4 ? 1 : -1;
      const d = -(vz + sx * az + sy * bz + sz * qz);
      const u = (vx + sx * ax + sy * bx + sz * qx) / d;
      const w = (vy + sx * ay + sy * by + sz * qy) / d;
      if (u < x0) x0 = u;
      if (u > x1) x1 = u;
      if (w < y0) y0 = w;
      if (w > y1) y1 = w;
    }
    x0 = (x0 + th) * fx;
    x1 = (x1 + th) * fx;
    y0 = (y0 + tv) * fy;
    y1 = (y1 + tv) * fy;
    // (the eye's move slides it over the picture by up to this: past the picture's edge then, kept)
    const slide = (move * fx) / zmin + PAD_PX;
    if (x0 - slide < 0 || y0 - slide < 0 || x1 + slide >= W || y1 + slide >= H) {
      out[n++] = i;
      continue;
    }
    // How far a nearer block may slide over it: by the nearest that can reach it at all, then by the nearest round it.
    const reach = move * fx * Math.max(0, 1 / nearest - 1 / zmax);
    const near = query(pyr, Math.max(0, Math.floor(x0 - reach)), Math.max(0, Math.floor(y0 - reach)), Math.min(W - 1, Math.floor(x1 + reach)), Math.min(H - 1, Math.floor(y1 + reach)), false);
    const slip = move * fx * Math.max(0, 1 / near - 1 / zmax) + PAD_PX;
    const deep = query(pyr, Math.max(0, Math.floor(x0 - slip)), Math.max(0, Math.floor(y0 - slip)), Math.min(W - 1, Math.floor(x1 + slip)), Math.min(H - 1, Math.floor(y1 + slip)), true);
    if (deep > zmin - 0.02 - BEHIND * 2 * ez) out[n++] = i;
  }
  return out.slice(0, n);
}
