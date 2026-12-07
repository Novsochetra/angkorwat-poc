import { ShaderChunk } from 'three';
import { devChoice, devPick } from '../devFlag';
import { PHONE } from '../graphics';

/**
 * The sun's shadow coordinate of the voxel programs worked out per pixel, not passed from each vertex.
 *
 * three's lit shaders pass `vDirectionalShadowCoord` (a vec4 a shadow light) from the vertex shader: the world point
 * pushed out along the normal (`normalBias`), through the light's matrix. The map's voxel programs (materials.ts
 * `VOX_LIT`, MeshStandardMaterial) work it out in the fragment shader instead, from the view position and the normal
 * they pass anyway (the view matrix is a turn and a move: the same world point as haze.ts `HAZE_FROM_VIEW`), so each
 * vertex passes 4 floats fewer: on a tiling GPU (an iPhone, an M1) every float a vertex passes is written out and
 * read back per tile, and the phone's frame is bound by its vertices (December 2026, helper C's Metal trace). On a
 * flat face (every block's face, a cut edge's strip) it is the same coordinate; on a rounded edge the push follows
 * the pixel's normal, not a blend of the corners' pushes (a few centimetres along a 0.35 m push: by eye the same).
 *
 * Any other material keeps three's varying, or asks for this with the define `SHADOW_VIEW` (`SHADOW_VARYING` keeps
 * a voxel material's: checks compare the two in one page). `shadowview=0|1` in the
 * address (or the Dev panel: devFlag.ts) turns it off or on (on a phone by default). Call once, before any material
 * compiles.
 */
export function shadowFromView(): void {
  if (installed) return;
  installed = true;
  if (!ON) return;
  const test = `#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0 && !defined( FLAT_SHADED ) && !defined( SHADOW_VARYING ) && ( defined( SHADOW_VIEW ) || ( defined( VOX_LIT ) && defined( STANDARD ) ) )
	#define SHADOW_FROM_VIEW
#endif
`;
  const varying = 'varying vec4 vDirectionalShadowCoord[ NUM_DIR_LIGHT_SHADOWS ];';
  const parsV = ShaderChunk.shadowmap_pars_vertex;
  const parsF = ShaderChunk.shadowmap_pars_fragment;
  const vert = ShaderChunk.shadowmap_vertex;
  const lights = ShaderChunk.lights_fragment_begin;
  // (the vertex shader's directional loop: from its `#if` to the point lights')
  const loopFrom = vert.indexOf('#if NUM_DIR_LIGHT_SHADOWS > 0');
  const loopTo = vert.indexOf('#if NUM_POINT_LIGHT_SHADOWS > 0', loopFrom);
  const struct = 'uniform DirectionalLightShadow directionalLightShadows[ NUM_DIR_LIGHT_SHADOWS ];';
  if (parsV.split(varying).length !== 2 || parsF.split(varying).length !== 2 || loopFrom < 0 || loopTo < 0 || !vert.slice(loopFrom, loopTo).includes('vDirectionalShadowCoord[ i ]') || parsF.split(struct).length !== 2 || !lights.includes('vDirectionalShadowCoord[ i ]')) {
    console.warn("[map] shadow coordinate per pixel: three's shadow chunks changed; passed from the vertices as before");
    return;
  }
  ShaderChunk.shadowmap_pars_vertex = test + parsV.replace(varying, `#ifndef SHADOW_FROM_VIEW\n\t\t${varying}\n\t\t#endif`);
  ShaderChunk.shadowmap_vertex = `${vert.slice(0, loopFrom)}#ifndef SHADOW_FROM_VIEW\n\t${vert.slice(loopFrom, loopTo)}#endif\n\t${vert.slice(loopTo)}`;
  ShaderChunk.shadowmap_pars_fragment =
    test +
    parsF.replace(
      varying,
      `#ifdef SHADOW_FROM_VIEW
			// (worked out at the start of the lights, lights_fragment_begin: a local of main, so no global array)
			uniform mat4 directionalShadowMatrix[ NUM_DIR_LIGHT_SHADOWS ];
		#else
			${varying}
		#endif`,
    );
  ShaderChunk.lights_fragment_begin = `#ifdef SHADOW_FROM_VIEW
	// The world point (the view matrix is a turn and a move) pushed out along the normal, as shadowmap_vertex does.
	vec4 sfvShadowCoord[ NUM_DIR_LIGHT_SHADOWS ];
	{
		vec3 sfvWorld = cameraPosition - vViewPosition * mat3( viewMatrix );
		vec3 sfvNormal = normalize( ( vec4( vNormal, 0.0 ) * viewMatrix ).xyz );
		for ( int i = 0; i < NUM_DIR_LIGHT_SHADOWS; i ++ ) sfvShadowCoord[ i ] = directionalShadowMatrix[ i ] * vec4( sfvWorld + sfvNormal * directionalLightShadows[ i ].shadowNormalBias, 1.0 );
	}
	#define vDirectionalShadowCoord sfvShadowCoord
#endif
${lights}`;
  console.info('[map] shadow coordinate: per pixel in the voxel programs');
}

/**
 * `shadowview=0|1` (or the Dev panel): on a phone by default; a computer keeps the varying (its picture changes a
 * little on rounded edges, so it keeps today's look).
 */
const ON = ((v) => (v === null ? PHONE : v !== '0'))(devPick('shadowview'));
devChoice({ name: 'shadowview', label: 'Sun shadow point per pixel (voxels)', values: [[null, `Game (${PHONE ? 'on' : 'off: a varying'})`], ['1', 'On'], ['0', 'Off: a varying']] });

let installed = false;
