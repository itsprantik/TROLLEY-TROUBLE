/** Fixed physics step (seconds). */
export const STEP = 1 / 60;

export const PHYS = { gravity: -20 } as const;

/** Arcade cart tuning. Units: metres, seconds. */
export const CART = {
  half: [0.45, 0.5, 0.7] as [number, number, number], // collider half extents
  spawn: [0, 0.55, 0] as [number, number, number],
  maxSpeed: 16,
  maxReverse: 5,
  accel: 14,
  brake: 28,
  reverseAccel: 8,
  rollDrag: 0.8,
  grip: 9, // lateral velocity decay rate
  gripDrift: 1.5,
  driftDrag: 0.4,
  steerRate: 2.2, // rad/s at full lock
  steerRampSpeed: 2, // speed at which steering reaches full effect
  steerPeakSpeed: 8, // above this, steering tapers off
  steerSmooth: 7, // steer input approach rate (1/s)
  driftSteerBoost: 1.4,
} as const;
