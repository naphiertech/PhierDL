export interface TutorialStepMeta {
  index: 0 | 1 | 2;
  id: "load" | "pair" | "handoff";
  title: string;
  caption: string;
  durationMs: number;
}

export const SCENE_DURATION_MS = 4200;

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
    caption: "Copy your Pairing token and save on port 47832.",
    durationMs: SCENE_DURATION_MS,
  },
  {
    index: 2,
    id: "handoff",
    title: "One-click handoff",
    caption: "Click the badge to send non-DRM streams straight to PhierDL.",
    durationMs: SCENE_DURATION_MS,
  },
] as const;

export const TOTAL_DURATION_MS = TUTORIAL_STEPS.length * SCENE_DURATION_MS;

export interface PlaybackState {
  sceneIndex: 0 | 1 | 2;
  sceneElapsedMs: number;
  sceneProgress: number; // 0..1
  beat: 0 | 1 | 2;
}

export function computePlaybackState(
  totalElapsedMs: number,
  reducedMotion: boolean,
): PlaybackState {
  const wrapped =
    ((totalElapsedMs % TOTAL_DURATION_MS) + TOTAL_DURATION_MS) %
    TOTAL_DURATION_MS;
  const rawIndex = Math.floor(wrapped / SCENE_DURATION_MS);
  const sceneIndex = (rawIndex >= 2 ? 2 : rawIndex <= 0 ? 0 : 1) as 0 | 1 | 2;
  const sceneElapsedMs = wrapped - sceneIndex * SCENE_DURATION_MS;
  const sceneProgress = Math.min(1, Math.max(0, sceneElapsedMs / SCENE_DURATION_MS));

  if (reducedMotion) {
    return {
      sceneIndex,
      sceneElapsedMs: SCENE_DURATION_MS,
      sceneProgress: 1,
      beat: 2,
    };
  }

  const beat: 0 | 1 | 2 =
    sceneElapsedMs < 1200 ? 0 : sceneElapsedMs < 2500 ? 1 : 2;

  return {
    sceneIndex,
    sceneElapsedMs,
    sceneProgress,
    beat,
  };
}
