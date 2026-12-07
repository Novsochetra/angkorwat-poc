import { Group, PerspectiveCamera, Quaternion, Raycaster, Vector2, Vector3 } from 'three';
import { OUTFITS, type AngkorExplorer, type OutfitName, type SelfieGesture } from '../../character/AngkorExplorer';
import type { HoldKind } from '../../character/Animator';
import { ACTIONS, type ActionName } from '../../character/clips';
import { EXPRESSIONS, type ExpressionName } from '../../character/parts/face';
import { DEFAULT_FOOD, isMeal } from '../../character/meals';
import { isFoodKind, type FoodKind } from '../../character/parts/food';
import { REST_TIME } from '../../character/rest';
import { padGlyph, padName, type PadGlyph } from '../pad/glyphs';
import { pad } from '../pad/pad';
import { addLamp, type Lamp } from '../sky/lampSlots';
import type { MapFrame, MapPart, RoamMode, UISound } from '../types';
import { onLang, t, type WordKey } from '../ui/lang';
import { steppedRing, steppedShape } from '../ui/shape';
import { addonHands, ADDONS, LOOK_HOOKS, LOOK_TOOLS } from './_addons';
import { createExplorerMenu, MENU_TABS, type ExplorerMenu, type MenuTab } from './_explorerMenu';
import { createGreeter, type GreetHow } from './_greet';
import { createPrayer } from './_pray';
import { createRest } from './_rest';
import { createShopping } from './_shop';
import type { Purse } from './_shopPurse';
import { angleDiff } from './followCam';
import { PAD_LIGHT, type RoamControls } from './input';
import { createRoamPhoto, FACE_NAME, PHOTO_MODES, type PhotoKind, type RoamPhoto } from './photo';
import type { FollowCam, RoamBody, RoamCtx, RoamHud, RoamWorld } from './types';

/** What the tool bar holds: three lights for the left hand, the camera and the selfie phone. */
export type ToolName = 'lantern' | 'torch' | 'flashlight' | 'camera' | 'selfie';
const TOOLS: readonly ToolName[] = ['lantern', 'torch', 'flashlight', 'camera', 'selfie'];
/** The lights the game pad's d-pad ↑ steps through, in turn (then put away, then the first again). */
const LIGHTS: readonly ToolName[] = ['lantern', 'torch', 'flashlight'];
/** The tools' names (words: ui/lang.ts). */
const TOOL_NAME: Record<ToolName, WordKey> = { lantern: 'rLantern', torch: 'rTorch', flashlight: 'rFlashlight', camera: 'rCamera', selfie: 'rSelfie' };

/** Looks the outfit key (G) steps through (the hat and what he holds stay as they are). */
const LOOKS: readonly [OutfitName, WordKey][] = [
  ['explorerGear', 'rLookGear'],
  ['default', 'rLookPack'],
  ['withoutScarf', 'rLookNoScarf'],
  ['templeOutfit', 'rLookTemple'],
];

/** Light of the lantern and the torch (candela at true size: a little over the game's, for the open map), and how far it reaches (m). */
const LANTERN_CD = 0.8;
const TORCH_CD = 1.2;
const GLOW_RANGE = 16;
/** Flashlight: the game's beam (candela, reach, cone). */
const FLASH_CD = 18;
const FLASH_RANGE = 45;
const FLASH_ANGLE = 0.36;
/** Longest visible beam (m, true size) and how far the mouse aim looks (m). */
const BEAM_MAX = 9;
const AIM_RANGE = 220;
/**
 * The wardrobe's Look page on foot (the camera at his front): his light in hand at this share (seen from the front, its
 * light a hand's width from his clothes blows them out to a red-orange blob), and after dark a soft fill on him from
 * the camera's side, this far from his chest (m, true size) and this bright there (lux-like, at full night).
 */
const LOOK_LOW = 0.12;
const LOOK_FILL_AT = 2.2;
const LOOK_FILL = 0.8;
/** How far from his head the phone's face light is as bright as it is in his hand (m, true size). */
const PHONE_FILL_AT = 0.55;
/** After dark (night over this) he takes a lantern, until the player picks a tool. */
const DUSK = 0.55;
/** Keys that get him up from a prayer and do nothing else (tools, camera, phone, beam, emotes; the pad's next light). */
const PRAYER_BREAKERS = ['Digit1', 'Numpad1', 'Digit2', 'Numpad2', 'Digit3', 'Numpad3', 'Digit4', 'Numpad4', 'KeyZ', 'Digit5', 'Numpad5', 'KeyY', 'KeyO', 'KeyF', 'KeyC', 'KeyU', 'KeyP', PAD_LIGHT];
/** Keys that get him up from sitting or lying (a light comes out once he stands; the camera and the phone work on the ground). */
const REST_BREAKERS = ['Digit1', 'Numpad1', 'Digit2', 'Numpad2', 'Digit3', 'Numpad3', 'KeyO', 'KeyF', 'KeyC', 'KeyU', 'KeyP', PAD_LIGHT];
/** His camera raised sitting or lying looks up this far (radians): at the sky. */
const SKY_SHOT = 0.55;

const _o = new Vector3();
const _d = new Vector3();
const _q = new Quaternion();
const _ndc = new Vector2();
const _ray = new Raycaster();

export interface RoamTools {
  /** His props' things in the scene (none now: his two lights are lamps of the slots, sky/lampSlots.ts). */
  readonly object: Group;
  /** The camera and the selfie phone. */
  readonly photo: RoamPhoto;
  /** His riel and his bag (the shops', and the add-ons': _addons.ts). */
  readonly purse: Purse;
  /** Something else has him now: praying, resting on the ground, at a stall or eating, a posture, the camera or the phone up, the album (an add-on offers nothing then). */
  busy(): boolean;
  /** Down on the ground (J / L, _rest.ts): sitting, lying, asleep; null up (the live rooms show it: src/net/_me.ts). */
  readonly resting: 'sit' | 'lie' | 'sleep' | null;
  /**
   * Before the mode's step: the tool and emote keys, the album, and photo
   * mode's input (it takes what it uses: no walking with the camera up,
   * Esc puts it away instead of leaving).
   */
  input(ctx: RoamCtx, mode: RoamMode, dt: number): void;
  /** After the mode's step: what he holds (a lantern after dark by default), the flashlight's aim. */
  after(ctx: RoamCtx, mode: RoamMode, dt: number): void;
  /** Every frame in every mode, after the follow camera: the view into the lens, the lights onto the props. */
  frame(f: MapFrame): void;
  /** The roaming mode changed: the lights are for walking; the camera and the phone work on foot, in the boat and on the hang glider (put away at each change). */
  setMode(next: RoamMode, prev: RoamMode): void;
  /** Right after a frame is drawn (the photo). */
  afterRender(): void;
  /**
   * URL (checks): `tool=…` start with a tool out · `act=…` play an action (`act=greet|greetHigh`: the sampeah, and the
   * people near greet him back, _greet.ts; with `sim=f:…` F greets as the player's would; `act=pray`: kneel and pray, on foot;
   * `act=sit|lie|sleep`: down on the ground there, asleep once lying: _rest.ts; `act=eat|bite|drink` his meal of the
   * default food, `food=<kind>` (character/parts/food.ts, `foodcolors=hex,…`) eats or drinks that, with `act=sit` once
   * he is down: the character alone, no shop — shops: _shop.ts `bought=`) ·
   * `kneelat=x,z,fx,fz` (or `x,y,z,fx,fz`) a worship spot of its own there, facing (fx, fz): E by it and he prays (_pray.ts) ·
   * `beam=mouse` + `mouse=x,y` (0‥1 of the view) · `look=<outfit>` · `hat=0|1` ·
   * `face=<expression>` · `pview=yaw,pitch,fov` the camera's shot · `gesture=peace|wave|thumbsUp|none`
   * and `saim=yaw,pitch,reach` the selfie (degrees round his head, 0‥1) · `stick=0|1` the selfie stick ·
   * `sview=0‥1` hold the view there (0: the follow camera, to see him hold the camera or the phone) · `keys=1` the key list ·
   * `menu=1` the explorer menu open (`menutab=moves|look|bag|me` on that page; else Moves).
   */
  fromUrl(params: URLSearchParams, ctx: RoamCtx): void;
  /** URL params that put the tools back as they are (bug reports). */
  report(): Record<string, string>;
}

export interface ToolDeps {
  explorer: AngkorExplorer;
  body: RoamBody;
  cam: FollowCam;
  world: RoamWorld;
  hud: RoamHud;
  controls: RoamControls;
  canvas: HTMLCanvasElement;
  /** The map's parts (photos: what is in them, for the nature book). */
  parts?: readonly MapPart[];
  /** Interface sounds (the buy menu's: _shop.ts). */
  uiSound?(s: UISound): void;
}

/**
 * The explorer's tools while roaming, as in the game and the viewer: a
 * lantern, a torch or a flashlight in his left hand, his camera and his
 * selfie phone (photos into the game's album), his hat, outfits, faces and
 * emotes. A small bar at the bottom shows them while he walks (1–5; click
 * or tap to use, again to put away).
 *
 * Lights: three.js recompiles every material when the number of lights in
 * the scene changes (a freeze on this big map), so the explorer's props
 * have no lights of their own; this module keeps one warm point lamp for
 * the lantern and the torch and one spot lamp for the flashlight (no
 * shadow: that would draw the whole map again), dark while unused, moved
 * onto the prop every frame: the explorer's own lamps, which the map's few
 * lights take first (sky/lampSlots.ts). The ledge explorer's lantern in the
 * overview uses the same point lamp.
 */
export function createRoamTools(d: ToolDeps): RoamTools {
  const { explorer, body, cam, hud } = d;
  const object = new Group();
  object.name = 'roam:tools';
  const glow = addLamp({ kind: 'point', name: 'explorer lantern', color: 0xffb347, distance: GLOW_RANGE, own: true });
  const flash = addLamp({ kind: 'spot', name: 'explorer flashlight', color: 0xfff1dc, distance: FLASH_RANGE, angle: FLASH_ANGLE, penumbra: 0.5, own: true });

  let mode: RoamMode = 'overview';
  /** What the player picked for his left hand (null: not yet — a lantern after dark). */
  let chosen: HoldKind | null = null;
  let beamMouse = false;
  /** A mouse for headless checks (`mouse=x,y`), else the real one. */
  let fakePointer: { x: number; y: number } | null = null;
  let look = LOOKS.findIndex(([n]) => sameLook(explorer, n));
  if (look < 0) look = 0;
  let face = EXPRESSIONS.indexOf(explorer.currentExpression);
  const aim = new Vector3();
  let night = 0;
  /** The last step's context (for the bar's clicks), and the touch shutter shown. */
  let lastCtx: RoamCtx | null = null;
  let shutter: PhotoKind | null = null;

  const photo = createRoamPhoto({
    explorer,
    body,
    world: d.world,
    canvas: d.canvas,
    mode: () => mode,
    toast: (text) => hud.toast(text),
    onFinder: (on) => document.body.classList.toggle('roam-finder', on),
    parts: d.parts,
    shutter: () => d.controls.shutter(),
  });
  // (E at a stall: the buy menu, the purse, eating and drinking, what he keeps in his bag: _shop.ts)
  const shopping = createShopping({
    explorer,
    body,
    cam,
    hud,
    layer: hud.layer ?? document.body,
    press: (code) => d.controls.press(code),
    resting: () => rest.state,
    occupied: () => prayer.handsBusy || !!photo.kind || photo.albumOpen,
    closeMenus: () => menu.toggle(false),
    uiSound: d.uiSound,
  });
  // (his looks for the explorer menu's Look page, the wardrobe's: _addons.ts LOOK_TOOLS; G, H and X do the same)
  Object.assign(LOOK_TOOLS, {
    looks: LOOKS,
    look: () => look,
    setLook,
    // (the hat he has chosen: off for a prayer or lying down, it goes back on after)
    hat: () => explorer.currentOutfit.hat || prayer.hatOff || rest.hatOff,
    setHat,
    face: () => EXPRESSIONS.indexOf(explorer.currentExpression),
    setFace: showFace,
  } satisfies typeof LOOK_TOOLS);
  // (the explorer menu, I: his moves, his look, his bag, his name for a click or a tap, _explorerMenu.ts)
  const menu = createExplorerMenu({
    press: (code, how) => {
      // (the menu's Greet and Wave go in as F, saying which)
      greetHow = how ?? null;
      d.controls.press(code);
    },
    onFoot: () => mode === 'walk',
    onToggle: (on) => {
      if (on) bar.toggleKeys(false);
      bar.update();
    },
    bag: shopping.bag.section,
    sound: d.uiSound,
  });
  const bar = createToolBar(hud.layer ?? document.body, {
    menu,
    onTool: (tool) => useTool(tool, lastCtx),
    onAlbum: () => photo.openAlbum(),
    held: () => explorer.currentOutfit.held,
    up: () => photo.kind,
    camera: () => explorer.currentOutfit.camera,
    extra: shopping.bag.slot,
  });
  // (the wardrobe's Look page changed a part of his look itself — the pack, the krama, the outfit's legs: _wardrobe.ts,
  // _addons.ts LOOK_HOOKS: G goes on from the look he has now when it is one of the four, the bar shows the camera or
  // not; and the page's older URL, `clothes=wardrobe`, opens the menu on it)
  Object.assign(LOOK_HOOKS, {
    changed: () => {
      const i = LOOKS.findIndex(([n]) => sameLook(explorer, n));
      if (i >= 0) look = i;
      bar.update();
    },
    open: () => {
      menu.select('look');
      menu.toggle(true);
    },
  } satisfies Pick<typeof LOOK_HOOKS, 'changed' | 'open'>);
  // (E at a shrine: he kneels to pray, a golden lotus on the floor where: _pray.ts)
  const prayer = createPrayer({ explorer, body, hud, refreshBody: () => photo.refreshBody(), onPrayed: (spot) => photo.journal.prayed(spot, body.pos) });
  object.add(prayer.object);
  // (J sits him down, L lies him down, watching the sky; asleep after a while: _rest.ts)
  const rest = createRest({ explorer, body, cam, hud, canvas: d.canvas, refreshBody: () => photo.refreshBody() });
  // (F greets whoever is near in front of him: a sampeah, or a wave; the people greet him back: _greet.ts)
  const greeter = createGreeter({ explorer, body });
  /** A check's meal (`act=eat|bite|drink`, `food=`): what, and how long it waits (s: sitting down first). */
  let urlMeal: { kind: FoodKind; colors?: number[]; wait: number } | null = null;
  /** The explorer menu's Greet or Wave, for the F it pressed (null: the key itself, `auto`). */
  let greetHow: GreetHow | null = null;

  // ── Actions ──────────────────────────────────────────────────────────────

  /** What his left hand should hold now (nothing while he prays, eats or drinks, or while a posture holds him: the swing's rope grip). */
  function wantHeld(): HoldKind {
    if (mode !== 'walk' || prayer.handsBusy || shopping.handsBusy || explorer.animator.posture || explorer.foodHeld || addonHands()) return 'none';
    return handTool();
  }

  /** What his left hand holds on foot: the player's pick, else a lantern after dark. */
  const handTool = (): HoldKind => chosen ?? (night > DUSK ? 'lantern' : 'none');

  function setHeld(h: HoldKind): void {
    if (explorer.currentOutfit.held === h) return;
    explorer.setOutfit({ held: h });
    photo.refreshBody();
    bar.update();
  }

  /** A tool key or a click on the bar. */
  function useTool(tool: ToolName, ctx: RoamCtx | null): void {
    const device = tool === 'camera' || tool === 'selfie';
    if (mode !== 'walk' && !(device && PHOTO_MODES.includes(mode))) {
      if (mode === 'boat') hud.toast(t(onTouch() ? 'rHandsPaddleTouch' : 'rHandsPaddle'));
      else if (mode === 'hang') hud.toast(t(onTouch() ? 'rHandsBarTouch' : 'rHandsBar'));
      else if (mode === 'balloon') hud.toast(t(onTouch() ? 'rHandsBurnerTouch' : 'rHandsBurner'));
      else if (mode === 'glide') hud.toast(t('binoNoChute'));
      return;
    }
    if (device) {
      if (photo.kind === tool) photo.lower();
      // (on the ground: a photo of the sky)
      else if (ctx && photo.raise(tool, ctx) && tool === 'camera' && rest.active) photo.shot.pitch = SKY_SHOT;
      bar.update();
      return;
    }
    const on = explorer.currentOutfit.held !== tool;
    chosen = on ? tool : 'none';
    setHeld(chosen);
    hud.toast(on ? (tool === 'flashlight' ? t('rBeamOn', { beam: beamLabel() }) : t(TOOL_NAME[tool])) : t('rPutAway', { name: t(TOOL_NAME[tool]) }));
    bar.update();
  }

  /**
   * The game pad's d-pad ↑: the next light from the one he has out (or will have once he stands up):
   * lantern → torch → flashlight → put away → lantern… (the keys 1–3 each take out or put away their own).
   */
  function nextLight(ctx: RoamCtx): void {
    // (in the boat, on the glider, in the balloon: the keys' message, his hands are busy)
    if (mode !== 'walk') return useTool('lantern', ctx);
    const next = LIGHTS[LIGHTS.indexOf(handTool() as ToolName) + 1];
    if (next) return useTool(next, ctx);
    chosen = 'none';
    setHeld(wantHeld());
    hud.toast(t('rPutAway', { name: t(TOOL_NAME.flashlight) }));
    bar.update();
  }

  const beamLabel = () => t(beamMouse ? 'rBeamMouse' : 'rBeamAhead');

  function play(a: ActionName): void {
    // (the looping ones stop on a second press)
    if (ACTIONS[a].loop && explorer.currentAction === a) explorer.stop(a);
    else explorer.play(a);
  }

  function nextLook(): void {
    setLook(look + 1);
  }

  /** Put on one of the looks (G steps through them, the explorer menu picks one). */
  function setLook(i: number): void {
    look = (i + LOOKS.length) % LOOKS.length;
    const [name, label] = LOOKS[look];
    const o = explorer.currentOutfit;
    explorer.setOutfit({ ...OUTFITS[name], hat: o.hat, held: o.held });
    photo.refreshBody();
    hud.toast(t('rOutfitIs', { name: t(label) }));
    // (no camera in temple clothes)
    if (photo.kind === 'camera' && !explorer.currentOutfit.camera) photo.lower();
    bar.update();
  }

  function setFace(i: number): void {
    face = (i + EXPRESSIONS.length) % EXPRESSIONS.length;
    explorer.setExpression(EXPRESSIONS[face]);
  }

  /** Show a face and say which (X steps through them, the explorer menu's Look page picks one). */
  function showFace(i: number): void {
    setFace(i);
    hud.toast(t('rFaceIs', { name: t(FACE_NAME[EXPRESSIONS[face]]) }));
  }

  /**
   * The hat on or off (H turns it the other way, the explorer menu's Look page sets it). Lying down he has it off:
   * off then keeps it off as he gets up. During a prayer, or lying down, it stays as the player left it.
   */
  function setHat(on: boolean): void {
    if (rest.hatOff && !on) {
      rest.hatChosen();
      hud.toast(t('rHatOff'));
      return;
    }
    prayer.hatChosen();
    rest.hatChosen();
    if (explorer.currentOutfit.hat !== on) {
      explorer.setOutfit({ hat: on });
      photo.refreshBody();
    }
    hud.toast(t(on ? 'rHatOn' : 'rHatOff'));
  }

  /** H: the hat the other way (lying down he has it off: H says it stays off as he gets up). */
  const toggleHat = () => setHat(rest.hatOff ? false : !explorer.currentOutfit.hat);

  // ── Flashlight aim ───────────────────────────────────────────────────────

  /** Where the mouse points on the map (ground, walls, water), or null (sky, too far). */
  function mouseHit(camera: PerspectiveCamera, px: number, py: number, out: Vector3): Vector3 | null {
    const r = d.canvas.getBoundingClientRect();
    _ndc.set(((px - r.left) / r.width) * 2 - 1, -((py - r.top) / r.height) * 2 + 1);
    _ray.setFromCamera(_ndc, camera);
    const { origin: o, direction: dir } = _ray.ray;
    const w = d.world;
    const under = (t: number) => {
      const x = o.x + dir.x * t;
      const z = o.z + dir.z * t;
      return o.y + dir.y * t - Math.max(w.groundAt(x, z), w.waterAt(x, z) ?? -Infinity);
    };
    // March out (longer steps further off), then close in on the surface.
    let a = 0.5;
    let t = a;
    while (t < AIM_RANGE) {
      if (under(t) <= 0) {
        let b = t;
        for (let i = 0; i < 6; i++) {
          const m = (a + b) / 2;
          if (under(m) <= 0) b = m;
          else a = m;
        }
        return out.copy(o).addScaledVector(dir, b);
      }
      a = t;
      t += Math.max(0.6, t * 0.03);
    }
    return null;
  }

  /** How far the beam goes from the lens before it hits something (m). */
  function beamReach(): number {
    if (!explorer.flashlightRay(_o, _d)) return BEAM_MAX;
    const far = BEAM_MAX * body.scale;
    const w = d.world;
    const free = w.clearance ? w.clearance(_o.x, _o.y, _o.z, _o.x + _d.x * far, _o.y + _d.y * far, _o.z + _d.z * far) : 1;
    return (free * far) / body.scale;
  }

  // ── Lights on the props ──────────────────────────────────────────────────

  /** Where the prop's light is (lantern glass, torch flame, flashlight lens), world. */
  function lights(t: number): void {
    const held = explorer.currentOutfit.held;
    const s = explorer.object.scale.y;
    const boost = 1 + night * 5;
    // (the wardrobe's Look page on foot, the camera at his front: his light low, a soft fill on him, below: LOOK_HOOKS)
    const look = LOOK_HOOKS.showing && mode === 'walk' && !photo.kind;
    const low = look ? LOOK_LOW : 1;
    if (photo.kind === 'selfie' && explorer.phoneLens(glow.position, _q)) {
      // A soft fill on his face from the phone (the sun is often behind him), warm with a flame in hand;
      // as bright on his face from the end of the selfie stick as from his hand.
      glow.color.setHex(held === 'lantern' || held === 'torch' ? 0xffc78a : 0xffe6cc);
      const far = glow.position.distanceTo(explorer.rig.joints.head.getWorldPosition(_o)) / (PHONE_FILL_AT * s);
      glow.intensity = (0.06 + 0.1 * night) * s * s * photo.view * Math.max(1, far * far);
      glow.distance = 3 * s * Math.max(1, far);
    } else if (held === 'lantern' || held === 'torch') {
      explorer.propGlowPoint(glow.position);
      glow.color.setHex(held === 'torch' ? 0xff9a3c : 0xffb347);
      // A gentle flicker (a flame: livelier in the torch). The light grows with him (it reaches as far on his size).
      const f = held === 'torch' ? 0.84 + Math.sin(t * 17.3) * 0.08 + Math.sin(t * 29.7 + 2) * 0.06 + Math.sin(t * 7.1) * 0.03 : 0.9 + Math.sin(t * 11.3) * 0.04 + Math.sin(t * 23.9 + 1) * 0.03;
      glow.intensity = (held === 'torch' ? TORCH_CD : LANTERN_CD) * s * s * boost * f * low;
      glow.distance = GLOW_RANGE * (held === 'torch' ? 1.2 : 1) * (s / 1.4);
    } else glow.intensity = 0;
    if (held === 'flashlight' && explorer.flashlightRay(_o, _d)) {
      flash.position.copy(_o);
      flash.target.copy(_o).addScaledVector(_d, 10);
      // (as made: the Look page's fill may have had it)
      flash.angle = FLASH_ANGLE;
      flash.penumbra = 0.5;
      flash.distance = FLASH_RANGE;
      flash.color.setHex(0xfff1dc);
      flash.intensity = FLASH_CD * s * s * (1 + (boost - 1) * 0.5) * low;
    } else flash.intensity = 0;
    if (look && night > 0.02) lookFill(held === 'flashlight' ? glow : flash, s);
  }

  /**
   * The Look page after dark: a soft, near-white light on him from the camera's side, a little above, aimed at his
   * chest, reaching little past him — so the clothes he picks read true. It is the lamp his hand does not use now
   * (the spot unless he holds the flashlight, then the point lamp).
   */
  function lookFill(l: Lamp, s: number): void {
    const chest = explorer.rig.joints.chest.getWorldPosition(_fillTo);
    const d = LOOK_FILL_AT * s;
    _fillAt.copy(cam.camera.position).sub(chest).normalize().multiplyScalar(d).add(chest);
    _fillAt.y += 0.5 * s;
    l.position.copy(_fillAt);
    l.color.setHex(0xfff2e2);
    l.distance = d * 3;
    l.intensity = LOOK_FILL * Math.min(1, night * 1.5) * d * d;
    if (l.kind === 'spot') {
      l.target.copy(chest);
      l.angle = 0.6;
      l.penumbra = 1;
    }
  }
  const _fillAt = new Vector3();
  const _fillTo = new Vector3();

  // ── The API ──────────────────────────────────────────────────────────────

  const api: RoamTools = {
    object,
    photo,
    get purse() {
      return shopping.purse;
    },
    get resting() {
      return rest.state;
    },
    busy: () => prayer.handsBusy || rest.active || shopping.handsBusy || shopping.menuOpen || !!explorer.animator.posture || !!photo.kind || photo.albumOpen,
    input(ctx, m, dt) {
      lastCtx = ctx;
      const input = ctx.input;
      const taps = input.taps;
      const tap = (...codes: string[]) => !!taps && codes.some((c) => taps.has(c));
      // (the explorer menu's Greet or Wave rides on this step's F; else F greets as it sees fit)
      const how: GreetHow = greetHow ?? 'auto';
      greetHow = null;

      // The album open: roaming waits; Esc goes back through it, V closes it.
      if (photo.albumOpen) {
        if (input.exit) photo.albumBack();
        else if (tap('KeyV')) photo.closeAlbum();
        stillInput(ctx);
        input.exit = false;
        return;
      }
      // At a stall (its buy menu open, taking what he bought) or eating: he keeps still, the menu has its own keys;
      // eating, the stick or a tool key stops it; 6 eats or drinks what he keeps (_shop.ts).
      if (shopping.input(ctx, m, tap)) {
        stillInput(ctx);
        return;
      }
      // The add-ons' keys (_addons.ts): one that takes the step's input keeps him still.
      for (const a of ADDONS) {
        let took = false;
        try {
          took = !!a.input?.(ctx, m, tap, dt);
        } catch (e) {
          console.error(`[roam] add-on "${a.id}" input failed:`, e);
        }
        if (took) {
          stillInput(ctx);
          return;
        }
      }
      if (tap('Slash')) bar.toggleKeys();
      if (input.exit && bar.keysOpen) {
        bar.toggleKeys(false);
        input.exit = false;
      }
      // The explorer menu (I; not with the camera or the phone up): Esc shuts it first.
      if (tap('KeyI') && !photo.kind) menu.toggle();
      if (input.exit && menu.open) {
        menu.toggle(false);
        input.exit = false;
      }
      if (tap('KeyV')) {
        photo.openAlbum();
        stillInput(ctx);
        return;
      }
      // Kneeling in prayer (or walking up to it, turning to it, or getting up): a tool, camera or emote key gets him
      // up first and does nothing else (press it again once he stands), so no wave or photo starts from the floor.
      // E too: he gets up, and does not enter the temple, board or pick up from his knees (the walker hides its prompt meanwhile).
      if (m === 'walk' && prayer.handsBusy && (input.use || tap(...PRAYER_BREAKERS))) {
        prayer.stop(true);
        stillInput(ctx);
        return;
      }
      // (after E at a shrine he walks onto its lotus: the prayer steers him, before the walker's step)
      if (m === 'walk') prayer.lead(ctx);
      // Sitting or lying on the ground (_rest.ts): J sits, L lies down (the same key again: up, the other: lie back / sit up).
      // Asleep, any key only wakes him; the stick, Space or E gets him up (not with the camera up: Space is its shutter).
      if (m === 'walk' && !photo.kind && rest.input(ctx)) {
        stillInput(ctx);
        return;
      }
      if (m === 'walk' && tap('KeyJ', 'KeyL') && !prayer.handsBusy && (rest.active || !explorer.animator.posture)) {
        if (photo.kind) photo.lower();
        rest.toggle(tap('KeyJ') ? 'sit' : 'lie', ctx);
        bar.update();
      }
      if (m === 'walk' && rest.active && tap(...REST_BREAKERS)) rest.stop(true);

      // Tools (on foot).
      if (tap('Digit1', 'Numpad1')) useTool('lantern', ctx);
      if (tap('Digit2', 'Numpad2')) useTool('torch', ctx);
      if (tap('Digit3', 'Numpad3')) useTool('flashlight', ctx);
      if (tap('Digit4', 'Numpad4', 'KeyZ')) useTool('camera', ctx);
      if (tap('Digit5', 'Numpad5', 'KeyY')) useTool('selfie', ctx);
      if (tap(PAD_LIGHT)) nextLight(ctx);
      if (tap('KeyT')) {
        photo.stick = !photo.stick;
        // (with the game pad, L1 slides it out: the wheel's steps out)
        hud.toast(photo.stick ? (pad.active ? t('rStickOnPad', { keys: padName('l1', pad.kind) }) : t(onTouch() ? 'rStickOnTouch' : 'rStickOn')) : t('rStickOff'));
      }
      if (tap('KeyO') && m === 'walk') {
        if (explorer.currentOutfit.held === 'flashlight') beamMouse = !beamMouse;
        else {
          chosen = 'flashlight';
          setHeld('flashlight');
        }
        hud.toast(t('rBeam', { beam: beamLabel() }));
        bar.update();
      }
      // His look: in any roaming mode (lying down he has the hat off: H says whether it goes back on as he gets up;
      // during a prayer too, the hat stays as the player left it).
      if (tap('KeyH')) toggleHat();
      if (tap('KeyG')) {
        if (photo.kind === 'selfie') hud.toast(t('rGestureIs', { name: photo.nextGesture() }));
        else nextLook();
      }
      // (from the face he shows: the selfie makes him smile)
      if (tap('KeyX')) showFace(EXPRESSIONS.indexOf(explorer.currentExpression) + 1);

      if (photo.kind) {
        // Esc puts the camera away (not back to the map); no walking, jumping or entering
        // (in the boat it drifts, the hang glider flies on straight).
        if (input.exit || !PHOTO_MODES.includes(m)) {
          photo.lower();
          bar.update();
          input.exit = false;
        }
        photo.step(ctx, dt);
        stillInput(ctx);
        return;
      }
      photo.step(ctx, dt);

      // Emotes (on foot, hands free of the camera; not while a posture holds him, e.g. on the
      // rope swing: the emote would not show and would hold his keys, so the swing could not be stopped).
      if (m === 'walk' && !explorer.animator.posture) {
        // (F greets: a sampeah to the people near in front of him, else a wave; they greet him back: _greet.ts)
        if (tap('KeyF')) greeter.greet(ctx, how);
        if (tap('KeyC')) play('cheer');
        if (tap('KeyU')) play('lookUp');
        if (tap('KeyP')) play('peek');
        // A whole-body action holds him still; pushing the stick ends the looping one (peek),
        // and the prayer (the stick or Space: he gets up at once, the hat and the tool come back).
        if (explorer.busy) {
          const a = explorer.currentAction;
          const push = Math.hypot(input.move.x, input.move.y) > 0.3;
          if (a === 'pray' && (push || input.jump)) {
            prayer.stop(true);
            input.jump = false;
          } else if (a && (ACTIONS[a].loop || greeter.over(a)) && push) explorer.stop(a);
          else {
            input.move.x = input.move.y = 0;
            input.jump = false;
          }
        }
      }
    },
    after(ctx, m, dt) {
      night = ctx.night;
      if (m === 'walk') {
        prayer.step(ctx, dt, !photo.kind && !photo.albumOpen);
        rest.step(ctx, dt, !photo.kind && !photo.albumOpen);
        greeter.step(ctx, dt);
        shopping.step(ctx, dt);
        // (a check's meal: `act=eat|bite|drink`, `food=`; sitting, once he is down)
        if (urlMeal && (urlMeal.wait -= dt) <= 0) {
          explorer.consume(urlMeal.kind, urlMeal.colors);
          urlMeal = null;
        }
        setHeld(wantHeld());
      }
      // (the passport: a stamp for a temple or a jungle place he walks up to)
      photo.journal.step(body.pos, m, body.grounded);
      // Flashlight: straight ahead, or at what the mouse points to.
      const held = explorer.currentOutfit.held === 'flashlight';
      if (!photo.kind) {
        const pointer = fakePointer ?? ctx.input.pointer ?? null;
        const hit = held && beamMouse && pointer && m === 'walk' ? mouseHit(cam.camera, pointer.x, pointer.y, aim) : null;
        explorer.aimPoint = hit;
        // Standing still: turn once the aim is past what his arm reaches (not while a posture turns him).
        if (hit && !explorer.animator.posture && Math.hypot(body.vel.x, body.vel.z) < 0.3) {
          const want = Math.atan2(hit.x - body.pos.x, hit.z - body.pos.z);
          const dYaw = angleDiff(want, body.yaw);
          if (Math.abs(dYaw) > 0.9) body.yaw += (dYaw - Math.sign(dYaw) * 0.3) * Math.min(1, 6 * dt);
        }
      }
      if (held) explorer.beamReach = beamReach();
      explorer.propLightBoost = 1 + ctx.night * 5;
    },
    frame(f) {
      night = f.night;
      if (mode !== 'overview' || photo.view > 0) photo.place(cam.camera, cam.focus);
      lights(f.t);
      // (asleep on the ground: the "Z z z" over his head)
      rest.frame(cam.camera, photo.view);
      // (the "Delicious!" over his head, pocket money at dawn, the shops' hours: _shop.ts)
      shopping.frame(f);
      // Photo mode: the touch shutter and put-away instead of the stick, no roaming interface.
      const up = photo.kind;
      // (the explorer menu shuts with the camera or the phone up, the album open, or off the bar — under the parachute it
      // stays, for his looks: on touch the bar shows there; else it shows him as he is now)
      if (menu.open && (up || photo.albumOpen || (!PHOTO_MODES.includes(mode) && mode !== 'glide'))) menu.toggle(false);
      menu.update();
      if (up !== shutter) {
        d.controls.setShutter(up);
        document.body.classList.toggle('roam-photo', !!up);
        bar.update();
      }
      shutter = up;
    },
    setMode(next, prev) {
      mode = next;
      // (a new mode, a new pose: the camera or the phone goes away)
      if (next !== prev) photo.lower();
      // (praying is on foot: he gets up, the hat goes back on)
      if (next !== 'walk') prayer.stop();
      if (next !== 'walk') rest.stop();
      if (next !== 'walk') shopping.stop();
      if (next !== 'walk') bar.toggleKeys(false);
      // (in the overview the ledge drives him: a lantern after dark)
      if (next === 'overview') setHeld('none');
      else setHeld(wantHeld());
      if (prev === 'overview') explorer.aimPoint = null;
      bar.update();
    },
    afterRender() {
      photo.afterRender();
    },
    fromUrl(params, ctx) {
      lastCtx = ctx;
      night = ctx.night;
      beamMouse = params.get('beam') === 'mouse';
      const mouse = params.get('mouse')?.split(',').map(Number);
      if (mouse?.length === 2) fakePointer = { x: mouse[0] * innerWidth, y: mouse[1] * innerHeight };
      if (params.has('stick')) photo.stick = params.get('stick') !== '0';
      if (params.has('sview')) photo.hold = Number(params.get('sview')) || 0;
      const tool = params.get('tool') as ToolName | null;
      if (tool && TOOLS.includes(tool) && (mode === 'walk' || ((tool === 'camera' || tool === 'selfie') && PHOTO_MODES.includes(mode)))) {
        if (tool === 'camera' || tool === 'selfie') photo.raise(tool, ctx);
        else setHeld((chosen = tool));
      }
      const a = params.get('act') as ActionName | null;
      // (act=greet|greetHigh: the sampeah on foot, out on the greeting bus too, so the people near greet him back: _greet.ts)
      if ((a === 'greet' || a === 'greetHigh') && mode === 'walk') greeter.greet(ctx, 'sampeah', a === 'greetHigh');
      else if (a && a in ACTIONS && a !== 'photo' && a !== 'selfie' && !isMeal(a) && (a !== 'pray' || mode === 'walk')) explorer.play(a);
      // (sit, lie or sleep on the ground where he stands: _rest.ts)
      const ra = params.get('act');
      if ((ra === 'sit' || ra === 'lie' || ra === 'sleep') && mode === 'walk') rest.start(ra, params.has('rcam'));
      // (eating or drinking, the character alone: act=eat|bite|drink, food=<kind>; sitting, once he is down)
      const fk = params.get('food');
      if (mode === 'walk' && (isFoodKind(fk) || isMeal(a)))
        urlMeal = {
          kind: isFoodKind(fk) ? fk : DEFAULT_FOOD[a as 'eat' | 'bite' | 'drink'],
          colors: params.get('foodcolors')?.split(',').map((c) => parseInt(c, 16)),
          wait: ra === 'sit' ? REST_TIME.sit.down + 0.05 : 0,
        };
      // A worship spot of its own (checks, new shrines): kneelat=x,z,fx,fz (y: the ground there) or x,y,z,fx,fz.
      const kn = params.get('kneelat')?.split(',').map(Number);
      if (kn && (kn.length === 4 || kn.length === 5) && kn.every(Number.isFinite)) {
        const [x, y, z, fx, fz] = kn.length === 5 ? kn : [kn[0], d.world.groundAt(kn[0], kn[1]), kn[1], kn[2], kn[3]];
        prayer.addSpot({ id: 'url', place: null, x, y, z, fx, fz });
      }
      const lk = LOOKS.findIndex(([n]) => n === params.get('look'));
      if (lk >= 0) {
        look = lk;
        explorer.setOutfit({ ...OUTFITS[LOOKS[lk][0]], hat: explorer.currentOutfit.hat, held: explorer.currentOutfit.held });
      }
      if (params.has('hat')) explorer.setOutfit({ hat: params.get('hat') === '1' });
      const fc = EXPRESSIONS.indexOf(params.get('face') as ExpressionName);
      if (fc >= 0) setFace(fc);
      if (params.get('keys') === '1') bar.toggleKeys(true);
      // (the explorer menu on a page: menutab=moves|look|bag|me)
      const mt = params.get('menutab') as MenuTab | null;
      if (mt && MENU_TABS.includes(mt)) menu.select(mt);
      if (params.get('menu') === '1') menu.toggle(true);
      // The selfie: the hand's gesture, where the phone is (degrees round his head, reach 0‥1).
      const g = params.get('gesture') as SelfieGesture | null;
      if (g && ['peace', 'wave', 'thumbsUp', 'none'].includes(g)) photo.setGesture(g);
      const sa = params.get('saim')?.split(',').map(Number);
      if (sa) Object.assign(explorer.selfieAim, { yaw: ((sa[0] ?? 0) * Math.PI) / 180, pitch: ((sa[1] ?? 0) * Math.PI) / 180, reach: sa[2] ?? 1 });
      const pv = params.get('pview')?.split(',').map(Number);
      if (pv && photo.kind === 'camera') {
        photo.shot.yaw = ((pv[0] ?? 0) * Math.PI) / 180;
        photo.shot.pitch = ((pv[1] ?? 0) * Math.PI) / 180;
        if (pv[2]) photo.shot.fov = pv[2];
        // (on foot he turns to it; the boat and the glider keep their heading)
        if (mode === 'walk') body.yaw = photo.shot.yaw;
      }
      // (at a stall with its menu open, just bought, eating or drinking; the purse and the bag: _shop.ts)
      shopping.fromUrl(params, ctx);
      bar.update();
    },
    report() {
      const out: Record<string, string> = {};
      const o = explorer.currentOutfit;
      // (while he prays: what he put away, and the hat he took off, so act=pray plays it again as it was)
      const hand = (prayer.handsBusy || rest.active) && mode === 'walk' ? handTool() : o.held;
      const tool = photo.kind ?? (hand !== 'none' ? hand : null);
      if (tool) out.tool = tool;
      if (hand === 'flashlight' && beamMouse) out.beam = 'mouse';
      const a = explorer.currentAction;
      // (eating or drinking: the shop's own params play it again, `bought=`)
      if (a && a !== 'photo' && a !== 'selfie' && !shopping.eating) out.act = a;
      if (a && isMeal(a) && !shopping.eating) out.food = explorer.animator.meal.kind;
      // (a shot of the prayer as far along as it is now: roam.ts takes this `sim`)
      if (a === 'pray') out.sim = `_:${Math.max(0.5, explorer.animator.actionTime).toFixed(1)}`;
      if (look !== 0) out.look = LOOKS[look][0];
      out.hat = o.hat || prayer.hatOff || rest.hatOff ? '1' : '0';
      // (sitting, lying or asleep on the ground: a shot that lies him down again, as long as that takes)
      const r = mode === 'walk' ? rest.state : null;
      if (r) {
        out.act = r;
        out.sim = r === 'sleep' ? '_:5.5' : r === 'lie' ? '_:3' : '_:2';
      }
      if (explorer.currentExpression !== 'neutral') out.face = explorer.currentExpression;
      const deg = (r: number) => ((r * 180) / Math.PI).toFixed(0);
      // (seen from outside, the free camera's picture: its draw shows him holding it, not the view through it)
      if (photo.kind && photo.hold === 0) out.sview = '0';
      if (photo.kind === 'camera') out.pview = `${deg(photo.shot.yaw)},${deg(photo.shot.pitch)},${photo.shot.fov.toFixed(0)}`;
      if (photo.kind === 'selfie') {
        const a = explorer.selfieAim;
        out.gesture = explorer.selfieGesture;
        out.saim = `${deg(a.yaw)},${deg(a.pitch)},${a.reach.toFixed(2)}`;
        out.stick = photo.stick ? '1' : '0';
      }
      // (the purse, the bag, a stall's menu, eating: _shop.ts)
      Object.assign(out, shopping.report());
      return out;
    },
  };

  /** No walking, jumping, entering or turning the follow camera (photo mode, the album). */
  function stillInput(ctx: RoamCtx): void {
    const i = ctx.input;
    i.move.x = i.move.y = 0;
    i.run = i.jump = i.jumpHeld = i.use = false;
    i.lookYaw = i.lookPitch = i.zoom = 0;
    i.click = false;
  }
  return api;
}

/** The explorer wears this look now (the hat and what he holds aside). */
function sameLook(ex: AngkorExplorer, name: OutfitName): boolean {
  const o = ex.currentOutfit;
  const l = OUTFITS[name];
  return o.scarf === l.scarf && o.camera === l.camera && o.pack === l.pack && o.legs === l.legs;
}

// ── The tool bar ───────────────────────────────────────────────────────────

interface ToolBar {
  /** Light the slots of what is out now. */
  update(): void;
  toggleKeys(on?: boolean): void;
  readonly keysOpen: boolean;
}

/**
 * A small bar at the bottom centre while he walks: 1 lantern, 2 torch,
 * 3 flashlight, 4 camera, 5 selfie phone, then the album (V), the explorer
 * menu (I: moves, look, bag, me; _explorerMenu.ts) and the key list (?).
 * Pixel-art icons with their key; the one in use is lit gold.
 * On touch it stands at the right edge, above the Jump button.
 * With the game pad in use the keys show its buttons (the d-pad: ↑ the
 * lights, ← the camera, → the phone; △ the menu, where the album is too),
 * and the key list lists the pad's buttons.
 */
function createToolBar(
  layer: HTMLElement,
  h: { menu: ExplorerMenu; onTool(t: ToolName): void; onAlbum(): void; held(): HoldKind; up(): ToolName | null; camera(): boolean; extra?: HTMLElement },
): ToolBar {
  injectStyle();
  const wrap = document.createElement('div');
  wrap.className = 'rtb-wrap';
  const slot = (tool: ToolName, key: string, g: PadGlyph) =>
    `<button type="button" class="rtb-slot" data-tool="${tool}" data-key="${key}" aria-pressed="false"><span class="rtb-bg"></span>${ICONS[tool]}<kbd data-pad="${g}">${key}</kbd></button>`;
  wrap.innerHTML = `
    <div class="rtb mu-frame mu-sm" role="toolbar">
      <span class="mu-bg"></span>
      ${slot('lantern', '1', 'up')}${slot('torch', '2', 'up')}${slot('flashlight', '3', 'up')}${slot('camera', '4', 'left')}${slot('selfie', '5', 'right')}
      <span class="rtb-sep" aria-hidden="true"></span>
      <button type="button" class="rtb-slot rtb-album"><span class="rtb-bg"></span>${ICONS.album}<kbd>V</kbd></button>
      <button type="button" class="rtb-slot rtb-me" aria-expanded="false"><span class="rtb-bg"></span>${ICONS.explorer}<kbd data-pad="north">I</kbd></button>
      <button type="button" class="rtb-slot rtb-more" aria-expanded="false"><span class="rtb-bg"></span><span class="rtb-q">?</span></button>
    </div>
    <div class="rtb-keys mu-frame mu-sm" role="dialog"></div>`;
  layer.append(wrap);
  // (the explorer menu: in the layer, placed from the bar's box: over it, beside it or under it, _explorerMenu.ts)
  h.menu.mount(layer, wrap.querySelector<HTMLElement>('.rtb')!);
  // (after the selfie phone: the bag's slot, 6, while he carries something to eat or drink: roam/_shopBag.ts)
  if (h.extra) wrap.querySelector('.rtb-slot[data-tool="selfie"]')!.after(h.extra);
  const me = wrap.querySelector<HTMLButtonElement>('.rtb-me')!;
  const keysEl = wrap.querySelector<HTMLElement>('.rtb-keys')!;
  const more = wrap.querySelector<HTMLButtonElement>('.rtb-more')!;
  const slots = [...wrap.querySelectorAll<HTMLButtonElement>('.rtb-slot[data-tool]')];
  const albumBtn = wrap.querySelector<HTMLButtonElement>('.rtb-album')!;
  /** The names on the buttons (shown on hover) and the key list, in the language in use (ui/lang.ts). */
  const fillWords = () => {
    wrap.querySelector('.rtb')!.setAttribute('aria-label', t('rToolsAria'));
    for (const b of slots) b.title = `${t(TOOL_NAME[b.dataset.tool as ToolName])} (${b.dataset.key})`;
    albumBtn.title = `${t('rAlbum')} (V)`;
    me.title = `${t('rExplorer')}: ${t('rMenuKey')} (I)`;
    more.title = `${t('rAllKeys')} (?)`;
    keysEl.setAttribute('aria-label', t('rKeys'));
    keysEl.innerHTML = `<span class="mu-bg"></span>${keyList()}`;
  };
  fillWords();
  onLang(fillWords);
  // (the key list: the pad's buttons while it is in use, the keys again after)
  pad.onChange(fillWords);
  // (let go of the focus: Space is the jump and the shutter)
  for (const b of slots)
    b.addEventListener('click', () => {
      b.blur();
      h.onTool(b.dataset.tool as ToolName);
    });
  albumBtn.addEventListener('click', () => {
    albumBtn.blur();
    h.onAlbum();
  });
  me.addEventListener('click', () => {
    me.blur();
    h.menu.toggle();
  });
  let open = false;
  const bar: ToolBar = {
    get keysOpen() {
      return open;
    },
    update() {
      const held = h.held();
      const up = h.up();
      for (const b of slots) {
        const tool = b.dataset.tool as ToolName;
        const on = tool === held || tool === up;
        b.classList.toggle('is-on', on);
        b.setAttribute('aria-pressed', String(on));
      }
      const cam = slots.find((b) => b.dataset.tool === 'camera');
      cam?.classList.toggle('is-off', !h.camera());
      me.classList.toggle('is-on', h.menu.open);
      me.setAttribute('aria-expanded', String(h.menu.open));
    },
    toggleKeys(on = !open) {
      // (one panel at a time: the key list or the explorer menu)
      if (on) h.menu.toggle(false);
      open = on;
      keysEl.classList.toggle('is-on', on);
      // (the layer says so: the mode's key help steps aside; a class, not :has(), which some phones lack)
      layer.classList.toggle('keys-on', on);
      more.classList.toggle('is-on', on);
      more.setAttribute('aria-expanded', String(on));
    },
  };
  more.addEventListener('click', () => {
    more.blur();
    bar.toggleKeys();
  });
  return bar;
}

/** The touch controls show (no keys to name: roam/touch.ts). */
const onTouch = () => document.body.classList.contains('roam-touch');

const k = (s: string) => `<kbd>${s}</kbd>`;
/** A mouse action, as a key: drag, wheel, click. */
const mouse = (w: WordKey) => `<i>${t(w)}</i>`;
/** Keys and what they do (in English in lower case, as a list). */
const row = (keys: string, what: WordKey | { text: string }, keepCase = false) => {
  const s = typeof what === 'string' ? t(what) : what.text;
  return `<span class="rtb-k">${keys}</span><span>${keepCase ? s : s.toLowerCase()}</span>`;
};
/** All the keys (?), in the language in use; the game pad's buttons while it is in use. */
const keyList = () => (pad.active ? padList() : keysList());
const keysList = () => `
  <div class="rtb-col"><b>${t('rTools')}</b>
    ${row(k('1'), 'rLantern')}${row(k('2'), 'rTorch')}${row(k('3'), 'rFlashlight')}${row(k('O'), 'rBeamKeys')}
    ${row(k('4') + k('Z'), 'rCamera')}${row(k('5') + k('Y'), 'rSelfie')}${row(k('6'), 'byEatKept')}${row(k('7'), 'binoName')}${row(k('8'), 'umbName')}${row(k('0'), 'dogCallTell')}${row(k('-'), 'kiteFly')}${row(k('V'), 'rAlbum')}
    <b class="rtb-sub">${t('rCloseBy')}</b>${row(k('E'), 'tgPickAny')}${row(k('E'), 'rPrayAt')}${row(k('E'), 'byBuy')}${row(k('E'), 'rSwing')}${row(k('E'), 'rBalloon')}${row(k('Tab'), 'eChooseKeys', true)}</div>
  <div class="rtb-col"><b>${t('rExplorer')}</b>
    ${row(k('I'), 'rMenuKey')}
    ${row(k('F'), 'grGreet')}${row(k('C'), 'rCheer')}${row(k('U'), 'rLookUp')}${row(k('P'), 'rPeek')}${row(k('J'), 'rSit')}${row(k('L'), 'rLieDown')}
    ${row(k('H'), 'rHat')}${row(k('G'), 'rOutfit')}${row(k('X'), 'rFace')}
    <b class="rtb-sub">${t('rView')}</b>${row(mouse('rDrag') + k('Q') + k('R') + k('[') + k(']'), 'rLookRound')}${row(mouse('rWheel'), 'rZoom')}
    <b class="rtb-sub">${t('map')}</b>${row(k('M'), 'rBigMap')}${row(k('N'), 'mmNearest')}${row(k('9'), 'whenTitle')}</div>
  <div class="rtb-col"><b>${t('rCamera')}</b>
    ${row(mouse('rClick') + k('Space'), 'rTakePhoto')}${row(mouse('rDrag') + k('Q') + k('R') + k('[') + k(']'), 'rLook')}${row(mouse('rWheel'), 'rZoom')}${row(k('Esc'), 'rStow')}
    <b class="rtb-sub">${t('rSelfieHead')}</b>${row(mouse('rDrag'), 'rMovePhone')}${row(mouse('rWheel'), 'rReach')}${row(k('T'), 'rStick')}${row(k('G'), 'rGesture')}</div>`;

/**
 * The game pad's buttons for all of it (pad.ts has the map): what has no button of its own (the
 * emotes, sitting, the hat, the looks, the album, what he keeps) is in the explorer menu (△).
 * R1 before L1: in before out, closer before further (the Khmer words go in that order).
 */
const padList = () => {
  const g = (...gs: PadGlyph[]) => gs.map((x) => padGlyph(x)).join('');
  const lights = { text: [t('rLantern'), t('rTorch'), t('rFlashlight')].join(' → ') };
  // (the big map: Create or the touchpad on a PlayStation pad, View on the others)
  const bigMap = pad.kind === 'ps' ? g('select', 'touchpad') : g('select');
  return `
  <div class="rtb-col"><b>${t('rTools')}</b>
    ${row(g('up'), lights)}${row(g('left'), 'rCamera')}${row(g('right'), 'rSelfie')}${row(g('l2'), 'binoName')}
    <b class="rtb-sub">${t('rCloseBy')}</b>${row(g('west'), 'tgPickAny')}${row(g('west'), 'rPrayAt')}${row(g('west'), 'byBuy')}${row(g('west'), 'rSwing')}${row(g('west'), 'rBalloon')}${row(g('r3'), 'eChooseKeys', true)}</div>
  <div class="rtb-col"><b>${t('rExplorer')}</b>
    ${row(g('lstick'), 'rMove')}${row(g('r2', 'l3'), 'rRun')}${row(g('south'), 'rJump')}${row(g('down'), 'grGreet')}${row(g('north'), 'rMenuKey')}
    <b class="rtb-sub">${t('rView')}</b>${row(g('rstick'), 'rLookRound')}${row(g('r1', 'l1'), 'rZoom')}
    <b class="rtb-sub">${t('map')}</b>${row(bigMap, 'rBigMap')}${row(g('r3'), 'mmNearest')}${row(g('east'), 'backToMap')}</div>
  <div class="rtb-col"><b>${t('rCamera')}</b>
    ${row(g('south', 'r2'), 'rTakePhoto')}${row(g('rstick'), 'rLook')}${row(g('r1', 'l1'), 'rZoom')}${row(g('north'), 'rAlbum')}${row(g('east'), 'rStow')}
    <b class="rtb-sub">${t('rSelfieHead')}</b>${row(g('rstick'), 'rMovePhone')}${row(g('r1', 'l1'), 'rReach')}${row(g('l3'), 'rStick')}${row(g('west'), 'rGesture')}${row(g('down'), 'rFace')}</div>`;
};

/** 16 × 16 pixel-art icons (currentColor, with their own glow colours). */
const px = (body: string) => `<svg class="rtb-icon" viewBox="0 0 16 16" aria-hidden="true" shape-rendering="crispEdges">${body}</svg>`;
const ICONS: Record<ToolName | 'album' | 'explorer', string> = {
  lantern: px(`<path fill="currentColor" d="M6 0h4v1h1v2h-1V1H6v2H5V1h1zM4 3h8v2H4zM4 5h1v7H4zM11 5h1v7h-1zM3 12h10v2H3zM5 14h6v1H5z"/>
    <path class="rtb-lit" fill="#ffc45a" d="M5 5h6v7H5z"/><path class="rtb-lit" fill="#fff0b8" d="M7 7h2v3H7z"/>`),
  torch: px(`<path class="rtb-lit" fill="#ff9a3c" d="M8 0h1v2h1v1h1v4h-1v1H6V7H5V4h1V3h1V1h1z"/><path class="rtb-lit" fill="#ffe07c" d="M7 4h2v3H7zM8 3h1v1H8z"/>
    <path fill="currentColor" d="M5 8h6v2H5zM7 10h2v6H7z"/>`),
  flashlight: px(`<path fill="currentColor" d="M1 6h8v4H1zM9 5h3v6H9zM4 5h2v1H4z"/><path class="rtb-lit" fill="#fff1c8" d="M12 5h1v6h-1z"/>
    <path class="rtb-lit" fill="#ffe07c" opacity="0.8" d="M14 7h2v2h-2zM14 4h1v1h-1zM15 3h1v1h-1zM14 11h1v1h-1zM15 12h1v1h-1z"/>`),
  camera: px(`<path fill="currentColor" d="M3 2h4v2H3zM1 4h14v10H1z"/><path class="rtb-lit" fill="#ffe07c" d="M11 2h3v2h-3z"/>
    <path fill="#0d1927" d="M6 6h4v1h1v1h1v4h-1v1h-1v1H6v-1H5v-1H4V8h1V7h1z"/><path fill="#9fc3e6" d="M7 8h2v1h1v2H9v1H7v-1H6V9h1z"/>`),
  selfie: px(`<path fill="currentColor" d="M4 0h8v16H4z"/><path fill="#0d1927" d="M5 2h6v12H5z"/><path fill="#0d1927" d="M7 1h2v1H7z"/>
    <path class="rtb-lit" fill="#dcae8f" d="M6 5h4v4H6zM6 11h4v3H6z"/><path fill="#3a2a26" d="M7 6h1v1H7zM9 6h1v1H9zM7 8h2v1H7z"/><path class="rtb-lit" fill="#f7b733" d="M6 10h4v1H6z"/>`),
  album: px(`<path fill="currentColor" opacity="0.55" d="M4 1h11v10H4z"/><path fill="currentColor" d="M1 4h11v11H1z"/><path fill="#0d1927" d="M2 5h9v7H2z"/>
    <path class="rtb-lit" fill="#ffe07c" d="M8 6h2v2H8z"/><path fill="#7fa36a" d="M2 11h2V9h1V8h1v1h1v1h1v1h1v-1h1v1h1v1H2z"/>`),
  // (his face under the straw hat, smiling: the explorer menu)
  explorer: px(`<path class="rtb-lit" fill="#e2b35c" d="M5 1h6v1h1v3H4V2h1z"/><path class="rtb-lit" fill="#c8453a" d="M4 4h8v1H4z"/>
    <path class="rtb-lit" fill="#f0c874" d="M1 5h14v1h-1v1H2V6H1z"/><path class="rtb-lit" fill="#dcae8f" d="M4 7h8v5h-1v1h-1v1H6v-1H5v-1H4z"/>
    <path fill="#3a2a26" d="M6 8h1v2H6zM9 8h1v2H9zM5 10h1v1H5zM10 10h1v1h-1zM6 11h4v1H6z"/><path fill="currentColor" d="M3 14h3v1h4v-1h3v2H3z"/>`),
};

let styled = false;
function injectStyle(): void {
  if (styled) return;
  styled = true;
  const style = document.createElement('style');
  style.textContent = `
    .rtb-wrap { position: absolute; left: 50%; bottom: calc(18 * var(--px)); transform: translateX(-50%); display: grid; justify-items: center;
      gap: calc(8 * var(--px)); opacity: 0; visibility: hidden; transition: opacity 0.5s, visibility 0s 0.5s; --rtb-shape: ${steppedShape(6, 3)}; --rtb-ring: ${steppedRing(6, 3, 1.5)}; }
    .rh[data-mode='walk'] .rtb-wrap, .rh[data-mode='boat'] .rtb-wrap, .rh[data-mode='hang'] .rtb-wrap, .rh[data-mode='balloon'] .rtb-wrap { opacity: 1; visibility: visible; transition: opacity 0.6s 0.3s, visibility 0s; }
    /* (in the boat and on the glider the hands are busy: only the camera and the phone) */
    .rh:not([data-mode='walk']) .rtb-slot:is([data-tool='lantern'], [data-tool='torch'], [data-tool='flashlight']) { opacity: 0.32; }
    /* (under the parachute, on touch only (the keys have H, G, X and V): the bar for the album and the explorer menu's
       looks; no tool, the hands on the lines) */
    body.roam-touch .rh[data-mode='glide'] .rtb-wrap { opacity: 1; visibility: visible; transition: opacity 0.6s 0.3s, visibility 0s; }
    .rh[data-mode='glide'] .rtb > .rtb-slot:not(.rtb-album, .rtb-me, .rtb-more) { opacity: 0.32; }
    .rtb { display: flex; align-items: center; gap: calc(4 * var(--px)); padding: calc(5 * var(--px)); pointer-events: auto; grid-row: 2;
      --mu-edge: rgba(255, 229, 188, 0.16); }
    .rtb > .mu-bg { background: color-mix(in srgb, rgba(13, 25, 39, 0.62), rgba(4, 15, 32, 0.62) var(--mu-night)); }
    .rtb-slot { position: relative; display: grid; place-items: center; width: calc(42 * var(--px)); height: calc(42 * var(--px)); padding: 0; border: 0;
      background: none; cursor: pointer; outline: none; color: var(--mu-ink2); isolation: isolate; transition: color 0.2s, transform 0.2s var(--mu-ease); }
    .rtb-bg { position: absolute; inset: 0; z-index: -1; clip-path: var(--rtb-shape); background: rgba(255, 244, 222, 0.04); transition: background 0.2s; }
    .rtb-bg::after { content: ''; position: absolute; inset: 0; clip-path: var(--rtb-ring); background: rgba(255, 229, 188, 0.1); transition: background 0.2s; }
    .rtb-icon { width: calc(24 * var(--px)); height: calc(24 * var(--px)); filter: drop-shadow(0 calc(1.5 * var(--px)) 0 rgba(0, 0, 0, 0.35)); }
    .rtb-slot:not(.is-on) .rtb-lit { filter: saturate(0.35) brightness(0.8); }
    .rtb-slot kbd { position: absolute; left: calc(3 * var(--px)); top: calc(2 * var(--px)); min-width: 0; height: auto; padding: 0; border: 0; background: none;
      font: 600 calc(11 * var(--px)) / 1 var(--mu-display); color: var(--mu-dim); }
    .rtb-slot:hover, .rtb-slot:focus-visible { color: var(--mu-ink); transform: translateY(var(--mu-lift)); }
    .rtb-slot:hover .rtb-bg { background: rgba(255, 244, 222, 0.1); }
    .rtb-slot:hover .rtb-bg::after { background: var(--mu-line-hi); }
    .rtb-slot:focus-visible .rtb-bg::after { background: rgba(255, 244, 214, 0.95); }
    .rtb-slot:active { transform: scale(0.94); }
    .rtb-slot.is-on { color: var(--mu-gold-hi); }
    .rtb-slot.is-on .rtb-bg { background: rgba(58, 44, 20, 0.75); box-shadow: 0 0 calc(10 * var(--px)) rgba(255, 176, 40, 0.5); }
    .rtb-slot.is-on .rtb-bg::after { background: var(--mu-gold-hi); }
    .rtb-slot.is-on kbd { color: var(--mu-gold-hi); }
    .rtb-slot.is-off { opacity: 0.4; }
    /* (the pad's buttons in the corner, a little smaller than in the text; the album is in the explorer menu with the pad: △) */
    .rtb-slot kbd.is-pad { left: calc(1 * var(--px)); top: calc(1 * var(--px)); font-size: calc(10 * var(--px)); }
    body.pad-on .rtb-album kbd { display: none; }
    .rtb-sep { width: 1px; height: calc(24 * var(--px)); margin: 0 calc(3 * var(--px)); background: var(--mu-line); }
    .rtb-more { width: calc(28 * var(--px)); }
    /* (the key help at the bottom left stops short of the bar) */
    .rh:is([data-mode='walk'], [data-mode='boat'], [data-mode='hang'], [data-mode='balloon']) .rh-help { max-width: calc(50% - 233 * var(--px) - 24px); }
    .rtb-q { font: 700 calc(15 * var(--px)) / 1 var(--mu-display); }

    /* All the keys (?): a small panel over the bar. */
    .rtb-keys { grid-row: 1; display: none; gap: calc(22 * var(--px)); padding: calc(12 * var(--px)) calc(16 * var(--px)); pointer-events: auto;
      font-size: calc(13 * var(--px)); color: var(--mu-ink2); }
    .rtb-keys.is-on { display: flex; }
    /* (it has every key: the mode's key help at the bottom left steps aside for it) */
    .rh.keys-on .rh-help { opacity: 0; visibility: hidden; transition: opacity 0.2s, visibility 0s 0.2s; }
    .rtb-col { display: grid; grid-template-columns: auto auto; gap: calc(5 * var(--px)) calc(8 * var(--px)); align-content: start; align-items: center; }
    .rtb-col b { grid-column: 1 / -1; font: 700 calc(14 * var(--px)) / 1.2 var(--mu-display); color: var(--mu-gold-hi); letter-spacing: 0.02em; }
    .rtb-col b.rtb-sub { margin-top: calc(6 * var(--px)); }
    .rtb-k { display: flex; gap: calc(3 * var(--px)); justify-content: flex-end; align-items: center; }
    .rtb-k i { font-style: normal; font-weight: 700; color: var(--mu-ink); margin-right: calc(3 * var(--px)); }
    /* (Khmer letters look smaller at the same size, and take no letter spacing: map.css) */
    :lang(km) .rtb-keys { font-size: calc(14 * var(--px)); }
    :lang(km) .rtb-col b { letter-spacing: 0; }

    /* The camera or the phone up: only the viewfinder. */
    body.roam-photo .rtb-wrap, body.roam-photo .rh-help, body.roam-photo .rh-back, body.roam-photo .rh-prompt,
    body.roam-touch.roam-photo .rh > .tg-count, body.roam-touch.roam-photo .rh > .by-purse,
    body.roam-finder .map-ui:not(.rh) { opacity: 0 !important; visibility: hidden !important; transition: opacity 0.3s, visibility 0s 0.3s !important; }
    /* (the map has its own album button: the tool bar's V) */
    body.map .photo-album-button { display: none; }
    body.map .photo-print { bottom: calc(80px + 2vh); }
    /* (touch: the keys' lines go, the shutter and the put-away button are there to tap; on a phone on its side the put-away
       button has the top left corner, so the selfie's line goes under the notch, clear of it) */
    body.roam-touch .photo-bar .hint, body.roam-touch .selfie-hint { display: none; }
    @media (max-height: 500px) and (min-width: 640px) {
      body.roam-touch .selfie-info { left: 50%; top: 58px; transform: translateX(-50%); max-width: calc(100vw - 200px); box-sizing: border-box;
        overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
    }

    /* Touch: the bar stands up at the right edge, over the Jump button (under the mini-map). */
    body.roam-touch .rtb-wrap { left: auto; right: 12px; bottom: 128px; transform: none; }
    body.roam-touch .rtb { flex-direction: column; }
    body.roam-touch .rtb-sep { width: calc(24 * var(--px)); height: 1px; margin: calc(3 * var(--px)) 0; }
    body.roam-touch .rtb-slot kbd, body.roam-touch .rtb-more, body.roam-touch .rtb-keys { display: none; }
    body.roam-touch .rtb-slot { width: 44px; height: 44px; }
    body.roam-touch .rtb-icon { width: 24px; height: 24px; }
    @media (max-width: 639px) {
      .rtb-wrap { bottom: 10px; }
      .rtb-slot { width: 36px; height: 36px; }
      /* (no room beside the bar: the key help goes over it, as wide as the screen) */
      .rh:is([data-mode='walk'], [data-mode='boat'], [data-mode='hang'], [data-mode='balloon']) .rh-help { max-width: calc(100% - 20px); bottom: 62px; }
    }
    /* (a phone on its side: no room up the edge, so along the top) */
    @media (max-height: 500px) {
      body.roam-touch .rtb-wrap { top: 8px; bottom: auto; left: 50%; right: auto; transform: translateX(-50%); }
      body.roam-touch .rtb { flex-direction: row; }
      body.roam-touch .rtb-sep { width: 1px; height: 24px; margin: 0 3px; }
      body.roam-touch .rtb-slot { width: 40px; height: 40px; }
    }
    /* (a small phone on its side: narrower buttons, so the bar fits between "Back to the map" and the language switch) */
    @media (max-height: 500px) and (max-width: 720px) {
      body.roam-touch .rtb-slot { width: 36px; }
      body.roam-touch .rtb-sep { margin: 0 1px; }
      /* (and a little left of the middle: "Back" is only its arrow here, hud.ts, and the corner's three buttons are wider; with the bag's slot too it fits) */
      body.roam-touch .rtb-wrap { transform: translateX(calc(-50% - 22px)); }
    }`;
  document.head.append(style);
}
