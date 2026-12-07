import type { DirectionalLight, Object3D } from 'three';
import { devKeep, devKept, devOff, devReset, devRows } from './devFlag';
import { PHONE } from './graphics';

/**
 * The Dev panel (dev on: devFlag.ts, `?dev=1` once): on the live site, on a real phone, things turned on and off to
 * see what costs frames (the frame rate panel shows it at once) and what heats the phone.
 *
 * - **Now** (no reload): each map part shown or hidden, "Hide all but land and water", the sun's shadows, the freeze
 *   box. Not kept: a reload shows everything again.
 * - **After a reload** (kept in this browser while dev is on): the sun's shadow reads a pixel (sky/phoneShadows.ts),
 *   the leaves in the wind (veg/sway.ts), the freeze catcher (hitch.ts). "Game" is the game's own choice.
 * - Reset (every kept choice forgotten), Dev off (this browser forgets dev).
 *
 * A small "DEV" button on the left opens it; it sits at the right, over the mini-map, the map in view beside it.
 */

interface DevPart {
  name: string;
  object: Object3D;
}

export interface DevHooks {
  parts: () => readonly DevPart[];
  /** The sun (and moon): its shadows. */
  key: DirectionalLight | null;
}

/** Load-time choices: their kept name, words, and the values offered (null: the game's own). */
const KEPT: { name: string; label: string; values: [string | null, string][] }[] = [
  { name: 'shadowtaps', label: 'Shadow reads a pixel', values: [[null, `Game (${PHONE ? '1' : '5'})`], ['1', '1'], ['5', '5']] },
  { name: 'sway', label: 'Leaves in the wind', values: [[null, `Game (${PHONE ? 'still' : 'moving'})`], ['1', 'Moving'], ['0', 'Still']] },
  { name: 'hitch', label: 'Freeze catcher', values: [[null, 'On'], ['0', 'Off']] },
];

/** Never hidden by "Hide all but land and water" (the land, the water, the sky's light). */
const KEEP = new Set(['terrain', 'water', 'atmosphere']);

export function installDevPanel(h: DevHooks): void {
  injectStyle();
  const chip = document.createElement('button');
  chip.type = 'button';
  chip.className = 'dv-chip';
  chip.textContent = 'DEV';
  const panel = document.createElement('div');
  panel.className = 'dv-panel';
  panel.hidden = true;
  // (the map below never sees these presses: no camera turn, no walking)
  for (const el of [chip, panel]) for (const type of ['pointerdown', 'pointermove', 'touchstart', 'wheel', 'keydown']) el.addEventListener(type, (e) => e.stopPropagation(), { passive: true });
  chip.addEventListener('click', () => {
    panel.hidden = !panel.hidden;
    if (!panel.hidden) draw();
  });
  document.body.append(chip, panel);

  function row(label: string, on: boolean, set: (v: boolean) => void): HTMLElement {
    const l = document.createElement('label');
    l.className = 'dv-row';
    const c = document.createElement('input');
    c.type = 'checkbox';
    c.checked = on;
    c.addEventListener('change', () => set(c.checked));
    const t = document.createElement('span');
    t.textContent = label;
    l.append(c, t);
    return l;
  }

  function button(label: string, act: () => void, cls = ''): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `dv-btn ${cls}`;
    b.textContent = label;
    b.addEventListener('click', act);
    return b;
  }

  function head(text: string): HTMLElement {
    const d = document.createElement('div');
    d.className = 'dv-head';
    d.textContent = text;
    return d;
  }

  function draw(): void {
    panel.replaceChildren();
    const top = document.createElement('div');
    top.className = 'dv-top';
    const title = document.createElement('b');
    title.textContent = 'Dev';
    top.append(title, button('✕', () => (panel.hidden = true), 'dv-x'));
    panel.append(top);

    panel.append(head('Now (no reload)'));
    const parts = h.parts().filter((p) => p.object && p.name !== 'roam');
    const tools = document.createElement('div');
    tools.className = 'dv-tools';
    tools.append(
      button('Show all', () => {
        for (const p of parts) p.object.visible = true;
        draw();
      }),
      button('Only land + water', () => {
        for (const p of parts) p.object.visible = KEEP.has(p.name);
        draw();
      }),
    );
    panel.append(tools);
    if (h.key) {
      const key = h.key;
      panel.append(row('Sun shadows', key.castShadow, (v) => (key.castShadow = v)));
    }
    // (the switches other modules registered: devFlag.ts devSwitch)
    for (const sw of devRows().switches) panel.append(row(sw.label, sw.get(), (v) => sw.set(v)));
    const box = document.querySelector<HTMLElement>('.hitch-box');
    if (box) panel.append(row('Freeze box shown', box.style.display !== 'none', (v) => (box.style.display = v ? '' : 'none')));
    const list = document.createElement('div');
    list.className = 'dv-parts';
    for (const p of [...parts].sort((a, b) => a.name.localeCompare(b.name))) list.append(row(p.name, p.object.visible, (v) => (p.object.visible = v)));
    panel.append(list);

    panel.append(head('After a reload (kept)'));
    for (const k of [...KEPT, ...devRows().choices]) {
      const now = devKept(k.name);
      const line = document.createElement('div');
      line.className = 'dv-pick';
      const t = document.createElement('span');
      t.textContent = k.label;
      line.append(t);
      const chips = document.createElement('div');
      chips.className = 'dv-chips';
      for (const [v, words] of k.values) {
        const b = button(words, () => devKeep(k.name, v), now === v ? 'is-on' : '');
        chips.append(b);
      }
      line.append(chips);
      panel.append(line);
    }
    const foot = document.createElement('div');
    foot.className = 'dv-tools';
    foot.append(button('Reset choices', devReset), button('Dev off', devOff, 'dv-off'));
    panel.append(foot);
  }
}

let styled = false;
function injectStyle(): void {
  if (styled) return;
  styled = true;
  const s = document.createElement('style');
  s.textContent = `
    .dv-chip { position: fixed; left: 8px; top: 30%; z-index: 70; padding: 6px 10px; border: 1px solid #7fd6ff; border-radius: 6px;
      background: rgba(8, 24, 36, 0.85); color: #9fe0ff; font: 700 12px ui-monospace, Menlo, monospace; touch-action: manipulation; }
    .dv-panel { position: fixed; right: 8px; top: 12%; z-index: 70; width: min(320px, 60vw); max-height: 76vh; overflow: auto;
      padding: 8px 10px 10px; border: 1px solid #2f5d73; border-radius: 8px; background: rgba(8, 14, 22, 0.92); color: #e8f4ff;
      font: 12px/1.3 ui-monospace, Menlo, monospace; touch-action: pan-y; -webkit-overflow-scrolling: touch; }
    .dv-panel[hidden] { display: none; }
    .dv-top { display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px; font-size: 14px; }
    .dv-head { margin: 10px 0 4px; color: #9fe0ff; font-weight: 700; }
    .dv-row { display: flex; align-items: center; gap: 8px; min-height: 30px; padding: 0 2px; }
    .dv-row input { width: 20px; height: 20px; margin: 0; accent-color: #ffd76a; }
    .dv-parts { margin-top: 2px; border-top: 1px solid #22394a; }
    .dv-tools { display: flex; flex-wrap: wrap; gap: 6px; margin: 4px 0; }
    .dv-btn { min-height: 30px; padding: 4px 10px; border: 1px solid #3c6a80; border-radius: 5px; background: #12283a; color: #e8f4ff;
      font: 600 12px ui-monospace, Menlo, monospace; touch-action: manipulation; }
    .dv-btn.is-on { border-color: #ffd76a; background: #3a2e10; color: #ffd76a; }
    .dv-btn.dv-off { border-color: #a05050; color: #ffb0a0; }
    .dv-x { min-height: 26px; padding: 2px 8px; }
    .dv-pick { margin: 6px 0; }
    .dv-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 4px; }
  `;
  document.head.append(s);
}
