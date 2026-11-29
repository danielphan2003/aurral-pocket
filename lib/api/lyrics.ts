import { api } from "./client";
import type { Lyrics, LyricsLookup } from "@/lib/types/lyrics";

/**
 * Lyrics for one track: enhanced word-synced (.ttml / .elrc), line-synced, or
 * plain. Aurral reads a Library file's own lyrics first (sidecar files, then
 * embedded tags) and then falls back to online providers. Null when it finds
 * none, and for an instrumental. Backward compatible with servers that return
 * only `{ synced, lines: [{ start?, value }] }`.
 */
export async function getLyrics(lookup: LyricsLookup): Promise<Lyrics | null> {
  const r = await api.get<{ lyrics: Lyrics | null }>("/lyrics", {
    params: lookup,
  });
  const lyrics = r.data.lyrics;
  return lyrics && lyrics.lines.length > 0 ? lyrics : null;
}
