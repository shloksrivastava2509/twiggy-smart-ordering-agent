// Which pose the genie takes, and where the morph from the mic starts
// (specs/genie-voice.md 3 and 6). Pure, so it runs in node tests. The poses themselves
// are transforms in GenieCharacter.module.css.

import type { GenieState } from "./genie-machine";

/** The poses in the spec's table. */
export const POSES = ["closed", "rise", "rise2", "listening", "hold", "thinking", "small", "speaking", "sorry"] as const;

export type Pose = (typeof POSES)[number];

/** The morph from the mic, in ms after the mic opened. Before the first step the lid is still on. */
export const RISE_STEPS = [
  { step: 1, at: 110 },
  { step: 2, at: 290 },
  { step: 3, at: 560 },
] as const;

/** How far the morph has got: 0 lid on, 1 rising, 2 nearly out, 3 done. */
export type RiseStep = 0 | (typeof RISE_STEPS)[number]["step"];

/** Going back to text: the genie sinks and the lid closes for this long before the mic returns. */
export const CLOSE_MS = 240;

type PoseContext = {
  step: RiseStep;
  /** The mic was opened from the small genie, so there is no lid to lift. */
  fromSmall: boolean;
  /** The stage is closing on the way back to text. */
  closing: boolean;
  /** Phones show the small genie during the yes hold, so the bill stays in view. */
  phone: boolean;
  /** No morph: the stage opens on the listening pose. */
  reducedMotion: boolean;
};

export function poseFor(state: GenieState, context: PoseContext): Pose {
  if (context.closing) return "closed";
  switch (state.mode) {
    case "text":
      return "closed";
    case "waking":
    case "listening":
      return risingPose(state.mode === "listening", context);
    case "holdingYes":
      return context.phone ? "small" : "hold";
    case "thinking":
      return "thinking";
    case "minimised":
      if (state.notice) return "sorry";
      return state.speaking ? "speaking" : "small";
  }
}

function risingPose(micIsOn: boolean, { step, fromSmall, reducedMotion }: PoseContext): Pose {
  if (reducedMotion) return "listening";
  // Out of the handi, but listening only once the mic is on: the permission prompt can take a while.
  if (step === 3) return micIsOn ? "listening" : "rise2";
  if (step === 2 || fromSmall) return "rise2";
  return step === 1 ? "rise" : "closed";
}

type Box = { left: number; top: number; width: number; height: number };

/**
 * The transform that puts the large figure (its box at rest) on top of the mic, so the
 * genie grows out of the mic's own spot. In the drawing (200 units wide) the handi is 84 wide and its rim is
 * 44 above the bottom: the handi starts as wide as the mic, with its rim at the mic's centre.
 */
export function morphStart(mic: Box, figure: Box): string {
  const unit = figure.width / 200;
  const scale = Math.min(1, mic.width / (84 * unit));
  const x = mic.left + mic.width / 2 - (figure.left + figure.width / 2);
  const y = mic.top + mic.height / 2 - (figure.top + figure.height) + 44 * unit * scale;
  return `translate(${x}px, ${y}px) scale(${scale})`;
}
