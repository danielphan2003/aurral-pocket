import { useCallback, useEffect, useMemo, useRef } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text as RNText,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
  type ScrollViewInstance,
} from "react-native";
import Animated, { useReducedMotion } from "react-native-reanimated";
import { usePlayerColors } from "@/components/player/player-colors";
import { Text } from "@/components/ui/Text";
import { Fonts } from "@/constants/theme";
import { useLyricPlaybackPosition } from "@/hooks/player/use-active-lyric-line";
import {
  activeWordIndex,
  hasWordTiming,
  isLineWithinWindow,
  primaryAgentOf,
  wordProgress,
} from "@/lib/player/lyrics";
import { seekTo } from "@/lib/player/player";
import type { LyricLine, Lyrics, LyricWord } from "@/lib/types/lyrics";

const GUTTER = 16;
/** Where the sung line sits, as a share of the view's height from the top. */
const LINE_ANCHOR = 0.3;
/** How long after a scroll by hand the view goes back to the sung line. */
const FOLLOW_RESUME_MS = 3000;
const INACTIVE_OPACITY = 0.35;
const BG_ACTIVE_OPACITY = 0.9;
const UPCOMING_WORD_OPACITY = 0.42;
const ACTIVE_WORD_BASE_OPACITY = 0.78;
const LINE_FADE = {
  transitionProperty: "opacity",
  transitionDuration: 250,
  transitionTimingFunction: "ease-out",
} as const;

function secondaryTrackOf(line: LyricLine) {
  return line.translation || line.pronunciation || null;
}

/** `lyrics` is null while they load. */
export function LyricsView({
  trackId,
  lyrics,
}: {
  trackId: string;
  lyrics: Lyrics | null;
}) {
  const colors = usePlayerColors();
  if (!lyrics) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator
          color={colors.subtle}
          accessibilityLabel="Loading lyrics"
        />
      </View>
    );
  }
  if (!lyrics.synced) {
    return <PlainLyrics lines={lyrics.lines} />;
  }
  const enhanced = Boolean(lyrics.enhanced) || hasWordTiming(lyrics.lines);
  return (
    <SyncedLyrics trackId={trackId} lines={lyrics.lines} enhanced={enhanced} />
  );
}

/** Unsynced lyrics, preserving single-block text when no extra tracks exist. */
function PlainLyrics({ lines }: { lines: LyricLine[] }) {
  const colors = usePlayerColors();
  const primaryAgent = useMemo(() => primaryAgentOf(lines), [lines]);
  const hasRichLines = useMemo(
    () =>
      primaryAgent !== null ||
      lines.some((line) => Boolean(secondaryTrackOf(line) || line.bg)),
    [lines, primaryAgent],
  );

  if (!hasRichLines) {
    return (
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
        <Text style={[styles.plainText, { color: colors.text }]}>
          {lines.map((line) => line.value).join("\n")}
        </Text>
      </ScrollView>
    );
  }

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
      {lines.map((line, index) => {
        const secondaryText = secondaryTrackOf(line);
        const isSecondary = Boolean(
          primaryAgent &&
          line.agent?.trim() &&
          line.agent.trim() !== primaryAgent,
        );
        if (!line.value && !secondaryText) {
          return <View key={index} style={styles.plainGap} />;
        }
        return (
          <View
            key={index}
            style={[
              styles.plainRow,
              primaryAgent !== null &&
                (isSecondary ? styles.duetSecondaryRow : styles.duetPrimaryRow),
            ]}
          >
            {line.value ? (
              <Text
                style={[
                  line.bg ? styles.bgPlainText : styles.plainText,
                  isSecondary && styles.rightAlignedText,
                  { color: line.bg ? colors.subtle : colors.text },
                ]}
              >
                {line.value}
              </Text>
            ) : null}
            {secondaryText ? (
              <Text
                style={[
                  styles.secondaryLine,
                  isSecondary && styles.rightAlignedText,
                  { color: colors.subtle },
                ]}
              >
                {secondaryText}
              </Text>
            ) : null}
          </View>
        );
      })}
    </ScrollView>
  );
}

/**
 * Follows the sung line. A scroll by hand holds it, and it goes back to the
 * sung line a few seconds after the scroll ends. A tap on a line plays from it.
 */
function SyncedLyrics({
  trackId,
  lines,
  enhanced,
}: {
  trackId: string;
  lines: LyricLine[];
  enhanced: boolean;
}) {
  const colors = usePlayerColors();
  const reduceMotion = useReducedMotion();
  const { height: windowHeight } = useWindowDimensions();
  const { active, positionMs } = useLyricPlaybackPosition(
    trackId,
    lines,
    enhanced,
  );
  const primaryAgent = useMemo(() => primaryAgentOf(lines), [lines]);
  const scrollRef = useRef<ScrollViewInstance>(null);
  const viewportHeight = useRef(0);
  const lineTops = useRef<number[]>([]);
  const activeRef = useRef(active);
  const placed = useRef(false);
  const following = useRef(true);
  const resumeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const scrollToLine = useCallback((index: number, animated: boolean) => {
    const top = index < 0 ? 0 : lineTops.current[index];
    if (top === undefined) return;
    scrollRef.current?.scrollTo({
      y: Math.max(0, top - viewportHeight.current * LINE_ANCHOR),
      animated,
    });
  }, []);

  // Opened partway through a song, the view starts at the sung line, once
  // both it and the view have been measured.
  const placeOnce = useCallback(() => {
    const index = activeRef.current;
    if (placed.current || viewportHeight.current === 0) return;
    if (index >= 0 && lineTops.current[index] === undefined) return;
    placed.current = true;
    scrollToLine(index, false);
  }, [scrollToLine]);

  useEffect(() => {
    activeRef.current = active;
    if (!placed.current) {
      placeOnce();
    } else if (following.current) {
      scrollToLine(active, !reduceMotion);
    }
  }, [active, placeOnce, reduceMotion, scrollToLine]);

  useEffect(
    () => () => {
      if (resumeTimer.current) clearTimeout(resumeTimer.current);
    },
    [],
  );

  const stopResume = () => {
    if (resumeTimer.current) clearTimeout(resumeTimer.current);
    resumeTimer.current = null;
  };

  const holdForScroll = () => {
    following.current = false;
    stopResume();
  };

  // iOS also ends a scrollTo's animation with onMomentumScrollEnd, so only a
  // scroll by hand, which turned following off, schedules the return.
  const resumeAfterScroll = () => {
    if (following.current) return;
    stopResume();
    resumeTimer.current = setTimeout(() => {
      following.current = true;
      scrollToLine(activeRef.current, !reduceMotion);
    }, FOLLOW_RESUME_MS);
  };

  const playFromLine = (line: LyricLine) => {
    following.current = true;
    stopResume();
    // A failed seek leaves the song, and the sung line, where they were.
    seekTo((line.start ?? 0) / 1000).catch(() => {});
  };

  return (
    <ScrollView
      ref={scrollRef}
      style={styles.scroll}
      contentContainerStyle={[
        styles.content,
        // Lets the last lines come up to where the sung line sits.
        { paddingBottom: windowHeight / 2 },
      ]}
      onLayout={(event) => {
        viewportHeight.current = event.nativeEvent.layout.height;
        placeOnce();
      }}
      onScrollBeginDrag={holdForScroll}
      onScrollEndDrag={resumeAfterScroll}
      onMomentumScrollBegin={() => {
        if (!following.current) stopResume();
      }}
      onMomentumScrollEnd={resumeAfterScroll}
    >
      {lines.map((line, index) => {
        const isPrimaryActive = index === active;
        const isSimultaneousActive =
          enhanced && isLineWithinWindow(line, positionMs);
        const isLineActive = isPrimaryActive || isSimultaneousActive;
        const isSecondary = Boolean(
          primaryAgent &&
          line.agent?.trim() &&
          line.agent.trim() !== primaryAgent,
        );
        const secondaryText = secondaryTrackOf(line);
        const hasWords = (line.words?.length ?? 0) > 0;
        const activeOpacity = line.bg ? BG_ACTIVE_OPACITY : 1;

        return (
          <Animated.View
            // Lines have no ids, and the list never reorders.
            key={index}
            onLayout={(event: LayoutChangeEvent) => {
              lineTops.current[index] = event.nativeEvent.layout.y;
              placeOnce();
            }}
            style={[
              !reduceMotion && LINE_FADE,
              { opacity: isLineActive ? activeOpacity : INACTIVE_OPACITY },
            ]}
          >
            <Pressable
              onPress={() => playFromLine(line)}
              accessibilityRole="button"
              accessibilityState={{ selected: isLineActive }}
              accessibilityHint="Plays from this line"
              // A gap between sung lines, which a screen reader passes over.
              aria-hidden={!line.value && !secondaryText}
              style={({ pressed }) => [
                line.bg ? styles.bgLineButton : styles.lineButton,
                primaryAgent !== null &&
                  (isSecondary
                    ? styles.duetSecondaryRow
                    : styles.duetPrimaryRow),
                pressed && styles.pressedLine,
              ]}
            >
              <Text
                style={[
                  line.bg ? styles.bgSyncedLine : styles.syncedLine,
                  isSecondary && styles.rightAlignedText,
                  { color: colors.text },
                ]}
              >
                {hasWords && line.words ? (
                  <WordSpans
                    words={line.words}
                    active={isLineActive}
                    positionMs={positionMs}
                    reduceMotion={reduceMotion}
                    textColor={colors.text}
                    accentColor={colors.brand}
                  />
                ) : (
                  line.value || "♪"
                )}
              </Text>
              {secondaryText ? (
                <Text
                  style={[
                    styles.secondaryLine,
                    isSecondary && styles.rightAlignedText,
                    {
                      color: isLineActive ? colors.subtle : colors.text,
                      opacity: isLineActive ? 0.9 : 0.75,
                    },
                  ]}
                >
                  {secondaryText}
                </Text>
              ) : null}
            </Pressable>
          </Animated.View>
        );
      })}
    </ScrollView>
  );
}

/**
 * Nested `<Text>` spans for word-by-word karaoke highlighting. Keeps exact
 * whitespace from `word.value` and lets React Native wrap lines naturally.
 */
function WordSpans({
  words,
  active,
  positionMs,
  reduceMotion,
  textColor,
  accentColor,
}: {
  words: readonly LyricWord[];
  active: boolean;
  positionMs: number;
  reduceMotion: boolean;
  textColor: string;
  accentColor: string;
}) {
  if (!active) {
    return (
      <>
        {words.map((word, index) => (
          <RNText key={index} style={{ color: textColor }}>
            {word.value}
          </RNText>
        ))}
      </>
    );
  }

  const currentWord = activeWordIndex(words, positionMs);
  return (
    <>
      {words.map((word, index) => {
        const isCurrent = index === currentWord;
        const progress = wordProgress(word, positionMs);
        const isPast = !isCurrent && progress >= 1;
        const opacity = isCurrent
          ? reduceMotion
            ? 1
            : ACTIVE_WORD_BASE_OPACITY +
              (1 - ACTIVE_WORD_BASE_OPACITY) * progress
          : isPast
            ? 1
            : UPCOMING_WORD_OPACITY;

        return (
          <RNText
            key={index}
            style={{
              color: isCurrent ? accentColor : textColor,
              opacity,
            }}
          >
            {word.value}
          </RNText>
        );
      })}
    </>
  );
}

const styles = StyleSheet.create({
  loading: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  scroll: {
    flex: 1,
  },
  content: {
    paddingHorizontal: GUTTER,
    paddingTop: 8,
    paddingBottom: 24,
  },
  lineButton: {
    paddingVertical: 8,
  },
  bgLineButton: {
    paddingVertical: 4,
  },
  syncedLine: {
    ...Fonts.bold,
    fontSize: 24,
    lineHeight: 31,
  },
  bgSyncedLine: {
    ...Fonts.semiBold,
    fontSize: 18,
    lineHeight: 24,
  },
  secondaryLine: {
    ...Fonts.medium,
    fontSize: 16,
    lineHeight: 22,
    marginTop: 2,
  },
  duetPrimaryRow: {
    paddingRight: 28,
  },
  duetSecondaryRow: {
    paddingLeft: 28,
  },
  rightAlignedText: {
    textAlign: "right",
  },
  pressedLine: {
    opacity: 0.6,
  },
  plainText: {
    ...Fonts.semiBold,
    fontSize: 20,
    lineHeight: 30,
  },
  bgPlainText: {
    ...Fonts.medium,
    fontSize: 18,
    lineHeight: 24,
  },
  plainRow: {
    paddingVertical: 4,
  },
  plainGap: {
    height: 20,
  },
});
