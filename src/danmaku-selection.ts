import { DANMAKU_WHOLE_WORK_KEY } from './apis/danmu-api';
import type { Danmaku } from './models';

/** The danmaku list chosen for one episode, plus which payload key supplied it. */
export interface DanmakuSelection {
  /** Selected, filtered, and stably sorted danmaku. */
  items: Danmaku[];
  /** The payload key that was used, or null when nothing matched. */
  key: string | null;
  /** True when `key` came from the pre-2.0.0 compatibility fallbacks. */
  usedLegacyFallback: boolean;
}

export interface SelectDanmakuOptions {
  /** 0 requests the work as a whole. */
  episodeNumber: number;
  allowLegacyKeyFallback?: boolean;
}

/**
 * Selects the current episode's danmaku from a `/api/danmu/get` payload.
 *
 * Mirrors the player: a non-zero `episodeNumber` accepts only that numeric key
 * and never falls back to another episode. A whole-work request (`0`) prefers
 * the named whole-work key, then, only when `allowLegacyKeyFallback` is set,
 * the old `0` / `1` keys and finally a single-entry payload keyed by title.
 *
 * Selected entries drop blank text, non-finite times, and negative times, then
 * sort by time while preserving the original order of equal times.
 */
export function selectDanmaku(
  payload: Record<string, Danmaku[]>,
  options: SelectDanmakuOptions,
): DanmakuSelection {
  const { episodeNumber, allowLegacyKeyFallback = false } = options;

  if (episodeNumber !== 0) {
    const key = String(episodeNumber);
    const selected = payload[key];
    return {
      items: normalizeAndSort(selected ?? []),
      key: selected === undefined ? null : key,
      usedLegacyFallback: false,
    };
  }

  const wholeWork = payload[DANMAKU_WHOLE_WORK_KEY];
  if (wholeWork !== undefined) {
    return {
      items: normalizeAndSort(wholeWork),
      key: DANMAKU_WHOLE_WORK_KEY,
      usedLegacyFallback: false,
    };
  }

  if (!allowLegacyKeyFallback) {
    return { items: [], key: null, usedLegacyFallback: false };
  }

  for (const legacyKey of ['0', '1']) {
    const byEpisode = payload[legacyKey];
    if (byEpisode !== undefined && byEpisode.length > 0) {
      return {
        items: normalizeAndSort(byEpisode),
        key: legacyKey,
        usedLegacyFallback: true,
      };
    }
  }

  const entries = Object.entries(payload);
  if (entries.length === 1) {
    const [key, items] = entries[0]!;
    return {
      items: normalizeAndSort(items),
      key,
      usedLegacyFallback: true,
    };
  }

  return { items: [], key: null, usedLegacyFallback: false };
}

function normalizeAndSort(items: Iterable<Danmaku>): Danmaku[] {
  const indexed: { danmaku: Danmaku; index: number }[] = [];
  let index = 0;
  for (const danmaku of items) {
    if (
      danmaku.text.trim().length > 0 &&
      Number.isFinite(danmaku.time) &&
      danmaku.time >= 0
    ) {
      indexed.push({ danmaku, index });
    }
    index++;
  }
  indexed.sort((left, right) => {
    const byTime = left.danmaku.time - right.danmaku.time;
    return byTime !== 0 ? byTime : left.index - right.index;
  });
  return indexed.map((entry) => entry.danmaku);
}
