import type { Lang } from '../types';

/**
 * The supporters of Morodok Angkor: the people who bought this game a coffee
 * (credits.ts `SUPPORT_URL`), thanked by name on the About page under
 * "Supporters" (ui.ts `fillAbout`), grouped by the tier of their gift.
 *
 * This game's own list: the arcade's (khmerarcade.games/supporters, which
 * Steel & Dust's credits read) holds the gifts made to the arcade. The tiers
 * start at the same amounts as the arcade's, so a gift is called the same
 * thing in both.
 *
 * **A new supporter is a line in `SUPPORTERS`**: the name as they wrote it
 * with their coffee (any letters, Khmer too; `''` for a gift without a name,
 * which is only counted in its tier) and what they gave in US dollars. The
 * amount is never shown: it picks the tier and the order.
 *
 * Shots: `supporters=demo` shows a made-up list with every tier,
 * `supporters=0` none ("Be the first name here").
 */
export interface Supporter {
  name: string;
  /** US dollars. */
  amount: number;
}

export const SUPPORTERS: Supporter[] = [{ name: 'Kevin@SKAI Technology', amount: 10 }];

export type TierId = 'diamond' | 'gold' | 'silver' | 'bronze';

/** The tiers, highest first; a gift of `min` dollars or more is in it (the arcade's steps: its `supporters/tiers.js`). */
export const TIERS: { id: TierId; min: number; name: Record<Lang, string> }[] = [
  { id: 'diamond', min: 25, name: { km: 'ពេជ្រ', en: 'Diamond' } },
  { id: 'gold', min: 10, name: { km: 'មាស', en: 'Gold' } },
  { id: 'silver', min: 5, name: { km: 'ប្រាក់', en: 'Silver' } },
  { id: 'bronze', min: 0, name: { km: 'សំរិទ្ធ', en: 'Bronze' } },
];

/** A tier's place in `TIERS` (0 the highest) for a gift of that many dollars. */
const tierRank = (amount: number): number => {
  const i = TIERS.findIndex((tier) => amount >= tier.min);
  return i < 0 ? TIERS.length - 1 : i;
};

export interface SupporterGroup {
  tier: TierId;
  /** Their names, who gave most first. */
  names: string[];
  /** Gifts of this tier made without a name. */
  anonymous: number;
}

/**
 * The supporters by tier, highest first; tiers nobody is in are left out. A
 * supporter who gave more than once is named once, under the highest tier
 * one of their gifts reached, placed by all they gave (as Steel & Dust's
 * credits do); who gave the same stay in the list's order.
 */
export function supporterGroups(list: readonly Supporter[] = SUPPORTERS): SupporterGroup[] {
  const people = new Map<string, { name: string; total: number; rank: number }>();
  const anonymous = TIERS.map(() => 0);
  for (const gift of list) {
    if (!Number.isFinite(gift.amount) || gift.amount <= 0) continue;
    const name = gift.name.trim().replace(/\s+/g, ' ');
    const rank = tierRank(gift.amount);
    if (!name) {
      anonymous[rank]++;
      continue;
    }
    const kept = people.get(name);
    if (kept) {
      kept.total += gift.amount;
      kept.rank = Math.min(kept.rank, rank);
    } else people.set(name, { name, total: gift.amount, rank });
  }
  const all = [...people.values()];
  return TIERS.map((tier, rank) => ({
    tier: tier.id,
    // (a stable sort: the same total keeps the list's order)
    names: all
      .filter((p) => p.rank === rank)
      .sort((a, b) => b.total - a.total)
      .map((p) => p.name),
    anonymous: anonymous[rank],
  })).filter((g) => g.names.length > 0 || g.anonymous > 0);
}

/** A made-up list for a shot (`supporters=demo`): every tier, a Khmer name, a long name, gifts without a name. */
export const DEMO_SUPPORTERS: Supporter[] = [
  { name: 'Kevin@SKAI Technology', amount: 10 },
  { name: 'សុខ វណ្ណា', amount: 30 },
  { name: 'Dara', amount: 25 },
  { name: 'A supporter with a very long name to see the line wrap', amount: 12 },
  { name: 'Sophea', amount: 5 },
  { name: 'Sophea', amount: 6 },
  { name: '', amount: 5 },
  { name: 'Bopha', amount: 2 },
  { name: '', amount: 1 },
  { name: '', amount: 3 },
];
