/**
 * The freeze catcher (`?hitch=1`, for checks on a phone: December 2026, an iPhone froze for 0.7 s while gliding with
 * the room's voice on). Off, every call here returns at once. On, each frame of the live loop (main.ts `tick`) is
 * timed in sections — each part's update, the network, the interface, the sound, the late parts, the draw — and
 * things that happen between frames are noted as events (the voice, the sound's state, a late part built, new
 * shader programs, a resize, the resolution or level changing, players joining). A frame interval longer than the
 * limit (`hitch=<ms>`, default 150) is a freeze: the frame before it is reported, its slowest sections and what
 * happened since, and the rest of the gap as "outside" (the browser, its garbage collector, the GPU, iOS's sound).
 *
 * Where to read it: a small box on the left of the screen (the last few freezes; a tap folds or opens it), the
 * console (`[hitch] …`, Safari's Web Inspector on a cable), and `window.__hitches` (the last 40 as objects).
 * Nothing is sent anywhere.
 *
 * The GPU test (the box's "▶ GPU test" button): on a phone the frame is bound by the GPU (Safari's Composite waits
 * for it). After 8 s at full pace (the GPU's clock rises slowly), each map part is hidden and shown twice in turn,
 * each draw timed until the GPU is done (a one-pixel read after it: `drawn`), shaders made by a change waited for;
 * the parts are then listed by what hiding them saves (ms of the draw). (Frame intervals come in whole refreshes:
 * the first version read them and could not rank the parts.) The loop
 * runs at full pace while it tests (main.ts `pace`: `HITCH.busy`). Results also in the console and
 * `window.__gpuTest`.
 */

/** A map part as the GPU test hides it (main.ts `parts`). */
export interface TestPart {
  name: string;
  object?: { visible: boolean } | null;
}

import type { Object3D } from 'three';
import { DEV_ON, devPick } from './devFlag';

// (on with `?hitch=`, or with dev on (devFlag.ts) unless its panel turned the box off)
const raw = devPick('hitch') ?? (DEV_ON ? '1' : null);
const ON = raw !== null && raw !== '0';
const LIMIT = ON && Number(raw) > 1 ? Number(raw) : 150;
/** Events kept (the last few seconds' worth). */
const EVENTS = 64;
/** Freezes kept in `window.__hitches`, and shown in the box. */
const KEEP = 40;
const SHOW = 4;

export interface HitchReport {
  /** When (s since the page opened), the whole gap between frames (ms). */
  at: number;
  gap: number;
  /** The frame before it: its own JS (ms), and the gap less that (the browser, the GPU, the collector: ms). */
  js: number;
  outside: number;
  /** Its sections, slowest first (ms). */
  sections: [string, number][];
  /** What happened since that frame began (the newest last). */
  events: string[];
  /** Shader programs, geometries and textures the renderer had then (the change since the frame before). */
  programs: number;
  dPrograms: number;
  dGeometries: number;
  dTextures: number;
}

interface Info {
  programs?: unknown[] | null;
  memory: { geometries: number; textures: number };
}

interface Row {
  name: string;
  saves: number;
  hidden: number;
}

/** Pieces of a part to hide one by one: its children (the biggest 10 by triangles), and each light's shadows apart. */
function pieces(p: TestPart): { label: string; hide: () => void; show: () => void }[] {
  const out: { label: string; hide: () => void; show: () => void }[] = [];
  const root = p.object as unknown as Object3D;
  // (the sun's shadows: off and on, the light kept)
  root.traverse((o) => {
    const l = o as Object3D & { castShadow: boolean; isLight?: boolean };
    if (l.isLight && l.castShadow && o.visible) out.push({ label: `${p.name} › ${o.name || o.type} shadows`, hide: () => (l.castShadow = false), show: () => (l.castShadow = true) });
  });
  // (one level down; a part made of one group: the level under it)
  let kids = root.children.filter((c) => c.visible);
  if (kids.length === 1 && kids[0].children.length > 1) kids = kids[0].children.filter((c) => c.visible);
  const tris = (o: Object3D) => {
    let n = 0;
    o.traverse((m) => {
      const g = (m as Object3D & { geometry?: { index: { count: number } | null; attributes: { position?: { count: number } } } }).geometry;
      if (!g) return;
      const per = (g.index?.count ?? g.attributes.position?.count ?? 0) / 3;
      n += per * ((m as Object3D & { count?: number }).count ?? 1);
    });
    return n;
  };
  const ranked = kids.map((c, i) => ({ c, i, n: tris(c) })).sort((a, b) => b.n - a.n).slice(0, 10);
  for (const { c, i, n } of ranked) {
    const what = c.name || `${c.type}#${i}`;
    out.push({ label: `${p.name} › ${what}${n ? ` (${n >= 1e5 ? `${(n / 1e6).toFixed(2)} M` : `${Math.round(n / 1e3)} k`} tris)` : ''}`, hide: () => (c.visible = false), show: () => (c.visible = true) });
  }
  return out;
}

class Catcher {
  readonly on = ON;
  /** Sections of the frame being drawn now (until the next begins: a freeze reports them first). */
  private readonly cur = new Map<string, number>();
  private curStart = 0;
  private prevJs = 0;
  private lastTick = 0;
  private mark = 0;
  private readonly events: { t: number; what: string }[] = [];
  private counts = { programs: 0, geometries: 0, textures: 0 };
  private prevCounts = { programs: 0, geometries: 0, textures: 0 };
  readonly reports: HitchReport[] = [];
  private box: HTMLElement | null = null;
  private text: HTMLElement | null = null;
  private folded = false;
  /** The GPU test: running, the frames' intervals it collects, the parts it hides, its last result lines. */
  busy = false;
  private gaps: number[] | null = null;
  private parts: () => readonly TestPart[] = () => [];
  private test: string[] = [];
  private status = '';

  constructor() {
    if (!ON || typeof window === 'undefined') return;
    (window as unknown as { __hitches: HitchReport[] }).__hitches = this.reports;
    addEventListener('resize', () => this.event(`resize ${innerWidth}×${innerHeight}`));
    document.addEventListener('visibilitychange', () => this.event(`page ${document.hidden ? 'hidden' : 'shown'}`));
    console.info(`[hitch] on: frames longer than ${LIMIT} ms are reported (window.__hitches)`);
  }

  /** A frame of the live loop begins at rAF time `now`. */
  begin(now: number): void {
    if (!ON) return;
    const t = performance.now();
    if (this.lastTick > 0) {
      const gap = now - this.lastTick;
      if (gap > LIMIT && !this.busy) this.report(gap, now);
    }
    if (!this.box) this.show();
    this.lastTick = now;
    this.cur.clear();
    this.curStart = t;
    this.mark = t;
  }

  /** The time since the last mark goes to section `name` (then the next mark starts). */
  lap(name: string): void {
    if (!ON) return;
    const t = performance.now();
    this.cur.set(name, (this.cur.get(name) ?? 0) + t - this.mark);
    this.mark = t;
  }

  /** `ms` of section `name` measured by the caller (a part's update). */
  add(name: string, ms: number): void {
    if (!ON) return;
    this.cur.set(name, (this.cur.get(name) ?? 0) + ms);
  }

  /** Restart the lap clock (after time already given with `add`). */
  restart(): void {
    if (ON) this.mark = performance.now();
  }

  /** The frame is done: its JS time, and the renderer's counts (new shader programs, geometries, textures). */
  end(info?: Info): void {
    if (!ON) return;
    this.prevJs = performance.now() - this.curStart;
    if (info) {
      this.prevCounts = this.counts;
      const programs = info.programs?.length ?? 0;
      this.counts = { programs, geometries: info.memory.geometries, textures: info.memory.textures };
      if (programs > this.prevCounts.programs && this.prevCounts.programs > 0) this.event(`+${programs - this.prevCounts.programs} shader program(s)`);
    }
  }

  /** Something happened (the voice, the sound, a late part): noted with its time, shown with a freeze near it. */
  event(what: string): void {
    if (!ON) return;
    this.events.push({ t: performance.now(), what });
    if (this.events.length > EVENTS) this.events.shift();
  }

  private readonly px = new Uint8Array(4);
  /**
   * The picture was drawn (main.ts, right after `post.render`; the last lap was 'before draw'). While the GPU test
   * measures, a one-pixel read waits until the GPU is done, and the draw's time (its calls and the GPU's work) is
   * kept: frame intervals come in whole screen refreshes (16.7 ms steps) and could not rank the parts.
   */
  drawn(gl: WebGLRenderingContext | WebGL2RenderingContext): void {
    if (!this.gaps) return;
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, this.px);
    this.gaps.push(performance.now() - this.mark);
  }

  /** The map's parts, for the GPU test (read when it starts). */
  testParts(get: () => readonly TestPart[]): void {
    this.parts = get;
  }

  /** The frames' median interval over `ms`, after `settle` ms to let a change take (ms). */
  private async measure(ms: number, settle = 250): Promise<number> {
    await new Promise((r) => setTimeout(r, settle));
    // (a change that needs new shaders: wait until they are made, at most 3 s)
    for (let k = 0, was = -1; k < 15 && this.counts.programs !== was; k++) {
      was = this.counts.programs;
      await new Promise((r) => setTimeout(r, 200));
    }
    this.gaps = [];
    await new Promise((r) => setTimeout(r, ms));
    const g = this.gaps.sort((a, b) => a - b);
    this.gaps = null;
    return g.length ? g[g.length >> 1] : NaN;
  }

  /** Hide each part in turn and list what that saves (see the file's comment). */
  private async gpuTest(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    const list = this.parts().filter((p) => p.object && p.object.visible && p.name !== 'roam');
    try {
      // (a phone raises its GPU clock slowly: 8 s at full pace first)
      this.status = 'GPU test: warming up (8 s)…';
      this.draw();
      await new Promise((r) => setTimeout(r, 8000));
      this.status = 'GPU test: all shown…';
      this.draw();
      this.base = await this.measure(1500);
      const first = this.base;
      // 1. Each part hidden in turn.
      const rows: Row[] = [];
      for (let k = 0; k < list.length; k++) {
        const o = list[k].object!;
        rows.push(await this.probe(`${k + 1}/${list.length}`, list[k].name, () => (o.visible = false), () => (o.visible = true)));
      }
      rows.sort((a, b) => b.saves - a.saves);
      // 2. Deeper: the atmosphere (its sky, its lights, the sun's shadows) and the three costliest other parts, piece by piece.
      const split = [list.find((p) => p.name === 'atmosphere'), ...rows.filter((r) => r.name !== 'atmosphere').slice(0, 3).map((r) => list.find((p) => p.name === r.name))].filter((p): p is TestPart => !!p);
      const items: { label: string; hide: () => void; show: () => void }[] = [];
      for (const p of split) items.push(...pieces(p));
      const deep: Row[] = [];
      for (let k = 0; k < items.length; k++) deep.push(await this.probe(`deeper ${k + 1}/${items.length}`, items[k].label, items[k].hide, items[k].show));
      deep.sort((a, b) => b.saves - a.saves);
      const line = (r: Row) => `  ${r.name.padEnd(30)} saves ${r.saves.toFixed(1).padStart(5)} ms`;
      this.test = [`GPU test: the draw ${first.toFixed(1)} ms with all shown (until the GPU is done)`, ...rows.slice(0, 8).map(line), 'Deeper (pieces):', ...deep.slice(0, 12).map(line)];
      const full = (r: Row) => `${line(r)} (hidden: a frame ${r.hidden.toFixed(1)})`;
      (window as unknown as { __gpuTest: unknown }).__gpuTest = { first, rows, deep };
      console.warn(`[hitch] GPU test: the draw ${first.toFixed(1)} ms with all shown\n${rows.map(full).join('\n')}\nDeeper:\n${deep.map(full).join('\n')}`);
    } finally {
      this.busy = false;
      this.gaps = null;
      this.status = '';
      this.folded = false;
      this.draw();
    }
  }

  /** The frame with all shown, as last measured (ms). */
  private base = 0;

  /** Hide one thing, measure, show it again, measure: what hiding it saves (against the frames shown on both sides). */
  private async probe(step: string, name: string, hide: () => void, show: () => void): Promise<Row> {
    this.status = `GPU test ${step}: ${name} hidden… (all shown: ${this.base.toFixed(0)} ms)`;
    this.draw();
    // (paired: hidden, shown, hidden, shown; the medians of each side)
    const hid: number[] = [];
    const shown: number[] = [];
    for (let k = 0; k < 2; k++) {
      hide();
      try {
        hid.push(await this.measure(600));
      } finally {
        show();
      }
      shown.push(await this.measure(600));
    }
    const mid = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1];
    const on = (mid(shown) + this.base) / 2;
    const hidden = hid.reduce((x, y) => x + y, 0) / hid.length;
    const row = { name, saves: on - hidden, hidden };
    this.base = mid(shown);
    return row;
  }

  private report(gap: number, now: number): void {
    // (called as the next frame begins: the slow one is still `cur`)
    const from = this.curStart || now - gap;
    const sections = [...this.cur.entries()].filter(([, ms]) => ms >= 0.5).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, ms]) => [k, Math.round(ms * 10) / 10] as [string, number]);
    const events = this.events.filter((e) => e.t >= from - 50).map((e) => `${((e.t - from) / 1000).toFixed(2)}s ${e.what}`);
    const r: HitchReport = {
      at: Math.round(now / 100) / 10,
      gap: Math.round(gap),
      js: Math.round(this.prevJs),
      outside: Math.max(0, Math.round(gap - this.prevJs)),
      sections,
      events,
      programs: this.counts.programs,
      dPrograms: this.counts.programs - this.prevCounts.programs,
      dGeometries: this.counts.geometries - this.prevCounts.geometries,
      dTextures: this.counts.textures - this.prevCounts.textures,
    };
    this.reports.push(r);
    if (this.reports.length > KEEP) this.reports.shift();
    const secs = sections.map(([k, ms]) => `${k} ${ms}`).join(' · ');
    console.warn(
      `[hitch] ${r.gap} ms at ${r.at}s — our JS ${r.js} (${secs || 'nothing over 0.5'}), outside ${r.outside}` +
        (r.dPrograms || r.dGeometries || r.dTextures ? ` · new: ${r.dPrograms} programs, ${r.dGeometries} geometries, ${r.dTextures} textures` : '') +
        (events.length ? ` · events: ${events.join(' | ')}` : ''),
    );
    this.show();
  }

  private show(): void {
    if (!this.box) {
      const b = document.createElement('div');
      b.className = 'hitch-box';
      b.setAttribute('style', 'position:fixed;left:8px;top:38%;z-index:60;max-width:min(46vw,420px);max-height:56vh;overflow:auto;padding:6px 8px;border-radius:6px;background:rgba(10,12,20,0.82);color:#fff;font:11px/1.35 ui-monospace,Menlo,monospace;white-space:pre-wrap;pointer-events:auto;touch-action:pan-x pan-y;');
      const go = document.createElement('button');
      go.type = 'button';
      go.textContent = '▶ GPU test';
      go.setAttribute('style', 'display:block;margin:0 0 4px;padding:4px 10px;border:1px solid #ffd76a;border-radius:4px;background:#3a2e10;color:#ffd76a;font:600 12px ui-monospace,Menlo,monospace;touch-action:manipulation;');
      go.addEventListener('click', (e) => {
        e.stopPropagation();
        void this.gpuTest();
      });
      const text = document.createElement('div');
      b.append(go, text);
      b.addEventListener('click', () => {
        this.folded = !this.folded;
        this.draw();
      });
      document.body.append(b);
      this.box = b;
      this.text = text;
    }
    this.draw();
  }

  private draw(): void {
    const b = this.text;
    if (!b) return;
    const last = this.reports.slice(-SHOW).reverse();
    if (this.status) {
      b.textContent = this.status;
      return;
    }
    if (this.folded) {
      b.textContent = `⚠ ${this.reports.length} freeze(s) · last ${last[0]?.gap ?? 0} ms (tap)`;
      return;
    }
    const head = this.test.length ? this.test.join('\n') + '\n' : '';
    if (!last.length) {
      b.textContent = head || 'Freeze catcher on: no freeze yet.';
      return;
    }
    b.textContent = head + last
      .map((r) => {
        const lines = [`⚠ ${r.gap} ms at ${r.at}s · JS ${r.js} · outside ${r.outside}`];
        if (r.sections.length) lines.push('  ' + r.sections.slice(0, 5).map(([k, ms]) => `${k} ${ms}`).join(' · '));
        if (r.dPrograms || r.dGeometries || r.dTextures) lines.push(`  new: ${r.dPrograms} prog · ${r.dGeometries} geo · ${r.dTextures} tex`);
        for (const e of r.events.slice(-4)) lines.push('  ' + e);
        return lines.join('\n');
      })
      .join('\n');
  }
}

/** The one freeze catcher (off unless `?hitch=`). */
export const HITCH = new Catcher();
