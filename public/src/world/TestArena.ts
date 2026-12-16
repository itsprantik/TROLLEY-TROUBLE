import type RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { CART } from '../core/Config';
import type { PhysicsWorld } from '../physics/PhysicsWorld';

type V3 = [number, number, number];

const HALF = 40; // arena half size
const WET = [{ x: 0, z: -26, hw: 3, hd: 4 }, { x: 0, z: 20, hw: 5, hd: 3 }];

/** Prototype arena: floor, walls, static blocks, pushable boxes. Replaced by the supermarket in Milestone 3. */
export class TestArena {
  private readonly dynamic: { body: RAPIER.RigidBody; mesh: THREE.Mesh }[] = [];
  private readonly mats = new Map<number, THREE.MeshStandardMaterial>();

  constructor(private readonly scene: THREE.Scene, private readonly physics: PhysicsWorld) {
    // Floor
    physics.addBox([0, -0.5, 0], [HALF, 0.5, HALF]);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(HALF * 2, HALF * 2), this.mat(0xcfd8e3));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);
    const grid = new THREE.GridHelper(HALF * 2, HALF, 0x9aa7b8, 0xb4bfce);
    grid.position.y = 0.01;
    scene.add(grid);

    // Wet-floor patches (low grip)
    for (const w of WET) {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(w.hw * 2, w.hd * 2), new THREE.MeshStandardMaterial({ color: 0x4aa3ff, transparent: true, opacity: 0.45 }));
      p.rotation.x = -Math.PI / 2;
      p.position.set(w.x, 0.02, w.z);
      p.receiveShadow = true;
      scene.add(p);
    }

    // Walls
    const t = 0.5, h = 1.5;
    this.solid([0, h, -HALF], [HALF, h, t], 0x8892a3);
    this.solid([0, h, HALF], [HALF, h, t], 0x8892a3);
    this.solid([-HALF, h, 0], [t, h, HALF], 0x8892a3);
    this.solid([HALF, h, 0], [t, h, HALF], 0x8892a3);

    // Shelf-like static blocks forming aisles
    for (const x of [-12, 12]) for (const z of [-20, -5, 10]) this.solid([x, 1.2, z], [1, 1.2, 6], 0x4f8fe0);

    // Pushable cardboard boxes
    for (let i = 0; i < 12; i++) {
      this.crate([-3 + (i % 4) * 1.2, 0.4 + Math.floor(i / 4) * 0.8, -14 - Math.floor(i / 8) * 0], 0.4);
    }
    for (let i = 0; i < 6; i++) this.crate([6 + i * 1.1, 0.4, -8 + (i % 2) * 2], 0.4);
  }

  /** Grip multiplier at a floor position (1 = dry). */
  gripAt(x: number, z: number): number {
    return WET.some((w) => Math.abs(x - w.x) < w.hw && Math.abs(z - w.z) < w.hd) ? CART.wetGrip : 1;
  }

  /** Copy dynamic body transforms to meshes. */
  sync(): void {
    for (const { body, mesh } of this.dynamic) {
      const t = body.translation();
      const q = body.rotation();
      mesh.position.set(t.x, t.y, t.z);
      mesh.quaternion.set(q.x, q.y, q.z, q.w);
    }
  }

  private mat(color: number): THREE.MeshStandardMaterial {
    let m = this.mats.get(color);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.85 });
      this.mats.set(color, m);
    }
    return m;
  }

  private mesh(pos: V3, half: V3, color: number): THREE.Mesh {
    const m = new THREE.Mesh(new THREE.BoxGeometry(half[0] * 2, half[1] * 2, half[2] * 2), this.mat(color));
    m.position.set(...pos);
    m.castShadow = true;
    m.receiveShadow = true;
    this.scene.add(m);
    return m;
  }

  private solid(pos: V3, half: V3, color: number): void {
    this.physics.addBox(pos, half);
    this.mesh(pos, half, color);
  }

  private crate(pos: V3, half: number): void {
    const hv: V3 = [half, half, half];
    const body = this.physics.addBox(pos, hv, true, 0.3);
    this.dynamic.push({ body, mesh: this.mesh(pos, hv, 0xc8955a) });
  }
}
