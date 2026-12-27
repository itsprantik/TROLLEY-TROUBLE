import type RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { Collectibles } from '../gameplay/Collectibles';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import { Lift, rampGeom } from './Features';
import type { Kit } from './Kit';
import type { Level } from './Level';
import { makePuddle, shimmer, tiledFloor, type PuddleSpec } from './Surfaces';
import { rng, TRACK } from './TrackGen';

const P = 'SM_Prop_';
const SHELF = `${P}Market_Aisle_Preset_02`; // the aisle preset that is stocked with goods (faces +X at yaw 0)
const FRIDGES = [`${P}Market_Drinks_Fridge_01`, `${P}Market_Deli_Fridge_02`, `${P}Market_Drinks_Fridge_02`]; // face +Z at yaw 0
const BOX = [1, 2, 3, 4].map((i) => `${P}Cardboard_Box_0${i}`);
const { rise: RISE, wallH: WH, x: X } = TRACK;

const HX = 28; // half width of every floor (x)
const ZS = 6; // south wall z
const ZN = -56; // north wall z
const RAMP = { x0: 20, x1: 28, zFoot: -20, zTop: -48 }; // x relative to X; climbs toward -Z along the east wall
const HOLE = 2.1; // half size of an elevator shaft opening (platform is 4 x 4)

type Rect = { x0: number; x1: number; z0: number; z1: number };

interface Unit {
  index: number;
  group: THREE.Group;
  bodies: RAPIER.RigidBody[];
  loose: { body: RAPIER.RigidBody; mesh: THREE.Object3D; halfY: number }[];
  puddles: PuddleSpec[];
  water: THREE.MeshStandardMaterial[];
  lifts: { lift: Lift; group: THREE.Group }[];
  own: { dispose(): void }[];
  baked: Map<string, THREE.Matrix4[]>;
}

/**
 * Endless tower of identical-size marts, stacked 5 m apart. Every floor has its own shelf layout.
 * A narrow ramp runs along the east wall (the foot is at z -20, it climbs north) and an elevator sits in a
 * west corner (north-west on even floors, south-west on odd floors). Floors stream by the cart's height.
 */
export class EndlessTrack implements Level {
  private readonly units = new Map<number, Unit>();
  private readonly floorMat = tiledFloor(1, 1); // UVs are world metres so all floor pieces line up
  private readonly rampLen = Math.hypot(RAMP.zFoot - RAMP.zTop, RISE);
  private readonly rampMat = tiledFloor(RAMP.x1 - RAMP.x0, this.rampLen);
  private readonly wallMat = new THREE.MeshStandardMaterial({ color: 0xe9eef5, roughness: 0.9 });
  private readonly darkMat = new THREE.MeshStandardMaterial({ color: 0x3b4a6b, roughness: 0.9 });
  private readonly hazMat = new THREE.MeshStandardMaterial({ color: 0xffc400, roughness: 0.8 });
  private seed = 1;
  private nextIndex = 0;
  private cur = -1;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly physics: PhysicsWorld,
    private readonly kit: Kit,
    private readonly items: Collectibles,
  ) {
    this.floorMat.map?.repeat.set(0.5, 0.5);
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

  update(dt: number): void {
    for (const u of this.units.values()) for (const { lift } of u.lifts) lift.update(dt);
  }

  sync(): void {
    for (const u of this.units.values()) {
      shimmer(u.water);
      for (const { lift, group } of u.lifts) group.position.set(lift.x, lift.y, lift.z);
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
    this.seed = (Math.random() * 1e9) | 0;
    this.nextIndex = 0;
    this.cur = -1;
    this.advance(0);
  }

  // ---- helpers -----------------------------------------------------------

  /** Elevator corner of floor f (lift goes f -> f+1). */
  private corner(f: number): { x: number; z: number; open: number } {
    return f % 2 === 0 ? { x: X - HX + 2.2, z: ZN + 2.2, open: 1 } : { x: X - HX + 2.2, z: ZS - 2.2, open: -1 };
  }

  private drop(u: Unit): void {
    for (const b of u.bodies) this.physics.world.removeRigidBody(b);
    for (const l of u.loose) this.physics.world.removeRigidBody(l.body);
    for (const l of u.lifts) this.physics.world.removeRigidBody(l.lift.body);
    this.scene.remove(u.group);
    for (const o of u.own) o.dispose();
    this.units.delete(u.index);
  }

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

  /** Flat floor rectangle (collider + underside + top with world-metre UVs). */
  private slabRect(u: Unit, y: number, r: Rect): void {
    const w = r.x1 - r.x0, d = r.z1 - r.z0, cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
    this.box(u, cx, y - 0.5, cz, w / 2, 0.5, d / 2);
    const top = new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2).translate(cx, y, cz);
    const pos = top.getAttribute('position'), uv = top.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i), pos.getZ(i));
    this.mesh(u, u.group, top, this.floorMat, 0, 0, 0, true);
    this.mesh(u, u.group, new THREE.BoxGeometry(w, 0.6, d), this.darkMat, cx, y - 0.31, cz);
  }

  /** The whole floor minus `holes`, cut along the hole edges and merged per row. */
  private slab(u: Unit, y: number, holes: Rect[]): void {
    const xs = [...new Set([X - HX, X + HX, ...holes.flatMap((h) => [h.x0, h.x1])])].sort((a, b) => a - b);
    const zs = [...new Set([ZN, ZS, ...holes.flatMap((h) => [h.z0, h.z1])])].sort((a, b) => a - b);
    for (let j = 0; j < zs.length - 1; j++) {
      let start = -1;
      for (let i = 0; i <= xs.length - 1; i++) {
        const solid = i < xs.length - 1 && !holes.some((h) => xs[i] >= h.x0 - 1e-6 && xs[i + 1] <= h.x1 + 1e-6 && zs[j] >= h.z0 - 1e-6 && zs[j + 1] <= h.z1 + 1e-6);
        if (solid && start < 0) start = i;
        if (!solid && start >= 0) {
          this.slabRect(u, y, { x0: xs[start], x1: xs[i], z0: zs[j], z1: zs[j + 1] });
          start = -1;
        }
      }
    }
  }

  /** Wall sign drawn on a canvas. `rotY` turns it to face into the room. */
  private sign(u: Unit, text: string, bg: string, fg: string, x: number, y: number, z: number, rotY: number, w: number, h: number): void {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = Math.round((512 * h) / w);
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.fillStyle = fg;
    ctx.font = `bold ${Math.round(c.height * 0.6)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, c.width / 2, c.height / 2 + 2, c.width - 20);
    const map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshBasicMaterial({ map });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    m.position.set(x, y, z);
    m.rotation.y = rotY;
    u.group.add(m);
    u.own.push(m.geometry, mat, map);
  }

  // ---- one floor ---------------------------------------------------------

  private build(f: number): void {
    const u: Unit = { index: f, group: new THREE.Group(), bodies: [], loose: [], puddles: [], water: [], lifts: [], own: [], baked: new Map() };
    const y = f * RISE, rand = rng(this.seed + f * 977);
    const strip: Rect = { x0: X + RAMP.x0, x1: X + RAMP.x1, z0: RAMP.zTop, z1: RAMP.zFoot };
    const holes = [strip];
    const prev = f > 0 ? this.corner(f - 1) : null;
    if (prev) holes.push({ x0: prev.x - HOLE, x1: prev.x + HOLE, z0: prev.z - HOLE, z1: prev.z + HOLE });
    this.slab(u, y, holes);
    this.walls(u, y);
    this.ramp(u, y);
    this.lift(u, f, y);
    if (prev) {
      // Fence on the open side of the shaft that the lift below comes up through.
      this.box(u, prev.x + 2.4, y + 0.5, prev.z, 0.15, 0.5, 2.1);
      this.mesh(u, u.group, new THREE.BoxGeometry(0.3, 1, 4.2), this.hazMat, prev.x + 2.4, y + 0.5, prev.z);
    }

    const blocks: Rect[] = [];
    this.layout(u, f, y, rand, blocks);
    this.fittings(u, y);
    this.stock(u, f, y, rand, blocks);
    this.sign(u, `FLOOR ${f + 1}`, '#1d2b53', '#ffffff', X - 8, y + 3.4, ZN + 0.51, 0, 9, 2);
    const c = this.corner(f);
    this.sign(u, 'ELEVATOR ▲', '#ffc400', '#1d2b53', c.x, y + 3.4, c.open > 0 ? ZN + 0.51 : ZS - 0.51, c.open > 0 ? 0 : Math.PI, 4.6, 1.2);
    this.sign(u, 'RAMP ▲', '#ffc400', '#1d2b53', X + HX - 0.51, y + 3.4, RAMP.zFoot + 5, -Math.PI / 2, 5, 1.2);
    this.sign(u, 'FRESH DRINKS', '#2e9e5b', '#ffffff', X + 8, y + 3.4, ZN + 0.51, 0, 8, 1.4);
    this.sign(u, 'SALE  SALE', '#d8352a', '#ffffff', X - HX + 0.51, y + 3.4, -30, Math.PI / 2, 8, 1.4);
    const bandMat = new THREE.MeshBasicMaterial({ color: 0x2e9e5b });
    for (const [w, bx, bz, ry] of [[HX * 2, X, ZN + 0.03, 0], [ZS - ZN, X - HX + 0.03, (ZS + ZN) / 2, Math.PI / 2]] as const) {
      const g = new THREE.PlaneGeometry(w, 0.5);
      u.own.push(g, bandMat);
      const b = new THREE.Mesh(g, bandMat);
      b.position.set(bx, y + 1.3, bz);
      b.rotation.y = ry;
      u.group.add(b);
    }
    this.flush(u);
    this.scene.add(u.group);
    this.units.set(f, u);
  }

  private walls(u: Unit, y: number): void {
    const w = HX * 2 + 2, d = ZS - ZN + 2;
    const cz = (ZS + ZN) / 2;
    for (const s of [-1, 1]) {
      this.box(u, X + s * (HX + 0.5), y + 1.7, cz, 0.5, 2.7, d / 2);
      this.mesh(u, u.group, new THREE.BoxGeometry(1, WH, d), this.wallMat, X + s * (HX + 0.5), y + WH / 2, cz);
    }
    for (const z of [ZN - 0.5, ZS + 0.5]) {
      this.box(u, X, y + 1.7, z, w / 2, 2.7, 0.5);
      this.mesh(u, u.group, new THREE.BoxGeometry(w, WH, 1), this.wallMat, X, y + WH / 2, z);
    }
  }

  /** Narrow ramp along the east wall up to the next floor's level. */
  private ramp(u: Unit, y: number): void {
    const { x0, x1, zFoot, zTop } = RAMP;
    const cx = X + (x0 + x1) / 2, hw = (x1 - x0) / 2;
    const slab = rampGeom(zFoot, zTop, y, y + RISE, 0, 0.5);
    u.bodies.push(this.physics.addTilted([cx, slab.y, slab.z], [hw, 0.5, slab.length / 2], slab.pitch));
    const rail = rampGeom(zFoot, zTop, y, y + RISE, 1.3, 0.65, 0);
    u.bodies.push(this.physics.addTilted([X + x0 + 0.15, rail.y, rail.z], [0.15, 0.65, rail.length / 2], rail.pitch));

    const frame = new THREE.Group();
    frame.position.set(cx, y + RISE / 2, (zFoot + zTop) / 2);
    frame.rotation.x = slab.pitch;
    this.mesh(u, frame, new THREE.PlaneGeometry(hw * 2, this.rampLen).rotateX(-Math.PI / 2), this.rampMat, 0, 0, 0, true);
    this.mesh(u, frame, new THREE.BoxGeometry(hw * 2, 0.6, this.rampLen), this.darkMat, 0, -0.31, 0);
    this.mesh(u, frame, new THREE.BoxGeometry(0.3, 1.3, this.rampLen), this.hazMat, -hw + 0.15, 0.65, 0); // inside the strip: a rail flush with the slab edge z-fights
    u.group.add(frame);
  }

  /** Elevator from this floor to the next, in this floor's corner. */
  private lift(u: Unit, f: number, y: number): void {
    const c = this.corner(f);
    const lift = new Lift(this.physics, c.x, c.z, 4, 4, y, y + RISE);
    lift.update(rng(this.seed + f)() * 6); // stagger
    const group = new THREE.Group();
    const plat = new THREE.Mesh(new THREE.BoxGeometry(4, 0.4, 4), this.hazMat);
    plat.position.y = -0.18; // 2 cm proud of the floor so the two surfaces do not z-fight
    const h = lift.rise + 0.6;
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(4, h, 0.2), this.darkMat);
    skirt.position.set(0, -0.4 - h / 2, 1.9);
    group.add(plat, skirt);
    group.position.set(lift.x, lift.y, lift.z); // sync() only runs while Endless is active
    u.own.push(plat.geometry, skirt.geometry);
    u.group.add(group);
    u.lifts.push({ lift, group });
  }

  /** Shelf rows for this floor; four layouts cycle, with random lengths. Rows stay clear of the ramp, elevators and spawn. */
  private layout(u: Unit, f: number, y: number, rand: () => number, blocks: Rect[]): void {
    const len = 2.5;
    // axis 'z': shelves run north from zStart; axis 'x': shelves run east from xStart.
    // keep shelves out of both elevator corners (this floor's lift and the shaft coming up)
    const cs = [this.corner(f), ...(f > 0 ? [this.corner(f - 1)] : [])];
    const free = (x0: number, x1: number, z0: number, z1: number) => !cs.some((c) => x1 > c.x - 4 && x0 < c.x + 4.5 && z1 > c.z - 4.5 && z0 < c.z + 4.5);
    const rowZ = (x: number, zStart: number, n: number, yaw: number) => {
      for (let i = 0; i < n; i++) {
        const z = zStart - len * (i + 0.5);
        if (free(X + x - 1.2, X + x + 1.2, z - 1.25, z + 1.25)) this.stat(u, SHELF, X + x, y, z, yaw);
      }
      blocks.push({ x0: X + x - 1.2, x1: X + x + 1.2, z0: zStart - len * n - 0.5, z1: zStart + 0.5 });
    };
    const rowX = (z: number, xStart: number, n: number, yaw: number) => {
      for (let i = 0; i < n; i++) {
        const x = X + xStart + len * (i + 0.5);
        if (free(x - 1.25, x + 1.25, z - 1.2, z + 1.2)) this.stat(u, SHELF, x, y, z, yaw);
      }
      blocks.push({ x0: X + xStart - 0.5, x1: X + xStart + len * n + 0.5, z0: z - 1.2, z1: z + 1.2 });
    };
    const n = (a: number, b: number) => a + Math.floor(rand() * (b - a + 1));
    switch (f % 4) {
      case 0: // long rows facing each other in pairs
        [-19, -12, -3, 4, 13].forEach((x, i) => {
          const yaw = i % 2 === 0 ? 0 : Math.PI;
          rowZ(x, -9, n(4, 6), yaw);
          rowZ(x, -31, n(4, 6), yaw);
        });
        break;
      case 1: // cross rows
        [-13, -21, -29, -37, -45].forEach((z, i) => {
          const yaw = i % 2 === 0 ? -Math.PI / 2 : Math.PI / 2;
          rowX(z, -22, n(3, 4), yaw);
          rowX(z, 0, n(4, 5), yaw);
        });
        break;
      case 2: // islands: two back-to-back rows
        for (const x of [-19, -6, 7]) {
          for (const z of [-10, -28, -42]) {
            rowZ(x - 0.9, z, n(2, 3), Math.PI);
            rowZ(x + 0.9, z, n(2, 3), 0);
          }
        }
        break;
      default: // ring with doorways
        rowX(-14, -20, 3, Math.PI / 2);
        rowX(-14, -3, 5, Math.PI / 2);
        rowX(-44, -20, 3, -Math.PI / 2);
        rowX(-44, -3, 5, -Math.PI / 2);
        rowZ(-20, -17, 3, 0);
        rowZ(-20, -34, 3, 0);
        rowZ(11, -17, 3, Math.PI);
        rowZ(11, -34, 3, Math.PI);
        rowX(-29, -12, 3, -Math.PI / 2); // centre island
    }
  }

  /** Fridges along the north and west walls. */
  private fittings(u: Unit, y: number): void {
    const place = (name: string, x: number, z: number, yaw: number) => {
      const s = this.kit.get(name).size;
      const turned = Math.abs(Math.sin(yaw)) > 0.5;
      u.bodies.push(this.physics.addBox([x, y + s.y / 2, z], [s.x / 2, s.y / 2, s.z / 2], false, 0.25, yaw));
      this.bake(u, name, x, y, z, yaw);
      return turned ? s.x : s.z;
    };
    FRIDGES.forEach((_, i) => {
      for (let j = 0; j < 2; j++) {
        const name = FRIDGES[(i + j) % 3];
        const s = this.kit.get(name).size;
        place(name, X - 12 + (i * 2 + j) * 5.2, ZN + s.z / 2, 0);
      }
    });
    for (let i = 0; i < 5; i++) {
      const name = FRIDGES[i % 3];
      const s = this.kit.get(name).size;
      place(name, X - HX + s.z / 2, -12 - i * 6.5, Math.PI / 2);
    }
  }

  /** Coins, puddles and loose boxes on open floor. */
  private stock(u: Unit, f: number, y: number, rand: () => number, blocks: Rect[]): void {
    const c = this.corner(f), p = f > 0 ? this.corner(f - 1) : null;
    const open = (x: number, z: number, m: number) =>
      !blocks.some((b) => x > b.x0 - m && x < b.x1 + m && z > b.z0 - m && z < b.z1 + m) &&
      !(x > X + 16 && z < RAMP.zFoot + 3 && z > RAMP.zTop - 3) &&
      !(Math.abs(x - c.x) < 5 && Math.abs(z - c.z) < 5) &&
      !(p && Math.abs(x - p.x) < 5 && Math.abs(z - p.z) < 5) &&
      !(f === 0 && Math.abs(x - X) < 6 && Math.abs(z) < 6);
    const spot = (m: number): [number, number] | null => {
      for (let t = 0; t < 40; t++) {
        const x = X - 24 + rand() * 40, z = ZN + 5 + rand() * 58;
        if (open(x, z, m)) return [x, z];
      }
      return null;
    };
    for (let i = 0; i < 18; i++) {
      const s = spot(1.2);
      if (s) this.items.spawn(i === 0 ? 'golden' : 'coin', s[0], y, s[1]);
    }
    for (let i = 0; i < 3; i++) {
      const s = spot(3);
      if (!s) continue;
      const w = { x: s[0], y, z: s[1], hw: 2.2, hd: 1.6 };
      const { group, water } = makePuddle(w, f * 3 + i);
      u.group.add(group);
      u.water.push(water);
      u.puddles.push(w);
      u.own.push({
        dispose: () => group.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); }
        }),
      });
    }
    for (let i = 0; i < 4; i++) {
      const s = spot(1.5);
      if (s) this.dyn(u, BOX[i % BOX.length], s[0], y, s[1], rand() * Math.PI);
    }
  }

  // ---- props -------------------------------------------------------------

  /** Static prop: collider plus a baked (instanced) visual. */
  private stat(u: Unit, name: string, x: number, y: number, z: number, yaw: number): void {
    const half = this.kit.get(name).size.clone().multiplyScalar(0.5);
    u.bodies.push(this.physics.addBox([x, y + half.y, z], [half.x, half.y, half.z], false, 0.25, yaw));
    this.bake(u, name, x, y, z, yaw);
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

  private readonly q4 = new THREE.Quaternion();
  private readonly one = new THREE.Vector3(1, 1, 1);

  /** Remember a static prop's world matrix; flush() draws them as instances (same as the store). */
  private bake(u: Unit, name: string, x: number, y: number, z: number, yaw: number): void {
    this.q4.setFromEuler(new THREE.Euler(0, yaw, 0));
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), this.q4, this.one);
    const list = u.baked.get(name);
    if (list) list.push(m);
    else u.baked.set(name, [m]);
  }

  /** One InstancedMesh per prop part for the floor (keeps draw calls low). */
  private flush(u: Unit): void {
    for (const [name, mats] of u.baked) {
      for (const part of this.kit.get(name).parts) {
        const im = new THREE.InstancedMesh(part.geometry, part.material, mats.length);
        mats.forEach((m, i) => im.setMatrixAt(i, m.clone().multiply(part.matrix)));
        im.receiveShadow = true;
        u.group.add(im);
        u.own.push(im);
      }
    }
    u.baked.clear();
  }
}