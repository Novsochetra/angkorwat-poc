/**
 * The developer's switch on the live site (December 2026: to find on a real phone what costs frames and heat).
 *
 * `?dev=1` once turns dev on for this browser (kept in localStorage `angkor-dev`): the Dev panel (devPanel.ts) and
 * the freeze catcher (hitch.ts) show on every visit after; `?dev=0` turns it off and forgets its choices. Players
 * never see it: nothing is downloaded for it unless it is on.
 *
 * `devPick(name)` is a choice the page reads once at load (shadow reads, the leaves' sway, …): the address's value
 * first, else the Dev panel's (kept while dev is on: the panel sets it and reloads), else null.
 *
 * A module adds its own rows to the panel without touching devPanel.ts:
 * - `devChoice({ name, label, values })`: a load-time choice under "After a reload" (read it with `devPick(name)`;
 *   `values` are `[value or null for the game's own, words]`).
 * - `devSwitch({ label, get, set })`: a live switch under "Now" (no reload; not kept).
 * Both do nothing while dev is off (no cost for players).
 */

const KEY = 'angkor-dev';
const params = typeof location === 'undefined' ? new URLSearchParams() : new URLSearchParams(location.search);

function load(): Record<string, string> | null {
  try {
    const want = params.get('dev');
    if (want === '0') {
      localStorage.removeItem(KEY);
      return null;
    }
    const raw = localStorage.getItem(KEY);
    const kept = raw ? (JSON.parse(raw) as Record<string, string>) : null;
    if (want === '1' && !kept) {
      localStorage.setItem(KEY, '{}');
      return {};
    }
    return kept && typeof kept === 'object' ? kept : null;
  } catch {
    return params.get('dev') === '1' ? {} : null;
  }
}

const kept = load();

/** Dev is on for this browser (`?dev=1` once; never in a shot). */
export const DEV_ON = kept !== null && params.get('shot') !== '1';

/** A load-time choice: the address's value, else the Dev panel's kept one (dev on), else null. */
export function devPick(name: string): string | null {
  const v = params.get(name);
  if (v !== null) return v;
  return DEV_ON ? (kept?.[name] ?? null) : null;
}

/** The Dev panel's kept choice now (null: the game's own). */
export function devKept(name: string): string | null {
  return kept?.[name] ?? null;
}

/** Keep a load-time choice (null: back to the game's own) and reload so it takes effect. */
export function devKeep(name: string, value: string | null, reload = true): void {
  if (!kept) return;
  if (value === null) delete kept[name];
  else kept[name] = value;
  try {
    localStorage.setItem(KEY, JSON.stringify(kept));
  } catch {
    // (private browsing: the choice lasts this page only)
  }
  if (reload) location.reload();
}

/** Turn dev off for this browser (and forget its choices), then reload. */
export function devOff(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // (nothing kept)
  }
  const u = new URL(location.href);
  u.searchParams.delete('dev');
  location.href = u.toString();
}

/** Forget every kept choice (dev stays on), then reload. */
export function devReset(): void {
  try {
    localStorage.setItem(KEY, '{}');
  } catch {
    // (nothing kept)
  }
  location.reload();
}

/** A live switch of the Dev panel's "Now" list (devSwitch). */
export interface DevSwitch {
  label: string;
  get(): boolean;
  set(on: boolean): void;
}

/** A load-time choice of the Dev panel's "After a reload" list (devChoice): `[value | null (the game's own), words]`. */
export interface DevChoice {
  name: string;
  label: string;
  values: [string | null, string][];
}

const switches: DevSwitch[] = [];
const choices: DevChoice[] = [];

/** Add a live switch to the Dev panel (dev on only; a second with the same label replaces the first). */
export function devSwitch(s: DevSwitch): void {
  if (!DEV_ON) return;
  const k = switches.findIndex((o) => o.label === s.label);
  if (k >= 0) switches[k] = s;
  else switches.push(s);
}

/** Add a load-time choice to the Dev panel (dev on only; one per name). */
export function devChoice(c: DevChoice): void {
  if (!DEV_ON || choices.some((o) => o.name === c.name)) return;
  choices.push(c);
}

/** The registered switches and choices (devPanel.ts reads them when it draws). */
export function devRows(): { switches: readonly DevSwitch[]; choices: readonly DevChoice[] } {
  return { switches, choices };
}

/**
 * A live switch on `flag.on` (devSwitch's "Now" list), and in a shot `window.__devSwitches[name]` too: a check flips
 * it and draws the same moment again (the picture with and without, in one page: scripts and the perf helpers).
 */
export function devLive(name: string, label: string, flag: { on: boolean }): void {
  devSwitch({ label, get: () => flag.on, set: (v) => void (flag.on = v) });
  if (params.get('shot') === '1') ((window as unknown as { __devSwitches?: Record<string, { on: boolean }> }).__devSwitches ??= {})[name] = flag;
}
