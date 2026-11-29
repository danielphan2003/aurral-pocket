jest.mock("@/hooks/use-color-scheme", () => ({
  useColorScheme: jest.fn(() => "dark"),
}));

const mockUseReducedMotion = jest.fn(() => false);
jest.mock("react-native-reanimated", () => {
  const { View } = require("react-native");
  return {
    __esModule: true,
    default: { View },
    useReducedMotion: () => mockUseReducedMotion(),
  };
});

const mockSeekTo = jest.fn((_seconds: number) => Promise.resolve());
const mockCurrentPosition = jest.fn(() => 0);
const mockUsePlaybackState = jest.fn(() => "paused");
let mockProgressListener:
  ((progress: { track: { id: string }; position: number }) => void) | null =
  null;

jest.mock("@/lib/player/player", () => ({
  currentPosition: () => mockCurrentPosition(),
  onProgress: (
    listener: (progress: { track: { id: string }; position: number }) => void,
  ) => {
    mockProgressListener = listener;
    return () => {
      if (mockProgressListener === listener) mockProgressListener = null;
    };
  },
  seekTo: (seconds: number) => mockSeekTo(seconds),
  usePlaybackState: () => mockUsePlaybackState(),
}));

import React from "react";
import { StyleSheet } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import { LyricsView } from "@/components/player/LyricsView";
import { PlayerColors } from "@/components/player/player-colors";
import type { Lyrics } from "@/lib/types/lyrics";

beforeEach(() => {
  jest.clearAllMocks();
  jest.useRealTimers();
  mockUseReducedMotion.mockReturnValue(false);
  mockCurrentPosition.mockReturnValue(0);
  mockUsePlaybackState.mockReturnValue("paused");
  mockProgressListener = null;
});

afterEach(() => {
  jest.useRealTimers();
});

describe("LyricsView", () => {
  it("shows a loading spinner while lyrics are null", async () => {
    const { getByLabelText } = await render(
      <LyricsView trackId="track-1" lyrics={null} />,
    );

    expect(getByLabelText("Loading lyrics")).toBeTruthy();
  });

  it("renders plain unsynced lyrics as a single backward-compatible text block", async () => {
    const plain: Lyrics = {
      synced: false,
      lines: [{ value: "Line one" }, { value: "" }, { value: "Line two" }],
    };

    const { getByText } = await render(
      <LyricsView trackId="track-1" lyrics={plain} />,
    );

    expect(getByText("Line one\n\nLine two")).toBeTruthy();
  });

  it("renders translation and pronunciation below unsynced lines", async () => {
    const plainTranslated: Lyrics = {
      synced: false,
      lines: [
        {
          value: "안녕하세요",
          translation: "Hello",
          pronunciation: "annyeonghaseyo",
        },
        { value: "감사합니다", pronunciation: "gamsahamnida" },
      ],
    };

    const { getByText, queryByText } = await render(
      <LyricsView trackId="track-1" lyrics={plainTranslated} />,
    );

    expect(getByText("안녕하세요")).toBeTruthy();
    expect(getByText("Hello")).toBeTruthy();
    expect(queryByText("annyeonghaseyo")).toBeNull();
    expect(getByText("감사합니다")).toBeTruthy();
    expect(getByText("gamsahamnida")).toBeTruthy();
  });

  it("supports stock line-synced lyrics and tap-to-seek", async () => {
    mockCurrentPosition.mockReturnValue(12);
    const synced: Lyrics = {
      synced: true,
      lines: [
        { start: 10_000, value: "First line" },
        { start: 15_000, value: "" },
        { start: 20_000, value: "Second line" },
      ],
    };

    const { getByRole, getByText, queryByText } = await render(
      <LyricsView trackId="track-1" lyrics={synced} />,
    );

    expect(getByRole("button", { name: "First line" })).toBeSelected();
    expect(getByRole("button", { name: "Second line" })).not.toBeSelected();
    expect(queryByText("♪")).toBeNull();
    expect(getByText("♪", { includeHiddenElements: true })).toBeTruthy();

    await fireEvent.press(getByRole("button", { name: "Second line" }));
    expect(mockSeekTo).toHaveBeenCalledWith(20);
  });

  it("highlights past, active, and upcoming words with exact spacing in enhanced lyrics", async () => {
    mockCurrentPosition.mockReturnValue(1.75);
    const enhanced: Lyrics = {
      synced: true,
      enhanced: true,
      lines: [
        {
          start: 1000,
          end: 3000,
          value: "Hello bright world",
          words: [
            { start: 1000, end: 1500, value: "Hello " },
            { start: 1500, end: 2000, value: "bright " },
            { start: 2000, end: 3000, value: "world" },
          ],
        },
      ],
    };

    const { getByText } = await render(
      <LyricsView trackId="track-1" lyrics={enhanced} />,
    );

    const pastStyle = StyleSheet.flatten(getByText("Hello ").props.style);
    const activeStyle = StyleSheet.flatten(getByText("bright ").props.style);
    const upcomingStyle = StyleSheet.flatten(getByText("world").props.style);

    expect(pastStyle.color).toBe(PlayerColors.dark.text);
    expect(pastStyle.opacity).toBe(1);
    expect(pastStyle.fontSize).toBeUndefined();

    expect(activeStyle.color).toBe(PlayerColors.dark.brand);
    expect(activeStyle.opacity).toBeCloseTo(0.89, 2);
    expect(activeStyle.fontSize).toBeUndefined();

    expect(upcomingStyle.color).toBe(PlayerColors.dark.text);
    expect(upcomingStyle.opacity).toBeCloseTo(0.42, 2);
    expect(upcomingStyle.fontSize).toBeUndefined();
  });

  it("snaps active word opacity to 1 when reduceMotion is enabled", async () => {
    mockUseReducedMotion.mockReturnValue(true);
    mockCurrentPosition.mockReturnValue(1.6);
    const enhanced: Lyrics = {
      synced: true,
      enhanced: true,
      lines: [
        {
          start: 1000,
          end: 2000,
          value: "Still light",
          words: [
            { start: 1000, end: 1500, value: "Still " },
            { start: 1500, end: 2000, value: "light" },
          ],
        },
      ],
    };

    const { getByText } = await render(
      <LyricsView trackId="track-1" lyrics={enhanced} />,
    );

    const activeStyle = StyleSheet.flatten(getByText("light").props.style);
    expect(activeStyle.color).toBe(PlayerColors.dark.brand);
    expect(activeStyle.opacity).toBe(1);
  });

  it("advances word-level highlighting on a high-resolution timer while playing", async () => {
    jest.useFakeTimers();
    mockUsePlaybackState.mockReturnValue("playing");
    mockCurrentPosition.mockReturnValue(1.0);

    const enhanced: Lyrics = {
      synced: true,
      enhanced: true,
      lines: [
        {
          start: 1000,
          end: 2000,
          value: "One two",
          words: [
            { start: 1000, end: 1200, value: "One " },
            { start: 1200, end: 2000, value: "two" },
          ],
        },
      ],
    };

    const { getByText } = await render(
      <LyricsView trackId="track-1" lyrics={enhanced} />,
    );

    expect(StyleSheet.flatten(getByText("One ").props.style).color).toBe(
      PlayerColors.dark.brand,
    );
    expect(
      StyleSheet.flatten(getByText("two").props.style).opacity,
    ).toBeCloseTo(0.42, 2);

    await act(async () => {
      jest.advanceTimersByTime(250);
    });

    expect(StyleSheet.flatten(getByText("One ").props.style).color).toBe(
      PlayerColors.dark.text,
    );
    expect(StyleSheet.flatten(getByText("One ").props.style).opacity).toBe(1);
    expect(StyleSheet.flatten(getByText("two").props.style).color).toBe(
      PlayerColors.dark.brand,
    );

    await act(async () => {
      mockProgressListener?.({ track: { id: "track-1" }, position: 1.9 });
    });
    expect(
      StyleSheet.flatten(getByText("two").props.style).opacity,
    ).toBeGreaterThan(0.95);
  });

  it("renders translations, background vocals, and right-aligned duet voices", async () => {
    mockCurrentPosition.mockReturnValue(13);
    const duet: Lyrics = {
      synced: true,
      enhanced: true,
      lang: "ko",
      lines: [
        {
          start: 10_000,
          end: 18_000,
          value: "첫 번째 줄",
          translation: "First line",
          agent: "v1",
        },
        {
          start: 12_000,
          end: 14_000,
          value: "(ooh)",
          agent: "v2",
          bg: true,
        },
        {
          start: 20_000,
          end: 24_000,
          value: "두 번째 줄",
          pronunciation: "du beonjjae jul",
          agent: "v2",
        },
      ],
    };

    const { getByText, getByRole } = await render(
      <LyricsView trackId="track-1" lyrics={duet} />,
    );

    const leadLine = getByText("첫 번째 줄");
    const translation = getByText("First line");
    const bgVocal = getByText("(ooh)");
    const secondLine = getByText("두 번째 줄");
    const pronunciation = getByText("du beonjjae jul");

    expect(StyleSheet.flatten(leadLine.props.style).textAlign).toBeUndefined();
    expect(StyleSheet.flatten(translation.props.style).fontSize).toBe(16);

    const bgStyle = StyleSheet.flatten(bgVocal.props.style);
    expect(bgStyle.fontSize).toBe(18);
    expect(bgStyle.textAlign).toBe("right");

    // Both the main line and overlapping background vocal are active at 13s.
    expect(getByRole("button", { name: "(ooh)" })).toBeSelected();

    expect(StyleSheet.flatten(secondLine.props.style).textAlign).toBe("right");
    expect(StyleSheet.flatten(pronunciation.props.style).textAlign).toBe(
      "right",
    );
    expect(StyleSheet.flatten(pronunciation.props.style).fontSize).toBe(16);
  });

  it("does not right-align solo tracks that only specify a single agent", async () => {
    mockCurrentPosition.mockReturnValue(2);
    const solo: Lyrics = {
      synced: true,
      lines: [
        { start: 1000, value: "Only singer", agent: "v1" },
        { start: 3000, value: "Still same singer", agent: "v1" },
      ],
    };

    const { getByText } = await render(
      <LyricsView trackId="track-1" lyrics={solo} />,
    );

    expect(
      StyleSheet.flatten(getByText("Only singer").props.style).textAlign,
    ).toBeUndefined();
  });
});
