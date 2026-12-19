/** Fixed physics step (seconds). */
export const STEP = 1 / 60;

export const PHYS = { gravity: -20 } as const;

/** Arcade cart tuning. Units: metres, seconds. */
export const CART = {
  half: [0.45, 0.5, 0.72] as [number, number, number], // collider half extents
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
  tipLateral: 5.5, // sideways velocity change (m/s) in one step that tips the cart
  tipDuration: 1.4,
  tipRoll: 1.45,
  wetGrip: 0.3, // grip multiplier on wet floor
} as const;

/** Scoring / combo tuning. */
export const SCORE = {
  comboWindow: 3, // seconds between pickups that keep the chain alive
  chainPerLevel: 4, // pickups per multiplier step
  maxMult: 5,
  hitImpact: 4, // velocity change (m/s) that counts as a crash
  hitPenalty: 20,
  tipPenalty: 50,
  conditionLoss: 2.5, // per m/s above hitImpact
  cleanInterval: 5, // seconds of clean driving per bonus
  cleanBonus: 25,
  perMetre: 1,
  perSecondLeft: 10,
  perConditionPoint: 5,
  pickupRadius: 1.1,
} as const;

/** Checkout Rush run settings. */
export const RUN = { time: 60, countdown: 3 } as const;

/** Endless Aisle: the store loops; each lap raises the pressure. */
export const ENDLESS = {
  wear: 1.0, // condition lost per second on lap 1
  wearPerLap: 0.4,
  heal: 0.3, // condition regained per pickup
  healGold: 6,
  speedPerLap: 1.2, // extra top speed (m/s) per lap
  maxSpeedLaps: 6,
  boxesPerLap: 3, // extra loose boxes dropped into the aisles each lap
  maxExtraBoxes: 30,
} as const;
