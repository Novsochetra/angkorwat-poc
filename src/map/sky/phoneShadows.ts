import { ShaderChunk } from 'three';
import { devPick } from '../devFlag';
import { PHONE } from '../graphics';

/**
 * A phone reads the sun's shadow once a pixel, not five times.
 *
 * three's PCF shadow (shadowmap_pars_fragment) takes five samples on a Vogel disk turned by a per-pixel noise, each
 * a hardware 2×2 compare: soft edges, but on an iPhone 14 Pro the sun's light and shadows were the costliest thing in
 * the frame (the freeze catcher's GPU test, December 2026: hiding the atmosphere part saved 18.5 ms of a 50 ms frame).
 * On a phone one hardware compare stays (its 2×2 filter still softens the edge a little; the picture is small and
 * drawn at one pixel per CSS pixel on low, so the edge looks much the same).
 *
 * `shadowtaps=1|5` in the address (or the Dev panel: devFlag.ts) picks either on any machine (a check compares them). Call once, before any
 * material compiles.
 */
export function phoneShadows(): void {
  if (installed) return;
  installed = true;
  const want = devPick('shadowtaps');
  if (want === '5' || (want !== '1' && !PHONE)) return;
  const chunk = ShaderChunk.shadowmap_pars_fragment;
  const from = chunk.indexOf('shadow = (\n\t\t\t\t\ttexture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( 0, 5, phi )');
  const to = from < 0 ? -1 : chunk.indexOf(') * 0.2;', from);
  if (from < 0 || to < 0) {
    console.warn("[map] phone shadows: three's PCF shadow changed; five samples kept");
    return;
  }
  // (the noise and the disk are left unused: the compiler drops them)
  ShaderChunk.shadowmap_pars_fragment = chunk.slice(0, from) + 'shadow = texture( shadowMap, vec3( shadowCoord.xy, shadowCoord.z ) );' + chunk.slice(to + ') * 0.2;'.length);
  console.info('[map] phone shadows: one sample a pixel');
}

let installed = false;
