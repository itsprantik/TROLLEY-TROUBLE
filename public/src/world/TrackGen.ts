/** Endless Aisle track: layout constants and the pure obstacle generator (no rendering, so it can be checked headless). */
export const TRACK = {
  x: 300, // the track lives far from the store in the shared physics world
  seg: 100, // path metres credited per floor climbed (rise 5 m)
  rise: 5, // height gained per run
  cx: 0, // spawn offset from the level axis
  land: 20, // depth of the U-turn landings
  half: 7.5, // half corridor width
  wallH: 4.4,
  lanes: [-4.5, 0, 4.5] as const,
  laneW: 4.5,
  slots: [12, 30, 48] as const, // pattern positions inside a run (distance from run start)
  ahead: 2, // floors kept above the cart
  behind: 2, // floors kept below (so a fall through a shaft lands on a floor that still exists)
};

export type Spec =
  | { t: 'block'; lane: number; d: number } // fills one lane across (shelves)
  | { t: 'bollard'; x: number; d: number }
  | { t: 'puddle'; x: number; d: number; hw: number; hd: number }
  | { t: 'box'; x: number; d: number }
  | { t: 'coin'; x: number; d: number; gold?: boolean };

export type Rand = () => number;

export function rng(seed: number): Rand {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const LX = TRACK.lanes;

/**
 * Builds segments in order. Rule: every shelf wall leaves at least one free lane, and the free lane
 * moves at most one lane from the previous wall, so a route always exists.
 */
export class TrackGen {
  private free = 1;
  constructor(private readonly rand: Rand) {}

  next(index: number): Spec[] {
    const out: Spec[] = [];
    const diff = Math.min(index / 25, 1);
    if (index === 0) return this.runway(out);
    for (const d of TRACK.slots) {
      const r = this.rand();
      const wall = 0.12 + 0.4 * diff, slalom = wall + 0.14, puddle = slalom + 0.2, boxes = puddle + 0.2;
      if (index === 1 && d < 24) this.coins(out, d, this.free);
      else if (r < wall) this.wall(out, d, diff);
      else if (r < slalom) this.slalom(out, d);
      else if (r < puddle) this.puddles(out, d, diff);
      else if (r < boxes) this.boxes(out, d);
      else this.snake(out, d);
    }
    return out;
  }

  private runway(out: Spec[]): Spec[] {
    for (let i = 0; i < 4; i++) out.push({ t: 'coin', x: 0, d: 6 + i * 2 });
    this.snake(out, 30);
    return out;
  }

  private wall(out: Spec[], d: number, diff: number): void {
    const step = Math.floor(this.rand() * 3) - 1; // -1, 0, +1
    const free = Math.min(2, Math.max(0, this.free + step));
    this.free = free;
    const others = [0, 1, 2].filter((l) => l !== free);
    const blocked = this.rand() < diff ? others : [others[Math.floor(this.rand() * others.length)]];
    for (const lane of blocked) out.push({ t: 'block', lane, d });
    this.coins(out, d, free);
    if (diff > 0.4 && this.rand() < 0.15) out.push({ t: 'coin', x: LX[free], d: d + 5, gold: true });
  }

  private slalom(out: Spec[], d: number): void {
    for (let k = 0; k < 4; k++) {
      const row = k % 2 ? [-6, -1.5, 3] : [-3, 1.5, 6];
      for (const x of row) out.push({ t: 'bollard', x, d: d - 4.5 + k * 3 });
      out.push({ t: 'coin', x: k % 2 ? -3.7 : -0.7, d: d - 3 + k * 3 });
    }
  }

  private puddles(out: Spec[], d: number, diff: number): void {
    const lanes = diff > 0.5 && this.rand() < 0.5 ? [0, 1, 2].filter((l) => l !== this.free) : [Math.floor(this.rand() * 3)];
    for (const l of lanes.slice(0, 2)) {
      out.push({ t: 'puddle', x: LX[l] + (this.rand() - 0.5), d, hw: 2.1, hd: 2.8 });
      this.coins(out, d, l);
    }
    if (this.rand() < 0.2) out.push({ t: 'coin', x: LX[lanes[0]], d, gold: true });
  }

  private boxes(out: Spec[], d: number): void {
    const l = Math.floor(this.rand() * 3);
    const n = 3 + Math.floor(this.rand() * 3);
    for (let i = 0; i < n; i++) out.push({ t: 'box', x: LX[l] + (this.rand() - 0.5) * 3, d: d + (this.rand() - 0.5) * 4 });
    this.coins(out, d, (l + 1 + Math.floor(this.rand() * 2)) % 3);
  }

  private snake(out: Spec[], d: number): void {
    for (let i = 0; i < 9; i++) out.push({ t: 'coin', x: Math.sin(i * 0.8 + this.rand()) * 4, d: d - 6 + i * 1.5 });
  }

  /** A short line of coins down a lane, centred on d. */
  private coins(out: Spec[], d: number, lane: number): void {
    for (let i = 0; i < 6; i++) out.push({ t: 'coin', x: LX[lane], d: d - 6 + i * 2.4 });
  }
}