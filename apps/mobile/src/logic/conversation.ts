// Follow-up questions: the sommelier remembers the conversation, so "which is
// best with lamb?" after "a magnum of Saxum" means which of those magnums.
// Plain TypeScript, no React, so tests can import it.

import { parseAsk, type Ask, type Pick } from './tonight.ts';

/** Earlier turns sent with each follow-up (the server keeps the same number). */
export const MAX_TURNS = 5;

/** The conversation forgets itself after this long away from the screen. */
export const FORGET_AFTER_MS = 30 * 60 * 1000;

/**
 * What the whole conversation is asking for, for choosing bottles: the latest
 * question, plus whatever it leaves out from earlier ones (the dish, the size,
 * the colour, the wine named). "What about a white instead?" keeps the lamb and
 * the magnum but not the red, and not the name, since it changes the subject.
 */
export function conversationAsk(questions: string[]): Ask {
  const qs = questions.map((q) => q.trim()).filter(Boolean);
  if (!qs.length) return parseAsk('');
  const latest = parseAsk(qs[qs.length - 1]);
  const earlier = qs.slice(0, -1).reverse().map(parseAsk);
  const switched = latest.colour !== null || latest.body !== null || latest.words.length > 0;
  const ask: Ask = {
    colour: latest.colour ?? (switched ? null : (earlier.find((a) => a.colour)?.colour ?? null)),
    body: latest.body ?? (switched ? null : (earlier.find((a) => a.body)?.body ?? null)),
    foods: latest.foods.length ? latest.foods : (earlier.find((a) => a.foods.length)?.foods ?? []),
    words: switched ? latest.words : (earlier.find((a) => a.words.length)?.words ?? []),
    surprise: latest.surprise || earlier.some((a) => a.surprise),
  };
  if (latest.magnum || earlier.some((a) => a.magnum)) ask.magnum = true;
  return ask;
}

/**
 * The bottles the sommelier chooses from for a follow-up, best first: the ones
 * it just picked (so it can narrow them down), then the best matches for the
 * whole conversation, then the best for the latest question on its own.
 * `run` ranks the cellar for an ask (Tonight's recommend), with or without the chips.
 */
export function conversationPicks(opts: {
  questions: string[];
  earlierIds: string[];
  run: (ask: Ask, chips: boolean) => Pick[];
  skip?: Set<string>;
  limit: number;
}): Pick[] {
  const { questions, earlierIds, run, skip = new Set(), limit } = opts;
  const out = new Map<string, Pick>();
  const add = (p: Pick, cap: number) => {
    const id = p.item.vintageId;
    if (out.size >= cap || p.ready.excluded || skip.has(id) || out.has(id)) return;
    out.set(id, p);
  };
  if (earlierIds.length) {
    const all = new Map(run(parseAsk(''), false).map((p) => [p.item.vintageId, p]));
    for (const id of earlierIds) {
      const p = all.get(id);
      if (p) add(p, Math.min(12, limit));
    }
  }
  const followUp = questions.length > 1;
  const share = followUp ? Math.max(out.size, limit - 15) : limit;
  for (const p of run(conversationAsk(questions), true)) add(p, share);
  if (followUp) for (const p of run(parseAsk(questions[questions.length - 1]), true)) add(p, limit);
  return [...out.values()];
}

/** "id | 2015 Saxum Paderewski": how a wine is named back to the sommelier. */
export function wineLine(item: { vintageId: string; wineName: string; vintage: number | null }) {
  return `${item.vintageId} | ${item.vintage ?? 'NV'} ${item.wineName}`;
}
