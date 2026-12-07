import { Group } from 'three';
import { VoxelBuilder } from '../../voxel/VoxelBuilder';
import { buildVoxelMesh } from '../../voxel/VoxelMesh';
import { OverviewHide, ShadowGate, splitByPlace } from '../cull';
import { JUNGLE_SITES, type JungleSiteKind } from '../layout';
import { SacredSet } from '../sacred/set';
import type { MapContext, MapFrame, MapPart } from '../types';
import { ShrineGlow, type ShrineLights } from './_incense';
import { SiteFrame } from './_ruinFrame';
import { later, type Sculpted } from './_ruinOfferings';
import { forestBuddha, kulenShrine, lakeShrine, spiritHouse } from './_ruinShrines';
import { fallenFace, rootGate, ruinWall } from './_ruinStones';

/**
 * Part `jungle`: the hidden ruins and shrines at the jungle sites
 * (layout.ts `JUNGLE_SITES`), each in its clearing, facing its trail — the
 * fallen face, the root gate (the back trail runs through it), the carved
 * lintel, the forest Buddha, the spirit house, the lake shrine and the
 * Kulen shrine. (The monk's hut, the woodcutters' camp, the swing, the pool
 * and the bridges are another part's.)
 *
 * Solid voxels on the land (1 m blocks, 0.5 m and finer for carvings,
 * plinths and tables), one mesh per block family for each site (sites a
 * stone's throw apart share one), so the sites out of view are not drawn
 * and cast shadows only while those can be seen (cull.ts); the explorer
 * walks among them and through the root gate. Incense smoke, candle flames and
 * their night halos are glow only (`_incense.ts`: no light; not voxels, so
 * the walk map leaves them out). Each worship spot (roam/_worship.ts) is
 * `KNEEL` in _ruinShrines.ts, in map metres.
 *
 * The shrines' statues, stupa and offerings are sculpted (sacred/: smooth
 * sandstone, gilt, brass and wax, not blocks) in one `SacredSet`, on voxel
 * plinths and tables; hidden blocks (never drawn) make the statues and the
 * stupa solid, so the explorer walks round them, not through.
 */

type SiteBuilder = (fr: SiteFrame, lights: ShrineLights, sacred: Sculpted) => void;

/** One builder per kind; the shrines differ by site. */
const KINDS: Partial<Record<JungleSiteKind, SiteBuilder>> = {
  fallenHead: fallenFace,
  rootGate,
  ruinWall,
  buddha: forestBuddha,
};
const SHRINES: Record<string, SiteBuilder> = {
  'lake-shrine': lakeShrine,
  'kulen-shrine': kulenShrine,
  'spirit-house': spiritHouse,
};

/** Sites closer than this share their meshes (m). */
const JOIN = 120;

export function buildJungleRuins(ctx: MapContext): MapPart {
  const b = new VoxelBuilder();
  const hidden = new VoxelBuilder();
  const lights: ShrineLights = { candles: [], cores: [], tips: [], smoke: [], halos: [] };
  const sacred = new SacredSet('jungle');
  const built: { x: number; z: number }[] = [];
  const log: string[] = [];
  for (const site of JUNGLE_SITES) {
    const make = site.kind === 'shrine' ? SHRINES[site.id] : KINDS[site.kind];
    if (!make) continue;
    const fr = new SiteFrame(ctx.field, site);
    const solid = new SiteFrame(ctx.field, site);
    make(fr, lights, { set: sacred, solid });
    fr.emit(b);
    solid.emit(hidden);
    built.push(site);
    // (the jungle keeps off what stands there; the site's own trees cover it)
    const [x0, z0, x1, z1] = fr.footprint(1);
    ctx.field.occupy(x0, z0, x1, z1);
    // (a camera 7 m out in front of it, 3 m up, looking at its middle: for shots)
    const [cx, cz] = fr.toMap(0, 7);
    const f1 = (v: number) => v.toFixed(1);
    log.push(`${site.id} cam=${f1(cx)},${f1(fr.y + 3)},${f1(cz)},${f1(fr.x)},${f1(fr.y + 1.2)},${f1(fr.z)}`);
  }
  if (ctx.shot) console.info(`[map] jungle: ${b.boxes.length} blocks · ${log.join(' · ')}`);
  const object = new Group();
  object.name = 'jungle';
  // (the sculpted pieces are made just after the build, their lights with them: then the glow)
  let glow: ShrineGlow | null = null;
  later(() => object.add((glow = new ShrineGlow(lights)).object));
  const sites = splitByPlace(b, built, JOIN).parts.map((part) => buildVoxelMesh(part, { quality: 'medium', name: 'jungle' }));
  object.add(...sites);
  // (under the canopy: out of the overview's picture, cull.ts)
  const overview = new OverviewHide(...sites);
  // The sculpted bodies' hidden blocks: in the walk map (roam/walkmap.ts), never drawn, never picked.
  const solid = buildVoxelMesh(hidden, { quality: 'low', name: 'jungle-solid', castShadow: false, receiveShadow: false });
  solid.visible = false;
  solid.traverse((o) => (o.raycast = () => {}));
  object.add(solid, sacred.object);
  const shadows = new ShadowGate(true).addAll(object);
  return {
    name: 'jungle',
    object,
    blocks: b.boxes.length,
    update: (f: MapFrame) => {
      shadows.update(f);
      overview.update(f);
      glow?.update(f);
      sacred.update(f);
    },
  };
}
