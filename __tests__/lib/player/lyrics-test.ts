import {
  activeLineIndex,
  activeWordIndex,
  hasWordTiming,
  isLineWithinWindow,
  isSecondaryAgent,
  lyricsLookupFor,
  primaryAgentOf,
  wordProgress,
} from "@/lib/player/lyrics";
import type { PlayerTrack } from "@/lib/player/track-item";
import type { LyricLine, LyricWord } from "@/lib/types/lyrics";

const libraryTrack: PlayerTrack = {
  id: "7",
  title: "Kid A",
  artist: "Radiohead",
  album: "Kid A",
  duration: 0,
  url: "https://test.example/api/library/stream/4/7",
  artwork: null,
  streamPath: "/library/stream/4/7",
  coverPath: null,
  trackMbid: null,
  artistMbid: null,
  albumMbid: null,
  favorite: null,
};

describe("lyricsLookupFor", () => {
  it("sends a Library track's album and track ids, so Aurral can read the file's own lyrics", () => {
    expect(lyricsLookupFor(libraryTrack)).toEqual({
      artist: "Radiohead",
      title: "Kid A",
      album: "Kid A",
      libraryAlbumId: "4",
      libraryTrackId: "7",
    });
  });

  it("asks by name alone for a playlist download, and leaves off an empty album", () => {
    expect(
      lyricsLookupFor({
        ...libraryTrack,
        album: "",
        streamPath: "/playlists/stream/job-1",
      }),
    ).toEqual({ artist: "Radiohead", title: "Kid A" });
  });

  it.each([
    ["a search preview clip", { streamPath: null }],
    ["a saved job's remote preview", { isPreview: true }],
  ])("asks nothing for %s, whose times don't match the song", (_, change) => {
    expect(lyricsLookupFor({ ...libraryTrack, ...change })).toBeNull();
  });
});

describe("hasWordTiming", () => {
  it("detects when any line carries timed words", () => {
    expect(hasWordTiming([{ start: 1000, value: "Plain synced" }])).toBe(false);
    expect(
      hasWordTiming([{ start: 1000, value: "Empty words", words: [] }]),
    ).toBe(false);
    expect(
      hasWordTiming([
        { start: 1000, value: "No words" },
        {
          start: 2000,
          value: "Timed",
          words: [{ start: 2000, end: 2500, value: "Timed" }],
        },
      ]),
    ).toBe(true);
  });
});

describe("isLineWithinWindow", () => {
  const timedLine: LyricLine = { start: 1000, end: 3000, value: "Hello" };

  it("checks [start, end) inclusively on start and exclusively on end", () => {
    expect(isLineWithinWindow(timedLine, 999)).toBe(false);
    expect(isLineWithinWindow(timedLine, 1000)).toBe(true);
    expect(isLineWithinWindow(timedLine, 2999)).toBe(true);
    expect(isLineWithinWindow(timedLine, 3000)).toBe(false);
  });

  it("returns false when start or end is missing", () => {
    expect(isLineWithinWindow({ start: 1000, value: "Open" }, 1500)).toBe(
      false,
    );
    expect(isLineWithinWindow({ value: "Plain" }, 1500)).toBe(false);
  });
});

describe("activeLineIndex", () => {
  const lines = [
    { start: 10_000, value: "first" },
    { start: 15_000, value: "" },
    { start: 20_000, value: "second" },
  ];

  it.each([
    [9_999, -1],
    [10_000, 0],
    [17_500, 1],
    [600_000, 2],
  ])("at %i ms marks line %i", (positionMs, expected) => {
    expect(activeLineIndex(lines, positionMs)).toBe(expected);
  });

  it("keeps an ongoing main line active when a background vocal overlaps it", () => {
    const overlapping: LyricLine[] = [
      { start: 10_000, end: 18_000, value: "Main line" },
      { start: 12_000, end: 14_000, value: "(ooh)", bg: true },
      { start: 19_000, end: 22_000, value: "(echo)", bg: true },
    ];

    expect(activeLineIndex(overlapping, 11_000)).toBe(0);
    expect(activeLineIndex(overlapping, 13_000)).toBe(0);
    expect(activeLineIndex(overlapping, 15_000)).toBe(0);
    expect(activeLineIndex(overlapping, 20_000)).toBe(2);
  });

  it("returns to an earlier still-active line after a shorter overlapping line ends", () => {
    const duetOverlap: LyricLine[] = [
      { start: 10_000, end: 20_000, value: "Long sustained line", agent: "v1" },
      { start: 12_000, end: 14_000, value: "Quick reply", agent: "v2" },
    ];

    expect(activeLineIndex(duetOverlap, 13_000)).toBe(1);
    expect(activeLineIndex(duetOverlap, 15_000)).toBe(0);
    expect(activeLineIndex(duetOverlap, 22_000)).toBe(1);
  });
});

describe("activeWordIndex", () => {
  const words: LyricWord[] = [
    { start: 1000, end: 1500, value: "Hello " },
    { start: 1500, end: 2000, value: "bright " },
    { start: 2400, end: 3000, value: "world" },
  ];

  it.each([
    [999, -1],
    [1000, 0],
    [1499, 0],
    [1500, 1],
    [1999, 1],
    [2200, -1],
    [2400, 2],
    [2999, 2],
    [3000, -1],
  ])("at %i ms returns word index %i", (positionMs, expected) => {
    expect(activeWordIndex(words, positionMs)).toBe(expected);
  });

  it("handles empty and zero-duration word timings", () => {
    expect(activeWordIndex([], 1000)).toBe(-1);

    const instant: LyricWord[] = [
      { start: 1000, end: 1000, value: "One " },
      { start: 1500, end: 1500, value: "two" },
    ];
    expect(activeWordIndex(instant, 900)).toBe(-1);
    expect(activeWordIndex(instant, 1000)).toBe(0);
    expect(activeWordIndex(instant, 1499)).toBe(0);
    expect(activeWordIndex(instant, 1500)).toBe(1);
    expect(activeWordIndex(instant, 2500)).toBe(1);
  });
});

describe("wordProgress", () => {
  const word: LyricWord = { start: 1000, end: 2000, value: "shine" };

  it("clamps progress between 0 and 1 across the word window", () => {
    expect(wordProgress(word, 500)).toBe(0);
    expect(wordProgress(word, 1000)).toBe(0);
    expect(wordProgress(word, 1250)).toBe(0.25);
    expect(wordProgress(word, 1500)).toBe(0.5);
    expect(wordProgress(word, 2000)).toBe(1);
    expect(wordProgress(word, 2500)).toBe(1);
  });

  it("handles zero-duration words without NaN", () => {
    const instant: LyricWord = { start: 1000, end: 1000, value: "now" };
    expect(wordProgress(instant, 999)).toBe(0);
    expect(wordProgress(instant, 1000)).toBe(1);
    expect(wordProgress(instant, 1500)).toBe(1);
  });
});

describe("isSecondaryAgent and primaryAgentOf", () => {
  it("returns false for solo or unattributed lyrics", () => {
    const solo: LyricLine[] = [
      { start: 1000, value: "Line 1", agent: "v1" },
      { start: 2000, value: "Line 2", agent: "v1" },
      { start: 3000, value: "Line 3" },
    ];
    expect(primaryAgentOf(solo)).toBeNull();
    expect(isSecondaryAgent(solo, "v1")).toBe(false);
    expect(isSecondaryAgent(solo, undefined)).toBe(false);
  });

  it("identifies secondary voices in multi-voice duets", () => {
    const duet: LyricLine[] = [
      { start: 1000, value: "Lead line", agent: "v1" },
      { start: 2000, value: "Answer line", agent: "v2" },
      { start: 3000, value: "Chorus", agent: "v3" },
      { start: 4000, value: "Unattributed" },
    ];
    expect(primaryAgentOf(duet)).toBe("v1");
    expect(isSecondaryAgent(duet, "v1")).toBe(false);
    expect(isSecondaryAgent(duet, "v2")).toBe(true);
    expect(isSecondaryAgent(duet, "v3")).toBe(true);
    expect(isSecondaryAgent(duet, undefined)).toBe(false);
  });

  it("prefers the first non-background agent as primary when an intro ad-lib comes first", () => {
    const introBg: LyricLine[] = [
      { start: 500, value: "(yeah)", agent: "v2", bg: true },
      { start: 1000, value: "Main verse", agent: "v1" },
      { start: 2000, value: "Second verse", agent: "v2" },
    ];
    expect(primaryAgentOf(introBg)).toBe("v1");
    expect(isSecondaryAgent(introBg, "v1")).toBe(false);
    expect(isSecondaryAgent(introBg, "v2")).toBe(true);
  });
});
