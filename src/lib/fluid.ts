/**
 * Pure maths for fluid, interruptible gestures.
 *
 * Nothing here touches the DOM, so the behaviour that decides whether a flick
 * dismisses a sheet or bounces it back is testable without a browser.
 */

/**
 * Where a gesture released at `velocity` (px/s) would come to rest, measured
 * from the release point. Exponential decay, the same curve scrolling uses, so
 * a flick lands where the finger was already heading rather than where it let go.
 */
export function project(velocity: number, decelerationRate = 0.998): number {
  return ((velocity / 1000) * decelerationRate) / (1 - decelerationRate);
}

/**
 * Progressive resistance past a boundary. The further the finger pulls beyond
 * the edge, the less the content follows, so the edge reads as soft instead of
 * a wall. `overshoot` is the distance past the bound, `dimension` the size of
 * the thing being pulled.
 */
export function rubberband(overshoot: number, dimension: number, constant = 0.55): number {
  const distance = Math.abs(overshoot);
  if (distance === 0 || dimension <= 0) return 0;
  const resisted = (distance * dimension * constant) / (dimension + constant * distance);
  return overshoot < 0 ? -resisted : resisted;
}

export interface SpringPathInput {
  from: number;
  to: number;
  /** Starting velocity in px/s, so a release carries the finger's speed. */
  velocity?: number;
  /** Seconds to approach the target. Not a duration: settling emerges from this and the damping. */
  response?: number;
  /** 1 settles without overshoot. Below 1 it overshoots, which only suits a gesture that carried momentum. */
  dampingRatio?: number;
  /**
   * End the path the moment the value passes this point. A dismissed sheet
   * aims past the screen edge and stops on crossing it, so it leaves at speed
   * instead of crawling the last few pixels.
   */
  stopAt?: number;
}

export interface SpringPath {
  /** One value per frame at 60fps, evenly spaced, ready to use as keyframes. */
  values: number[];
  /** Total time in milliseconds. */
  duration: number;
}

const FRAME_SECONDS = 1 / 60;
const SUBSTEPS = 4;
const REST_DISTANCE = 0.4;
const REST_SPEED = 8;
const MAX_FRAMES = 90;

/**
 * Sample a damped spring as keyframes.
 *
 * Springs, unlike fixed-duration curves, start from wherever the element is and
 * from however fast it was going, which is what keeps a grab-and-release free
 * of a visible seam. Sampling into keyframes lets the Web Animations API run it
 * on the compositor while the starting velocity still comes from the gesture.
 */
export function springPath({
  from,
  to,
  velocity = 0,
  response = 0.4,
  dampingRatio = 1,
  stopAt,
}: SpringPathInput): SpringPath {
  const omega = (2 * Math.PI) / Math.max(response, 0.05);
  const dt = FRAME_SECONDS / SUBSTEPS;
  const direction = stopAt === undefined ? 0 : Math.sign(stopAt - from);

  let position = from;
  let speed = velocity;
  const values = [from];

  for (let frame = 0; frame < MAX_FRAMES; frame += 1) {
    for (let step = 0; step < SUBSTEPS; step += 1) {
      const acceleration = -omega * omega * (position - to) - 2 * dampingRatio * omega * speed;
      speed += acceleration * dt;
      position += speed * dt;
    }

    if (direction !== 0 && (position - (stopAt as number)) * direction >= 0) {
      values.push(stopAt as number);
      return { values, duration: frame * FRAME_SECONDS * 1000 + FRAME_SECONDS * 1000 };
    }

    const settled = Math.abs(position - to) < REST_DISTANCE && Math.abs(speed) < REST_SPEED;
    if (settled) {
      values.push(to);
      return { values, duration: (values.length - 1) * FRAME_SECONDS * 1000 };
    }

    values.push(position);
  }

  values.push(to);
  return { values, duration: (values.length - 1) * FRAME_SECONDS * 1000 };
}
