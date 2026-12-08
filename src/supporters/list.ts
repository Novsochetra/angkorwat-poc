import type { Lang } from '../map/types.ts';

/**
 * The supporters the game thanks on its About page (map/ui/ui.ts
 * `supportersHtml`). They give to the platform, Khmer Arcade, not to one
 * game, so this is **the arcade's own list**: `api/supporters` of the
 * `fighting-games` repository, the one its supporters page shows and Steel &
 * Dust's credits roll. A supporter types their name there
 * (`ARCADE_SUPPORTERS_PAGE`: Become a supporter); nothing is kept in this
 * repository.
 *
 * The arcade's API answers only its own pages (another site's page gets a
 * 403), so the game's page cannot read it: the build reads it instead and
 * writes `supporters.json` beside the game (vitePlugin.ts), which the page
 * fetches (map/ui/supporters.ts). Plain logic here, shared by both.
 */
export const ARCADE_SUPPORTERS_API = 'https://khmerarcade.games/api/supporters';
export const ARCADE_SUPPORTERS_PAGE = 'https://khmerarcade.games/supporters/';
/** The copy of the list the build writes beside the game, and the dev server answers. */
export const SUPPORTERS_FILE = 'supporters.json';

export type TierId = 'diamond' | 'gold' | 'silver' | 'bronze';

/**
 * The tiers, highest first. The arcade's API names each gift's tier; `min`
 * (US dollars, the arcade's own steps) only places a gift that comes without
 * one.
 */
export const TIERS: { id: TierId; min: number; name: Record<Lang, string> }[] = [
  { id: 'diamond', min: 25, name: { km: 'ពេជ្រ', en: 'Diamond' } },
  { id: 'gold', min: 10, name: { km: 'មាស', en: 'Gold' } },
  { id: 'silver', min: 5, name: { km: 'ប្រាក់', en: 'Silver' } },
  { id: 'bronze', min: 0, name: { km: 'សំរិទ្ធ', en: 'Bronze' } },
];

/** One gift: the name as its giver typed it ('' for none), US dollars, the day (ISO, '' unknown). */
export interface Gift {
  name: string;
  amount: number;
  tier: TierId;
  date: string;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The gifts of an answer of the arcade's API (or of `supporters.json`), only
 * what the game shows of each (never its message); null when it is not a
 * list at all.
 */
export function readSupporters(json: unknown): Gift[] | null {
  const list = (json as { supporters?: unknown } | null)?.supporters;
  if (!Array.isArray(list)) return null;
  const gifts: Gift[] = [];
  for (const entry of list as { name?: unknown; amount?: unknown; tier?: unknown; date?: unknown }[]) {
    const amount = Number(entry?.amount);
    if (!Number.isFinite(amount) || amount <= 0) continue;
    const named = TIERS.find((tier) => tier.id === entry.tier);
    gifts.push({
      name: typeof entry.name === 'string' ? entry.name.replace(/\s+/g, ' ').trim() : '',
      amount,
      tier: (named ?? TIERS.find((tier) => amount >= tier.min) ?? TIERS[TIERS.length - 1]).id,
      date: typeof entry.date === 'string' && DAY.test(entry.date) ? entry.date : '',
    });
  }
  return gifts;
}

export interface SupporterGroup {
  tier: TierId;
  /** Their names: who gave most first, then who gave first. */
  names: string[];
  /** Gifts of this tier made without a name. */
  anonymous: number;
}

/**
 * The supporters by tier, highest first; tiers nobody is in are left out. A
 * supporter who gave more than once is named once, under the highest tier
 * one of their gifts reached, placed by all they gave (as Steel & Dust's
 * credits do).
 */
export function supporterGroups(gifts: readonly Gift[]): SupporterGroup[] {
  const rankOf = (tier: TierId) => TIERS.findIndex((t) => t.id === tier);
  const people = new Map<string, { name: string; cents: number; rank: number; date: string }>();
  const anonymous = TIERS.map(() => 0);
  for (const gift of gifts) {
    const rank = rankOf(gift.tier);
    // (in cents, so 0.1 + 0.2 places as 0.30)
    const cents = Math.round(gift.amount * 100);
    if (!gift.name) {
      anonymous[rank]++;
      continue;
    }
    const kept = people.get(gift.name);
    if (kept) {
      kept.cents += cents;
      kept.rank = Math.min(kept.rank, rank);
      if (gift.date && (!kept.date || gift.date < kept.date)) kept.date = gift.date;
    } else people.set(gift.name, { name: gift.name, cents, rank, date: gift.date });
  }
  const all = [...people.values()];
  return TIERS.map((tier, rank) => ({
    tier: tier.id,
    names: all
      .filter((p) => p.rank === rank)
      .sort((a, b) => b.cents - a.cents || a.date.localeCompare(b.date) || a.name.localeCompare(b.name))
      .map((p) => p.name),
    anonymous: anonymous[rank],
  })).filter((g) => g.names.length > 0 || g.anonymous > 0);
}
