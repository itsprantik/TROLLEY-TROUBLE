import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { SCORE } from '../core/Config';
import type { PhysicsWorld } from '../physics/PhysicsWorld';

interface Kind {
  name: string;
  value: number;
  weight: number; // spawn weight for random picks
  color: number;
  geo: THREE.BufferGeometry;
  scale?: number;
  gold?: boolean;
}

const rot = (g: THREE.BufferGeometry, x: number, y = 0, z = 0) => g.rotateX(x).rotateY(y).rotateZ(z);
const KINDS: Kind[] = [
  { name: 'apple', value: 10, weight: 18, color: 0xe63946, geo: new THREE.SphereGeometry(0.17, 8, 6) },
  { name: 'milk', value: 15, weight: 13, color: 0xdcecff, geo: new THREE.BoxGeometry(0.16, 0.3, 0.16) },
  { name: 'cereal', value: 20, weight: 12, color: 0xf4a300, geo: new THREE.BoxGeometry(0.27, 0.38, 0.1) },
  { name: 'banana', value: 10, weight: 16, color: 0xffe14d, geo: rot(new THREE.TorusGeometry(0.2, 0.05, 6, 10, Math.PI * 0.9), 0, 0, Math.PI * 0.05) },
  { name: 'bread', value: 15, weight: 11, color: 0xc8863c, geo: new THREE.BoxGeometry(0.38, 0.17, 0.17) },
  { name: 'snack', value: 12, weight: 13, color: 0x3a86ff, geo: new THREE.BoxGeometry(0.24, 0.32, 0.07) },
  { name: 'coin', value: 5, weight: 30, color: 0xffc400, geo: rot(new THREE.CylinderGeometry(0.17, 0.17, 0.04, 12), Math.PI / 2), gold: true },
  { name: 'golden', value: 100, weight: 0, color: 0xffd24a, geo: new THREE.CylinderGeometry(0.15, 0.15, 0.3, 8), scale: 1.5, gold: true },
];
const KIND = Object.fromEntries(KINDS.map((k, i) => [k.name, i])) as Record<string, number>;
const HEIGHT = 0.7; // pickup height above the floor
const ANIM = 0.4; // collect animation seconds

export interface Pickup {
  kind: string;
  value: number;
  pos: THREE.Vector3;
}

interface Item {
  kind: number;
  slot: number; // index inside the kind's InstancedMesh
  x: number;
  y: number;
  z: number;
  phase: number;
  t: number; // -1 = alive, >= 0 = collect animation time, -2 = unused pool slot
}

/** Pool size per kind for streaming mode. */
const POOL: Record<string, number> = { coin: 70, golden: 6 };
const POOL_DEFAULT = 8;

function rng(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Instanced pickups. Static mode (default): placed along the store route, candidates overlapping static geometry are dropped.
 * Stream mode: a fixed pool filled by spawn() and freed by release() (Endless track).
 */
export class Collectibles {
  private readonly rand = rng(2024);
  private readonly items: Item[] = [];
  private readonly meshes: THREE.InstancedMesh[] = [];
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly s = new THREE.Vector3();
  private readonly p = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private time = 0;

  constructor(scene: THREE.Scene, private readonly physics: PhysicsWorld, private readonly stream = false) {
    if (stream) KINDS.forEach((k, kind) => { for (let i = 0; i < (POOL[k.name] ?? POOL_DEFAULT); i++) this.items.push({ kind, slot: 0, x: 0, y: 0, z: 0, phase: 0, t: -2 }); });
    else this.layout();
    const counts = KINDS.map((_, k) => this.items.filter((i) => i.kind === k).length);
    KINDS.forEach((k, ki) => {
      const mat = new THREE.MeshStandardMaterial({
        color: k.color, flatShading: true, roughness: 0.5, metalness: k.gold ? 0.5 : 0,
        emissive: k.color, emissiveIntensity: k.gold ? 0.5 : 0.3,
      });
      const im = new THREE.InstancedMesh(k.geo, mat, Math.max(counts[ki], 1));
      im.count = counts[ki];
      im.castShadow = true;
      im.frustumCulled = false;
      this.meshes.push(im);
      scene.add(im);
    });
    const next = KINDS.map(() => 0);
    for (const it of this.items) it.slot = next[it.kind]++;
    this.animate(0);
  }

  /** Pickups in the level (0 in stream mode: the track is endless). */
  get total(): number {
    return this.stream ? 0 : this.items.length;
  }

  /** Stream mode: place a pickup of `name`; ignored when the pool for that kind is full. */
  spawn(name: string, x: number, y: number, z: number): void {
    const kind = KIND[name];
    const it = this.items.find((i) => i.kind === kind && i.t === -2);
    if (it) Object.assign(it, { x, y, z, phase: this.rand() * 6.28, t: -1 });
  }

  /** Stream mode: free every pickup below yLimit. */
  release(yLimit: number): void {
    for (const it of this.items) if (it.t !== -2 && it.y < yLimit) it.t = -2;
  }

  /** Check pickups against the cart position. Call every fixed step. */
  collect(x: number, z: number, y = 0): Pickup[] {
    const out: Pickup[] = [];
    const r2 = SCORE.pickupRadius * SCORE.pickupRadius;
    for (const it of this.items) {
      if (it.t !== -1) continue;
      const dx = it.x - x, dz = it.z - z;
      if (dx * dx + dz * dz > r2 || (this.stream && Math.abs(it.y - y) > 1.6)) continue;
      it.t = 0;
      const k = KINDS[it.kind];
      out.push({ kind: k.name, value: k.value, pos: new THREE.Vector3(it.x, it.y + HEIGHT, it.z) });
    }
    return out;
  }

  /** Spin/bob and play collect animations. Call every render frame. */
  animate(dt: number): void {
    this.time += dt;
    for (const it of this.items) {
      const k = KINDS[it.kind];
      let scale = it.t === -2 ? 0 : (k.scale ?? 1) * 1.5, lift = Math.sin(this.time * 2.4 + it.phase) * 0.06, spin = this.time * 1.8 + it.phase;
      if (it.t >= 0) {
        it.t += dt;
        const a = Math.min(it.t / ANIM, 1);
        scale *= a >= 1 ? 0 : 1 + 0.6 * a - a * a * 1.6 * a; // pop up, then vanish
        if (a >= 1 && this.stream) it.t = -2; // recycle the slot
        lift += a * 0.8;
        spin += a * 12;
      }
      this.p.set(it.x, it.y + HEIGHT + lift, it.z);
      this.q.setFromAxisAngle(this.up, spin);
      this.s.setScalar(Math.max(scale, 0));
      this.meshes[it.kind].setMatrixAt(it.slot, this.m.compose(this.p, this.q, this.s));
    }
    for (const im of this.meshes) im.instanceMatrix.needsUpdate = true;
  }

  reset(): void {
    for (const it of this.items) it.t = this.stream ? -2 : -1;
  }

  // ---- placement ---------------------------------------------------------

  private pickKind(): number {
    const total = KINDS.reduce((a, k) => a + k.weight, 0);
    let r = this.rand() * total;
    for (let i = 0; i < KINDS.length; i++) if ((r -= KINDS[i].weight) < 0) return i;
    return 0;
  }

  private add(kind: number, x: number, z: number): void {
    if (this.blocked(x, z)) return;
    this.items.push({ kind, slot: 0, x, y: 0, z, phase: this.rand() * 6.28, t: -1 });
  }

  /** True if a pickup-sized ball overlaps static geometry. */
  private blocked(x: number, z: number): boolean {
    const hit = this.physics.world.intersectionWithShape(
      { x, y: HEIGHT, z }, { x: 0, y: 0, z: 0, w: 1 }, new RAPIER.Ball(0.3), RAPIER.QueryFilterFlags.EXCLUDE_DYNAMIC,
    );
    return hit !== null;
  }

  private trail(fn: (t: number) => [number, number], n: number, kind?: number): void {
    for (let i = 0; i < n; i++) {
      const [x, z] = fn(i / Math.max(n - 1, 1));
      this.add(kind ?? this.pickKind(), x, z);
    }
  }

  private layout(): void {
    const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
    // Start: coins leading off
    this.trail((t) => [0, lerp(-3, -8, t)], 4, KIND.coin);
    // Main aisles: weaving centre trail + side-lane rows
    this.trail((t) => [Math.sin(t * Math.PI * 5) * 1.8, lerp(-9, -46, t)], 22);
    for (const s of [-1, 1]) {
      for (const [z0, z1] of [[-11, -19], [-24, -32], [-37, -45]]) this.trail((t) => [s * 6.5, lerp(z0, z1, t)], 5);
    }
    // Narrow passage: zig-zag
    this.trail((t) => [Math.sin(t * Math.PI * 4) * 0.9, lerp(-48, -62, t)], 11);
    // Final hall: slalom trail + outer arcs
    this.trail((t) => [Math.sin(t * Math.PI * 6) * 1.4, lerp(-64, -88, t)], 16);
    for (const s of [-1, 1]) this.trail((t) => [s * (5 + Math.sin(t * Math.PI * 3)), lerp(-65, -88, t)], 9);
    // Rare golden groceries in risky spots (wet patches, tight corners)
    for (const [x, z] of [[0, -30], [-6, -68], [6, -76], [0, -84], [-12, -40], [12, -86]] as const) this.add(KIND.golden, x, z);
  }
}