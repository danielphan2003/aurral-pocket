/** One timed word or syllable within an enhanced lyric line. */
export type LyricWord = {
  start: number;
  end: number;
  value: string;
};

/**
 * One line of lyrics. `start` and `end` are in milliseconds and are set only on
 * synced lyrics. A blank `value` is a gap between sung lines.
 */
export type LyricLine = {
  start?: number;
  end?: number;
  value: string;
  words?: LyricWord[];
  translation?: string;
  pronunciation?: string;
  agent?: string;
  bg?: boolean;
};

export type Lyrics = {
  synced: boolean;
  enhanced?: boolean;
  lang?: string;
  lines: LyricLine[];
};

/** The query GET /lyrics takes. Every value goes on the wire as a string. */
export type LyricsLookup = {
  artist: string;
  title: string;
  album?: string;
  /** Sent with `libraryTrackId`, so Aurral can read the file's own lyrics. */
  libraryAlbumId?: string;
  libraryTrackId?: string;
};
