import type RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { Collectibles } from '../gameplay/Collectibles';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type { Kit } from './Kit';
import type { Level } from './Level';
import { makePuddle, shimmer, tiledFloor, type PuddleSpec } from './Surfaces';
import { rng, TRACK, TrackGen, type Spec } from './TrackGen';

const P = 'SM_Prop_';
const AISLE = [1, 2, 3, 4].map((i) => `${P}Market_Aisle_Preset_0${i}`);
const BOX = [1, 2, 3, 4].map((i) => `${P}Cardboard_Box_0${i}`);
const BOLLARD = `${P}Bollard_01`;
const TWO_PI = Math.PI * 2;

interface Seg {
  index: number;
  group: THREE.Group;
  bodies: RAPIER.RigidBody[];
  loose: { body: RAPIER.RigidBody; mesh: THREE.Object3D; halfY: number }[];
  puddles: PuddleSpec[];
  water: THREE.MeshStandardMaterial[];
}

/**
 * Endless corridor streamed in segments: segments ahead of the cart are generated, segments behind are removed.
 * Nothing teleports; the track just keeps being built in front of the cart. Lives at x = TRACK.x.
 */
export class EndlessTrack implements Level {
  private readonly segs = new Map<number, Seg>();
  private readonly floorMat = tiledFloor(TRACK.half * 2, TRACK.seg);
  private readonly wallMat = new THREE.MeshStandardMaterial({ color: 0xe9eef5, roughness: 0.9 });
  private readonly stripeMat = new THREE.MeshStandardMaterial({ color: 0x3b4a6b, roughness: 0.9 });
  private gen = new TrackGen(rng(1));
  private nextIndex = 0; // next segment index to generate
  private cur = 0;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly physics: PhysicsWorld,
    private readonly kit: Kit,
    private readonly items: Collectibles,
  ) {
    physics.addBox([TRACK.x, TRACK.wallH / 2, 3.5], [TRACK.half, TRACK.wallH / 2, 0.5]); // back wall behind the start
    this.reset();
  }

  // ---- Level -------------------------------------------------------------

  gripAt(x: number, z: number): number {
    for (const seg of this.segs.values()) {
      for (const w of seg.puddles) if (((x - w.x) / w.hw) ** 2 + ((z - w.z) / w.hd) ** 2 < 1) return 0.3;
    }
    return 1;
  }

  /** Keep the window of segments around the cart. */
  advance(z: number): void {
    const cur = Math.max(0, Math.floor(-z / TRACK.seg));
    if (cur === this.cur && this.segs.size > 0) return;
    this.cur = cur;
    while (this.nextIndex <= cur + TRACK.ahead) this.build(this.nextIndex++);
    for (const [i, seg] of this.segs) if (i < cur - TRACK.behind) this.drop(seg);
    this.items.release(-(cur - TRACK.behind + 1) * TRACK.seg);
  }

  update(): void {}

  sync(): void {
    for (const seg of this.segs.values()) {
      shimmer(seg.water);
      for (const { body, mesh, halfY } of seg.loose) {
        const t = body.translation(), q = body.rotation();
        mesh.position.set(t.x, t.y - halfY, t.z);
        mesh.quaternion.set(q.x, q.y, q.z, q.w);
      }
    }
  }

  reset(): void {
    for (const seg of [...this.segs.values()]) this.drop(seg);
    this.segs.clear();
    this.items.reset();
    this.gen = new TrackGen(rng((Math.random() * 1e9) | 0));
    this.nextIndex = 0;
    this.cur = 0;
    this.advance(0);
  }

  // ---- segments ----------------------------------------------------------

  private zAt(index: number, d: number): number {
    return -(index * TRACK.seg + d);
  }

  private drop(seg: Seg): void {
    for (const b of seg.bodies) this.physics.world.removeRigidBody(b);
    for (const l of seg.loose) this.physics.world.removeRigidBody(l.body);
    this.scene.remove(seg.group);
    this.segs.delete(seg.index);
  }

  private build(index: number): void {
    const seg: Seg = { index, group: new THREE.Group(), bodies: [], loose: [], puddles: [], water: [] };
    const cz = this.zAt(index, TRACK.seg / 2);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(TRACK.half * 2, TRACK.seg), this.floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(TRACK.x, 0, cz);
    floor.receiveShadow = true;
    seg.group.add(floor);
    // Colliders overlap the neighbours by 1 m so there is never a gap between segments.
    const hz = TRACK.seg / 2 + 0.5, w = TRACK.half;
    seg.bodies.push(this.physics.addBox([TRACK.x, -0.5, cz], [w + 1, 0.5, hz]));
    for (const s of [-1, 1]) seg.bodies.push(this.physics.addBox([TRACK.x + s * (w + 0.5), TRACK.wallH / 2, cz], [0.5, TRACK.wallH / 2, hz]));
    for (const s of [-1, 1]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(1, TRACK.wallH, TRACK.seg), this.wallMat);
      wall.position.set(TRACK.x + s * (TRACK.half + 0.5), TRACK.wallH / 2, cz);
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.6, TRACK.seg), this.stripeMat);
      stripe.position.set(wall.position.x, 0.3, cz);
      wall.castShadow = wall.receiveShadow = true;
      seg.group.add(wall, stripe);
    }
    this.scene.add(seg.group);
    this.segs.set(index, seg);

    for (const sp of this.gen.next(index)) this.place(seg, sp, index);
  }

  private place(seg: Seg, sp: Spec, index: number): void {
    const z = this.zAt(index, sp.d);
    switch (sp.t) {
      case 'coin':
        this.items.spawn(sp.gold ? 'golden' : 'coin', TRACK.x + sp.x, z);
        break;
      case 'puddle': {
        const w = { x: TRACK.x + sp.x, z, hw: sp.hw, hd: sp.hd };
        const { group, water } = makePuddle(w, index);
        seg.group.add(group);
        seg.water.push(water);
        seg.puddles.push(w);
        break;
      }
      case 'bollard':
        this.prop(seg, BOLLARD, TRACK.x + sp.x, z, 0, false);
        break;
      case 'box':
        this.prop(seg, BOX[(Math.abs(index * 7 + Math.round(sp.x * 3)) | 0) % BOX.length], TRACK.x + sp.x, z, (sp.x * 5) % TWO_PI, true);
        break;
      case 'block': {
        // A shelf turned across the corridor; two overlapping copies cover the whole lane width.
        const name = AISLE[(index + sp.lane) % AISLE.length];
        const len = this.kit.get(name).size.z;
        const off = Math.max(0, (TRACK.laneW - len) / 2);
        const cx = TRACK.x + [-4.5, 0, 4.5][sp.lane];
        for (const o of off > 0 ? [-off, off] : [0]) this.prop(seg, name, cx + o, z, Math.PI / 2, false);
        break;
      }
    }
  }

  /** One kit prop with its collider, as plain meshes inside the segment group. */
  private prop(seg: Seg, name: string, x: number, z: number, yaw: number, dynamic: boolean): void {
    const prop = this.kit.get(name);
    const half = prop.size.clone().multiplyScalar(0.5);
    const body = this.physics.addBox([x, half.y + (dynamic ? 0.01 : 0), z], [half.x, half.y, half.z], dynamic, 0.25, yaw);
    const g = new THREE.Group();
    for (const part of prop.parts) {
      const m = new THREE.Mesh(part.geometry, part.material);
      m.applyMatrix4(part.matrix);
      m.castShadow = m.receiveShadow = true;
      g.add(m);
    }
    if (dynamic) {
      g.position.set(x, 0.01, z);
      seg.loose.push({ body, mesh: g, halfY: half.y });
    } else {
      g.position.set(x, 0, z);
      seg.bodies.push(body);
    }
    g.rotation.y = yaw;
    seg.group.add(g);
  }
}