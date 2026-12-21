import type RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Collectibles } from '../gameplay/Collectibles';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import { rampGeom } from './Features';
import type { Kit } from './Kit';
import type { Level } from './Level';
import { makePuddle, shimmer, tiledFloor, type PuddleSpec } from './Surfaces';
import { rng, TRACK, TrackGen, type Spec } from './TrackGen';

const P = 'SM_Prop_';
const AISLE = [1, 2, 3, 4].map((i) => `${P}Market_Aisle_Preset_0${i}`);
const BOX = [1, 2, 3, 4].map((i) => `${P}Cardboard_Box_0${i}`);
const BOLLARD = `${P}Bollard_01`;
const TWO_PI = Math.PI * 2;
const { seg: L, rise: RISE, cx: C, land: T, wallH: WH, x: X } = TRACK;
const HALF_W = 18; // landing half width (two corridors + atrium)

interface Unit {
  index: number;
  group: THREE.Group;
  bodies: RAPIER.RigidBody[];
  loose: { body: RAPIER.RigidBody; mesh: THREE.Object3D; halfY: number }[];
  puddles: PuddleSpec[];
  water: THREE.MeshStandardMaterial[];
  own: { dispose(): void }[];
  baked: Map<THREE.Material, THREE.BufferGeometry[]>;
}

/**
 * Endless tower: a hairpin spiral of 60 m runs, each rising 5 m, joined by flat U-turn landings.
 * Run k sits exactly 10 m above run k-2, so the floors stack. Floors are streamed by the cart's height.
 * Even runs head -Z in the left corridor, odd runs head +Z in the right one. Lives at x = TRACK.x.
 */
export class EndlessTrack implements Level {
  private readonly units = new Map<number, Unit>();
  private readonly runMat = tiledFloor(TRACK.half * 2, L);
  private readonly landMat = tiledFloor(HALF_W * 2, T);
  private readonly wallMat = new THREE.MeshStandardMaterial({ color: 0xe9eef5, roughness: 0.9 });
  private readonly darkMat = new THREE.MeshStandardMaterial({ color: 0x3b4a6b, roughness: 0.9 });
  private gen = new TrackGen(rng(1));
  private nextIndex = 0;
  private cur = -1;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly physics: PhysicsWorld,
    private readonly kit: Kit,
    private readonly items: Collectibles,
  ) {
    this.reset();
  }

  // ---- Level -------------------------------------------------------------

  gripAt(x: number, z: number, y = 0): number {
    for (const u of this.units.values()) {
      for (const w of u.puddles) if (Math.abs((w.y ?? 0) - y) < 1.5 && ((x - w.x) / w.hw) ** 2 + ((z - w.z) / w.hd) ** 2 < 1) return 0.3;
    }
    return 1;
  }

  /** Keep floors cur-behind .. cur+ahead around the cart's height. */
  advance(y: number): void {
    const cur = Math.max(0, Math.floor((y + 0.3) / RISE));
    if (cur === this.cur) return;
    this.cur = cur;
    while (this.nextIndex <= cur + TRACK.ahead) this.build(this.nextIndex++);
    for (const [i, u] of this.units) if (i < cur - TRACK.behind) this.drop(u);
    this.items.release((cur - TRACK.behind) * RISE - 0.1);
  }

  update(): void {}

  sync(): void {
    for (const u of this.units.values()) {
      shimmer(u.water);
      for (const { body, mesh, halfY } of u.loose) {
        const t = body.translation(), q = body.rotation();
        mesh.position.set(t.x, t.y - halfY, t.z);
        mesh.quaternion.set(q.x, q.y, q.z, q.w);
      }
    }
  }

  reset(): void {
    for (const u of [...this.units.values()]) this.drop(u);
    this.items.reset();
    this.gen = new TrackGen(rng((Math.random() * 1e9) | 0));
    this.nextIndex = 0;
    this.cur = -1;
    this.advance(0);
  }

  // ---- geometry helpers --------------------------------------------------

  private static even(k: number): boolean {
    return k % 2 === 0;
  }

  /** Corridor centre x of run k. */
  private cxOf(k: number): number {
    return X + (EndlessTrack.even(k) ? -C : C);
  }

  /** World z of distance d along run k. */
  private zAt(k: number, d: number): number {
    return EndlessTrack.even(k) ? -d : -L + d;
  }

  /** Surface height of distance d along run k. */
  private yAt(k: number, d: number): number {
    return k * RISE + (RISE * d) / L;
  }

  private drop(u: Unit): void {
    for (const b of u.bodies) this.physics.world.removeRigidBody(b);
    for (const l of u.loose) this.physics.world.removeRigidBody(l.body);
    this.scene.remove(u.group);
    for (const o of u.own) o.dispose();
    this.units.delete(u.index);
  }

  /** Own mesh (its geometry is freed when the unit is dropped). */
  private mesh(u: Unit, parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, receive = false): void {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.receiveShadow = receive;
    parent.add(m);
    u.own.push(geo);
  }

  private box(u: Unit, x: number, y: number, z: number, hx: number, hy: number, hz: number): void {
    u.bodies.push(this.physics.addBox([x, y, z], [hx, hy, hz]));
  }

  /** Flat landing slab at height y. `edge` is the z where the runs attach, `dir` is +1 when it extends toward +Z. */
  private landing(u: Unit, y: number, edge: number, dir: number, atriumWallTo: number): void {
    const zc = edge + (dir * T) / 2, zFar = edge + dir * (T + 0.5);
    this.box(u, X, y - 0.5, zc, HALF_W + 0.5, 0.5, T / 2);
    for (const s of [-1, 1]) this.box(u, X + s * (HALF_W + 0.5), y + 1.7, zc, 0.5, 2.7, T / 2);
    this.box(u, X, y + 1.7, zFar, HALF_W + 1, 2.7, 0.5);
    // Closes the open shaft between the two corridors (and, at the start, the empty right corridor).
    const w0 = -3, w1 = atriumWallTo;
    this.box(u, X + (w0 + w1) / 2, y + 1.7, edge, (w1 - w0) / 2, 2.7, 0.5);

    const g = new THREE.Group();
    this.mesh(u, g, new THREE.PlaneGeometry(HALF_W * 2, T).rotateX(-Math.PI / 2), this.landMat, X, y, zc, true);
    this.mesh(u, g, new THREE.BoxGeometry(HALF_W * 2 + 2, 0.6, T), this.darkMat, X, y - 0.31, zc);
    for (const s of [-1, 1]) this.mesh(u, g, new THREE.BoxGeometry(1, WH, T), this.wallMat, X + s * (HALF_W + 0.5), y + WH / 2, zc);
    this.mesh(u, g, new THREE.BoxGeometry(HALF_W * 2 + 2, WH, 1), this.wallMat, X, y + WH / 2, zFar);
    this.mesh(u, g, new THREE.BoxGeometry(w1 - w0, WH, 1), this.wallMat, X + (w0 + w1) / 2, y + WH / 2, edge);
    u.group.add(g);
  }

  /** Coins along the U-turn so the player sees the way round. */
  private turnCoins(k: number, y: number, edge: number, dir: number): void {
    const a = this.cxOf(k), b = this.cxOf(k + 1);
    for (let i = 1; i < 8; i++) {
      const f = i / 8;
      this.items.spawn('coin', a + (b - a) * f, y, edge + dir * (3 + 8 * Math.sin(Math.PI * f)));
    }
  }

  // ---- unit = run k + the landing at its end ------------------------------

  private build(k: number): void {
    const u: Unit = { index: k, group: new THREE.Group(), bodies: [], loose: [], puddles: [], water: [], own: [], baked: new Map() };
    const even = EndlessTrack.even(k), cx = this.cxOf(k);
    const z0 = even ? 0 : -L, z1 = even ? -L : 0, y0 = k * RISE, y1 = y0 + RISE;
    const slab = rampGeom(z0, z1, y0, y1, 0, 0.5);
    u.bodies.push(this.physics.addTilted([cx, slab.y, slab.z], [8, 0.5, slab.length / 2], slab.pitch));
    const wall = rampGeom(z0, z1, y0, y1, WH, WH / 2, 0);
    for (const s of [-1, 1]) u.bodies.push(this.physics.addTilted([cx + s * (TRACK.half + 0.5), wall.y, wall.z], [0.5, WH / 2, wall.length / 2], wall.pitch));

    // Visuals live in a frame sitting on the slope's surface midpoint, tilted like the slab.
    const len = Math.hypot(L, RISE);
    const frame = new THREE.Group();
    frame.position.set(cx, (y0 + y1) / 2, (z0 + z1) / 2);
    frame.rotation.x = slab.pitch;
    this.mesh(u, frame, new THREE.PlaneGeometry(TRACK.half * 2, len).rotateX(-Math.PI / 2), this.runMat, 0, 0, 0, true);
    this.mesh(u, frame, new THREE.BoxGeometry(TRACK.half * 2 + 2, 0.6, len), this.darkMat, 0, -0.31, 0);
    for (const s of [-1, 1]) {
      this.mesh(u, frame, new THREE.BoxGeometry(1, WH, len), this.wallMat, s * (TRACK.half + 0.5), WH / 2, 0, true);
      this.mesh(u, frame, new THREE.BoxGeometry(1.05, 0.6, len), this.darkMat, s * (TRACK.half + 0.5), 0.3, 0);
    }
    u.group.add(frame);

    if (k === 0) this.landing(u, 0, 0, 1, 18); // start landing behind the first run
    this.landing(u, y1, even ? -L : 0, even ? -1 : 1, 3); // U-turn landing at the end
    this.turnCoins(k, y1, even ? -L : 0, even ? -1 : 1);

    this.shelves(u, k, slab.pitch);
    for (const sp of this.gen.next(k)) this.place(u, sp, k, slab.pitch);
    this.flush(u);
    this.scene.add(u.group);
    this.units.set(k, u);
  }

  /** Shelf rows along both walls, front facing the corridor (kit shelves face +X at yaw 0). */
  private shelves(u: Unit, k: number, pitch: number): void {
    const name = AISLE[k % AISLE.length];
    const half = this.kit.get(name).size.clone().multiplyScalar(0.5);
    for (const s of [-1, 1]) {
      for (let i = 0; i < 6; i++) {
        const d = 6 + i * 9.6;
        const x = this.cxOf(k) + s * (TRACK.half - half.x);
        const z = this.zAt(k, d), y = this.yAt(k, d) - 0.05;
        u.bodies.push(this.physics.addTilted([x, y + half.y * Math.cos(pitch), z], [half.x, half.y, half.z], pitch));
        this.bake(u, name, x, y, z, s < 0 ? 0 : Math.PI, pitch);
      }
    }
  }

  private place(u: Unit, sp: Spec, k: number, pitch: number): void {
    const z = this.zAt(k, sp.d), y = this.yAt(k, sp.d), cx = this.cxOf(k);
    switch (sp.t) {
      case 'coin':
        this.items.spawn(sp.gold ? 'golden' : 'coin', cx + sp.x, y, z);
        break;
      case 'puddle': {
        const w = { x: cx + sp.x, y, z, hw: sp.hw, hd: sp.hd };
        const { group, water } = makePuddle(w, k);
        group.rotation.x = pitch;
        u.group.add(group);
        u.water.push(water);
        u.puddles.push(w);
        u.own.push({
          dispose: () => group.traverse((o) => {
            const m = o as THREE.Mesh;
            if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); }
          }),
        });
        break;
      }
      case 'bollard':
        this.stat(u, BOLLARD, cx + sp.x, y, z, 0);
        break;
      case 'box':
        this.dyn(u, BOX[(Math.abs(k * 7 + Math.round(sp.x * 3)) | 0) % BOX.length], cx + sp.x, y, z, (sp.x * 5) % TWO_PI);
        break;
      case 'block': {
        // Shelf turned across the lane with its front toward the oncoming cart; two overlapping copies cover the lane.
        const name = AISLE[(k + sp.lane) % AISLE.length];
        const len = this.kit.get(name).size.z;
        const off = Math.max(0, (TRACK.laneW - len) / 2);
        const lx = cx + TRACK.lanes[sp.lane];
        const yaw = EndlessTrack.even(k) ? -Math.PI / 2 : Math.PI / 2;
        for (const o of off > 0 ? [-off, off] : [0]) this.stat(u, name, lx + o, y, z, yaw);
        break;
      }
    }
  }

  /** Static prop: collider plus baked (merged) visuals. */
  private stat(u: Unit, name: string, x: number, y: number, z: number, yaw: number): void {
    const half = this.kit.get(name).size.clone().multiplyScalar(0.5);
    u.bodies.push(this.physics.addBox([x, y - 0.05 + half.y, z], [half.x, half.y, half.z], false, 0.25, yaw));
    this.bake(u, name, x, y - 0.05, z, yaw, 0);
  }

  /** Loose cardboard box: its own body and mesh. */
  private dyn(u: Unit, name: string, x: number, y: number, z: number, yaw: number): void {
    const prop = this.kit.get(name);
    const half = prop.size.clone().multiplyScalar(0.5);
    const body = this.physics.addBox([x, y + half.y + 0.05, z], [half.x, half.y, half.z], true, 0.25, yaw);
    const g = new THREE.Group();
    for (const part of prop.parts) {
      const m = new THREE.Mesh(part.geometry, part.material);
      m.applyMatrix4(part.matrix);
      m.castShadow = m.receiveShadow = true;
      g.add(m);
    }
    g.rotation.y = yaw;
    u.group.add(g);
    u.loose.push({ body, mesh: g, halfY: half.y });
  }

  private readonly m4 = new THREE.Matrix4();
  private readonly q4 = new THREE.Quaternion();
  private readonly one = new THREE.Vector3(1, 1, 1);

  /** Collect a prop's parts, transformed to world space, to be merged per material in flush(). */
  private bake(u: Unit, name: string, x: number, y: number, z: number, yaw: number, pitch: number): void {
    this.q4.setFromEuler(new THREE.Euler(pitch, yaw, 0, 'XYZ'));
    this.m4.compose(new THREE.Vector3(x, y, z), this.q4, this.one);
    for (const part of this.kit.get(name).parts) {
      const g = part.geometry.clone().applyMatrix4(this.m4.clone().multiply(part.matrix));
      const list = u.baked.get(part.material as THREE.Material);
      if (list) list.push(g);
      else u.baked.set(part.material as THREE.Material, [g]);
    }
  }

  /** One mesh per material for all static props of the unit (keeps draw calls low). */
  private flush(u: Unit): void {
    for (const [mat, geos] of u.baked) {
      const merged = mergeGeometries(geos);
      const out = merged ? [merged] : geos; // shortcut: unmergeable parts stay separate meshes
      for (const g of out) {
        const m = new THREE.Mesh(g, mat);
        m.castShadow = m.receiveShadow = true;
        u.group.add(m);
        u.own.push(g);
      }
      if (merged) for (const g of geos) g.dispose();
    }
    u.baked.clear();
  }
}