export type SceneIndex = 0 | 1 | 2;
export type BeatIndex = 0 | 1 | 2 | 3;

export interface TutorialStepMeta {
  index: SceneIndex;
  id: "load" | "pair" | "handoff";
  title: string;
  caption: string;
  durationMs: number;
}

export interface CursorPose {
  xPct: number;
  yPct: number;
  clicking: boolean;
}

export const SCENE_DURATION_MS = 5600;
const BEAT_DURATION_MS = SCENE_DURATION_MS / 4;

export const TUTORIAL_STEPS: readonly TutorialStepMeta[] = [
  {
    index: 0,
    id: "load",
    title: "Load unpacked",
    caption: "Enable Developer mode and load extensions/browser/.",
    durationMs: SCENE_DURATION_MS,
  },
  {
    index: 1,
    id: "pair",
    title: "Pair locally",
    caption: "Copy your Pairing token from PhierDL Settings and save on port 47832.",
    durationMs: SCENE_DURATION_MS,
  },
  {
    index: 2,
    id: "handoff",
    title: "One-click handoff",
    caption:
      "Send non-DRM streams, .torrent files, and magnet: links straight to PhierDL.",
    durationMs: SCENE_DURATION_MS,
  },
] as const;

export const TOTAL_DURATION_MS = TUTORIAL_STEPS.length * SCENE_DURATION_MS;

export interface PlaybackState {
  sceneIndex: SceneIndex;
  sceneElapsedMs: number;
  sceneProgress: number; // 0..1
  beat: BeatIndex;
}

export function computePlaybackState(
  totalElapsedMs: number,
  reducedMotion: boolean,
): PlaybackState {
  const wrapped =
    ((totalElapsedMs % TOTAL_DURATION_MS) + TOTAL_DURATION_MS) %
    TOTAL_DURATION_MS;
  const rawIndex = Math.floor(wrapped / SCENE_DURATION_MS);
  const sceneIndex: SceneIndex = rawIndex >= 2 ? 2 : rawIndex <= 0 ? 0 : 1;
  const sceneElapsedMs = wrapped - sceneIndex * SCENE_DURATION_MS;
  const sceneProgress = Math.min(
    1,
    Math.max(0, sceneElapsedMs / SCENE_DURATION_MS),
  );

  if (reducedMotion) {
    return {
      sceneIndex,
      sceneElapsedMs: SCENE_DURATION_MS,
      sceneProgress: 1,
      beat: 3,
    };
  }

  const rawBeat = Math.floor(sceneElapsedMs / BEAT_DURATION_MS);
  const beat: BeatIndex =
    rawBeat >= 3 ? 3 : rawBeat <= 0 ? 0 : (rawBeat as 1 | 2);

  return {
    sceneIndex,
    sceneElapsedMs,
    sceneProgress,
    beat,
  };
}

const CURSOR_POSES: Record<SceneIndex, Record<BeatIndex, CursorPose>> = {
  0: {
    0: { xPct: 89, yPct: 23, clicking: false },
    1: { xPct: 89, yPct: 23, clicking: true },
    2: { xPct: 14, yPct: 35, clicking: true },
    3: { xPct: 48, yPct: 62, clicking: false },
  },
  1: {
    0: { xPct: 74, yPct: 64, clicking: false },
    1: { xPct: 74, yPct: 64, clicking: true },
    2: { xPct: 72, yPct: 58, clicking: false },
    3: { xPct: 84, yPct: 84, clicking: true },
  },
  2: {
    0: { xPct: 87, yPct: 11, clicking: true },
    1: { xPct: 88, yPct: 45, clicking: false },
    2: { xPct: 88, yPct: 45, clicking: true },
    3: { xPct: 56, yPct: 48, clicking: false },
  },
};

export function getCursorPose(
  sceneIndex: SceneIndex,
  beat: BeatIndex,
): CursorPose {
  return CURSOR_POSES[sceneIndex][beat];
}
