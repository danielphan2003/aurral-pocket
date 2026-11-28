import { libraryIdsOf, type PlayerTrack } from "@/lib/player/track-item";
import type { LyricLine, LyricsLookup, LyricWord } from "@/lib/types/lyrics";

/**
 * What GET /lyrics is asked for a track. Null for a preview: it is a cut of
 * the song, so synced lines would land at the wrong times. The lyrics route
 * finds the file from the same Library pair as the stream route, so the
 * stream path is the source.
 */
export function lyricsLookupFor(track: PlayerTrack): LyricsLookup | null {
  if (!track.streamPath || track.isPreview) return null;
  if (!track.artist || !track.title) return null;
  return {
    artist: track.artist,
    title: track.title,
    ...(track.album && { album: track.album }),
    ...libraryIdsOf(track.streamPath),
  };
}

/** True when at least one line carries word- or syllable-level timing. */
export function hasWordTiming(lines: readonly LyricLine[]) {
  return lines.some((line) => (line.words?.length ?? 0) > 0);
}

/** True when `positionMs` falls inside a line's explicit `[start, end)` window. */
export function isLineWithinWindow(line: LyricLine, positionMs: number) {
  return (
    line.start !== undefined &&
    line.end !== undefined &&
    line.start <= positionMs &&
    positionMs < line.end
  );
}

/**
 * The primary synced line sung at `positionMs`, or -1 before the first one.
 *
 * When a background vocal (`bg: true`) overlaps an ongoing main line, or a
 * short line has already ended while an earlier line's `[start, end)` window is
 * still active, this prefers the still-active line so auto-scroll stays steady.
 */
export function activeLineIndex(
  lines: readonly LyricLine[],
  positionMs: number,
) {
  let lastStarted = -1;
  for (let index = lines.length - 1; index >= 0; index--) {
    if ((lines[index].start ?? 0) <= positionMs) {
      lastStarted = index;
      break;
    }
  }
  if (lastStarted === -1) return -1;

  const current = lines[lastStarted];

  // If a background vocal started while an earlier main line is still singing,
  // keep the main line as the primary active anchor.
  if (current.bg) {
    for (let index = lastStarted - 1; index >= 0; index--) {
      if (!lines[index].bg && isLineWithinWindow(lines[index], positionMs)) {
        return index;
      }
    }
  }

  // If the latest started line has already finished, fall back to an earlier
  // line whose window is still open (preferring non-bg lines over bg lines).
  if (current.end !== undefined && positionMs >= current.end) {
    let fallbackBg = -1;
    for (let index = lastStarted - 1; index >= 0; index--) {
      if (!isLineWithinWindow(lines[index], positionMs)) continue;
      if (!lines[index].bg) return index;
      if (fallbackBg === -1) fallbackBg = index;
    }
    if (fallbackBg !== -1) return fallbackBg;
  }

  return lastStarted;
}

/**
 * Index of the word being sung at `positionMs`, or -1 before the first word,
 * during an inter-word gap, or after the last word has ended.
 */
export function activeWordIndex(
  words: readonly LyricWord[],
  positionMs: number,
) {
  for (let index = words.length - 1; index >= 0; index--) {
    const word = words[index];
    if (positionMs < word.start) continue;
    if (word.end > word.start) {
      if (positionMs < word.end) return index;
    } else {
      const nextStart = words[index + 1]?.start;
      if (nextStart === undefined || positionMs < nextStart) {
        return index;
      }
    }
  }
  return -1;
}

/** Normalized 0..1 sing-through progress for a single timed word. */
export function wordProgress(word: LyricWord, positionMs: number) {
  if (positionMs < word.start) return 0;
  if (word.end <= word.start || positionMs >= word.end) return 1;
  return (positionMs - word.start) / (word.end - word.start);
}

/**
 * The primary voice id when a song has two or more distinct vocal agents, or
 * null for solo / unattributed lyrics. Prefers the first non-background line's
 * agent so intro ad-libs do not invert duet alignment.
 */
export function primaryAgentOf(lines: readonly LyricLine[]) {
  let primary: string | null = null;
  let firstAny: string | null = null;
  let hasMultiple = false;

  for (const line of lines) {
    const id = line.agent?.trim();
    if (!id) continue;
    if (firstAny === null) {
      firstAny = id;
    } else if (id !== firstAny) {
      hasMultiple = true;
    }
    if (primary === null && !line.bg) {
      primary = id;
    }
  }

  if (!hasMultiple) return null;
  return primary ?? firstAny;
}

/**
 * True when `lines` represent a multi-voice duet and `agent` belongs to a
 * secondary voice (aligned to the opposite side from the primary voice).
 */
export function isSecondaryAgent(
  lines: readonly LyricLine[],
  agent: string | undefined,
) {
  const id = agent?.trim();
  if (!id) return false;
  const primary = primaryAgentOf(lines);
  return primary !== null && id !== primary;
}
