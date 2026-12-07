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
 */

const params = typeof location === 'undefined' ? new URLSearchParams() : new URLSearchParams(location.search);
const raw = params.get('hitch');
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
  private folded = false;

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
      if (gap > LIMIT) this.report(gap, now);
    }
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
      b.setAttribute('style', 'position:fixed;left:8px;top:38%;z-index:60;max-width:min(46vw,420px);max-height:56vh;overflow:hidden;padding:6px 8px;border-radius:6px;background:rgba(10,12,20,0.82);color:#fff;font:11px/1.35 ui-monospace,Menlo,monospace;white-space:pre-wrap;pointer-events:auto;touch-action:pan-x pan-y;');
      b.addEventListener('click', () => {
        this.folded = !this.folded;
        this.draw();
      });
      document.body.append(b);
      this.box = b;
    }
    this.draw();
  }

  private draw(): void {
    const b = this.box;
    if (!b) return;
    const last = this.reports.slice(-SHOW).reverse();
    if (this.folded) {
      b.textContent = `⚠ ${this.reports.length} freeze(s) · last ${last[0]?.gap ?? 0} ms (tap)`;
      return;
    }
    b.textContent = last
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
