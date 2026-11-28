import { useEffect, useRef, useState } from "react";
import { activeLineIndex } from "@/lib/player/lyrics";
import {
  currentPosition,
  onProgress,
  usePlaybackState,
} from "@/lib/player/player";
import type { LyricLine } from "@/lib/types/lyrics";

/** Cadence for line-synced lyrics between the engine's once-a-second reports. */
export const TICK_MS = 250;
/** Higher-resolution cadence for word-by-word karaoke lyrics while playing. */
export const ENHANCED_TICK_MS = 50;
/**
 * The engine reports once a second, and the clock runs on from the last
 * report. Capped, so a stream that stalls while still "playing" can't run the
 * lines ahead of the sound.
 */
const MAX_RUN_ON_MS = 1500;

type Clock = { trackId: string; ms: number; at: number; running: boolean };

export type LyricPlaybackPosition = {
  active: number;
  positionMs: number;
};

function readClock(clock: Clock, now: number) {
  if (!clock.running) return clock.ms;
  return clock.ms + Math.min(now - clock.at, MAX_RUN_ON_MS);
}

/**
 * Tracks the active lyric line and interpolated playback position in ms.
 *
 * Uses a 250ms tick for line-synced lyrics (and only re-renders when the active
 * line changes) to keep battery impact minimal, switching to a 50ms tick when
 * `enhanced` word-by-word lyrics are playing.
 */
export function useLyricPlaybackPosition(
  trackId: string,
  lines: readonly LyricLine[],
  enhanced = false,
): LyricPlaybackPosition {
  const running = usePlaybackState() === "playing";
  // Right from the first render, so a view opened mid-song starts on the line.
  const [state, setState] = useState<LyricPlaybackPosition>(() => {
    const positionMs = currentPosition() * 1000;
    return {
      active: activeLineIndex(lines, positionMs),
      positionMs,
    };
  });
  const clock = useRef<Clock | null>(null);

  useEffect(() => {
    const now = Date.now();
    const last = clock.current;
    // A pause stops the clock where it had got to, not at the last report.
    clock.current =
      last?.trackId === trackId
        ? { trackId, ms: readClock(last, now), at: now, running }
        : { trackId, ms: currentPosition() * 1000, at: now, running };

    const update = () => {
      if (!clock.current) return;
      const nextPositionMs = readClock(clock.current, Date.now());
      const nextActive = activeLineIndex(lines, nextPositionMs);
      setState((prev) => {
        if (!enhanced) {
          return prev.active === nextActive
            ? prev
            : { active: nextActive, positionMs: nextPositionMs };
        }
        return prev.active === nextActive && prev.positionMs === nextPositionMs
          ? prev
          : { active: nextActive, positionMs: nextPositionMs };
      });
    };

    const unsubscribe = onProgress((progress) => {
      if (progress.track.id !== trackId) return;
      clock.current = {
        trackId,
        ms: progress.position * 1000,
        at: Date.now(),
        running,
      };
      update();
    });
    update();
    const tickMs = enhanced ? ENHANCED_TICK_MS : TICK_MS;
    const timer = running ? setInterval(update, tickMs) : null;
    return () => {
      unsubscribe();
      if (timer) clearInterval(timer);
    };
  }, [enhanced, lines, running, trackId]);

  return state;
}

/** The synced line being sung, following playback. -1 before the first line. */
export function useActiveLyricLine(
  trackId: string,
  lines: readonly LyricLine[],
) {
  return useLyricPlaybackPosition(trackId, lines, false).active;
}
