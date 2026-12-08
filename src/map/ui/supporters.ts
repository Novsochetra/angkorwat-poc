import { SUPPORTERS_FILE, readSupporters, type Gift } from '../../supporters/list';

/**
 * The supporters' feed of the About page (ui.ts `supportersHtml`): the
 * arcade's list (src/supporters/list.ts), fetched once when the settings
 * first open, from `supporters.json` beside the game (the copy the build
 * wrote: src/supporters/vitePlugin.ts).
 *
 * `VITE_SUPPORTERS_URL` (.env) names an address to read first, live: the
 * arcade's API, once its server lets the game's site read it (today another
 * site's page gets a 403 there). Empty: only the build's copy.
 *
 * `gifts` stays null until a list is in, and when none could be read: the
 * page then thanks everyone, without names.
 *
 * Shots load nothing: `supporters=demo` shows a made-up list (every tier, a
 * Khmer name, a long name, gifts without a name), `supporters=0` an empty
 * one, `supporters=live` reads the real one.
 */
export interface SupportersFeed {
  gifts: Gift[] | null;
  /** Read the list (once); `changed` is called if one came in. */
  load(changed: () => void): void;
}

const DEMO: Gift[] = [
  { name: 'សុខ វណ្ណា', amount: 30, tier: 'diamond', date: '2026-11-02' },
  { name: 'Dara', amount: 25, tier: 'diamond', date: '2026-11-05' },
  { name: 'A supporter with a very long name to see the line wrap', amount: 12, tier: 'gold', date: '2026-11-06' },
  { name: 'Kevin@SKAI Technology', amount: 10, tier: 'gold', date: '2026-12-08' },
  { name: 'Sophea', amount: 5, tier: 'silver', date: '2026-11-07' },
  { name: 'Sophea', amount: 6, tier: 'silver', date: '2026-11-09' },
  { name: 'Kanha Tor', amount: 5, tier: 'silver', date: '2026-10-26' },
  { name: 'Vannakpanha Mao', amount: 5, tier: 'silver', date: '2026-10-27' },
  { name: '', amount: 5, tier: 'silver', date: '2026-11-10' },
  { name: 'Bopha', amount: 2, tier: 'bronze', date: '2026-11-11' },
  { name: 'ចាន់ សុភា', amount: 1, tier: 'bronze', date: '2026-11-12' },
  { name: 'Tith Sothea', amount: 3, tier: 'bronze', date: '2026-10-27' },
  { name: 'VD King シ', amount: 0.12, tier: 'bronze', date: '2026-11-03' },
  { name: '<b>Not markup</b>', amount: 1, tier: 'bronze', date: '2026-11-13' },
  { name: '', amount: 1, tier: 'bronze', date: '2026-11-14' },
  { name: '', amount: 3, tier: 'bronze', date: '2026-11-15' },
];

export function createSupportersFeed(params: URLSearchParams): SupportersFeed {
  const pick = params.get('supporters');
  const fixed = pick === 'demo' ? DEMO : pick === '0' ? [] : null;
  const live = ((import.meta.env.VITE_SUPPORTERS_URL as string | undefined) ?? '').trim();
  const idle = fixed !== null || (params.get('shot') === '1' && pick !== 'live');
  let asked = false;

  async function read(url: string): Promise<Gift[] | null> {
    try {
      const response = await fetch(url, { headers: { Accept: 'application/json' }, cache: 'no-cache' });
      return response.ok ? readSupporters(await response.json()) : null;
    } catch {
      // (offline, or not JSON: a host that answers its page for a file it lacks)
      return null;
    }
  }

  const feed: SupportersFeed = {
    gifts: fixed,
    load(changed) {
      if (asked || idle) return;
      asked = true;
      void (async () => {
        const gifts = (live && (await read(live))) || (await read(new URL(SUPPORTERS_FILE, document.baseURI).href));
        if (!gifts) {
          // (asked again the next time the settings open)
          asked = false;
          return;
        }
        feed.gifts = gifts;
        changed();
      })();
    },
  };
  return feed;
}
