// New Year's Eve (AWP-35): cut the fireworks' recordings (assets/sound/fireworks/) into one short file of clean
// pieces, `assets/sound/fireworks-kit.mp3` (mono), and its table `src/map/audio/_fwKit.ts` (where each piece is).
// The game plays the pieces (audio/fireworks.ts); this only makes them. Needs ffmpeg.
//
//   node scripts/fireworks-kit.mjs
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const dir = resolve(root, 'assets/sound/fireworks');
const SRC = {
  far: 'fireworks-dramatic-explosions-doug-organ-fourth-of-july-fireworks-1-0m34s.mp3',
  mortar: 'the-sound-effect-of-a-mortar-attack-on-the-battlefield.mp3',
  bottle: 'STREAMING-fireworks-bottle-rockets-whistling-exploding-epic-stock-media-3-3-00-07.mp3',
  show: 'fireworks-show-rockets-exploding-gfx-sounds-3-3-00-14.mp3',
  blast: 'STREAMING-firework-blast-whistle-ra-music-fireworks-v1-1-0m03s.mp3',
};
const RATE = 44100;
/** Silence before each piece (s): the game starts a piece a little early, in it (an MP3 decoder's delay). */
const GAP = 0.3;

// [name, source, start (s), length (s), filters, peak (dBFS)]
// (booms: the far show's, each from just before its bang, its echo kept; its steady 6.4 kHz tone cut)
// (thumps: the mortar's two blasts, their first 0.7 s, only the low "dum"; the rumble: the first blast's tail)
// (crackles: the busy show's crackling, its booms cut away under 1.4 kHz)
// (whistles: the blast's pop and whistle; a bottle rocket's whistle before its pop)
const BOOM = 'highpass=f=30,lowpass=f=4800,lowpass=f=4800';
const PIECES = [
  ['boom1', 'far', 3.44, 2.3, BOOM, -1],
  ['boom2', 'far', 9.28, 1.8, BOOM, -1],
  ['boom3', 'far', 16.47, 1.9, BOOM, -1],
  ['boom4', 'far', 22.06, 2.4, BOOM, -1],
  ['boom5', 'far', 26.83, 2.6, BOOM, -1],
  ['boom6', 'far', 0.55, 0.62, BOOM, -1],
  ['thump1', 'mortar', 0.71, 0.7, 'lowpass=f=320,lowpass=f=320', -1],
  ['thump2', 'mortar', 6.38, 0.7, 'lowpass=f=320,lowpass=f=320', -1],
  ['rumble', 'mortar', 1.05, 4.2, 'lowpass=f=260,lowpass=f=260', -3],
  ['crackle1', 'show', 9.5, 1.5, 'highpass=f=1400,highpass=f=1400', -3],
  ['crackle2', 'show', 11.36, 1.5, 'highpass=f=1400,highpass=f=1400', -3],
  ['crackle3', 'show', 3.2, 1.0, 'highpass=f=1400,highpass=f=1400', -3],
  ['whistle1', 'blast', 0.0, 1.2, 'highpass=f=60', -3],
  ['whistle2', 'bottle', 0.0, 0.6, 'highpass=f=300', -3],
];

/** One piece as samples (mono, `RATE`), faded in and out. */
function cut(src, start, len, filters) {
  const fadeOut = Math.min(0.6, len * 0.35);
  const af = `${filters},afade=t=in:d=0.008,afade=t=out:st=${(len - fadeOut).toFixed(3)}:d=${fadeOut.toFixed(3)}:curve=exp`;
  const out = execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-ss', String(start), '-t', String(len), '-i', resolve(dir, SRC[src]), '-map', '0:a:0', '-ac', '1', '-ar', String(RATE), '-af', af, '-f', 'f32le', '-'], { maxBuffer: 1 << 28 });
  return new Float32Array(out.buffer, out.byteOffset, out.byteLength / 4).slice();
}

const parts = [];
const table = {};
let at = 0;
for (const [name, src, start, len, filters, peakDb] of PIECES) {
  const x = cut(src, start, len, filters);
  let peak = 0;
  for (const v of x) peak = Math.max(peak, Math.abs(v));
  const g = 10 ** (peakDb / 20) / Math.max(peak, 1e-6);
  for (let i = 0; i < x.length; i++) x[i] *= g;
  at += GAP;
  parts.push(new Float32Array(Math.round(GAP * RATE)), x);
  table[name] = [+at.toFixed(4), +(x.length / RATE).toFixed(4)];
  at = +(at + x.length / RATE).toFixed(6);
  // (the GAP's samples are rounded: keep `at` on the samples)
  at = parts.reduce((n, p) => n + p.length, 0) / RATE;
}
parts.push(new Float32Array(Math.round(GAP * RATE)));
const total = parts.reduce((n, p) => n + p.length, 0);
const all = new Float32Array(total);
let o = 0;
for (const p of parts) {
  all.set(p, o);
  o += p.length;
}
const kit = resolve(root, 'assets/sound/fireworks-kit.mp3');
execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'f32le', '-ar', String(RATE), '-ac', '1', '-i', '-', '-c:a', 'libmp3lame', '-b:a', '112k', kit], { input: Buffer.from(all.buffer) });

const lines = Object.entries(table).map(([k, [s, d]]) => `  ${k}: [${s}, ${d}],`);
writeFileSync(
  resolve(root, 'src/map/audio/_fwKit.ts'),
  `// Made by scripts/fireworks-kit.mjs: do not edit.\n/** Each piece of assets/sound/fireworks-kit.mp3: [start, length] (s). */\nexport const KIT = {\n${lines.join('\n')}\n} as const;\n\nexport type KitPiece = keyof typeof KIT;\n`,
);
console.log(`fireworks-kit.mp3: ${(total / RATE).toFixed(1)} s, ${PIECES.length} pieces`);
console.table(table);
