import type { Plugin } from 'vite';
import { ARCADE_SUPPORTERS_API, SUPPORTERS_FILE, readSupporters, type Gift } from './list.ts';

/**
 * The arcade's supporters for the game's About page (list.ts): read from the
 * arcade's API here, outside a browser, since the API refuses another site's
 * page.
 *
 * - **Build:** the list as it is when the site is built is written to
 *   `supporters.json` beside the game: name, amount, tier and day of each
 *   gift, never its message. A new supporter shows after the next build.
 *   If the arcade cannot be reached the build goes on with a warning and a
 *   file that holds no list (the page then thanks everyone).
 * - **Dev server:** `/supporters.json` answers the arcade's list as it is
 *   now (asked again after a minute).
 */
export function supportersPlugin(api = ARCADE_SUPPORTERS_API): Plugin {
  async function read(): Promise<Gift[] | null> {
    const response = await fetch(api, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(10_000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const gifts = readSupporters(await response.json());
    if (!gifts) throw new Error('not a list of supporters');
    return gifts;
  }
  const body = (gifts: Gift[] | null) => JSON.stringify({ supporters: gifts });
  let kept: { at: number; gifts: Gift[] } | null = null;
  return {
    name: 'angkor-supporters',
    configureServer(server) {
      server.middlewares.use(`/${SUPPORTERS_FILE}`, (_req, res) => {
        const send = (gifts: Gift[] | null) => {
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          res.end(body(gifts));
        };
        if (kept && Date.now() - kept.at < 60_000) return send(kept.gifts);
        read().then(
          (gifts) => {
            kept = { at: Date.now(), gifts: gifts! };
            send(gifts);
          },
          (e: Error) => {
            server.config.logger.warn(`[supporters] ${api}: ${e.message}`);
            // (the list read before, if any: better than none)
            send(kept?.gifts ?? null);
          },
        );
      });
    },
    async generateBundle() {
      let gifts: Gift[] | null = null;
      try {
        gifts = await read();
      } catch (e) {
        this.warn(`[supporters] ${api} could not be read (${(e as Error).message}): the About page thanks everyone, no names`);
      }
      this.emitFile({ type: 'asset', fileName: SUPPORTERS_FILE, source: body(gifts) });
    },
  };
}
