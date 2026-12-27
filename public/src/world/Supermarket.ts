import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { CART } from '../core/Config';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type { Kit, Prop } from './Kit';
import { addRamp, Lift, rampGeom } from './Features';
import type { Level } from './Level';
import { buildMall } from './Mall';
import { makePuddle, shimmer, tiledFloor, type PuddleSpec } from './Surfaces';

/** Layout constants (metres). Route runs from z = 0 toward -Z. */
export const STORE = { halfW: 14, startZ: 8, endZ: -100, finishZ: -95, wallH: 3.2 } as const;

export type Wet = PuddleSpec;

const WET: Wet[] = [
  { x: 0, z: -30, hw: 3, hd: 2.5 },
  { x: -6, z: -68, hw: 3.5, hd: 3 },
  { x: 6, z: -76, hw: 3.5, hd: 3 },
  { x: 0, z: -84, hw: 4, hd: 2 },
];

const P = 'SM_Prop_';
const AISLE = [1, 2, 3, 4].map((i) => `${P}Market_Aisle_Preset_0${i}`);
const ENDCAP = [1, 2, 3, 4].map((i) => `${P}Market_Aisle_End_Preset_0${i}`);
const BOX = [1, 2, 3, 4].map((i) => `${P}Cardboard_Box_0${i}`);
const BOLLARD = `${P}Bollard_01`;

function rng(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Loose {
  body: RAPIER.RigidBody;
  meshes: THREE.Object3D;
  home: { x: number; y: number; z: number; yaw: number };
}

interface Placed {
  prop: Prop;
  mats: THREE.Matrix4[];
}

/** Supermarket level built from the kit: instanced static props + a few dynamic boxes. */
export class Supermarket implements Level {
  private readonly rand = rng(1337);
  private readonly placed = new Map<string, Placed>();
  private readonly dynamic: Loose[] = [];
  private readonly mats = new Map<number, THREE.MeshStandardMaterial>();

  constructor(
    private readonly scene: THREE.Scene,
    private readonly physics: PhysicsWorld,
    private readonly kit: Kit,
    layout: 'store' | 'mall' = 'store',
  ) {
    if (layout === 'mall') buildMall(this);
    else {
      this.shell();
      this.startArea();
      this.mainAisles();
      this.narrowPassage();
      this.finalSection();
      this.checkout();
      this.decor();
      WET.forEach((w, i) => this.puddle(w, i));
    }
    this.flush();
    this.physics.step(); // builds the query structures so spawn checks see the colliders
  }

  gripAt(x: number, z: number): number {
    return this.wet.some((w) => ((x - w.x) / w.hw) ** 2 + ((z - w.z) / w.hd) ** 2 < 1) ? CART.wetGrip : 1; // matches the blob shape
  }

  private readonly water: THREE.MeshStandardMaterial[] = [];
  private readonly lifts: { lift: Lift; group: THREE.Group }[] = [];
  /** Puddles; `wetAt` marks the slippery zones. */
  readonly wet: Wet[] = [];

  /** Fixed-step update (lifts). */
  update(dt: number): void {
    for (const { lift } of this.lifts) lift.update(dt);
  }

  sync(): void {
    for (const { lift, group } of this.lifts) group.position.set(lift.x, lift.y, lift.z);
    shimmer(this.water);
    for (const { body, meshes } of this.dynamic) {
      const t = body.translation();
      const q = body.rotation();
      meshes.position.set(t.x, t.y - meshes.userData.halfY, t.z);
      meshes.quaternion.set(q.x, q.y, q.z, q.w);
    }
  }

  // ---- layout ------------------------------------------------------------

  private shell(): void {
    const { halfW: W, startZ, endZ, wallH: H } = STORE;
    const len = startZ - endZ, cz = (startZ + endZ) / 2;
    this.physics.addBox([0, -0.5, cz], [W + 1, 0.5, len / 2 + 1]);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(W * 2, len), this.floorMat(W * 2, len));
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0, cz);
    floor.receiveShadow = true;
    this.scene.add(floor);

    this.block(-W - 0.5, cz, 1, len + 2, H, 0xe9eef5);
    this.block(W + 0.5, cz, 1, len + 2, H, 0xe9eef5);
    this.block(0, startZ + 0.5, W * 2, 1, H, 0xe9eef5);
    this.block(0, endZ - 0.5, W * 2, 1, H, 0xe9eef5);

    // Finish line stripe
    const f = new THREE.Mesh(new THREE.PlaneGeometry(W * 2, 1.2), this.checkerMat());
    f.rotation.x = -Math.PI / 2;
    f.position.set(0, 0.03, STORE.finishZ);
    this.scene.add(f);
  }

  puddle(w: Wet, i: number): void {
    this.wet.push(w);
    const { group, water } = makePuddle(w, i);
    this.scene.add(group);
    this.water.push(water);
  }

  startArea(): void {
    for (const s of [-1, 1]) {
      this.place(`${P}Market_Produce_Stand_01`, s * 11.5, 3, s > 0 ? Math.PI / 2 : -Math.PI / 2);
      this.place(`${P}Market_Food_Display_03`, s * 11.5, -3, s > 0 ? Math.PI / 2 : -Math.PI / 2);
    }
    this.cluster(-6, 2, 3);
  }

  /** Four shelf rows with cross-aisle gaps. */
  private mainAisles(): void {
    for (const x of [-9.5, -3.5, 3.5, 9.5]) {
      for (const z0 of [-10, -23, -36]) this.shelfRun(x, z0, 4, x < 0 ? 0 : Math.PI);
    }
    // Island displays in the cross aisles
    for (const z of [-20.5, -33.5]) {
      this.place(`${P}Market_Food_Display_02`, -6.5, z, 0);
      this.place(`${P}Market_Food_Display_02`, 6.5, z, 0);
    }
    for (const z of [-17, -29, -41]) this.cluster(this.rand() < 0.5 ? -6.5 : 6.5, z, 2 + Math.floor(this.rand() * 3));
    this.cluster(0, -26, 3);
    this.cluster(0, -42, 3);
    // Wall fridges and a centre row make the hall feel stocked
    for (const s of [-1, 1]) {
      for (let i = 0; i < 8; i++) this.place(`${P}Market_Drinks_Fridge_0${(i % 2) + 1}`, s * 13.1, -9 - i * 4.4, s > 0 ? -Math.PI / 2 : Math.PI / 2);
    }
    this.shelfRun(0, -10, 3, 0);
  }

  /** Solid partitions leave a 4 m corridor; shelves stagger to make it slalom. */
  private narrowPassage(): void {
    const z0 = -48, z1 = -63;
    for (const s of [-1, 1]) this.block(s * (2.8 + 5.6), (z0 + z1) / 2, 11.2, z0 - z1, STORE.wallH, 0xdde4ee);
    this.shelfRun(-2.4, -48, 3, 0);
    this.shelfRun(2.4, -55.5, 3, Math.PI);
    this.cluster(0, -52, 2);
    this.cluster(0, -60, 2);
  }

  /** Open hall: bollard slalom, box clusters, wet patches, fridges on the walls. */
  private finalSection(): void {
    for (let i = 0; i < 6; i++) {
      this.place(BOLLARD, i % 2 ? 2.5 : -2.5, -66 - i * 3.2, 0);
      this.place(BOLLARD, i % 2 ? 7.5 : -7.5, -67.6 - i * 3.2, 0);
    }
    for (const s of [-1, 1]) {
      for (let i = 0; i < 5; i++) {
        this.place(`${P}Market_Drinks_Fridge_0${(i % 2) + 1}`, s * 13.1, -66 - i * 4.5, s > 0 ? -Math.PI / 2 : Math.PI / 2);
      }
    }
    this.place(`${P}Market_Deli_Fridge_02`, -10, -74, Math.PI / 2);
    this.place(`${P}Market_Deli_Fridge_02`, 10, -80, Math.PI / 2);
    for (const [x, z, n] of [[-9, -70, 5], [9, -72, 5], [0, -78, 6], [-8, -85, 5], [8, -86, 5]] as const) this.cluster(x, z, n);
  }

  /** Counters with four lanes; the finish line is just past them. */
  private checkout(): void {
    for (const x of [-7.9, 0, 7.9]) { // gaps between counters are the lanes; more counters seal the finish
      this.place(`${P}Market_Checkout_Large_01`, x, -91, Math.PI / 2);
      this.place(`${P}Market_Checkout_Large_CashRegister_01`, x + 1, -91, Math.PI / 2, { y: 0.95, collide: false });
    }
  }

  /** Visual only: wall bands, hanging aisle signs, checkout numbers, section banners. */
  private decor(): void {
    const { halfW: W, startZ, endZ } = STORE;
    const cz = (startZ + endZ) / 2, len = startZ - endZ;
    for (const sg of [-1, 1]) {
      const band = new THREE.Mesh(new THREE.PlaneGeometry(len, 0.6), new THREE.MeshStandardMaterial({ color: 0x2e9e5b }));
      band.rotation.y = -sg * Math.PI / 2;
      band.position.set(sg * (W - 0.02), 1.3, cz);
      this.scene.add(band);
    }
    const trim = new THREE.MeshStandardMaterial({ color: 0x3a4660, roughness: 0.6 });
    for (const sg of [-1, 1]) {
      for (const [y, h, d] of [[0.12, 0.24, 0.12], [STORE.wallH - 0.12, 0.24, 0.2]] as const) { // baseboard + cornice
        const m = new THREE.Mesh(new THREE.BoxGeometry(d, h, len), trim);
        m.position.set(sg * (W - d / 2), y, cz);
        this.scene.add(m);
      }
    }
    const names = ['PRODUCE', 'BAKERY', 'DAIRY', 'SNACKS'];
    [-9.5, -3.5, 3.5, 9.5].forEach((x, i) => this.sign(`AISLE ${i + 1}  ${names[i]}`, x, 2.6, -8.6, 0, 3.2, 0.8, '#1d2b53', '#fff'));
    [-7.9, 0, 7.9].forEach((x, i) => this.sign(String(i + 1), x, 2.4, -88.5, 0, 1, 0.8, '#ffc400', '#1d2b53'));
    this.sign('FRESH DRINKS', -13.4, 2.4, -30, Math.PI / 2, 5, 0.9, '#2e9e5b', '#fff');
    this.sign('SALE  SALE  SALE', 13.4, 2.4, -30, -Math.PI / 2, 5, 0.9, '#d8352a', '#fff');
    this.sign('CHECKOUT', 0, 2.8, -86, 0, 5, 1, '#1d2b53', '#ffc400');
  }

  private sign(text: string, x: number, y: number, z: number, yaw: number, w: number, h: number, bg: string, fg: string): void {
    const cv = document.createElement('canvas');
    cv.width = 512; cv.height = Math.round(512 * h / w);
    const c = cv.getContext('2d');
    if (!c) return;
    c.fillStyle = bg; c.fillRect(0, 0, cv.width, cv.height);
    c.fillStyle = fg; c.font = `bold ${Math.round(cv.height * 0.6)}px sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(text, cv.width / 2, cv.height / 2, cv.width * 0.92);
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: t }));
    m.position.set(x, y, z);
    m.rotation.y = yaw;
    this.scene.add(m);
  }

  // ---- helpers -----------------------------------------------------------

  /** A row of n shelves running along -Z from z0, with end caps. Yaw 0 faces +X (shelf goods), PI faces -X. */
  shelfRun(x: number, z0: number, n: number, yaw: number, y = 0): void {
    const len = this.kit.get(AISLE[0]).size.z;
    for (let i = 0; i < n; i++) this.place(AISLE[1], x, z0 - len / 2 - i * len, yaw, { y }); // only preset 02 carries goods
    const cap = ENDCAP[Math.floor(this.rand() * ENDCAP.length)];
    this.place(cap, x, z0 + 0.3, 0, { y });
    this.place(cap, x, z0 - n * len - 0.3, Math.PI, { y });
  }

  /** Loose boxes (dynamic) scattered around a point. */
  cluster(cx: number, cz: number, n: number, y = 0): void {
    for (let i = 0; i < n; i++) {
      const name = BOX[Math.floor(this.rand() * BOX.length)];
      this.place(name, cx + (this.rand() - 0.5) * 3, cz + (this.rand() - 0.5) * 3, this.rand() * Math.PI, { dynamic: true, y });
    }
  }

  place(name: string, x: number, z: number, yaw: number, o: { y?: number; collide?: boolean; dynamic?: boolean } = {}): void {
    const prop = this.kit.get(name);
    const y = o.y ?? 0;
    const half = prop.size.clone().multiplyScalar(0.5);
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw),
      new THREE.Vector3(1, 1, 1),
    );

    if (o.dynamic) {
      this.dynamic.push(this.makeDynamic(name, x, y, z, yaw));
      return;
    }

    if (o.collide !== false) this.physics.addBox([x, y + half.y, z], [half.x, half.y, half.z], false, 1, yaw);
    let p = this.placed.get(name);
    if (!p) this.placed.set(name, (p = { prop, mats: [] }));
    p.mats.push(m);
  }

  private makeDynamic(name: string, x: number, y: number, z: number, yaw: number): Loose {
    const prop = this.kit.get(name);
    const half = prop.size.clone().multiplyScalar(0.5);
    const body = this.physics.addBox([x, y + half.y + 0.01, z], [half.x, half.y, half.z], true, 0.25, yaw);
    const g = new THREE.Group();
    for (const part of prop.parts) {
      const mesh = new THREE.Mesh(part.geometry, part.material);
      mesh.applyMatrix4(part.matrix);
      mesh.castShadow = mesh.receiveShadow = true;
      g.add(mesh);
    }
    g.userData.halfY = half.y;
    this.scene.add(g);
    return { body, meshes: g, home: { x, y: y + half.y + 0.01, z, yaw } };
  }

  reset(): void {
    for (const { body, home } of this.dynamic) {
      body.setTranslation({ x: home.x, y: home.y, z: home.z }, true);
      body.setRotation({ x: 0, y: Math.sin(home.yaw / 2), z: 0, w: Math.cos(home.yaw / 2) }, true);
      body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    }
  }

  /** Build one InstancedMesh per prop part. */
  flush(): void {
    for (const { prop, mats } of this.placed.values()) {
      for (const part of prop.parts) {
        const im = new THREE.InstancedMesh(part.geometry, part.material, mats.length);
        mats.forEach((m, i) => im.setMatrixAt(i, m.clone().multiply(part.matrix)));
        im.castShadow = im.receiveShadow = true;
        this.scene.add(im);
      }
    }
  }

  /** Ground-level floor (collider + tiled plane) with a safety slab under the whole area. */
  ground(x: number, z: number, w: number, d: number, visibleD = d, visibleZ = z): void {
    this.physics.addBox([x, -0.5, z], [w / 2, 0.5, d / 2]);
    const f = new THREE.Mesh(new THREE.PlaneGeometry(w, visibleD), this.floorMat(w, visibleD));
    f.rotation.x = -Math.PI / 2;
    f.position.set(x, 0, visibleZ);
    f.receiveShadow = true;
    this.scene.add(f);
  }

  /** Solid raised floor (top at `top`) spanning x/z centre + size; the top uses the tiled floor texture. */
  slab(x: number, z: number, w: number, d: number, top: number, color = 0xe9eef5): void {
    this.physics.addBox([x, top / 2, z], [w / 2, top / 2, d / 2]);
    const side = this.mat(color);
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, top, d), [side, side, this.floorMat(w, d), side, side, side]);
    m.position.set(x, top / 2, z);
    m.receiveShadow = m.castShadow = true;
    this.scene.add(m);
  }

  /** Slope rising toward -Z from (z0, y0) to (z1, y1), spanning x0..x1, with low rails on both sides. */
  ramp(x0: number, x1: number, z0: number, z1: number, y0: number, y1: number): void {
    const part = (a: number, b: number, g: ReturnType<typeof rampGeom>, color: number) => {
      addRamp(this.physics, a, b, g);
      const m = new THREE.Mesh(new THREE.BoxGeometry(b - a, g.thick * 2, g.length), this.mat(color));
      m.position.set((a + b) / 2, g.y, g.z);
      m.rotation.x = g.pitch;
      m.castShadow = m.receiveShadow = true;
      this.scene.add(m);
    };
    part(x0, x1, rampGeom(z0, z1, y0, y1), 0xf5c542);
    const rail = rampGeom(z0, z1, y0, y1, 1.3, 0.65, 0);
    part(x0, x0 + 0.3, rail, 0x3b4a6b);
    part(x1 - 0.3, x1, rail, 0x3b4a6b);
  }

  /** Elevator between yLow and yHigh centred at (x, z). */
  liftAt(x: number, z: number, w: number, d: number, yLow: number, yHigh: number, phase = 0): void {
    const lift = new Lift(this.physics, x, z, w, d, yLow, yHigh);
    lift.update(phase); // stagger start
    const group = new THREE.Group();
    const plat = new THREE.Mesh(new THREE.BoxGeometry(w, 0.4, d), this.mat(0xffc400));
    plat.position.y = -0.18; // 2 cm proud of the floor so the two surfaces do not z-fight
    const h = lift.rise + 0.6;
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.2), this.mat(0x2b3550));
    skirt.position.set(0, -0.4 - h / 2, d / 2 - 0.1);
    for (const o of [plat, skirt]) o.castShadow = o.receiveShadow = true;
    group.add(plat, skirt);
    this.scene.add(group);
    this.lifts.push({ lift, group });
  }

  block(x: number, z: number, w: number, d: number, h: number, color: number): void {
    this.physics.addBox([x, h / 2, z], [w / 2, h / 2, d / 2]);
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), this.mat(color));
    m.position.set(x, h / 2, z);
    m.castShadow = m.receiveShadow = true;
    this.scene.add(m);
  }

  private mat(color: number): THREE.MeshStandardMaterial {
    let m = this.mats.get(color);
    if (!m) this.mats.set(color, (m = new THREE.MeshStandardMaterial({ color, roughness: 0.9 })));
    return m;
  }

  private canvasTex(draw: (c: CanvasRenderingContext2D) => void, size = 128): THREE.CanvasTexture {
    const cv = document.createElement('canvas');
    cv.width = cv.height = size;
    const c = cv.getContext('2d');
    if (c) draw(c);
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  }

  private floorMat(w: number, l: number): THREE.MeshStandardMaterial {
    return tiledFloor(w, l);
  }

  private checkerMat(): THREE.MeshStandardMaterial {
    const t = this.canvasTex((c) => {
      c.fillStyle = '#fff'; c.fillRect(0, 0, 128, 128);
      c.fillStyle = '#111'; c.fillRect(0, 0, 64, 64); c.fillRect(64, 64, 64, 64);
    });
    t.repeat.set(STORE.halfW * 2 / 1.2, 1);
    return new THREE.MeshStandardMaterial({ map: t });
  }
}