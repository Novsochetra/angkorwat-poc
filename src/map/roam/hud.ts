import { OVERVIEW, SCENES_OPEN } from '../layout';
import posthog, { isPostHogConfigured } from '../../posthog';
import { padForKey, padGlyph, padKbd, type PadGlyph } from '../pad/glyphs';
import { clearMark, markFocus } from '../pad/nav';
import { pad } from '../pad/pad';
import type { UISound } from '../types';
import { ICON } from '../ui/icons';
import { lang, num, onLang, t, type WordKey } from '../ui/lang';
import { setSteppedVars, steppedRing } from '../ui/shape';
import { addonKeys, type AddonKey } from './_addons';
import { CHOICE, E_LIST, LIST, NOTE, PICK, ROWS } from './_eChoices';
import { roamPrefs } from './prefs';
import { TOOL_KEYS } from './input';
import { setTouchKeys, setTouchRun, setTouchUse } from './touch';
import type { RoamHud, RoamMode } from './types';

/** How the explorer goes down from his ledge: under a parachute, or on a hang glider. */
export type JumpKind = 'chute' | 'glider';

/**
 * The roaming interface, in the look of the map's own (map.css: dark
 * panels with stepped corners and a warm edge, gold for what to do next,
 * 'Pixelify Sans' titles over 'Nunito Sans'):
 *
 * - in the overview, a "Jump in" button over the explorer on his ledge (J),
 *   with the icon of the last pick. It opens a small card over his head to
 *   choose how he goes down: under a parachute (1) or on a hang glider (2).
 *   ← / → move between them, Enter (or J again) takes the one in focus (the
 *   last pick at first); Esc, the × or a click elsewhere closes it. The
 *   pick is kept for the visit;
 * - while roaming, "Back to map" at the top left (Esc), the keys of the mode
 *   at the bottom left (small; hidden while the touch controls show), a
 *   prompt at a place's beacon ("E  Enter Angkor Wat") or the E row's short
 *   list (two or more E choices: "▸" the picked one, Tab / the pad's R3 /
 *   a tap on a line pick, _eChoices.ts), short messages that
 *   fade by themselves, and the fade to black; the explorer's tool bar
 *   (tools.ts) goes in the same layer.
 *
 * It sits beside the picker's root (`#ui`) and follows its size (`--u`) and
 * time of day (`--mu-n`).
 *
 * With a game pad in use (pad/pad.ts) the keys show as the pad's buttons: the
 * prompt's keys (E □, Space ✕, F the d-pad's ↓: `promptPad`), the keys of the
 * mode (`padHelp`: the sticks, ✕ □ △, the d-pad…), Jump in △, Back ○. △ on
 * the map opens the Jump in card, a pad layer while it is open: ← → move,
 * ✕ (or △ again) jumps with the one in focus, ○ closes it.
 *
 * Shots: `jumpmenu=1` shows the card open (`jumpmenu=key`: as a key opens
 * it, with the focus ring) · `start=chute|glider` the last pick.
 */
export function createRoamHud(root: HTMLElement, h: { onJump(kind: JumpKind): void; onBack(): void; sound?(s: UISound): void; onOpen?(): void }): RoamHud {
  injectStyle();
  const params = new URLSearchParams(location.search);
  const shot = params.get('shot') === '1';
  const wrap = document.createElement('div');
  wrap.className = 'map-ui rh';
  if (shot) wrap.classList.add('mu-shot');
  if (root.style.display === 'none') wrap.style.display = 'none';
  setSteppedVars(wrap);
  wrap.style.setProperty('--mu-ring-sm-b', steppedRing(8, 4, 2));
  wrap.innerHTML = `
    <button type="button" class="rh-jump mu-frame mu-sm" aria-haspopup="dialog" aria-expanded="false" aria-controls="rh-jumps" aria-keyshortcuts="J">
      <span class="mu-bg"></span><span class="mu-glow"></span><span class="mu-focus"></span><span class="rh-jump-icon"></span><span class="rh-jump-text"></span><kbd data-pad="north">J</kbd>
    </button>
    <section id="rh-jumps" class="rh-jumps mu-frame mu-md" role="dialog" aria-labelledby="rh-jumps-title" aria-hidden="true">
      <span class="mu-bg"></span>
      <h2 id="rh-jumps-title"></h2>
      <div class="rh-picks">${JUMPS.map((j, i) => `
        <button type="button" class="rh-pick mu-frame mu-sm" data-kind="${j.kind}" aria-labelledby="rh-pick-${j.kind}" aria-describedby="rh-pick-${j.kind}-note" aria-keyshortcuts="${i + 1}">
          <span class="mu-bg"></span><span class="mu-glow"></span><span class="mu-focus"></span>${j.icon}<span class="rh-pick-name" id="rh-pick-${j.kind}"></span><span class="rh-pick-note" id="rh-pick-${j.kind}-note"></span><kbd data-pad="south">${i + 1}</kbd>
        </button>`).join('')}
      </div>
      <button type="button" class="rh-jumps-x" aria-keyshortcuts="Escape">${ICON.close}<kbd data-pad="east">Esc</kbd></button>
    </section>
    <button type="button" class="rh-back mu-frame mu-sm">
      <span class="mu-bg"></span><span class="mu-focus"></span>${BACK_ICON}<span class="rh-back-text"></span><kbd data-pad="east">Esc</kbd>
    </button>
    <div class="rh-help mu-frame mu-sm" aria-hidden="true"><span class="mu-bg"></span><span class="rh-keys"></span></div>
    <div class="rh-prompt mu-frame mu-sm" role="status"><span class="mu-bg"></span></div>
    <div class="rh-toast mu-frame mu-sm" role="status"><span class="mu-bg"></span><span class="rh-toast-text"></span></div>
    <div class="rh-fade"></div>`;
  root.after(wrap);
  const q = <T extends HTMLElement>(s: string) => wrap.querySelector<T>(s)!;
  const jump = q('.rh-jump');
  const jumpIcon = q('.rh-jump-icon');
  const card = q('.rh-jumps');
  const picks = [...card.querySelectorAll<HTMLButtonElement>('.rh-pick')];
  const closeBtn = q('.rh-jumps-x');
  const keys = q('.rh-keys');
  const promptEl = q('.rh-prompt');
  const toastEl = q('.rh-toast');
  const toastText = q('.rh-toast-text');
  const fadeEl = q('.rh-fade');
  // (a tap or a click on a line of the E list picks it: the next step reads it, _eChoices.ts)
  promptEl.addEventListener('pointerdown', (e) => {
    const li = (e.target as HTMLElement).closest<HTMLElement>('.rh-ch-line[data-c]');
    if (!li || !promptEl.classList.contains('is-list')) return;
    e.preventDefault();
    e.stopPropagation();
    E_LIST.tapped = Number(li.dataset.c);
  });
  const back = q('.rh-back');
  back.addEventListener('click', () => {
    back.blur();
    h.onBack();
  });

  let mode: RoamMode = 'overview';
  /** The touch Fast button's word now (null: hidden). */
  let shownRun: WordKey | null = null;
  /** The key help shown now: an add-on's lines (or null: the mode's), with the pad and the language it was drawn for. */
  let shownKeys: readonly AddonKey[] | null = null;
  let shownPad = false;
  let shownLang = '';
  let toastLeft = 0;
  let u = '';
  let n = '';

  /**
   * Every word in the language in use (ui/lang.ts): the Jump in card, "Back
   * to map" and the keys of the mode. (The prompt comes again from the mode
   * next step; a message is gone in a moment.)
   */
  function fillWords(): void {
    q('.rh-jump-text').textContent = t('jumpIn');
    jump.setAttribute('aria-label', t('jumpInAria'));
    q('#rh-jumps-title').textContent = t('jumpIn');
    closeBtn.setAttribute('aria-label', t('jumpClose'));
    for (const j of JUMPS) {
      q(`#rh-pick-${j.kind}`).textContent = t(j.name);
      q(`#rh-pick-${j.kind}-note`).textContent = t(j.note);
    }
    q('.rh-back-text').textContent = t('backToMap');
    keys.innerHTML = helpFor(mode);
  }
  fillWords();
  onLang(fillWords);
  // (the pad taken up or put down: the keys of the mode as its buttons or as the keys; the prompt's and the
  // buttons' kbds swap by themselves, glyphs.ts)
  pad.onChange(() => (keys.innerHTML = helpFor(mode)));

  // ── Jump in: parachute or hang glider ────────────────────────────────────
  const urlPick = params.get('start');
  let last: JumpKind = urlPick === 'chute' || urlPick === 'glider' ? urlPick : (keptPick() ?? 'chute');
  /** The card is open. */
  let choosing = false;
  /** The card's pad layer while it is open (pad.ts `openLayer`): its close. */
  let closePad: (() => void) | null = null;

  /** The last pick: its icon on the button, its choice marked in gold. */
  function showLast(): void {
    jumpIcon.innerHTML = JUMPS.find((j) => j.kind === last)!.icon;
    for (const b of picks) b.classList.toggle('is-last', b.dataset.kind === last);
  }
  showLast();

  let lastHover = 0;
  /** The hover tick (not in a burst). */
  function hoverSound(): void {
    const now = performance.now();
    if (now - lastHover < 70) return;
    lastHover = now;
    h.sound?.('hover');
  }

  /**
   * Open the card (the last pick in focus) or close it. Closed by a key or
   * the ×, the focus goes back to the button; `quiet`: no sound, the focus
   * is left alone (a pick, a click elsewhere, roaming).
   */
  function openCard(on: boolean, quiet = false): void {
    if (on === choosing) return;
    choosing = on;
    wrap.classList.toggle('is-choosing', on);
    // (on a phone on its side the card stands where the title is: it steps back meanwhile, map.css)
    document.body.classList.toggle('rh-choosing', on);
    card.inert = !on;
    card.setAttribute('aria-hidden', String(!on));
    jump.setAttribute('aria-expanded', String(on));
    if (!quiet) h.sound?.(on ? 'open' : 'close');
    if (on) {
      // (roam.ts: the walk maps are made now, if they are not yet)
      h.onOpen?.();
      placeCard();
      picks.find((b) => b.dataset.kind === last)!.focus({ preventScroll: true });
      // The pad while it is open: ← → (the keys below) move, ✕ or △ again jumps with the one in focus, ○ closes.
      closePad?.();
      closePad = pad.openLayer(card, {
        back: () => openCard(false),
        buttons: { south: pickFocused, north: pickFocused },
        onMove: hoverSound,
      });
    } else {
      closePad?.();
      closePad = null;
      // (the pad's ring off the hidden pick)
      if (card.querySelector('.pad-focus')) clearMark();
      if (!quiet) jump.focus({ preventScroll: true });
    }
  }
  card.inert = true;
  /** The one in focus, else the last pick. */
  function pickFocused(): void {
    const i = picks.indexOf(document.activeElement as HTMLButtonElement);
    pick(i >= 0 ? JUMPS[i].kind : last);
  }
  // △ on the map (no menu open) opens the card, as J does.
  pad.onPress('north', () => {
    if (mode !== 'overview' || choosing || !jump.offsetParent || jump.classList.contains('is-away') || document.body.classList.contains('mu-asking')) return false;
    openCard(true);
    return true;
  });

  /** Go: keep the pick for the visit, close the card, leap off the ledge. */
  function pick(kind: JumpKind): void {
    if (mode !== 'overview') return;
    last = kind;
    try {
      sessionStorage.setItem(PICK_KEY, kind);
    } catch {
      /* no storage: kept until the page closes */
    }
    showLast();
    h.sound?.('select');
    openCard(false, true);
    // (let go of the focus: Space and Enter are the roaming keys now)
    (document.activeElement as HTMLElement | null)?.blur?.();
    if (isPostHogConfigured) posthog.capture('roam_jump_started', { jump_type: kind });
    h.onJump(kind);
  }

  jump.addEventListener('click', () => openCard(!choosing));
  jump.addEventListener('pointerenter', (e) => {
    if (e.pointerType === 'mouse') hoverSound();
  });
  for (const b of picks) {
    b.addEventListener('click', () => pick(b.dataset.kind as JumpKind));
    b.addEventListener('pointerenter', (e) => {
      if (e.pointerType === 'mouse') hoverSound();
    });
  }
  closeBtn.addEventListener('click', () => openCard(false));
  // A click or tap anywhere else closes it (and goes on to what it was on); so does Tab out of it.
  addEventListener(
    'pointerdown',
    (e) => {
      if (choosing && !card.contains(e.target as Node)) openCard(false, true);
    },
    { capture: true },
  );
  card.addEventListener('focusout', (e) => {
    const to = e.relatedTarget as Node | null;
    if (choosing && to && !card.contains(to)) openCard(false, true);
  });

  // Keys in the overview: J opens the card; while it is open its keys stay
  // here (capture phase, before the picker's arrows and Esc).
  addEventListener(
    'keydown',
    (e) => {
      if (mode !== 'overview' || e.ctrlKey || e.metaKey || e.altKey || document.body.classList.contains('reporting')) return;
      const tg = e.target as HTMLElement | null;
      if (tg && (tg.tagName === 'INPUT' || tg.tagName === 'TEXTAREA' || tg.isContentEditable)) return;
      if (!choosing) {
        if (e.code !== 'KeyJ' || e.repeat || !jump.offsetParent || jump.classList.contains('is-away')) return;
        e.preventDefault();
        openCard(true);
        return;
      }
      const focused = picks.indexOf(document.activeElement as HTMLButtonElement);
      const digit = /^(?:Digit|Numpad)([12])$/.exec(e.code);
      if (digit) {
        if (!e.repeat) pick(JUMPS[Number(digit[1]) - 1].kind);
      } else if (e.key === 'Escape') openCard(false);
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        const to = picks[e.key === 'ArrowLeft' ? 0 : 1];
        if (to !== document.activeElement) {
          // (from the pad, its ring goes with it: nav.ts)
          if (!e.isTrusted && pad.active) markFocus(to);
          else to.focus({ preventScroll: true });
          hoverSound();
        }
      } else if (e.code === 'KeyJ' || ((e.key === 'Enter' || e.key === ' ') && !card.contains(document.activeElement))) {
        // J: the one in focus, else the last pick (Enter and Space on a button press it).
        if (!e.repeat) pick(focused >= 0 ? JUMPS[focused].kind : last);
      } else if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      e.preventDefault();
      e.stopPropagation();
    },
    { capture: true },
  );

  /** Over the explorer's head (where the overview camera shows him), CSS px: the tip of the button's tail. */
  function overHead(): { x: number; y: number } {
    const { x, y } = explorerOnScreen();
    // (his head is a little left of his feet: he leans towards the map)
    return { x: Math.max(90, x - innerWidth * 0.012), y: Math.max(70, y - 16) };
  }
  /** Put the "Jump in" button over his head. */
  function placeJump(): void {
    const { x, y } = overHead();
    jump.style.left = `${x}px`;
    jump.style.top = `${y}px`;
    if (choosing) placeCard();
  }
  /** The card where the button is, its tail at the same point, kept inside the view. */
  function placeCard(): void {
    const { x, y } = overHead();
    const w = card.offsetWidth;
    const left = Math.min(Math.max(10, x - w / 2), innerWidth - 10 - w);
    card.style.left = `${left}px`;
    card.style.top = `${Math.max(10, y - card.offsetHeight)}px`;
    card.style.setProperty('--tail', `${Math.min(Math.max(24, x - left), w - 24)}px`);
  }
  placeJump();
  addEventListener('resize', placeJump);
  // (its size changes with the language, the fonts and the interface scale)
  new ResizeObserver(() => {
    if (choosing) placeCard();
  }).observe(card);

  if (shot && params.get('jumpmenu')) {
    openCard(true, true);
    if (params.get('jumpmenu') === 'key') picks.find((b) => b.dataset.kind === last)!.classList.add('is-focus');
  }

  return {
    layer: wrap,
    setMode(next) {
      mode = next;
      if (next !== 'overview') openCard(false, true);
      wrap.dataset.mode = next;
      wrap.classList.toggle('is-roam', next !== 'overview');
      keys.innerHTML = helpFor(next);
      shownKeys = null;
      // (back to the map: a roaming message goes with the roaming interface)
      if (next === 'overview') {
        toastLeft = 0;
        toastEl.classList.remove('is-on');
        document.body.classList.remove('rh-toast-on');
      }
      this.prompt(null);
    },
    prompt(text) {
      if (!text) {
        promptEl.classList.remove('is-on');
        setTouchUse(null);
        setTouchKeys([]);
        return;
      }
      if (text.startsWith(LIST)) {
        // The E row's list: a line each, the picked one marked (_eChoices.ts); the touch Use button says the pick.
        const l = listHtml(text);
        promptEl.innerHTML = l.html;
        promptEl.classList.remove('is-soon');
        promptEl.classList.add('is-list', 'is-on');
        setTouchUse(l.use);
        setTouchKeys(l.keys);
        return;
      }
      promptEl.classList.remove('is-list');
      // "E  Enter Angkor Wat": a key, two spaces, what it does; parts joined by "  ·  " ("Space  Parachute  ·  E
      // Hang glider"), each with its own key (the pad's button while the pad is in use: `promptPad`).
      let html = '<span class="mu-bg"></span>';
      let keyed = false;
      /** (on touch the keys other than E and Space are buttons over Use: "J  Kneel and listen") */
      const touchKeys: [string, string][] = [];
      text.split(/\s{2,}·\s{2,}/).forEach((part, i) => {
        const m = /^(\S{1,6})\s{2,}(.+)$/.exec(part);
        if (i) html += '<span class="rh-prompt-sep" aria-hidden="true">·</span>';
        if (m) {
          keyed = true;
          const g = promptPad(m[1]);
          html += g ? padKbd(esc(m[1]), g) : `<kbd>${esc(m[1])}</kbd>`;
          const code = touchCode(m[1]);
          if (code && touchKeys.length < 3) touchKeys.push([code, m[2].trim()]);
        }
        html += `<span class="rh-prompt-text">${esc(m?.[2] ?? part)}</span>`;
      });
      promptEl.innerHTML = html;
      promptEl.classList.toggle('is-soon', !keyed);
      promptEl.classList.add('is-on');
      // (the Use button takes the E part wherever it is: "Space  Parachute  ·  E  Hang glider" in a long fall)
      const use = /(?:^|·\s+)E\s{2,}([^·]+?)\s*(?:·|$)/.exec(text);
      setTouchUse(use ? use[1] : null);
      setTouchKeys(touchKeys);
    },
    toast(text) {
      // (none on the map screen: what ends as he leaves — the blessing, an offering — says nothing over the pin cards)
      if (mode === 'overview') return;
      toastText.textContent = text;
      toastEl.classList.add('is-on');
      // (a class on the page, not :has(), which some phones lack: the calendar's banner goes under it, _calendarCard.ts)
      document.body.classList.add('rh-toast-on');
      toastLeft = 2.8;
    },
    fade(to, seconds) {
      fadeEl.style.transition = `opacity ${seconds}s ease`;
      fadeEl.style.opacity = String(to);
      return new Promise((r) => setTimeout(r, seconds * 1000));
    },
    update(dt) {
      if (toastLeft > 0 && (toastLeft -= dt) <= 0) {
        toastEl.classList.remove('is-on');
        document.body.classList.remove('rh-toast-on');
      }
      // Follow the picker's size and time of day.
      const nu = root.style.getPropertyValue('--u');
      if (nu !== u) wrap.style.setProperty('--u', (u = nu) || '1');
      const nn = root.style.getPropertyValue('--mu-n');
      if (nn !== n) wrap.style.setProperty('--mu-n', (n = nn) || '0');
      // Out of the way while a place is picked (the camera flies off) or the expedition begins.
      const away = root.classList.contains('mu-has-pick') || root.classList.contains('mu-begun');
      jump.classList.toggle('is-away', away);
      if (away) openCard(false, true);
      // (the key help setting: off, the keys of the mode go; ? still lists them all)
      wrap.classList.toggle('no-help', !roamPrefs.keyHelp);
      // (touch: Shift as a button of its own in the air, where the stick past its ring always steers or dives too)
      const run: WordKey | null = mode === 'hang' ? 'rFast' : mode === 'balloon' ? (roamPrefs.easyFly ? 'rFast' : 'rBothBurners') : null;
      if (run !== shownRun) setTouchRun((shownRun = run));
      // (an add-on holding him shows its own keys: the bicycle's bell, the hammock's swing; _addons.ts `keys`)
      const ak = mode === 'overview' ? null : addonKeys();
      if (ak !== shownKeys || (ak && (pad.active !== shownPad || lang() !== shownLang))) {
        shownKeys = ak;
        shownPad = pad.active;
        shownLang = lang();
        keys.innerHTML = ak ? addonHelp(ak) : helpFor(mode);
      }
    },
  };
}

/**
 * Where the explorer's head is on screen in the overview (CSS px): the
 * foreground puts his feet at 10.5 % across and 86 % down a 16:9 view, 9 m
 * from the camera; narrower windows open the field of view (camera.ts `fit`).
 */
function explorerOnScreen(): { x: number; y: number } {
  const half = Math.tan((OVERVIEW.fov * Math.PI) / 360);
  const wide = (half * 16) / 9;
  const aspect = innerWidth / Math.max(1, innerHeight);
  const need = Math.min(Math.tan((40 * Math.PI) / 180), Math.max(half, wide / aspect));
  const feet = { x: 0.105 * 2 - 1, y: -(0.86 * 2 - 1) };
  // (1.95 m with his hat, 9 m away)
  const head = feet.y * half + 1.95 / 9;
  return { x: ((((feet.x * wide) / (need * aspect)) + 1) / 2) * innerWidth, y: ((1 - head / need) / 2) * innerHeight };
}

const key = (k: string) => `<kbd>${k}</kbd>`;
/** A key and what it does (in English in lower case, as a list). */
const item = (keys: string, what: WordKey) => `<span class="rh-k">${keys}<em>${t(what).toLowerCase()}</em></span>`;
/** An add-on's key lines (bottom left): its pad buttons while the pad is in use, else its keys. */
function addonHelp(lines: readonly AddonKey[]): string {
  return lines
    .map(([k, what, p]) => item(pad.active && p ? p.split(' ').map((g) => padGlyph(g as PadGlyph, pad.kind)).join('') : k.split(' ').map(key).join(''), what))
    .join('');
}

/** The keys of a mode (bottom left) in the language in use: the pad's buttons while the pad is in use. */
function helpFor(mode: RoamMode): string {
  return pad.active ? padHelp(mode) : keyHelp(mode);
}

/**
 * The pad's buttons of a mode (pad.ts's map), as short as the keys' list:
 * the left stick moves (an arrow beside it: which way, in the air and the
 * boat), the right stick looks, ✕ is Space, □ is E, R2 is Shift, the d-pad's
 * ← → the camera and the selfie, ↓ greets (in the boat: fishes).
 */
function padHelp(mode: RoamMode): string {
  const g = (b: PadGlyph) => padGlyph(b, pad.kind);
  /** The left stick pushed one way (↔ left / right, ↕ forward / back, ↑ forward, ↓ back). */
  const ls = (d: keyof typeof STICK_WAY) => `<span class="rh-st">${g('lstick')}${STICK_WAY[d]}</span>`;
  const look = item(g('rstick'), 'rLook');
  const letGo = item(g('south'), 'rLetGo');
  const photo = item(g('dpadx'), 'rPhoto');
  switch (mode) {
    case 'glide':
      return [item(ls('x'), 'rSteer'), item(ls('up'), 'rChuteDive'), item(ls('down'), 'rBrake'), letGo, look].join('');
    case 'walk':
      return [
        item(g('lstick'), 'rMove'),
        item(g('r2'), 'rRun'),
        item(g('south'), 'rJump'),
        item(g('west'), SCENES_OPEN ? 'rEnterFly' : 'rUseFly'),
        // (R3 is the E list's pick while it shows: this line steps aside then, `body.e-list`)
        item(g('r3'), 'rRamp').replace('class="rh-k"', 'class="rh-k rh-k-ramp"'),
        look,
        item(g('r1') + g('l1'), 'rZoom'),
        // (↑ a light, ← the camera, → the selfie; ↓ greets)
        item(g('dpad'), 'rTools'),
        item(g('down'), 'grGreet'),
        // (the moves, sitting and lying down, the album: the Explorer menu)
        item(g('north'), 'rExplorer'),
      ].join('');
    case 'boat':
      return [item(ls('y'), 'rPaddle'), item(ls('x'), 'rTurn'), item(g('west'), 'rAshore'), item(g('down'), 'fiFish'), look, photo].join('');
    case 'hang':
      return [
        item(ls('x'), 'rTurn'),
        ...(roamPrefs.easyFly ? [item(ls('down'), 'rClimb'), item(ls('up'), 'rDive')] : [item(ls('up'), 'rFaster'), item(ls('down'), 'rSlowerClimb')]),
        item(g('r2'), 'rFast'),
        letGo,
        look,
        photo,
      ].join('');
    case 'balloon':
      return [
        item(ls('x'), 'rTurn'),
        item(ls('down') + g('south'), 'rBurn'),
        item(ls('up'), 'rVent'),
        item(g('r2'), roamPrefs.easyFly ? 'rFast' : 'rBothBurners'),
        item(g('west'), 'rLandOut'),
        look,
        photo,
      ].join('');
    default:
      return '';
  }
}

/** Small arrows beside the left stick: which way it is pushed. */
const way = (w: number, d: string) =>
  `<svg class="rh-way" viewBox="0 0 ${w} 12" width="${w}" height="12" aria-hidden="true" focusable="false"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const STICK_WAY = {
  x: way(14, 'M1.5 6h11M4.5 3L1.5 6l3 3M9.5 3l3 3-3 3'),
  y: way(10, 'M5 1.5v9M2 4.5l3-3 3 3M2 7.5l3 3 3-3'),
  up: way(10, 'M5 10.5V1.5M2 4.5l3-3 3 3'),
  down: way(10, 'M5 1.5v9M2 7.5l3 3 3-3'),
};

/** A prompt's key as a pad button (glyphs.ts `padForKey`: E □, Space ✕…; F, greet or fish, is the d-pad's ↓). Null: it keeps the key. */
function promptPad(k: string): PadGlyph | null {
  // (build mode's turn: ",." the d-pad's ← →, "⇧,." its 5° turn, L2 held with them: roam/_build.ts)
  return padForKey(k) ?? (k === 'F' ? 'down' : k === ',.' ? 'dpadx' : k === '⇧,.' ? 'l2' : null);
}

/**
 * A prompt's key as the touch button's key code ("J" KeyJ, "6" Digit6, ",/." the last of them: Period, "Esc" Escape),
 * or null: E and Space have Use and Jump, and the stick, a drag and the tool bar give W A S D, Shift, Q and R.
 */
function touchCode(k: string): string | null {
  const last = k.split('/').pop() ?? k;
  if (last === 'Esc') return 'Escape';
  const code = /^[A-Z]$/.test(last) ? `Key${last}` : /^\d$/.test(last) ? `Digit${last}` : last === ',' ? 'Comma' : last === '.' ? 'Period' : null;
  return code && TOOL_KEYS.has(code) ? code : null;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** A prompt line's parts ("E  Build…  ·  F  Change seed"): each key as a key cap (the pad's button with the pad), its words. */
function partsHtml(text: string): string {
  let html = '';
  text.split(/\s{2,}·\s{2,}/).forEach((part, i) => {
    const m = /^(\S{1,6})\s{2,}(.+)$/.exec(part);
    if (i) html += '<span class="rh-prompt-sep" aria-hidden="true">·</span>';
    if (m) {
      const g = promptPad(m[1]);
      const cls = m[1] === 'E' ? 'rh-ch-e' : '';
      html += g ? padKbd(esc(m[1]), g, cls) : `<kbd${cls ? ` class="${cls}"` : ''}>${esc(m[1])}</kbd>`;
    }
    html += `<span class="rh-prompt-text">${esc(m?.[2] ?? part)}</span>`;
  });
  return html;
}

/**
 * The E row's list (_eChoices.ts `LIST`): at most `ROWS` lines (the picked one among them), "▸" before the picked one,
 * the lines with no key greyed; under it how to pick (Tab or the pad's d-pad ↑ ↓; on touch a tap) and, with more lines
 * than show, which choice of how many. `use`: the picked line's words for the touch Use button, `keys` its other keys'
 * touch buttons.
 */
function listHtml(text: string): { html: string; use: string | null; keys: [string, string][] } {
  const rows = text
    .slice(LIST.length)
    .split('\n')
    .map((l) => ({ kind: l.charAt(0), text: l.slice(1) }));
  const choices = rows.filter((r) => r.kind === PICK || r.kind === CHOICE).length;
  const at = rows.findIndex((r) => r.kind === PICK);
  const from = rows.length > ROWS ? Math.min(Math.max(0, at - 1), rows.length - ROWS) : 0;
  let c = rows.slice(0, from).filter((r) => r.kind !== NOTE).length;
  let picked = -1;
  let html = '<span class="mu-bg"></span><ol class="rh-ch">';
  for (const r of rows.slice(from, from + ROWS)) {
    if (r.kind === NOTE) {
      html += `<li class="rh-ch-line is-note"><span class="rh-ch-mark" aria-hidden="true"></span>${partsHtml(r.text)}</li>`;
      continue;
    }
    const pick = r.kind === PICK;
    if (pick) picked = c;
    html += `<li class="rh-ch-line${pick ? ' is-pick' : ''}" data-c="${c}"${pick ? ' aria-current="true"' : ''}><span class="rh-ch-mark" aria-hidden="true">${pick ? '▸' : ''}</span>${partsHtml(r.text)}</li>`;
    c++;
  }
  html += '</ol>';
  if (choices >= 2) {
    const more = rows.length > ROWS ? `<span class="rh-ch-more">${num(picked + 1)} / ${num(choices)}</span>` : '';
    html += `<div class="rh-ch-hint"><span class="rh-ch-keys">${padKbd('Tab', 'r3')}<span>${esc(t('eChoose'))}</span></span><span class="rh-ch-tap">${esc(t('eChooseTap'))}</span>${more}</div>`;
  }
  const line = rows.find((r) => r.kind === PICK) ?? rows.find((r) => r.kind === CHOICE);
  const use = line ? /(?:^|·\s+)E\s{2,}([^·]+?)\s*(?:·|$)/.exec(line.text) : null;
  const keys: [string, string][] = [];
  for (const part of line ? line.text.split(/\s{2,}·\s{2,}/) : []) {
    const m = /^(\S{1,6})\s{2,}(.+)$/.exec(part);
    const code = m && touchCode(m[1]);
    if (m && code && keys.length < 3) keys.push([code, m[2].trim()]);
  }
  return { html, use: use ? use[1] : null, keys };
}

/** The keys of a mode (bottom left) in the language in use; the hang glider's and the balloon's with easy flying off (roam/prefs.ts) are the real ones'. */
function keyHelp(mode: RoamMode): string {
  const look = item(`<i>${t('rDrag')}</i> / ${key('Q')}${key('R')}${key('[')}${key(']')}`, 'rLook');
  const letGo = item(key('Space'), 'rLetGo');
  const photo = item(key('4') + key('5'), 'rPhoto');
  switch (mode) {
    case 'glide':
      return [item(key('A') + key('D'), 'rSteer'), item(key('W'), 'rChuteDive'), item(key('S'), 'rBrake'), letGo, look].join('');
    case 'walk':
      return [
        item(key('W') + key('A') + key('S') + key('D'), 'rMove'),
        item(key('Shift'), 'rRun'),
        item(key('Space'), 'rJump'),
        // (the places' pages are closed for this release: E does the rest — pray, fly, the balloon, the swing)
        item(key('E'), SCENES_OPEN ? 'rEnterFly' : 'rUseFly'),
        item(key('N'), 'rRamp'),
        look,
        item(key('1') + '–' + key('5'), 'rTools'),
        // (the calendar of events: roam/_calendar.ts; his kite: roam/_kiteFly.ts)
        item(key('9'), 'whenButton'),
        item(key('-'), 'kiteName'),
        item(key('F'), 'grGreet'),
        item(key('C') + key('U') + key('P'), 'rEmotes'),
        item(key('J') + key('L'), 'rSitLie'),
        item(key('I'), 'rExplorer'),
        item(key('?'), 'rAllKeys'),
      ].join('');
    case 'boat':
      // (F: fish from the boat, roam/_fishing.ts)
      return [item(key('W') + key('S'), 'rPaddle'), item(key('A') + key('D'), 'rTurn'), item(key('E'), 'rAshore'), item(key('F'), 'fiFish'), look, photo].join('');
    case 'hang':
      return [
        item(key('A') + key('D'), 'rTurn'),
        ...(roamPrefs.easyFly ? [item(key('S'), 'rClimb'), item(key('W'), 'rDive')] : [item(key('W'), 'rFaster'), item(key('S'), 'rSlowerClimb')]),
        item(key('Shift'), 'rFast'),
        letGo,
        look,
        photo,
      ].join('');
    case 'balloon':
      // (the same keys as the glider's: S up, W down; with easy flying off Shift fires both burners)
      return [
        item(key('A') + key('D'), 'rTurn'),
        item(key('S') + key('Space'), 'rBurn'),
        item(key('W'), 'rVent'),
        item(key('Shift'), roamPrefs.easyFly ? 'rFast' : 'rBothBurners'),
        item(key('E'), 'rLandOut'),
        look,
        photo,
      ].join('');
    default:
      return '';
  }
}

/** A small parachute over a tiny explorer (16 × 16 pixel art). */
const CHUTE_ICON = `<svg class="rh-icon" viewBox="0 0 16 16" aria-hidden="true" shape-rendering="crispEdges">
  <path fill="currentColor" d="M5 1h6v1h2v1h1v1h1v2H1V4h1V3h1V2h2z"/>
  <path fill="#0d1927" opacity="0.55" d="M5 2h1v4H5zM10 2h1v4h-1z"/>
  <path fill="none" stroke="currentColor" stroke-width="0.6" d="M1.5 6.2L7.3 11.5M5.5 6.2L7.6 11.5M10.5 6.2L8.4 11.5M14.5 6.2L8.7 11.5"/>
  <path fill="#f8f0dc" d="M7 11h2v2H7z"/><path fill="#dcae8f" d="M7 13h2v2H7z"/>
</svg>`;
/** The hang glider seen from the front: the wing, its control frame, the tiny explorer hanging in it (16 × 16, like the parachute). */
const WING_ICON = `<svg class="rh-icon" viewBox="0 0 16 16" aria-hidden="true" shape-rendering="crispEdges">
  <path fill="currentColor" d="M7 2h2v1h2v1h2v1h2v1h1v2h-2V7H2v1H0V6h1V5h2V4h2V3h2z"/>
  <path fill="#0d1927" opacity="0.55" d="M5 4h1v3H5zM10 4h1v3h-1z"/>
  <path fill="none" stroke="currentColor" stroke-width="0.6" d="M7.2 7L4.6 13.5M8.8 7L11.4 13.5"/>
  <path fill="currentColor" d="M4 13h8v1H4z"/>
  <path fill="#f8f0dc" d="M7 9h2v2H7z"/><path fill="#dcae8f" d="M7 11h2v2H7z"/>
</svg>`;

/** The two ways down, in the card's order (keys 1 and 2). */
const JUMPS: readonly { kind: JumpKind; icon: string; name: WordKey; note: WordKey }[] = [
  { kind: 'chute', icon: CHUTE_ICON, name: 'jumpChute', note: 'jumpChuteNote' },
  { kind: 'glider', icon: WING_ICON, name: 'jumpGlider', note: 'jumpGliderNote' },
];
/** The last pick, kept for the visit (this tab). */
const PICK_KEY = 'angkor-map-jump';
function keptPick(): JumpKind | null {
  try {
    const v = sessionStorage.getItem(PICK_KEY);
    return v === 'chute' || v === 'glider' ? v : null;
  } catch {
    return null;
  }
}
const BACK_ICON = `<svg class="rh-back-icon" viewBox="0 0 16 16" aria-hidden="true" shape-rendering="crispEdges"><path fill="currentColor" d="M7 3h2v2H7v1h6v4H7v1h2v2H7v-1H6v-1H5V9H4V7h1V6h1V5h1z"/></svg>`;

let styled = false;
function injectStyle(): void {
  if (styled) return;
  styled = true;
  const style = document.createElement('style');
  style.textContent = `
    .map-ui.rh { z-index: 20; }
    .rh kbd { display: inline-grid; place-items: center; min-width: calc(20 * var(--px)); height: calc(20 * var(--px)); padding: 0 calc(5 * var(--px));
      box-sizing: border-box; font: 600 calc(12 * var(--px)) / 1 var(--mu-display); color: var(--mu-ink); background: rgba(255, 244, 222, 0.1);
      border: 1px solid var(--mu-line-hi); border-bottom-width: 2px; border-radius: calc(3 * var(--px)); }
    .rh kbd[hidden] { display: none; }
    .rh > .mu-frame { position: absolute; display: flex; align-items: center; gap: calc(10 * var(--px)); }

    /* Jump in: over the explorer on his ledge. */
    .rh-jump { transform: translate(-50%, -100%); padding: calc(9 * var(--px)) calc(12 * var(--px)) calc(9 * var(--px)) calc(10 * var(--px));
      border: 0; background: none; cursor: pointer; pointer-events: auto; outline: none; color: var(--mu-gold-hi);
      --mu-edge: rgba(255, 208, 112, 0.7); transition: opacity 0.4s, transform 0.4s var(--mu-ease), visibility 0s; }
    .rh-jump .mu-glow { opacity: 0.55; }
    /* (three breaths when the map comes up, then it rests in the middle of them: a glow that breathes for ever makes the browser draw the whole page at every screen refresh and redo the halo's three drop-shadows each time) */
    .rh-jump .mu-glow::before { opacity: 0.72; animation: rh-breathe 3.2s ease-in-out 3; }
    .rh-jump-text { font: 700 calc(19 * var(--px)) / 1 var(--mu-display); color: var(--mu-ink); letter-spacing: 0.01em; text-shadow: 0 calc(2 * var(--px)) 0 rgba(0, 0, 0, 0.3); }
    .rh-jump-icon { display: flex; }
    .rh-icon { flex: none; width: calc(26 * var(--px)); height: calc(26 * var(--px)); filter: drop-shadow(0 calc(2 * var(--px)) 0 rgba(0, 0, 0, 0.35)); }
    .rh-jump::after { content: ''; position: absolute; left: 50%; bottom: calc(-7 * var(--px)); width: calc(10 * var(--px)); height: calc(7 * var(--px));
      transform: translateX(-50%); background: var(--mu-panel); clip-path: polygon(0 0, 100% 0, 50% 100%); }
    .rh-jump:hover, .rh-jump:focus-visible { --mu-edge: var(--mu-gold-hi); transform: translate(-50%, calc(-100% + var(--mu-lift))); }
    .rh-jump:hover .mu-glow, .rh-jump:focus-visible .mu-glow { opacity: 1; }
    .rh-jump:active { transform: translate(-50%, -100%) scale(0.97); }
    .rh-jump.is-away, .rh.is-roam .rh-jump { opacity: 0; visibility: hidden; pointer-events: none; transform: translate(-50%, calc(-100% + 8px));
      transition: opacity 0.3s, transform 0.3s, visibility 0s 0.3s; }
    .rh.is-choosing .rh-jump { opacity: 0; visibility: hidden; pointer-events: none; transform: translate(-50%, -100%) scale(0.96);
      transition: opacity 0.15s, transform 0.2s, visibility 0s 0.2s; }
    @keyframes rh-breathe { 0%, 100% { opacity: 0.72; } 25% { opacity: 1; } 75% { opacity: 0.45; } }

    /* The choice, parachute or hang glider: a card where the button was, growing out of its tail. */
    .rh > .rh-jumps { flex-direction: column; align-items: stretch; gap: calc(12 * var(--px)); padding: calc(13 * var(--px)) calc(14 * var(--px)) calc(14 * var(--px));
      pointer-events: auto; --mu-edge: rgba(255, 208, 112, 0.5); transform-origin: var(--tail, 50%) calc(100% + 9 * var(--px));
      opacity: 0; visibility: hidden; transform: translateY(calc(6 * var(--px))) scale(0.94); transition: opacity 0.18s, transform 0.25s var(--mu-ease), visibility 0s 0.25s; }
    .rh.is-choosing .rh-jumps { opacity: 1; visibility: visible; transform: none; transition: opacity 0.22s, transform 0.4s var(--mu-ease), visibility 0s; }
    .rh-jumps > .mu-bg { backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px); }
    .rh-jumps::after { content: ''; position: absolute; left: var(--tail, 50%); bottom: calc(-9 * var(--px)); width: calc(14 * var(--px)); height: calc(9 * var(--px));
      transform: translateX(-50%); background: var(--mu-panel); clip-path: polygon(0 0, 100% 0, 50% 100%); }
    .rh-jumps h2 { margin: calc(2 * var(--px)) calc(70 * var(--px)) 0 calc(3 * var(--px)); font: 700 calc(19 * var(--px)) / 1.1 var(--mu-display); color: var(--mu-ink);
      letter-spacing: 0.01em; text-shadow: 0 calc(2 * var(--px)) 0 rgba(0, 0, 0, 0.3); white-space: nowrap; }
    .rh-jumps-x { position: absolute; right: calc(9 * var(--px)); top: calc(9 * var(--px)); display: flex; align-items: center; gap: calc(6 * var(--px));
      padding: calc(3 * var(--px)) calc(4 * var(--px)) calc(3 * var(--px)) calc(6 * var(--px)); border: 0; border-radius: calc(6 * var(--px)); background: none;
      color: var(--mu-ink2); cursor: pointer; outline: none; transition: color 0.2s, background 0.2s; }
    .rh-jumps-x .mu-icon { width: calc(15 * var(--px)); height: calc(15 * var(--px)); }
    .rh-jumps-x kbd { min-width: 0; height: calc(19 * var(--px)); font-size: calc(11.5 * var(--px)); color: var(--mu-ink2); }
    .rh-jumps-x:hover { color: var(--mu-ink); background: rgba(255, 255, 255, 0.07); }
    .rh-jumps-x:focus-visible { outline: 2px solid rgba(255, 244, 214, 0.95); outline-offset: 2px; }
    .rh-picks { display: grid; grid-template-columns: 1fr 1fr; gap: calc(10 * var(--px)); }

    /* A way down: its icon, name and a line about it, the key in the corner; the last pick in gold. */
    .rh-pick { display: flex; flex-direction: column; align-items: center; gap: calc(3 * var(--px)); width: calc(154 * var(--px));
      padding: calc(16 * var(--px)) calc(10 * var(--px)) calc(13 * var(--px)); border: 0; background: none; cursor: pointer; outline: none;
      text-align: center; color: var(--mu-gold); touch-action: manipulation; --mu-edge: var(--mu-line);
      --mu-shadow: 0 calc(3 * var(--px)) calc(10 * var(--px)) rgba(3, 8, 16, 0.28); transition: transform 0.35s var(--mu-ease), color 0.25s; }
    .rh-pick > .mu-bg { background: color-mix(in srgb, rgba(44, 58, 76, 0.5), rgba(18, 36, 66, 0.5) var(--mu-night)); }
    .rh-pick .rh-icon { width: calc(48 * var(--px)); height: calc(48 * var(--px)); margin-bottom: calc(5 * var(--px)); transition: transform 0.35s var(--mu-ease); }
    .rh-pick-name { font: 700 calc(17 * var(--px)) / 1.15 var(--mu-display); color: var(--mu-ink); letter-spacing: 0.01em; white-space: nowrap;
      text-shadow: 0 calc(2 * var(--px)) 0 rgba(0, 0, 0, 0.3); }
    .rh-pick-note { font-size: calc(12.5 * var(--px)); line-height: 1.3; color: var(--mu-ink2); text-wrap: balance; }
    .rh-pick kbd { position: absolute; right: calc(7 * var(--px)); top: calc(7 * var(--px)); min-width: calc(18 * var(--px)); height: calc(18 * var(--px));
      padding: 0 calc(4 * var(--px)); font-size: calc(11 * var(--px)); color: var(--mu-ink2); }
    .rh-pick.is-last { --mu-edge: rgba(255, 208, 112, 0.75); color: var(--mu-gold-hi); }
    .rh-pick.is-last > .mu-bg { box-shadow: inset 0 0 calc(18 * var(--px)) rgba(255, 190, 70, 0.2); }
    .rh-pick.is-last > .mu-glow { opacity: 0.4; }
    .rh-pick.is-last kbd { color: var(--mu-gold-hi); border-color: rgba(255, 208, 112, 0.7); }
    @media (hover: hover) {
      .rh-pick:hover { transform: translateY(var(--mu-lift)); color: var(--mu-gold-hi); --mu-edge: var(--mu-line-hi); }
      .rh-pick:hover > .mu-bg { background: color-mix(in srgb, rgba(54, 70, 90, 0.6), rgba(24, 44, 78, 0.6) var(--mu-night)); }
      .rh-pick:hover .rh-icon { transform: translateY(calc(-2 * var(--px))); }
      .rh-pick.is-last:hover { --mu-edge: var(--mu-gold-hi); }
      .rh-pick.is-last:hover > .mu-glow { opacity: 0.8; }
    }
    .rh-pick:focus-visible, .rh-pick.is-focus { transform: translateY(var(--mu-lift)); color: var(--mu-gold-hi); }
    .rh-pick.is-focus > .mu-focus { opacity: 1; }
    .rh-pick:active { transform: scale(0.97); transition-duration: 0.08s; }

    /* Back to map: top left, where the title card was. */
    .rh-back { left: calc(24 * var(--px)); top: calc(22 * var(--px)); padding: calc(10 * var(--px)) calc(12 * var(--px)) calc(10 * var(--px)) calc(12 * var(--px));
      border: 0; background: none; cursor: pointer; pointer-events: auto; outline: none; font-weight: 700; font-size: calc(15 * var(--px));
      opacity: 0; visibility: hidden; transition: opacity 0.4s, visibility 0s 0.4s; }
    .rh-back-icon { width: calc(18 * var(--px)); height: calc(18 * var(--px)); color: var(--mu-gold-hi); }
    .rh-back:hover, .rh-back:focus-visible { --mu-edge: var(--mu-line-hi); }

    /* Keys of the mode: bottom left, small and calm (clear of the bug-report button). */
    .rh-help { left: calc(24 * var(--px)); bottom: calc(22 * var(--px)); padding: calc(7 * var(--px)) calc(12 * var(--px));
      opacity: 0; visibility: hidden; transition: opacity 0.6s, visibility 0s 0.6s; --mu-edge: rgba(255, 229, 188, 0.12); }
    .rh-help > .mu-bg { background: color-mix(in srgb, rgba(13, 25, 39, 0.55), rgba(4, 15, 32, 0.55) var(--mu-night)); }
    .rh-keys { display: flex; flex-wrap: wrap; gap: calc(6 * var(--px)) calc(16 * var(--px)); }
    .rh-k { display: inline-flex; align-items: center; gap: calc(3 * var(--px)); font-size: calc(13 * var(--px)); color: var(--mu-ink2); }
    .rh-k em { font-style: normal; margin-left: calc(4 * var(--px)); }
    .rh-k i { font-style: normal; font-weight: 700; color: var(--mu-ink); }
    body:has(.fb-button) .rh-help { bottom: calc(22 * var(--px) + 36px); }
    body.roam-touch .rh-help { display: none; }

    /* Prompt at a beacon: bottom centre, gold. */
    .rh-prompt { left: 50%; bottom: 17vh; transform: translate(-50%, 8px); padding: calc(10 * var(--px)) calc(18 * var(--px)) calc(10 * var(--px)) calc(12 * var(--px));
      opacity: 0; visibility: hidden; transition: opacity 0.35s, transform 0.35s var(--mu-ease), visibility 0s 0.35s; --mu-edge: rgba(255, 208, 112, 0.75); white-space: nowrap; }
    .rh-prompt.is-on { opacity: 1; visibility: visible; transform: translate(-50%, 0); transition: opacity 0.35s, transform 0.35s var(--mu-ease); }
    .rh-prompt kbd { min-width: calc(26 * var(--px)); height: calc(26 * var(--px)); font-size: calc(15 * var(--px)); color: var(--mu-gold-hi); border-color: rgba(255, 208, 112, 0.8); }
    .rh-prompt-text { font: 700 calc(18 * var(--px)) / 1.1 var(--mu-display); letter-spacing: 0.01em; }
    .rh-prompt-sep { margin: 0 calc(-2 * var(--px)); font: 700 calc(18 * var(--px)) / 1 var(--mu-font); color: var(--mu-ink2); }

    /* (the pad: its buttons as big as the key caps; the left stick's arrow beside it; on a pick the ✕ only on the one in focus) */
    .rh-k .pad-g { height: calc(20 * var(--px)); vertical-align: middle; }
    .rh-st { display: inline-flex; align-items: center; gap: calc(1 * var(--px)); }
    .rh-way { flex: none; width: auto; height: calc(12 * var(--px)); color: #f0c46a; }
    body.pad-on .rh-pick:not(:focus) kbd { visibility: hidden; }
    .rh-prompt.is-soon { --mu-edge: var(--mu-line); padding-left: calc(18 * var(--px)); }
    .rh-prompt.is-soon .rh-prompt-text { font: 600 calc(16 * var(--px)) / 1.1 var(--mu-font); color: var(--mu-ink2); }
    body.roam-touch .rh-prompt kbd { display: none; }
    /* (on touch the Use button says it) */
    body.roam-touch .rh-prompt:not(.is-soon):not(.is-list) { display: none; }

    /* The E row's list (_eChoices.ts): a line each, "▸" and gold on the picked one, how to pick under it. */
    .rh > .rh-prompt.is-list { flex-direction: column; align-items: stretch; gap: calc(6 * var(--px)); padding: calc(8 * var(--px)) calc(12 * var(--px)) calc(8 * var(--px)) calc(8 * var(--px)); }
    .rh-ch { display: grid; gap: calc(2 * var(--px)); margin: 0; padding: 0; list-style: none; }
    .rh-ch-line { display: flex; align-items: center; gap: calc(8 * var(--px)); min-height: calc(32 * var(--px)); padding: 0 calc(10 * var(--px)) 0 calc(4 * var(--px));
      border-radius: calc(4 * var(--px)); color: var(--mu-ink2); max-width: calc(100vw - 56px); box-sizing: border-box; }
    .rh-ch-line[data-c] { pointer-events: auto; cursor: pointer; }
    .rh-ch-line .rh-prompt-text { font-size: calc(17 * var(--px)); overflow: hidden; text-overflow: ellipsis; }
    /* (the same size picked or not: the list never changes width as the pick moves) */
    .rh-ch-line.is-pick { color: var(--mu-gold-hi); background: rgba(255, 208, 112, 0.13); box-shadow: inset 0 0 0 1px rgba(255, 208, 112, 0.35); }
    .rh-ch-line:not(.is-pick):not(.is-note) kbd.rh-ch-e { visibility: hidden; }
    .rh-ch-line.is-note .rh-prompt-text { font: 600 calc(14 * var(--px)) / 1.2 var(--mu-font); color: var(--mu-dim); }
    .rh-ch-mark { flex: none; width: calc(12 * var(--px)); font: 700 calc(18 * var(--px)) / 1 var(--mu-font); color: var(--mu-gold-hi); }
    .rh-ch-hint { display: flex; align-items: center; gap: calc(10 * var(--px)); padding: calc(5 * var(--px)) calc(4 * var(--px)) 0; border-top: 1px solid var(--mu-line);
      font: 600 calc(12.5 * var(--px)) / 1.2 var(--mu-font); color: var(--mu-dim); }
    .rh-ch-keys { display: inline-flex; align-items: center; gap: calc(6 * var(--px)); }
    .rh-prompt .rh-ch-hint kbd { min-width: calc(20 * var(--px)); height: calc(20 * var(--px)); font-size: calc(11.5 * var(--px)); color: var(--mu-ink); border-color: var(--mu-line-hi); }
    .rh-ch-hint .pad-g { height: calc(18 * var(--px)); }
    .rh-ch-more { margin-left: auto; font-variant-numeric: tabular-nums; }
    .rh-ch-tap { display: none; }
    body.roam-touch .rh-ch-keys { display: none; }
    body.roam-touch .rh-ch-tap { display: inline; }
    body.roam-touch .rh-ch-line { min-height: 40px; }
    /* (the pad's R3 is the list's pick while it shows: not "glider ramp" then; the mini-map's caption too, ui/minimap.ts) */
    body.pad-on.e-list .rh-k-ramp { display: none; }
    /* On touch: clear of the stick (lower left), the Use and Jump buttons (lower right) and the tool bar (the right edge
       upright, the top sideways); its words wrap instead of running under them. Upright: centred left of the bar, over
       the Use button. Sideways (a phone on its side): low, just right of the stick, so he stays in view in the middle. */
    body.roam-touch .rh > .rh-prompt.is-list, body.roam-touch .rh > .rh-prompt.is-list.is-on { left: 12px; right: 76px; margin-inline: auto; width: fit-content;
      transform: none; white-space: normal; }
    body.roam-touch .rh-ch-line { max-width: none; }
    body.roam-touch .rh-ch-line .rh-prompt-text { overflow: visible; text-overflow: clip; line-height: 1.2; }
    @media (orientation: landscape) and (max-height: 500px) {
      body.roam-touch .rh > .rh-prompt.is-list, body.roam-touch .rh > .rh-prompt.is-list.is-on { left: 146px; right: 310px; bottom: 8px; margin-inline: 0; }
      body.roam-touch .rh-ch-line { min-height: 36px; }
    }
    :lang(km) .rh-ch-hint { font-size: calc(13 * var(--px)); line-height: 1.4; }
    body.roam-touch .rh-prompt { bottom: calc(150px + 4vh); }

    /* Short messages: top centre. */
    .rh-toast { left: 50%; top: 13vh; transform: translate(-50%, -6px); padding: calc(9 * var(--px)) calc(18 * var(--px)); font-weight: 600;
      opacity: 0; visibility: hidden; transition: opacity 0.5s, transform 0.5s var(--mu-ease), visibility 0s 0.5s; white-space: nowrap; }
    .rh-toast.is-on { opacity: 1; visibility: visible; transform: translate(-50%, 0); transition: opacity 0.3s, transform 0.3s var(--mu-ease); }
    /* (under the mini-map's banner while it shows: "You have arrived", then E and the glider's keys) */
    body.mm-toast-on .rh-toast { top: calc(13vh + 72 * var(--px)); }

    .rh.is-roam .rh-back, .rh.is-roam .rh-help { opacity: 1; visibility: visible; transition: opacity 0.6s 0.4s, visibility 0s; }
    .rh[data-mode='leap'] .rh-help, .rh.no-help .rh-help { opacity: 0; visibility: hidden; }
    .rh-fade { position: absolute; inset: 0; background: #05070c; opacity: 0; pointer-events: none; }

    /* (Khmer letters look smaller and stack signs above and below: map.css) */
    :lang(km) .rh-jumps h2, :lang(km) .rh-pick-name { letter-spacing: 0; line-height: 1.3; }
    :lang(km) .rh-pick-name { font-size: calc(18 * var(--px)); }
    :lang(km) .rh-pick-note { font-size: calc(13.5 * var(--px)); line-height: 1.5; }
    :lang(km) .rh-prompt-text { letter-spacing: 0; line-height: 1.3; }
    :lang(km) .rh-k { font-size: calc(14 * var(--px)); }

    @media (max-width: 639px) {
      .rh-back { left: 10px; top: 10px; }
      .rh-back kbd { display: none; }
      .rh-help { left: 10px; bottom: 10px; }
      .rh-prompt { bottom: 22vh; }
      /* (under the mini-map, and wrapping: a phone is narrow) */
      .rh-toast { top: 218px; width: max-content; max-width: calc(100vw - 40px); box-sizing: border-box; white-space: normal; text-align: center; }
      body.mm-toast-on .rh-toast { top: calc(218px + 72 * var(--px)); }
      .rh-pick { width: calc(132 * var(--px)); }
      /* (the settings open across the whole screen: Jump in steps back under them) */
      .mu-set-open ~ .rh .rh-jump { opacity: 0; visibility: hidden; pointer-events: none; }
    }
    /* (no keys to press on a touch screen) */
    @media (max-width: 639px), (hover: none) and (pointer: coarse) {
      .rh-jumps kbd { display: none; }
      .rh-jumps h2 { margin-right: calc(30 * var(--px)); }
      .rh-jumps-x { padding: calc(6 * var(--px)); }
      /* (a pad in hand on a tablet or a phone: its buttons show) */
      body.pad-on .rh-jumps kbd, body.pad-on .rh-back kbd { display: inline-grid; }
      body.pad-on .rh-jumps h2 { margin-right: calc(70 * var(--px)); }
    }
    /* (a touch screen has no Esc key: its cap goes; with a pad in hand the pad's button shows, above) */
    body.roam-touch .rh-back kbd { display: none; }
    /* A phone on its side. */
    @media (max-height: 500px) and (min-width: 640px) {
      /* (the card over his head stands where the title is: the title steps back while it is open) */
      body.rh-choosing .mu-title { opacity: 0; visibility: hidden; transition: opacity 0.2s, visibility 0s 0.2s; }
      /* (a long message wraps inside the view) */
      .rh-toast { width: max-content; max-width: calc(100vw - 40px); box-sizing: border-box; white-space: normal; text-align: center; }
      /* (touch: the tool bar runs along the top: the messages under it; Back as big as a finger) */
      body.roam-touch .rh-toast { top: 70px; }
      body.roam-touch.mm-toast-on .rh-toast { top: calc(78px + 72 * var(--px)); }
      body.roam-touch .rh-back { min-height: 40px; box-sizing: border-box; }
      /* (Jump in, over him on his ledge: a finger's height) */
      .rh-jump { min-height: 42px; box-sizing: border-box; }
    }
    /* (a small phone on its side: the tool bar along the top needs the room, so Back is its arrow alone, its words still read out) */
    @media (max-height: 500px) and (min-width: 640px) and (max-width: 720px) {
      body.roam-touch .rh-back { min-width: 40px; justify-content: center; padding-left: 0; padding-right: 0; }
      body.roam-touch .rh-back-text { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
    }
    .mu-calm ~ .rh { --mu-lift: 0px; }
    .mu-calm ~ .rh .rh-jump .mu-glow::before { animation: none; }
    .mu-calm ~ .rh .rh-jumps, .mu-calm ~ .rh .rh-pick .rh-icon { transform: none !important; }`;
  document.head.append(style);
}
