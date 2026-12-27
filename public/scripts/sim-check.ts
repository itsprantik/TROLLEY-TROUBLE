// Headless physics sanity check: npm run check:sim
import { Cart } from '../src/cart/Cart';
import { STEP } from '../src/core/Config';
import type { InputState } from '../src/core/Input';
import { Collectibles } from '../src/gameplay/Collectibles';
import { Scoring } from '../src/gameplay/Scoring';
import * as THREE from 'three';
import { PhysicsWorld } from '../src/physics/PhysicsWorld';
import { addRamp, Lift, rampGeom } from '../src/world/Features';
import { rng, TRACK, TrackGen } from '../src/world/TrackGen';

const idle: InputState = { throttle: 0, brake: 0, steer: 0, handbrake: false };

let tipSeen = 0;
async function scenario(name: string, input: InputState, seconds: number, wall = false, grip = 1, kick = false) {
  const p = await PhysicsWorld.create();
  p.addBox([0, -0.5, 0], [100, 0.5, 100]);
  if (wall) p.addBox([0, 1.5, -30], [20, 1.5, 0.5]);
  const cart = new Cart(p, null as never);
  for (let i = 0; i < seconds / STEP; i++) {
    if (kick && i === 60) cart.body.applyImpulse({ x: 40, y: 0, z: 0 }, true);
    cart.preStep(input, STEP, grip);
    if (kick && i >= 60 && i < 90) tipSeen = Math.max(tipSeen, Math.abs(cart.state.tipRoll));
    p.step();
    cart.postStep();
  }
  const t = cart.body.translation();
  return { name, x: t.x, y: t.y, z: t.z, speed: cart.state.speed, vf: cart.state.vf, vr: cart.state.vr, tipRoll: cart.state.tipRoll };
}

let failed = false;
const check = (label: string, ok: boolean, info: unknown) => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label}`, JSON.stringify(info));
  if (!ok) failed = true;
};

const fwd = await scenario('forward', { ...idle, throttle: 1 }, 2);
check('accelerates forward (-Z)', fwd.z < -8 && fwd.speed > 8 && Math.abs(fwd.x) < 0.5, fwd);

const right = await scenario('right', { ...idle, throttle: 1, steer: 1 }, 2);
check('steers right (+X)', right.x > 1.5, right);

const left = await scenario('left', { ...idle, throttle: 1, steer: -1 }, 2);
check('steers left (-X)', left.x < -1.5, left);

const rev = await scenario('reverse', { ...idle, brake: 1 }, 2);
check('reverses (+Z)', rev.z > 1 && rev.vf < 0, rev);

const wall = await scenario('wall', { ...idle, throttle: 1 }, 6, true);
check('stopped by wall, no tunnelling', wall.z > -29.5 && wall.speed < 1 && wall.y > 0.3 && wall.y < 1, wall);

const wet = await scenario('wet', { ...idle, throttle: 1, steer: 1 }, 2, false, 0.3);
check('wet floor slides more sideways', Math.abs(wet.vr) > Math.abs(right.vr) * 1.5, { wetVr: wet.vr, dryVr: right.vr });

tipSeen = 0;
const kick = await scenario('kick', idle, 4, false, 1, true);
check('side hit tips cart, then it recovers', tipSeen > 1 && Math.abs(kick.tipRoll) < 0.01, { tipSeen, end: kick.tipRoll });

// Scoring: chain -> multiplier, crash resets chain and costs condition
const sc = new Scoring();
for (let i = 0; i < 8; i++) sc.pickup(10);
check('combo multiplier steps up (x3 after 8)', sc.mult === 3 && sc.score === 140, { mult: sc.mult, score: sc.score });
sc.hit(10);
check('crash resets chain, lowers condition, adds penalty', sc.chain === 0 && sc.condition < 100 && sc.breakdown().penalties > 0, { cond: sc.condition });
sc.chain = 3; sc.update(10, 0);
check('combo expires after the window', sc.chain === 0, { chain: sc.chain });

// Collectibles: placed items are collectable once, blocked spots are skipped
const cp = await PhysicsWorld.create();
cp.addBox([0, -0.5, 0], [100, 0.5, 100]);
cp.addBox([0, 1, -30], [3, 1, 1]); // solid block on the centre line
cp.step();
const col = new Collectibles(new THREE.Scene(), cp);
const first = col.collect(0, -4);
const again = col.collect(0, -4);
check('items exist and pickup works once', col.total > 50 && first.length > 0 && again.length === 0, { total: col.total, first: first.length });
check('no item inside the static block', !col.collect(0, -30).length, {});


// Multi-floor: drive up a ramp onto a raised slab, and ride a lift (same numbers as the Mall level)
async function climb(useLift: boolean) {
  const p = await PhysicsWorld.create();
  p.addBox([0, -0.5, -40], [20, 0.5, 60]);
  let lift: Lift | null = null;
  if (useLift) {
    p.addBox([-5, 2.5, -36], [9, 2.5, 2]); // slab beside the lift hole (z -34..-38)
    p.addBox([0, 2.5, -138], [14, 2.5, 100]); // long slab behind it (z -38..-238)
    lift = new Lift(p, 6.25, -36, 4.5, 4, 0, 5);
  } else {
    p.addBox([0, 2.5, -134], [14, 2.5, 100]); // long slab from z -34
    addRamp(p, -2, 2, rampGeom(-10, -34, 0, 5));
  }
  p.step();
  const cart = new Cart(p, null as never);
  if (useLift) cart.body.setTranslation({ x: 6.25, y: 0.55, z: -25 }, true);
  let maxImpact = 0, y = 0, z = 0;
  for (let i = 0; i < 14 / STEP; i++) {
    lift?.update(STEP);
    cart.preStep({ ...idle, throttle: 1 }, STEP, 1);
    p.step();
    cart.postStep();
    maxImpact = Math.max(maxImpact, cart.state.impact);
    ({ y, z } = cart.body.translation());
  }
  return { y, z, maxImpact };
}
const ramp = await climb(false);
check('cart climbs the ramp onto the upper floor', ramp.y > 5.2 && ramp.z < -36, ramp);
check('ramp does not register as a crash', ramp.maxImpact < 4, ramp);
const lift = await climb(true);
check('cart rides the lift to the upper floor', lift.y > 5.2 && lift.z < -38, lift);


// Endless track: every shelf wall leaves a free lane, reachable (<= 1 lane) from the previous wall's free lanes
{
  const gen = new TrackGen(rng(7));
  let prev = [0, 1, 2], bad = '', walls = 0;
  for (let i = 0; i < 400 && !bad; i++) {
    const specs = gen.next(i);
    const byD = new Map<number, number[]>();
    for (const sp of specs) {
      if (Math.abs('x' in sp ? sp.x : 0) > TRACK.half - 0.5) bad = `seg ${i}: ${sp.t} outside corridor`;
      if (sp.t === 'block') byD.set(sp.d, [...(byD.get(sp.d) ?? []), sp.lane]);
    }
    for (const [, blocked] of [...byD].sort((a, b) => a[0] - b[0])) {
      const free = [0, 1, 2].filter((l) => !blocked.includes(l));
      walls++;
      if (!free.length) bad = `seg ${i}: wall blocks every lane`;
      else if (!free.some((f) => prev.some((p) => Math.abs(f - p) <= 1))) bad = `seg ${i}: free lane too far from the last one`;
      prev = free;
    }
  }
  check('endless track always leaves a reachable lane', !bad && walls > 50, { bad, walls });
}

// Tower run that rises toward +Z (odd floors): cart must climb it
{
  const p = await PhysicsWorld.create();
  const g = rampGeom(-60, 0, 5, 10, 0, 0.5);
  p.addBox([0, -0.5, -70], [10, 0.5, 15]); // landing under the run start
  p.addTilted([0, g.y, g.z], [8, 0.5, g.length / 2], g.pitch);
  p.addBox([0, 9.5, 20], [10, 0.5, 20]); // landing at the top
  p.addBox([0, 4.5, -85], [10, 0.5, 25]); // start landing at y 5
  p.step();
  const cart = new Cart(p, null as never);
  cart.body.setTranslation({ x: 0, y: 5.55, z: -62 }, true);
  cart.body.setRotation({ x: 0, y: 1, z: 0, w: 0 }, true); // facing +Z
  const drive: InputState = { throttle: 1, brake: 0, steer: 0, handbrake: false };
  let top = 0, zTop = 0;
  for (let i = 0; i < 12 / STEP; i++) {
    cart.preStep(drive, STEP, 1); p.step(); cart.postStep();
    const t = cart.body.translation();
    if (t.y > top) { top = t.y; zTop = t.z; }
  }
  check('cart climbs a run rising toward +Z', top > 9.5 && zTop > 0, { top, zTop });
}

if (failed) throw new Error('sim-check failed');  