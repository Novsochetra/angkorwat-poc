import { Box3, BufferAttribute, BufferGeometry, DataTexture, FloatType, Mesh, NearestFilter, RGBAFormat, Sphere, Vector3, type Group, type InstancedMesh, type Intersection, type Raycaster } from 'three';
import { getVoxelMaterial, MERGED_DATA_WIDTH, VOX_MERGED_DATA, VOX_MERGED_QUADS, voxelMergedMaterial } from '../../voxel/materials';
import type { PackedMergedGroup, PackedMergedMesh } from '../../voxel/mergedFaces';
import { devLive, devPick } from '../devFlag';
import { graphicsNow } from '../graphics';

/**
 * The land drawn with its block faces joined (December 2026, for the phones: their frame is bound by triangles):
 * on the low build, each chunk's grass and rock blocks are also made into a mesh of quads
 * (voxel/mergedFaces.ts, terrain/mergeLay.ts), the same picture with about half the triangles. The instanced
 * blocks stay as they are and only leave the picture (the view camera's layer 0, as cull.ts `OverviewHide` does):
 * they still cast the still shadows, hold the walk map, the mini-map, the snow's map from above, the bug report's
 * picks, the overview's seen blocks. The joined faces cast nothing.
 *
 * Only while the shadows are still (low and medium: graphics.ts `stillShadows`), as three draws the moving shadow
 * map with the view camera's layers (graphics.ts `stillCasters`): on high and max the blocks draw themselves.
 * `landmerge=0` in the address (or the Dev panel, live) draws the blocks, to compare.
 */
export const LAND_MERGE = { on: devPick('landmerge') !== '0' };
devLive('landmerge', 'Land: faces joined (low build)', LAND_MERGE);

/** A chunk group's joined faces and the blocks they stand for. */
interface Pair {
  blocks: InstancedMesh[];
  faces: Mesh[];
}

export class MergedLand {
  private readonly pairs: Pair[] = [];

  private readonly data: Float32Array[] = [];
  private readonly heads: Float32Array[] = [];
  private cells = 0;
  private quads = 0;
  private on = false;
  /** The GPU lost the picture: the faces' arrays went once drawn, so the blocks draw from then on. */
  private gone = false;
  private rest = false;
  /** Triangles of the joined faces, and of the blocks' faces they stand for. */
  readonly stats = { quads: 0, faces: 0 };

  /** The joined faces of a chunk group's blocks, made into meshes in it (its blocks of those families left out of the picture while they draw). */
  add(group: Group, packed: PackedMergedGroup): void {
    const families = new Set(packed.meshes.map((m) => m.mat));
    const blocks = group.children.filter((o) => (o as InstancedMesh).isInstancedMesh && families.has(o.name.slice(o.name.lastIndexOf(':') + 1) as PackedMergedMesh['mat'])) as InstancedMesh[];
    const faces = packed.meshes.map((p) => this.mesh(group, p));
    this.pairs.push({ blocks, faces });
    // (a ray, the bug report's pick, finds the blocks, out of its layer while the faces draw: one face mesh asks them)
    faces[0].raycast = (ray: Raycaster, hits: Intersection[]) => {
      if (this.on) for (const b of blocks) b.raycast(ray, hits);
    };
  }

  /** All chunks added: the cells' and the quads' textures, and the faces shown (or not) as the level asks. */
  finish(): void {
    VOX_MERGED_DATA.value?.dispose();
    VOX_MERGED_QUADS.value?.dispose();
    VOX_MERGED_DATA.value = texels('land:merged-cells', this.data, this.cells);
    VOX_MERGED_QUADS.value = texels('land:merged-quads', this.heads, this.quads * 2);
    this.data.length = this.heads.length = 0;
    this.apply(LAND_MERGE.on && graphicsNow.stillShadows);
  }

  /**
   * The GPU lost the picture and has it back (main.ts: three uploads again what it holds): the faces' arrays were let
   * go once uploaded, so the blocks draw from now on.
   */
  lost(): void {
    this.gone = true;
    if (this.on) this.apply(false);
  }

  /**
   * Every frame: joined faces or blocks (as the level and the switch say), and while the overview rests (`rest`) only
   * the faces of the blocks it sees (each mesh's first: its draw range, as terrain/seen.ts `showSeen` draws its blocks).
   */
  update(rest: boolean): void {
    const on = LAND_MERGE.on && graphicsNow.stillShadows && !this.gone;
    if (on !== this.on) this.apply(on);
    if (rest === this.rest) return;
    this.rest = rest;
    this.apply(this.on);
  }

  get count(): number {
    return this.pairs.length;
  }

  private apply(on: boolean): void {
    this.on = on;
    for (const p of this.pairs) {
      for (const b of p.blocks) {
        if (on) b.layers.disable(0);
        else b.layers.enable(0);
      }
      for (const f of p.faces) {
        const seen = f.userData.seenIndex as number;
        f.geometry.setDrawRange(0, this.rest ? seen : Infinity);
        f.visible = on && (!this.rest || seen > 0);
      }
    }
  }

  private mesh(group: Group, p: PackedMergedMesh): Mesh {
    // (each quad's first cell, and each vertex's quad, of all the chunks': the textures hold them in this order)
    for (let i = 6; i < p.head.length; i += 8) p.head[i] += this.cells;
    for (let i = 0; i < p.quad.length; i++) p.quad[i] += this.quads;
    this.cells += p.data.length / 4;
    this.quads += p.quads;
    this.data.push(p.data);
    this.heads.push(p.head);
    const g = new BufferGeometry();
    // (once on the GPU, the arrays go: a phone's memory, ≈ 10 MB of them; lost() if the GPU ever wants them again)
    g.setIndex(new BufferAttribute(p.index, 1).onUpload(letGo));
    g.setAttribute('position', new BufferAttribute(p.position, 3).onUpload(letGo));
    g.setAttribute('normal', new BufferAttribute(p.normal, 3, true).onUpload(letGo));
    g.setAttribute('voxQuad', new BufferAttribute(p.quad, 1).onUpload(letGo));
    g.userData.gpuBytes = p.index.byteLength + p.position.byteLength + p.normal.byteLength + p.quad.byteLength;
    const s = p.sphere;
    const b = p.box;
    g.boundingSphere = new Sphere(new Vector3(s[0], s[1], s[2]), s[3]);
    g.boundingBox = new Box3(new Vector3(b[0], b[1], b[2]), new Vector3(b[3], b[4], b[5]));
    const mesh = new Mesh(g, voxelMergedMaterial(getVoxelMaterial(p.mat)));
    mesh.name = `${group.name}:${p.mat}:merged`;
    mesh.userData.seenIndex = p.seenIndex;
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    // (the blocks cast: cull.ts `ShadowGate` leaves these out)
    mesh.userData.noCast = true;
    // (graphics.ts `setGraphics` keeps its material the family's variant as it is now)
    mesh.userData.voxMerged = true;
    // (a ray asks the blocks: add)
    mesh.raycast = () => {};
    mesh.visible = false;
    group.add(mesh);
    this.stats.quads += p.quads;
    this.stats.faces += p.faces;
    return mesh;
  }
}

/** (an attribute's array, once uploaded) */
function letGo(this: { array: unknown }): void {
  this.array = null;
}

/** RGBA float texels from `parts` in order, {@link MERGED_DATA_WIDTH} a row (its array let go once uploaded). */
function texels(name: string, parts: Float32Array[], count: number): DataTexture {
  const rows = Math.max(1, Math.ceil(count / MERGED_DATA_WIDTH));
  const all = new Float32Array(rows * MERGED_DATA_WIDTH * 4);
  let at = 0;
  for (const d of parts) {
    all.set(d, at);
    at += d.length;
  }
  const tex = new DataTexture(all, MERGED_DATA_WIDTH, rows, RGBAFormat, FloatType);
  tex.name = name;
  tex.userData.gpuBytes = all.byteLength;
  tex.magFilter = tex.minFilter = NearestFilter;
  tex.generateMipmaps = false;
  tex.onUpdate = () => {
    (tex.image as { data: unknown }).data = null;
  };
  tex.needsUpdate = true;
  return tex;
}
