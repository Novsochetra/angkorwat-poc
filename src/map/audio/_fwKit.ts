// Made by scripts/fireworks-kit.mjs: do not edit.
/** Each piece of assets/sound/fireworks-kit.mp3: [start, length] (s). */
export const KIT = {
  boom1: [0.3, 2.3],
  boom2: [2.9, 1.8],
  boom3: [5, 1.9],
  boom4: [7.2, 2.4],
  boom5: [9.9, 2.6],
  boom6: [12.8, 0.62],
  thump1: [13.72, 0.7],
  thump2: [14.72, 0.7],
  rumble: [15.72, 4.2],
  crackle1: [20.22, 1.5],
  crackle2: [22.02, 1.5],
  crackle3: [23.82, 1],
  whistle1: [25.12, 1.2],
  whistle2: [26.62, 0.6],
} as const;

export type KitPiece = keyof typeof KIT;
