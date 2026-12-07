import { eventsNow } from '../events';
import type { HeightField } from '../heightfield';
import { DEFAULT_SETTINGS, VOLUME_KEYS, type AnimalCall, type Duck, type MapFrame, type MapSettings, type PlaceId, type RoamSound, type TypeKey, type UISound, type VolumeKey } from '../types';
import { PHONE, frameCap, graphicsNow } from '../graphics';
import { madeBytes, SOURCE_KEYS, setLiveRate, warmUp } from './dsp';
import { makeOffThread, offThreadStats } from './offThread';
import { FestivalSound } from './festival';
import { FireworksSound } from './fireworks';
import { attachSfx, tickSfx } from './addonSfx';
import { BUSES, SoundEngine, type Mix, type Volumes } from './engine';
import { footstepsState, loadFootsteps, prefetchFootsteps, type FootstepsState, type StepSet } from './footsteps';
import { SPEECH_KEYS, warmSpeech } from './speech';
import { loadTypewriter, prefetchTypewriter, typewriterState, type TypewriterState } from './typewriter';
import { loadChants, prefetchChants } from './chants';
import type { Ears } from './water';
import { HITCH } from '../hitch';

/**
 * Sound of the map: ambience (wind, birds by day, insects and frogs by
 * night), the waterfalls and rivers where they are on the map, the animals'
 * calls where the animals are, the people's (their work, their voices, the
 * kites) and the market's and the villages' beds where they are, calm
 * generative music, the interface sounds and the roaming explorer's. All
 * made with the Web Audio API (the voices too: speech.ts), except the
 * explorer's footsteps and the story's typewriter strikes: recordings from
 * `assets/sound/`, cut into single steps / strikes when they load
 * (`footsteps.ts`, `typewriter.ts`; synthesized until then).
 *
 * The graph lives in `engine.ts` (it also runs on an `OfflineAudioContext`,
 * which is how its levels are measured). This file is the live side: the
 * `AudioContext`, the scheduling timer, the ears following the camera or the
 * explorer, and pausing while the tab is hidden.
 *
 * Every slider has its own bus (`engine.ts`): Master, Music, Ambience,
 * Water, Animals, Fireworks (New Year's Eve's: fireworks.ts), Steps, Moves
 * (the explorer's other sounds), Interface.
 * The story's typing is on Interface; while the story is open every other
 * bus ducks (`duck`), so its keys are heard, and comes back when it closes.
 *
 * Checking: `audio.debug()` in the console (main.ts puts `audio` on
 * `window`), or in a headless script, tells whether the sound runs, each
 * bus's gain, and whether the recorded footsteps are loaded and played
 * (see `AudioDebug`).
 */
export interface MapAudio {
  /** Start (call from a user gesture: browsers keep sound off until one). */
  start(): Promise<void>;
  readonly started: boolean;
  /**
   * Back on the page, the browser still holds the sound (a phone most of
   * all): `fn(true)` so a card can ask for the tap it needs, `fn(false)` once
   * it plays again or the page is hidden.
   */
  onHeld(fn: (held: boolean) => void): void;
  /** Try to play again (call from a gesture: the held card's button). */
  wake(): void;
  /** Volumes 0‥1, one per slider (master multiplies the others). */
  setVolumes(v: Pick<MapSettings, VolumeKey>): void;
  play(s: UISound): void;
  /** A key of the story's typing as a word comes in (`delay` s from now), panned −1‥1 by where the word is (`typing.ts`). */
  type(k: TypeKey, pan?: number, delay?: number): void;
  /** Every sound but the interface's steps back for the story and its typing, or comes back (`none`). */
  duck(d: Duck): void;
  /** A sound of the roaming explorer (steps, the parachute, the paddle…), gain 0‥1. */
  roam(s: RoamSound, gain?: number): void;
  /** An animal call where the animal is (quieter and panned by where the ears are). */
  call(c: AnimalCall): void;
  /** The land, once built: where the waterfalls and rivers are (`field.falls`, `field.rivers`). */
  setWorld(field: HeightField): void;
  /** A camera flight of this many seconds begins (a soft whoosh). */
  flight(seconds: number): void;
  /**
   * Every frame: time of day, where the ears are (`f.listener` while
   * roaming, else the camera: the water is placed, so a close-up on a place
   * by the falls is louder by itself; `focus` is not needed for it) and the
   * roaming explorer's lasting sounds (`f.roamLevels`).
   */
  update(f: MapFrame, focus: PlaceId | null): void;
  /** What the sound is doing, for checks (`audio.debug()` in the console). */
  debug?(): AudioDebug;
}

/** `debug()`: the state of the sound. */
export interface AudioDebug {
  /** The context's state (`none`: not started yet, or no Web Audio). */
  state: AudioContextState | 'none';
  /** Each slider's gain now (the slider squared; 0: muted), Master's too. */
  gains: Record<VolumeKey, number>;
  /** The recorded footsteps: `idle` (not asked for yet), `loading`, `ready`, `partial` or `failed` (synthesized steps on the grounds without their recording). */
  footsteps: FootstepsState;
  /** Steps cut from each recording (empty until loaded). */
  recordings: Partial<Record<StepSet, number>>;
  /** Footsteps played so far on each ground: [recorded, synthesized]. */
  played: Record<string, [number, number]>;
  /** How far every other sound steps back now (the story, its typing), and its level (1: not at all). */
  duck: Duck;
  duckLevel: number;
  /** The typewriter recording (`typewriter.ts`), and the strikes cut from it. */
  typewriter: TypewriterState;
  strikes: number;
  /** New Year's Eve's sounds made so far by kind (fireworks.ts: launch, whistle, boom, crackle, sizzle, shout, murmur, roar; dropped). */
  fireworks: Record<string, number>;
  /** The context's sample rate (Hz: `contextRate`), and the buffers the synth worker made (offThread.ts). */
  rate: number;
  offThread: { made: number; ms: number; failed: boolean };
  /** Memory held by the made sound buffers (MB: dsp.ts `madeBytes`; the recordings apart). */
  buffersMB: number;
}

/** How far ahead voices are scheduled (s), and how often the scheduler runs (ms). */
const AHEAD = 1.2;
const EVERY = 250;
/** How far ahead New Year's Eve's fireworks are scheduled (s): their times are known (nye/show.ts). */
const FIREWORKS_AHEAD = 3;
/** Fade-in of music, ambience, water and the animals on start (s). */
const FADE_IN = 3;
/** Recordings that failed to load are tried again after these waits (s): the network may be back. */
const RETRY = [5, 20, 60];
/** Back on the page and still held this long (ms): the card asks for a tap (`onHeld`). */
const HELD_AFTER = 700;

/**
 * The live context's sample rate (Hz). The Web Audio graph already plays on the browser's own audio thread (not the
 * page's: the page only schedules, ≈ 0.1 ms a frame), but that thread's work grows with the rate: every node runs
 * once for each sample. Measured offline over 20 s of New Year's midnight at the square (the whole map's sound and
 * the fireworks): 48 kHz took 11 % of a core, 32 kHz 7 %, 24 kHz 4.8 %. On a phone that work competes with the
 * page and the GPU's driver for the same few fast cores, so: 24 kHz on a phone, on Low graphics or with the Battery
 * saver (the top of the sound, past 12 kHz, is lost: small speakers hardly play it); 32 kHz elsewhere (all sound
 * up to 16 kHz). `soundrate=<Hz>` in the address holds one (checks, comparing).
 */
export function contextRate(): number {
  const asked = Number(new URLSearchParams(location.search).get('soundrate'));
  if (asked >= 8000 && asked <= 96000) return asked;
  return PHONE || graphicsNow.level === 'low' || frameCap.fps <= 30 ? 24000 : 32000;
}

/**
 * Make the noise and insect buffers in idle moments, a millisecond at a
 * time, so starting never stalls a frame; then decode and cut the footstep
 * recordings (their slow part runs off the page's thread, the cutting in
 * slices), so they are ready before the first step; then the people's
 * voices (speech.ts: the greetings, the sellers' calls, the talk).
 */
function warmInIdleTime(rate: number): void {
  // (on the synth worker first, all at once: the idle slices below then only wait for them; with no worker they make them)
  makeOffThread([...SOURCE_KEYS, `impulse-${rate}`, ...SPEECH_KEYS]);
  type Idle = (cb: (d: { timeRemaining(): number }) => void, o?: { timeout: number }) => number;
  const ric = (window as unknown as { requestIdleCallback?: Idle }).requestIdleCallback;
  const later: Idle = ric ? (cb) => ric(cb, { timeout: 3000 }) : (cb) => window.setTimeout(() => cb({ timeRemaining: () => 4 }), 60);
  const voices = (d: { timeRemaining(): number }) => {
    try {
      if (!warmSpeech(() => Math.min(d.timeRemaining(), 6))) later(voices);
    } catch (e) {
      console.warn('[map] audio voices warm-up failed:', e);
    }
  };
  const step = (d: { timeRemaining(): number }) => {
    try {
      if (!warmUp(() => Math.min(d.timeRemaining(), 6))) later(step);
      else {
        void loadFootsteps();
        void loadTypewriter();
        void loadChants();
        later(voices);
      }
    } catch (e) {
      console.warn('[map] audio warm-up failed:', e);
    }
  };
  later(step);
}

export function createMapAudio(): MapAudio {
  // Headless stills never play sound: no need to make buffers (or fetch the footsteps) there.
  const still = new URLSearchParams(location.search).get('shot') === '1';
  // (the reverb's impulse is made ahead at the rate the context will have)
  const rate = contextRate();
  setLiveRate(rate);
  if (!still) {
    // (the recordings download while the buffers are made)
    prefetchFootsteps();
    prefetchTypewriter();
    prefetchChants();
    warmInIdleTime(rate);
  }
  let ctx: AudioContext | null = null;
  let engine: SoundEngine | null = null;
  /** The festivals' drums, crowds and music (festival.ts), on the engine's buses. */
  let fest: FestivalSound | null = null;
  /** New Year's Eve's fireworks and the crowd's countdown (fireworks.ts, its own bus): nothing far from the show. */
  let fireworks: FireworksSound | null = null;
  let starting: Promise<void> | null = null;
  let suspendTimer = 0;
  /** Sound is running (not before start, not while the tab is hidden). */
  const live = (): boolean => !!engine && !!ctx && ctx.state === 'running';
  const volumes = Object.fromEntries(VOLUME_KEYS.map((k) => [k, DEFAULT_SETTINGS[k]])) as Volumes;
  const mix: Mix = { night: 0 };
  let world: HeightField | null = null;
  const ears: Ears & { right: [number, number, number]; forward: [number, number, number] } = { x: 0, y: 0, z: 0, right: [1, 0, 0], forward: [0, 0, -1] };
  /** The ears were placed at least once (the first placing jumps, later ones glide). */
  let heard = false;
  /** The background's duck (kept for when the sound starts). */
  let ducked: Duck = 'none';

  const hidden = () => typeof document !== 'undefined' && document.hidden;

  /** Fill the schedule ahead (skipped while the tab is hidden or the context is not running). */
  function pump(): void {
    if (!engine || !ctx || !live() || hidden()) return;
    try {
      engine.schedule(ctx.currentTime + AHEAD);
      fest?.schedule(ctx.currentTime, ctx.currentTime + AHEAD);
      // (the show is a script: scheduled further ahead, so a long hitch of the page loses none of it)
      fireworks?.schedule(ctx.currentTime, ctx.currentTime + FIREWORKS_AHEAD);
    } catch (e) {
      console.warn('[map] audio schedule failed:', e);
    }
  }

  /**
   * Hidden: hush, then suspend. Shown again: resume, then check the clock
   * moves. A phone (iOS most of all) may refuse the resume outside a
   * gesture, or say "running" with a clock that stands still and no sound
   * out. Either way the sound is `stale`: a card asks for a tap (`onHeld`),
   * and the next gesture drops the old context for a fresh one (`build`),
   * which a gesture always lets play.
   */
  function onVisibility(): void {
    if (!engine || !ctx) return;
    clearTimeout(suspendTimer);
    clearTimeout(heldTimer);
    if (hidden()) {
      setHeld(false);
      engine.hush(true);
      const c = ctx;
      // (a phone may run this late, after the page is back: then it must not)
      suspendTimer = window.setTimeout(() => {
        if (hidden()) void c.suspend().catch(() => {});
      }, 400);
      return;
    }
    if (ctx.state === 'running') onRunning();
    else {
      resumeOnGesture();
      void ctx.resume().catch(() => {});
    }
    const c = ctx;
    const t0 = c.currentTime;
    // (a browser that lets it play again does so at once: no card for it)
    heldTimer = window.setTimeout(() => {
      if (c !== ctx || hidden()) return;
      const moved = c.currentTime - t0;
      if (c.state === 'running' && moved > HELD_AFTER / 4000) return;
      console.info(`[map] sound held after the page came back (${c.state}, clock moved ${moved.toFixed(2)} s): a tap starts it fresh`);
      stale = true;
      resumeOnGesture();
      if (volumes.master > 0) setHeld(true);
    }, HELD_AFTER);
  }

  const heldFns: ((held: boolean) => void)[] = [];
  let held = false;
  let heldTimer = 0;
  /** The context stopped working while the page was away: the next gesture builds a fresh one. */
  let stale = false;
  function setHeld(v: boolean): void {
    if (v === held) return;
    held = v;
    for (const fn of heldFns) fn(v);
  }

  /** The context runs (again) with the page shown: lift the hush and fill the schedule. */
  function onRunning(): void {
    if (!engine || !ctx || ctx.state !== 'running' || hidden()) return;
    // (a stale context may say "running" and still be silent: the card stays)
    if (!stale) setHeld(false);
    engine.hush(false);
    pump();
  }

  /** A gesture (or the held card's button): a fresh context if the old one is stale, then resume. */
  function wake(): void {
    if (!ctx || hidden()) return;
    if (stale) {
      stale = false;
      const old = ctx;
      old.removeEventListener('statechange', onRunning);
      build();
      void old.close().catch(() => {});
    }
    if (ctx.state === 'running') onRunning();
    else void ctx.resume().then(onRunning, () => {});
  }

  /** Gestures that let a browser start sound (iOS: a touch's end, not its start). */
  const GESTURES = ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'] as const;
  let waiting = false;
  /** If the browser still holds the sound back, try again on each gesture until it plays. */
  function resumeOnGesture(): void {
    waiting = true;
  }
  // (listening from the start, before the story's and the interface's own key handlers: the story stops every key it
  // takes from going further, and a key or a click in it must still wake the sound. A game pad's presses come as keys
  // and clicks the page makes (pad/pad.ts): a browser that counts a pad press as a gesture (Chrome) lets them start it)
  const again = () => {
    if (!waiting) return;
    if (ctx && ctx.state === 'running' && !stale) {
      waiting = false;
      return;
    }
    wake();
  };
  if (!still) for (const ev of GESTURES) addEventListener(ev, again, { capture: true });
  /**
   * The sound was started but the browser holds it (no gesture it counts: a game pad's press, in a browser that does
   * not count one): after a moment the held card asks for a key or a click (`onHeld`), as when the page comes back.
   */
  function heldIfSilent(): void {
    clearTimeout(heldTimer);
    const c = ctx;
    heldTimer = window.setTimeout(() => {
      if (!c || c !== ctx || hidden() || c.state === 'running') return;
      console.info(`[map] sound held at the start (${c.state}): the browser waits for a key, a click or a tap`);
      if (volumes.master > 0) setHeld(true);
    }, HELD_AFTER);
  }

  /** A context and everything on it (inside a gesture: browsers start sound only then). */
  function build(): void {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    // (at a rate of its own: `contextRate`; a browser that refuses the rate gets its own)
    const rate = contextRate();
    setLiveRate(rate);
    try {
      ctx = new AC({ latencyHint: 'balanced', sampleRate: rate });
    } catch {
      ctx = new AC({ latencyHint: 'balanced' });
    }
    engine = new SoundEngine(ctx);
    fest = new FestivalSound(engine);
    fireworks = new FireworksSound(engine);
    // (the roaming add-ons' own sounds: addonSfx.ts)
    attachSfx(engine, live);
    engine.setVolumes(volumes, true);
    engine.setMix(mix, true);
    engine.duck(ducked, true);
    if (world) engine.setWorld(world);
    if (heard) engine.listen(ears, true);
    engine.fadeIn(FADE_IN);
    // The recorded footsteps (most often cut already, in idle time; synthesized steps until they are ready).
    if (!still) {
      loadSteps(engine, ctx);
      loadStrikes(engine, ctx);
      loadMonks(ctx);
    }
    ctx.addEventListener('statechange', onRunning);
    ctx.addEventListener('statechange', () => HITCH.event(`sound: ${ctx?.state}`));
  }

  /** The monks' chanting recordings (chants.ts: the chants play them once loaded); tried again a few times if it failed (`RETRY`). */
  function loadMonks(c: AudioContext, tries = 0): void {
    void loadChants(c).then((ok) => {
      if (!ok && tries < RETRY.length) window.setTimeout(() => loadMonks(c, tries + 1), RETRY[tries] * 1000);
    });
  }

  /** Hand the typewriter's strikes to the engine once cut; tried again a few times if it failed (`RETRY`). */
  function loadStrikes(e: SoundEngine, c: AudioContext, tries = 0): void {
    void loadTypewriter(c).then((s) => {
      e.setTypewriter(s);
      if (!s && tries < RETRY.length) window.setTimeout(() => loadStrikes(e, c, tries + 1), RETRY[tries] * 1000);
    });
  }

  /** Hand the recorded footsteps to the engine once cut; a recording that failed is tried again a few times (`RETRY`). */
  function loadSteps(e: SoundEngine, c: AudioContext, tries = 0): void {
    void loadFootsteps(c).then((steps) => {
      e.setFootsteps(steps);
      if (footstepsState().state !== 'ready' && tries < RETRY.length) window.setTimeout(() => loadSteps(e, c, tries + 1), RETRY[tries] * 1000);
    });
  }

  return {
    get started() {
      return live();
    },

    onHeld(fn) {
      heldFns.push(fn);
    },

    wake,

    start() {
      if (starting) {
        // (asked again, from another gesture — the story's Start, a first key — while the browser still holds it: try again inside this one)
        if (ctx && (ctx.state !== 'running' || stale)) wake();
        return starting;
      }
      starting = (async () => {
        try {
          // Made synchronously, inside the user's gesture.
          build();
          if (!ctx) return;
          window.setInterval(pump, EVERY);
          document.addEventListener('visibilitychange', onVisibility);
          // (back from the page cache: the page may come back without a visibility change)
          addEventListener('pageshow', onVisibility);
          if (ctx.state !== 'running') {
            resumeOnGesture();
            heldIfSilent();
            await ctx.resume();
          }
          pump();
        } catch (e) {
          console.warn('[map] audio unavailable:', e);
        }
      })();
      return starting;
    },

    setVolumes(v) {
      for (const k of VOLUME_KEYS) volumes[k] = v[k];
      engine?.setVolumes(volumes);
    },

    roam(s, gain = 1) {
      if (!engine || !live()) return;
      try {
        engine.roam(s, gain);
      } catch (e) {
        console.warn('[map] audio roam failed:', e);
      }
    },

    call(c) {
      // (not before the ears are placed, nor while the tab is hidden)
      if (!engine || !live() || !heard || hidden()) return;
      try {
        engine.call(c);
      } catch (e) {
        console.warn('[map] audio call failed:', e);
      }
    },

    setWorld(field) {
      world = field;
      engine?.setWorld(field);
    },

    play(s) {
      if (!engine || !live()) return;
      try {
        engine.play(s);
      } catch (e) {
        console.warn('[map] audio play failed:', e);
      }
    },

    type(k, pan = 0, delay = 0) {
      // (not while the tab is hidden: the story's clock waits then too)
      if (!engine || !ctx || !live() || hidden()) return;
      try {
        engine.type(k, pan, ctx.currentTime + delay);
      } catch (e) {
        console.warn('[map] audio type failed:', e);
      }
    },

    duck(d) {
      if (d === ducked) return;
      ducked = d;
      if (!engine) return;
      try {
        engine.duck(d);
      } catch (e) {
        console.warn('[map] audio duck failed:', e);
      }
    },

    flight(seconds) {
      if (!engine || !live()) return;
      try {
        engine.flight(seconds);
      } catch (e) {
        console.warn('[map] audio flight failed:', e);
      }
    },

    update(f) {
      // (the add-ons' lasting sounds at their levels: addonSfx.ts)
      tickSfx();
      // (the event clock: the temples' chant, drum and bells; worked out here too, so it runs without the animals)
      const ev = eventsNow(f);
      mix.night = f.night;
      // (the market's and the villages' hours: hamlets.ts)
      mix.clock = f.clock;
      // (the leaves over the roaming explorer, from the jungle animals part: the cicadas)
      mix.canopy = f.canopy ?? 0;
      // The ears: the camera in the overview (also if roaming failed to load), the explorer's head while roaming;
      // left and right are the camera's.
      const at = f.roam === 'overview' ? f.camera.position : f.listener;
      const m = f.camera.matrixWorld.elements;
      ears.x = at.x;
      ears.y = at.y;
      ears.z = at.z;
      ears.right[0] = m[0];
      ears.right[1] = m[1];
      ears.right[2] = m[2];
      ears.forward[0] = -m[8];
      ears.forward[1] = -m[9];
      ears.forward[2] = -m[10];
      heard = true;
      if (!engine || !live()) return;
      try {
        engine.setMix(mix);
        engine.listen(ears);
        // (drops on the leaves only on foot under them: not in the balloon, the boat or on the glider)
        engine.weather(f.weather, ears, f.roam !== 'overview', f.t, f.roam === 'walk' ? (f.canopy ?? 0) : 0);
        engine.roamLevels(f.roamLevels.wind, f.roamLevels.wake, f.roamLevels.sail ?? 0, f.roamLevels.burner ?? 0, f.roamLevels.fan ?? 0);
        fest?.update(ears);
        fireworks?.update(ears);
        engine.events(ev, f.t);
      } catch (e) {
        console.warn('[map] audio update failed:', e);
      }
    },

    debug() {
      const round = (g: number) => Math.round(g * 1000) / 1000;
      const gains = { master: round(engine ? engine.master.gain.value : volumes.master ** 2) } as Record<VolumeKey, number>;
      for (const b of BUSES) gains[b] = round(engine ? engine.bus[b].dry.gain.value : volumes[b] ** 2);
      const steps = footstepsState();
      return { state: ctx?.state ?? 'none', gains, footsteps: steps.state, recordings: steps.counts, played: { ...(engine?.stepsPlayed ?? {}) }, duck: ducked, duckLevel: round(engine?.duckLevel ?? 1), typewriter: typewriterState().state, strikes: typewriterState().strikes, fireworks: { ...(fireworks?.played ?? {}) }, rate: ctx?.sampleRate ?? 0, offThread: { ...offThreadStats }, buffersMB: madeBytes() / 2 ** 20 };
    },
  };
}
