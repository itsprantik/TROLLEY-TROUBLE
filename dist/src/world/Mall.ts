import type { Supermarket } from './Supermarket';

/** Three-floor mall. Floors are terraces along -Z (y = 0, 5, 10), linked by ramps and lifts. */
export const MALL = { halfW: 14, startZ: 8, endZ: -118, wallH: 13, floors: [0, 5, 10] as const };

const P = 'SM_Prop_';
const WALL = 0xe9eef5;

/** Lays out the mall on `s`. Floor 0 z 8..-34, floor 1 z -34..-76, floor 2 z -76..-118. */
export function buildMall(s: Supermarket): void {
  const W = MALL.halfW, H = MALL.wallH;
  const len = MALL.startZ - MALL.endZ, cz = (MALL.startZ + MALL.endZ) / 2;

  // Ground (also the safety floor under everything) + floor 0 tiles
  s.ground(0, cz, W * 2 + 2, len + 2, 42, -13);
  // Tall outer walls
  s.block(-W - 0.5, cz, 1, len + 2, H, WALL);
  s.block(W + 0.5, cz, 1, len + 2, H, WALL);
  s.block(0, MALL.startZ + 0.5, W * 2, 1, H, WALL);
  s.block(0, MALL.endZ - 0.5, W * 2, 1, H, WALL);

  // Floor 1 (y 5): solid slab with a lift hole on the right (x 9.5..14, z -34..-38)
  s.slab(0, -57, W * 2, 38, 5);
  s.slab(-2.25, -36, 23.5, 4, 5);
  // Floor 2 (y 10): lift hole on the left (x -14..-9.5, z -76..-80)
  s.slab(0, -99, W * 2, 38, 10);
  s.slab(2.25, -78, 23.5, 4, 10);

  // Connections: ramp on the left of floor 0, lift on the right; ramp on the right of floor 1, lift on the left
  s.ramp(-14, -8.5, -10, -34, 0, 5);
  s.liftAt(11.75, -36, 4.5, 4, 0, 5);
  s.ramp(8.5, 14, -52, -76, 5, 10);
  s.liftAt(-11.75, -78, 4.5, 4, 5, 10, 3.5);

  floor0(s);
  floor1(s);
  floor2(s);
}

/** Groceries: produce stands, shelf rows and a wet floor before the lift. */
function floor0(s: Supermarket): void {
  s.startArea();
  for (const z0 of [-6, -20]) {
    s.shelfRun(-3.5, z0, 3, 0);
    s.shelfRun(3.5, z0, 3, Math.PI);
  }
  s.shelfRun(9.5, -6, 3, Math.PI);
  s.cluster(0, -18, 3);
  s.cluster(6.5, -31, 2);
  s.puddle({ x: 0, z: -13, hw: 2.4, hd: 2.2 }, 0);
  s.puddle({ x: 5.5, z: -27, hw: 2.6, hd: 2 }, 1);
}

/** Deli level: shelves, fridge walls and boxes between the two ramps. */
function floor1(s: Supermarket): void {
  const y = 5;
  for (const z0 of [-42, -57]) {
    s.shelfRun(-9.5, z0, 3, 0, y);
    s.shelfRun(-3.5, z0, 3, Math.PI, y);
    s.shelfRun(3.5, z0, 3, 0, y);
  }
  for (let i = 0; i < 3; i++) s.place(`${P}Market_Drinks_Fridge_0${(i % 2) + 1}`, 13.1, -41 - i * 3.4, -Math.PI / 2, { y });
  s.cluster(0, -39, 3, y);
  s.cluster(6.5, -46, 3, y);
  s.cluster(-6.5, -72, 3, y);
  s.puddle({ x: 0, z: -50, hw: 2.4, hd: 2.4, y }, 2);
  s.puddle({ x: 6.5, z: -39, hw: 2, hd: 1.4, y }, 3);
}

/** Checkout hall: bollard slalom, fridges and the counters at the far end. */
function floor2(s: Supermarket): void {
  const y = 10;
  for (let i = 0; i < 5; i++) {
    s.place(`${P}Bollard_01`, i % 2 ? 2.5 : -2.5, -84 - i * 3.2, 0, { y });
    s.place(`${P}Bollard_01`, i % 2 ? 7.5 : -7.5, -85.6 - i * 3.2, 0, { y });
  }
  for (const sd of [-1, 1]) {
    for (let i = 0; i < 4; i++) s.place(`${P}Market_Drinks_Fridge_0${(i % 2) + 1}`, sd * 13.1, -86 - i * 4.5, sd > 0 ? -Math.PI / 2 : Math.PI / 2, { y });
  }
  for (const x of [-7.9, 0, 7.9]) {
    s.place(`${P}Market_Checkout_Large_01`, x, -112, Math.PI / 2, { y });
    s.place(`${P}Market_Checkout_Large_CashRegister_01`, x + 1, -112, Math.PI / 2, { y: y + 0.95, collide: false });
  }
  for (const [x, z, n] of [[-9, -92, 4], [9, -96, 4], [0, -104, 5]] as const) s.cluster(x, z, n, y);
  s.puddle({ x: 0, z: -96, hw: 3.5, hd: 2.2, y }, 4);
}