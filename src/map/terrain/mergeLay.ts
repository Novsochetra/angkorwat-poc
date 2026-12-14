import { VOXEL_MATERIALS, type VoxelMaterialKey, type VoxelMaterialSpec } from '../../voxel/materials';
import { mergeableFamily, mergeVoxelFaces, type PackedMergedGroup } from '../../voxel/mergedFaces';
import type { PackedVoxelGroup } from '../../voxel/VoxelMesh';
import { CELL } from '../heightfield';

/**
 * A chunk's land blocks with their faces joined (voxel/mergedFaces.ts), on the low build only (its blocks are plain
 * boxes on every level: graphics.ts `setGraphics`), split by what the overview camera sees (`seenAt`, as
 * terrain/seen.ts `countSeen` splits each mesh's blocks). Null: nothing to join (or a block is turned). Runs in the
 * build workers (map/work/) and on the page alike.
 */
export function mergeLand(packed: PackedVoxelGroup, seenAt: (x: number, z: number) => boolean): PackedMergedGroup | null {
  const can = (mat: VoxelMaterialKey) => mat.startsWith('map') && mergeableFamily(VOXEL_MATERIALS[mat] as VoxelMaterialSpec);
  const merged = mergeVoxelFaces(packed.meshes, can, { grid: CELL, seen: seenAt });
  return merged && merged.meshes.length ? { meshes: merged.meshes, blocks: merged.blocks } : null;
}
