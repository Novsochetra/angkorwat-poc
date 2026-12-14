import { Box3, Mesh, Sphere, type Camera, type Fog, type InstancedMesh, type Material, type Object3D, type PerspectiveCamera, type WebGLRenderer } from 'three';
import { devLive, devPick } from './devFlag';
import { PHONE } from './graphics';
import { fogNow } from './sky/fogLevel';
import type { RoamMode } from './types';

/**
 * Short view (the Graphics page's switch; `shortview=1` in the URL): on the
 * ground while roaming (walking, riding, in the boat), the haze closes in and
 * nothing past it is drawn.
 *
 * An ordinary phone's GPU is several times slower than the iPhone the low
 * level was tuned on, and in a walk a third of the frame is far away: past
 * 250 m lie ≈ 30 % of the picture's triangles in the floating village and
 * 40 % by the sugar-palm village's market, and about as large a share of the
 * draws (whole 150 m chunks of land, 100 m tiles of trees, temples on the
 * horizon). Here the distance haze (sky/haze.ts: `1 − exp(−t^1.4)`, `t` the
 * metres past `fog.near` over `fog.far`) is clear to {@link SHORT.hazeNear}
 * m and 98.5 % by {@link SHORT.far} m, and the camera's far plane is put
 * there, so three leaves out everything wholly past it (its frustum test) and
 * the haze hides where the land stops. The fog's thickness is at least the
 * game's own meanwhile (clear air would show the cut).
 *
 * The far backdrop's rings of hills (sky/backdrop.ts, 950–2750 m out, round
 * the camera: three's frustum test never leaves them out) are hidden while
 * the view is short: wholly in the haze there, four draws for nothing.
 *
 * In the air (the glider, the hang glider, the balloon, the leap) the view is
 * whole: there the far land is the point, and the flights are short. The
 * haze eases in and out over a few seconds (landing, taking off, the switch),
 * and the far plane moves in only once the haze is whole, so nothing pops.
 */
export const SHORT = reach(PHONE ? 200 : 260);
/**
 * On a phone it reaches 200 m (the haze clear to 54 m): the third phone test
 * (an iPhone 14 Pro at the market, low) drew a picture in 32.5 ms at 260 m,
 * at the edge of 30 a second; 200 m draws ≈ 8 % fewer triangles there
 * (0.86 → 0.79 M) and the grove 100 m off is a little mistier.
 *
 * Short view reaching `far` m: the haze clear to ≈ 27 % of it and 98.5 % at it
 * (`1 − exp(−t^1.4)` = 0.985 at t ≈ 2.79), as 70 m and 68 m do for 260 m.
 * `shortfar=<m>` (120‥400) in the URL tries another reach.
 */
function reach(dflt: number): { far: number; hazeNear: number; hazeFar: number; rate: number } {
  const v = typeof location === 'undefined' ? NaN : Number(new URLSearchParams(location.search).get('shortfar') ?? NaN);
  const far = Number.isFinite(v) && v >= 120 && v <= 400 ? v : dflt;
  return { far, hazeNear: Math.round(far * 0.27), hazeFar: Math.round((far * 0.73) / 2.79), rate: 1.2 };
}
/** The camera's own far plane (main.ts). */
const WHOLE = 9000;

/**
 * The view is short now (wholly: the far plane in), and where the camera is (m):
 * the atmosphere draws the still shadows over a box round it then
 * (atmosphere.ts `NEAR_BOX`), not over the whole roaming area.
 */
export const SHORT_NOW = { on: false, x: 0, z: 0 };
const GROUND: ReadonlySet<RoamMode> = new Set<RoamMode>(['walk', 'boat']);

/** While the view camera's picture is drawn with the view short: the camera's place and the reach (m). */
const CUT = { on: false, x: 0, y: 0, z: 0, far: 0 };
const SHOT_PAGE = typeof location !== 'undefined' && new URLSearchParams(location.search).get('shot') === '1';
const _cutSphere = new Sphere();

/**
 * The box test (December 2026, for the phones): a mesh of blocks (an InstancedMesh of a voxel family: its geometry
 * has `voxOpen`) that three's test keeps (its bounding sphere in the frustum) is also tested on the box round its
 * blocks, {@link BOX_PAD} m bigger every way, in every picture (the view's and the shadow maps'). A sphere round a
 * long or flat mesh (a stretch of road, a row of houses, a jungle site's two clearings) reaches far past its blocks;
 * its box does not: the phone's portrait overview leaves out 13 draws more, a walk 12–16, the hang glider 20–25, and
 * the picture is the same (helper A's test, pixel by pixel). The pad: the leaves sway in the shader by up to ≈ 0.8 m
 * in a strong wind (veg/sway.ts), the blocks' bevels reach a hair past their box. The bamboo ladders on the sugar
 * palms bend further with their trunks (hamlet/_psBend.ts, up to ≈ 2.5 m): those meshes keep the sphere's test only,
 * as do meshes marked `userData.boxless` (the explorer's batches, heroBatch.ts: his joints place the blocks).
 * The box is worked out from the instances (each block's box, turned) when the mesh's blocks change
 * (`instanceMatrix.version`, `count`), else kept (`computed`, `blocks`: how many boxes and blocks so far; `culled`:
 * draws left out; a shot has them as `window.__boxCut`). `boxcut=0` in the URL (or the Dev panel, live) turns it off.
 */
export const BOX_CUT = { on: devPick('boxcut') !== '0', computed: 0, blocks: 0, culled: 0 };
const BOX_PAD = 1;
interface Boxed {
  version: number;
  count: number;
  /** Round its blocks, in the mesh's own space; empty: no block shown. */
  box: Box3;
}
const boxed = new WeakMap<InstancedMesh, Boxed>();
const _wbox = new Box3();

/** A mesh the box test leaves to three's sphere: blocks its shader moves further than the pad (or several materials). */
function boxless(mesh: InstancedMesh): boolean {
  const m = mesh.material as Material | Material[];
  return Array.isArray(m) || m.name.includes('ps-bend') || mesh.userData.boxless === true;
}

/** The box round a voxel mesh's blocks (its own space), from each instance's box (its geometry's box, turned): kept while its blocks stay. */
function blockBox(mesh: InstancedMesh): Box3 {
  const im = mesh.instanceMatrix;
  let b = boxed.get(mesh);
  if (b && b.version === im.version && b.count === mesh.count) return b.box;
  if (!b) boxed.set(mesh, (b = { version: 0, count: 0, box: new Box3() }));
  b.version = im.version;
  b.count = mesh.count;
  BOX_CUT.computed++;
  BOX_CUT.blocks += mesh.count;
  const g = mesh.geometry;
  if (!g.boundingBox) g.computeBoundingBox();
  const gb = g.boundingBox!;
  const gcx = (gb.min.x + gb.max.x) / 2;
  const gcy = (gb.min.y + gb.max.y) / 2;
  const gcz = (gb.min.z + gb.max.z) / 2;
  const ghx = (gb.max.x - gb.min.x) / 2;
  const ghy = (gb.max.y - gb.min.y) / 2;
  const ghz = (gb.max.z - gb.min.z) / 2;
  const e = im.array;
  let x0 = Infinity;
  let y0 = Infinity;
  let z0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  let z1 = -Infinity;
  for (let i = 0, n = mesh.count; i < n; i++) {
    const o = i * 16;
    const hx = Math.abs(e[o]) * ghx + Math.abs(e[o + 4]) * ghy + Math.abs(e[o + 8]) * ghz;
    const hy = Math.abs(e[o + 1]) * ghx + Math.abs(e[o + 5]) * ghy + Math.abs(e[o + 9]) * ghz;
    const hz = Math.abs(e[o + 2]) * ghx + Math.abs(e[o + 6]) * ghy + Math.abs(e[o + 10]) * ghz;
    // (a block folded to nothing draws nothing: hidden blocks are kept as zero matrices)
    if (hx + hy + hz === 0) continue;
    const cx = e[o] * gcx + e[o + 4] * gcy + e[o + 8] * gcz + e[o + 12];
    const cy = e[o + 1] * gcx + e[o + 5] * gcy + e[o + 9] * gcz + e[o + 13];
    const cz = e[o + 2] * gcx + e[o + 6] * gcy + e[o + 10] * gcz + e[o + 14];
    if (cx - hx < x0) x0 = cx - hx;
    if (cy - hy < y0) y0 = cy - hy;
    if (cz - hz < z0) z0 = cz - hz;
    if (cx + hx > x1) x1 = cx + hx;
    if (cy + hy > y1) y1 = cy + hy;
    if (cz + hz > z1) z1 = cz + hz;
  }
  if (x0 > x1) b.box.makeEmpty();
  else {
    b.box.min.set(x0, y0, z0);
    b.box.max.set(x1, y1, z1);
  }
  return b.box;
}

/**
 * With the view short, three's frustum test also leaves out what lies wholly
 * past {@link SHORT.far} m from the camera, by distance as the haze is
 * (sky/haze.ts: the haze grows with the distance, not the depth). The far
 * plane is flat: in the corners of a phone's wide picture (≈ 91° across at
 * 40° high) the frustum reaches ≈ 1.4 times as far as straight ahead, ≈ 370 m,
 * where everything is in the haze already. The market walk drew ≈ 0.15 M
 * triangles out there (of ≈ 1.2 M), land chunks and tree tiles at the sides.
 * Only the view camera's picture (main.ts `camera`), never a shadow map's.
 * `shortcut=0` in the URL keeps three's own test (to compare). The same hook
 * makes the box test of the voxel meshes ({@link BOX_CUT}).
 */
export function installShortCut(renderer: WebGLRenderer, camera: Camera): void {
  const cut = typeof location === 'undefined' || new URLSearchParams(location.search).get('shortcut') !== '0';
  devLive('box', 'Blocks: box test (after the sphere)', BOX_CUT);
  if (SHOT_PAGE) Object.assign(window, { __boxCut: BOX_CUT });
  const test = Mesh.prototype.intersectsFrustum;
  Mesh.prototype.intersectsFrustum = function (this: Mesh, frustum) {
    if (!test.call(this, frustum)) return false;
    const im = this as unknown as InstancedMesh;
    if (BOX_CUT.on && im.isInstancedMesh && this.geometry.attributes.voxOpen !== undefined && !boxless(im)) {
      const box = blockBox(im);
      // (no block shown: nothing to draw)
      if (box.isEmpty() || !frustum.intersectsBox(_wbox.copy(box).applyMatrix4(this.matrixWorld).expandByScalar(BOX_PAD))) {
        BOX_CUT.culled++;
        return false;
      }
    }
    // (the land's joined faces: their box, terrain/merged.ts)
    const merged = this.userData.voxMerged === true ? this.geometry.boundingBox : null;
    if (BOX_CUT.on && merged && !frustum.intersectsBox(_wbox.copy(merged).applyMatrix4(this.matrixWorld))) {
      BOX_CUT.culled++;
      return false;
    }
    if (!CUT.on) return true;
    // (three's test has made the sphere if it was missing)
    const b = (this as unknown as InstancedMesh).isInstancedMesh ? (this as unknown as InstancedMesh).boundingSphere : this.geometry.boundingSphere;
    if (!b) return true;
    const c = _cutSphere.copy(b).applyMatrix4(this.matrixWorld).center;
    const dx = c.x - CUT.x;
    const dy = c.y - CUT.y;
    const dz = c.z - CUT.z;
    return Math.sqrt(dx * dx + dy * dy + dz * dz) - _cutSphere.radius <= CUT.far;
  };
  if (!cut) return;
  const render = renderer.render.bind(renderer);
  renderer.render = (scene, cam) => {
    if (cam === camera && SHORT_NOW.on) {
      const e = camera.matrixWorld.elements;
      CUT.x = e[12];
      CUT.y = e[13];
      CUT.z = e[14];
      CUT.far = SHORT.far;
      CUT.on = true;
    }
    try {
      render(scene, cam);
    } finally {
      CUT.on = false;
    }
  };
  // (the shadow maps are drawn inside the view's render: their casters by their own frustum only)
  const shadows = renderer.shadowMap;
  const drawShadows = shadows.render.bind(shadows);
  shadows.render = (...a: Parameters<typeof drawShadows>) => {
    const was = CUT.on;
    CUT.on = false;
    try {
      drawShadows(...a);
    } finally {
      CUT.on = was;
    }
  };
}

export class ShortView {
  /** How far in it is now: 0 the whole view … 1 short. */
  k = 0;
  /** What is hidden while the view is short (the far backdrop), and whether this hid it. */
  private readonly hide: Object3D[] = [];
  private hid = false;

  /** Hide these while the view is short (main.ts: the far backdrop). */
  hideWhenShort(...o: Object3D[]): void {
    this.hide.push(...o);
  }

  /**
   * Each frame, after the parts' updates (the atmosphere has set the haze):
   * `on` the setting, `mode` the roaming mode the parts see, `dt` the frame's
   * step (0: at once), `amount` the fog's thickness as set.
   */
  apply(on: boolean, mode: RoamMode, dt: number, fog: Fog, camera: PerspectiveCamera, amount: number): void {
    const want = on && GROUND.has(mode) ? 1 : 0;
    this.k = dt > 0 ? this.k + (want - this.k) * (1 - Math.exp(-dt * SHORT.rate)) : want;
    if (Math.abs(want - this.k) < 2e-3) this.k = want;
    const k = this.k;
    if (k > 0) {
      // (nearer than the weather's own haze, never farther: rain draws it in already)
      fog.near += (Math.min(fog.near, SHORT.hazeNear) - fog.near) * k;
      fog.far += (Math.min(fog.far, SHORT.hazeFar) - fog.far) * k;
    }
    fogNow.amount = k > 0 ? Math.max(amount, k) : amount;
    const short = k >= 1;
    SHORT_NOW.on = short;
    SHORT_NOW.x = camera.position.x;
    SHORT_NOW.z = camera.position.z;
    if (short !== this.hid) {
      this.hid = short;
      for (const o of this.hide) o.visible = !short;
    }
    const far = short ? SHORT.far : WHOLE;
    if (camera.far !== far) {
      camera.far = far;
      camera.updateProjectionMatrix();
    }
  }
}

const AUTO_KEY = 'angkor-map-auto-shortview';

/**
 * Auto turns Short view on, once, for a phone that cannot keep its 30 frames
 * a second at the lowest graphics level (main.ts: the Graphics setting on
 * Auto, the level low, on the ground while roaming, Short view off): frames
 * slower than {@link AUTO_SLOW} a second for {@link AUTO_WINDOWS} windows of
 * 2 s in a row. The setting is turned on as the player would (the switch
 * shows it, it is saved) and a toast says where it is; it is kept for this
 * device, so Auto never does it again, even if the player turns it off (picking
 * Auto again starts over: {@link reset}).
 */
export const AUTO_SLOW = 26;
export const AUTO_WINDOWS = 3;
export class AutoShortView {
  /** Auto has turned it on before on this device. */
  done: boolean;
  private time = 0;
  private frames = 0;
  private slow = 0;

  constructor() {
    let kept: string | null = null;
    try {
      kept = localStorage.getItem(AUTO_KEY);
    } catch {
      /* no storage */
    }
    this.done = kept === '1';
  }

  /** A frame at full pace took `dt` s; `may`: Auto may turn it on now. True: turn it on. */
  watch(dt: number, may: boolean): boolean {
    if (!may || this.done || dt > 0.25) {
      this.time = this.frames = this.slow = 0;
      return false;
    }
    this.time += dt;
    this.frames++;
    if (this.time < 2) return false;
    const avg = this.time / this.frames;
    this.time = this.frames = 0;
    this.slow = avg > 1 / AUTO_SLOW ? this.slow + 1 : 0;
    if (this.slow < AUTO_WINDOWS) return false;
    this.done = true;
    try {
      localStorage.setItem(AUTO_KEY, '1');
    } catch {
      /* this visit only */
    }
    return true;
  }

  /** Auto picked again in the settings: it may turn Short view on again. */
  reset(): void {
    this.done = false;
    this.time = this.frames = this.slow = 0;
    try {
      localStorage.removeItem(AUTO_KEY);
    } catch {
      /* no storage */
    }
  }
}
