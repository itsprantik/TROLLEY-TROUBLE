// Headless physics sanity check: npm run check:sim
import { Cart } from '../src/cart/Cart';
import { STEP } from '../src/core/Config';
import type { InputState } from '../src/core/Input';
import { PhysicsWorld } from '../src/physics/PhysicsWorld';

const idle: InputState = { throttle: 0, brake: 0, steer: 0, handbrake: false };

async function scenario(name: string, input: InputState, seconds: number, wall = false) {
  const p = await PhysicsWorld.create();
  p.addBox([0, -0.5, 0], [100, 0.5, 100]);
  if (wall) p.addBox([0, 1.5, -30], [20, 1.5, 0.5]);
  const cart = new Cart(p);
  for (let i = 0; i < seconds / STEP; i++) {
    cart.preStep(input, STEP);
    p.step();
    cart.postStep();
  }
  const t = cart.body.translation();
  return { name, x: t.x, y: t.y, z: t.z, speed: cart.state.speed, vf: cart.state.vf };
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

if (failed) throw new Error('sim-check failed');
